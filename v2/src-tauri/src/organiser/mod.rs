//! La page « Organiser » : on y dépose les plans de cours et les PDF de
//! projet, l'app les analyse seule en arrière-plan avec Claude Code
//! ([`claude`]) et propose ce qu'elle trouve. Rien n'entre dans
//! SchoolDashboard sans un toucher sur « Confirmer ».
//!
//! Tout est gardé dans le dossier de données de l'app (pas de base de
//! données) : `organiser/organiser.json` et une copie de chaque document dans
//! `organiser/documents/<id>/`. Tant que Google n'est pas connecté, une
//! échéance confirmée est gardée dans ce fichier et compte quand même dans
//! « Aujourd'hui ».

pub mod claude;
pub mod cours;
pub mod rejeu;

use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::Manager;

use crate::calendar::{Changement, Echeance, NouvelleEcheance};
use crate::learnharness::Lecture;
use crate::settings::Reglages;
use crate::trimestre::Trimestre;
use crate::vagues::modele::Jour;
use claude::{Analyseur, Chapitre, Contexte, CoursConnu, Resultat};
use cours::Demande;

/// Taille maximale d'un document déposé.
const TAILLE_MAX: usize = 30 * 1024 * 1024;

/// Extensions acceptées : ce que Claude Code sait lire.
const EXTENSIONS: &[&str] = &["pdf", "png", "jpg", "jpeg", "txt", "md"];

/// Notions envoyées au plus par cours, pour garder la consigne courte.
const NOTIONS_MAX: usize = 80;

/// Un seul accès au fichier à la fois (l'analyse tourne dans un autre fil).
static VERROU: Mutex<()> = Mutex::new(());

/// Vrai pendant qu'un fil traite la file d'analyses.
static EN_MARCHE: AtomicBool = AtomicBool::new(false);

/// Le jour donné par l'écran en ouvrant la page, à l'heure d'ici.
static AUJOURDHUI: AtomicI64 = AtomicI64::new(0);

/// Tout ce que la page garde.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Atelier {
    pub documents: Vec<Document>,
    /// Échéances confirmées pendant que Google n'était pas connecté.
    pub echeances_locales: Vec<NouvelleEcheance>,
    /// Chapitres confirmés de chaque cours, par sigle.
    pub chapitres: BTreeMap<String, Vec<Chapitre>>,
}

impl Atelier {
    /// Les chapitres de chaque cours : ceux confirmés, sinon ceux trouvés
    /// dans un de ses documents.
    pub fn chapitres_connus(&self) -> BTreeMap<String, Vec<Chapitre>> {
        let mut connus = self.chapitres.clone();
        for d in &self.documents {
            if let (Some(c), Some(r)) = (d.cours(), &d.resultat) {
                if !r.chapitres.is_empty() {
                    connus.entry(c).or_insert_with(|| r.chapitres.clone());
                }
            }
        }
        connus
    }
}

/// Un document déposé et son analyse.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Document {
    pub id: String,
    /// Nom du fichier, ex. « Plan de cours MAT-1910.pdf ».
    pub nom: String,
    /// Cours choisi au dépôt, s'il y a lieu.
    pub cours_choisi: Option<String>,
    /// Jour du dépôt, AAAA-MM-JJ.
    pub ajoute: String,
    pub etat: Etat,
    pub erreur: Option<String>,
    pub resultat: Option<Resultat>,
    /// Les échéances trouvées, chacune avec ce que Tristan en a fait.
    #[serde(default)]
    pub propositions: Vec<Proposition>,
    #[serde(default)]
    pub chapitres_confirmes: bool,
}

impl Document {
    /// Sigle du cours : celui trouvé par l'analyse, sinon celui choisi.
    pub fn cours(&self) -> Option<String> {
        self.resultat
            .as_ref()
            .and_then(|r| r.cours.clone())
            .or_else(|| self.cours_choisi.clone())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Etat {
    EnAttente,
    EnCours,
    Fini,
    Erreur,
}

/// Une échéance proposée.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Proposition {
    pub echeance: NouvelleEcheance,
    pub choix: Choix,
    /// L'échéance déjà confirmée du même nom, quand le document la donne
    /// autrement (choix « changée ») : ce que Mettre à jour remplacera.
    #[serde(default)]
    pub avant: Option<Avant>,
}

/// Une échéance déjà confirmée (dans SchoolDashboard ou gardée dans l'app),
/// telle qu'elle était avant une nouvelle analyse.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Avant {
    /// Id de l'événement Google ; vide si elle est gardée dans l'app.
    pub evenement: String,
    pub date: String,
    pub heure: Option<String>,
    pub poids: Option<f32>,
    #[serde(default)]
    pub effort: Option<f32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Choix {
    AConfirmer,
    /// Ajoutée dans l'agenda SchoolDashboard.
    DansSchoolDashboard,
    /// Gardée dans l'app : Google n'est pas connecté.
    GardeeDansLApp,
    /// Une échéance avec le même id existait déjà.
    DejaLa,
    Ignoree,
    /// Date déjà passée au moment de l'analyse : rien à confirmer.
    Passee,
    /// Déjà confirmée, mais le document donne une autre date, heure ou un
    /// autre poids : Mettre à jour ou garder l'ancienne.
    Changee,
    /// Changée, puis mise à jour avec ce que dit le document.
    MiseAJour,
}

/// Le dossier où la page garde ses fichiers.
#[derive(Debug, Clone)]
pub struct Magasin {
    pub dossier: PathBuf,
}

impl Magasin {
    pub fn new(dossier: impl Into<PathBuf>) -> Magasin {
        Magasin {
            dossier: dossier.into(),
        }
    }

    fn fichier(&self) -> PathBuf {
        self.dossier.join("organiser.json")
    }

    /// Dossier de la copie d'un document.
    pub fn dossier_du_document(&self, id: &str) -> PathBuf {
        self.dossier.join("documents").join(id)
    }

    /// Lit l'atelier ; un fichier absent donne un atelier vide.
    pub fn charger(&self) -> Result<Atelier, String> {
        let _v = VERROU.lock().unwrap_or_else(|e| e.into_inner());
        self.charger_sans_verrou()
    }

    fn charger_sans_verrou(&self) -> Result<Atelier, String> {
        let f = self.fichier();
        match fs::read_to_string(&f) {
            Ok(t) => {
                serde_json::from_str(&t).map_err(|e| format!("{} illisible : {e}", f.display()))
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Atelier::default()),
            Err(e) => Err(format!("Lecture de {} impossible : {e}", f.display())),
        }
    }

    /// Lit, change et réécrit l'atelier d'un coup (fichier temporaire puis
    /// renommé), sous verrou.
    pub fn modifier<R>(
        &self,
        changer: impl FnOnce(&mut Atelier) -> Result<R, String>,
    ) -> Result<R, String> {
        let _v = VERROU.lock().unwrap_or_else(|e| e.into_inner());
        let mut atelier = self.charger_sans_verrou()?;
        let r = changer(&mut atelier)?;
        let f = self.fichier();
        let erreur = |e: std::io::Error| format!("Écriture de {} impossible : {e}", f.display());
        fs::create_dir_all(&self.dossier).map_err(erreur)?;
        let mut texte = serde_json::to_string_pretty(&atelier).map_err(|e| e.to_string())?;
        texte.push('\n');
        let tmp = f.with_extension("json.tmp");
        fs::write(&tmp, texte).map_err(erreur)?;
        fs::rename(&tmp, &f).map_err(erreur)?;
        Ok(r)
    }
}

/// Garde un document déposé et le met dans la file d'analyse.
pub fn ajouter_document(
    magasin: &Magasin,
    nom: &str,
    octets: &[u8],
    cours_choisi: Option<String>,
    aujourdhui: &str,
) -> Result<Document, String> {
    let nom = nom_propre(nom);
    let extension = Path::new(&nom)
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    if !EXTENSIONS.contains(&extension.as_str()) {
        return Err(format!(
            "« {nom} » : dépose un PDF (ou une image, un .txt, un .md)."
        ));
    }
    if octets.is_empty() {
        return Err(format!("« {nom} » est vide."));
    }
    if octets.len() > TAILLE_MAX {
        return Err(format!("« {nom} » dépasse 30 Mo."));
    }
    let cours_choisi = cours_choisi.and_then(|c| crate::learnharness::sigle(&c));
    let id = nouvel_id();
    let dossier = magasin.dossier_du_document(&id);
    fs::create_dir_all(&dossier)
        .and_then(|_| fs::write(dossier.join(&nom), octets))
        .map_err(|e| format!("Copie de « {nom} » impossible : {e}"))?;
    let document = Document {
        id,
        nom,
        cours_choisi,
        ajoute: aujourdhui.to_string(),
        etat: Etat::EnAttente,
        erreur: None,
        resultat: None,
        propositions: Vec::new(),
        chapitres_confirmes: false,
    };
    let d = document.clone();
    magasin.modifier(move |a| {
        a.documents.insert(0, d);
        Ok(())
    })?;
    Ok(document)
}

/// Garde seulement le nom du fichier, sans caractère gênant.
fn nom_propre(nom: &str) -> String {
    let base = nom.rsplit(['/', '\\']).next().unwrap_or(nom).trim();
    let propre: String = base
        .chars()
        .map(|c| {
            if c.is_control() || ":*?\"<>|".contains(c) {
                '_'
            } else {
                c
            }
        })
        .collect();
    let propre = propre.trim_start_matches('.').to_string();
    if propre.is_empty() {
        "document.pdf".into()
    } else {
        propre
    }
}

fn nouvel_id() -> String {
    let mut octets = [0u8; 6];
    let _ = getrandom::getrandom(&mut octets);
    let hasard: String = octets.iter().map(|b| format!("{b:02x}")).collect();
    format!("doc_{}_{hasard}", crate::google::maintenant())
}

/// Les échéances trouvées deviennent des propositions à confirmer ; celles
/// dont la date est passée (ex. le plan de cours d'une session finie) sont
/// notées « passées », sans rien demander.
pub fn propositions(
    resultat: &Resultat,
    cours: Option<&str>,
    aujourdhui: &str,
) -> Vec<Proposition> {
    let mut vus = HashSet::new();
    resultat
        .echeances
        .iter()
        .filter_map(|e| {
            let id = format!("{}/{}", cours.unwrap_or("cours"), slug(&e.titre));
            // Deux échéances du même nom (ex. « Quiz ») : le jour les distingue.
            let id = if vus.contains(&id) {
                format!("{id}-{}", e.date)
            } else {
                id
            };
            vus.insert(id.clone()).then(|| Proposition {
                echeance: NouvelleEcheance {
                    id,
                    genre: e.genre,
                    titre: e.titre.clone(),
                    cours: cours.map(String::from),
                    date: e.date.clone(),
                    heure: e.heure.clone(),
                    poids: e.poids,
                    chapitres: e.chapitres.clone(),
                    sorte: e.sorte,
                    effort: None,
                },
                // AAAA-MM-JJ se compare comme du texte.
                choix: if e.date.as_str() < aujourdhui {
                    Choix::Passee
                } else {
                    Choix::AConfirmer
                },
                avant: None,
            })
        })
        .collect()
}

/// Compare les propositions à confirmer aux échéances déjà confirmées (même
/// id) : identique, elle est « déjà là » ; autre date, heure ou poids, elle
/// est « changée » et garde ce qu'il y avait avant. Un poids absent du
/// document ne compte pas comme un changement.
pub fn comparer(propositions: &mut [Proposition], existantes: &[Echeance]) {
    for p in propositions
        .iter_mut()
        .filter(|p| p.choix == Choix::AConfirmer)
    {
        let e = &p.echeance;
        // Celle de SchoolDashboard d'abord, si elle est aussi gardée dans l'app.
        let Some(x) = existantes
            .iter()
            .filter(|x| x.id == e.id)
            .max_by_key(|x| !x.evenement.is_empty())
        else {
            continue;
        };
        let poids_change = match (e.poids, x.poids) {
            (Some(a), Some(b)) => (a - b).abs() > 0.005,
            (Some(_), None) => true,
            (None, _) => false,
        };
        if e.date == x.date && e.heure == x.heure && !poids_change {
            p.choix = Choix::DejaLa;
        } else {
            p.choix = Choix::Changee;
            p.avant = Some(Avant {
                evenement: x.evenement.clone(),
                date: x.date.clone(),
                heure: x.heure.clone(),
                poids: x.poids,
                effort: x.effort,
            });
        }
    }
}

/// Réanalyser ne montre que ce que le document a changé depuis sa dernière
/// analyse. Une échéance que le document donne comme avant garde ce qui en
/// a été fait : confirmée (et toujours là), elle est « déjà confirmée »,
/// même si elle a été modifiée à la main depuis ; supprimée ou ignorée, elle
/// reste ignorée. Seules les échéances nouvelles ou changées dans le
/// document restent à comparer.
pub fn suivre_l_analyse_precedente(
    nouvelles: &mut [Proposition],
    anciennes: &[Proposition],
    existantes: &[Echeance],
) {
    for p in nouvelles
        .iter_mut()
        .filter(|p| p.choix == Choix::AConfirmer)
    {
        let Some(a) = anciennes.iter().find(|a| a.echeance.id == p.echeance.id) else {
            continue;
        };
        let (e, v) = (&p.echeance, &a.echeance);
        let meme = e.date == v.date
            && e.heure == v.heure
            && match (e.poids, v.poids) {
                (Some(x), Some(y)) => (x - y).abs() <= 0.005,
                (None, None) => true,
                _ => false,
            };
        if !meme {
            continue;
        }
        let confirmee = matches!(
            a.choix,
            Choix::DansSchoolDashboard | Choix::GardeeDansLApp | Choix::DejaLa | Choix::MiseAJour
        );
        if confirmee {
            p.choix = if existantes.iter().any(|x| x.id == e.id) {
                Choix::DejaLa
            } else {
                Choix::Ignoree
            };
        } else if a.choix == Choix::Ignoree {
            p.choix = Choix::Ignoree;
        }
    }
}

/// « Examen partiel 1 (écrit) » → « examen-partiel-1-ecrit ».
pub fn slug(texte: &str) -> String {
    let mut s = String::new();
    for c in texte.to_lowercase().chars() {
        let c = match c {
            'à' | 'â' | 'ä' => 'a',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'î' | 'ï' => 'i',
            'ô' | 'ö' => 'o',
            'ù' | 'û' | 'ü' => 'u',
            'ç' => 'c',
            c => c,
        };
        if c.is_ascii_alphanumeric() {
            s.push(c);
        } else if !s.ends_with('-') && !s.is_empty() {
            s.push('-');
        }
    }
    let s = s.trim_end_matches('-').to_string();
    if s.is_empty() {
        "echeance".into()
    } else {
        s
    }
}

/// Au démarrage : une analyse coupée par la fermeture de l'app repart.
pub fn reprendre(magasin: &Magasin) -> Result<bool, String> {
    magasin.modifier(|a| {
        for d in &mut a.documents {
            if d.etat == Etat::EnCours {
                d.etat = Etat::EnAttente;
            }
        }
        Ok(a.documents.iter().any(|d| d.etat == Etat::EnAttente))
    })
}

/// Analyse, une à une, les documents en attente, jusqu'à ce qu'il n'y en ait
/// plus. `contexte` est relu avant chaque analyse (LearnHarness a pu changer),
/// et `existantes` (les échéances déjà confirmées) après, pour repérer ce
/// qui a changé depuis la dernière fois.
pub fn traiter_file(
    magasin: &Magasin,
    analyseur: &dyn Analyseur,
    contexte: &dyn Fn(Option<&str>) -> Contexte,
    existantes: &dyn Fn() -> Vec<Echeance>,
) -> Result<(), String> {
    loop {
        let prochain = magasin.modifier(|a| {
            let Some(d) = a
                .documents
                .iter_mut()
                .rev()
                .find(|d| d.etat == Etat::EnAttente)
            else {
                return Ok(None);
            };
            d.etat = Etat::EnCours;
            d.erreur = None;
            Ok(Some(d.clone()))
        })?;
        let Some(doc) = prochain else {
            return Ok(());
        };
        let chemin = magasin.dossier_du_document(&doc.id).join(&doc.nom);
        let ctx = contexte(doc.cours_choisi.as_deref());
        let resultat = analyseur.analyser(&chemin, &ctx);
        let trouvees = resultat.as_ref().ok().map(|r| {
            let cours = r.cours.clone().or_else(|| doc.cours_choisi.clone());
            let mut p = propositions(r, cours.as_deref(), &ctx.aujourdhui);
            if p.iter().any(|p| p.choix == Choix::AConfirmer) {
                let deja = existantes();
                suivre_l_analyse_precedente(&mut p, &doc.propositions, &deja);
                comparer(&mut p, &deja);
            }
            p
        });
        magasin.modifier(|a| {
            // Le document a pu être retiré pendant l'analyse.
            let Some(d) = a.documents.iter_mut().find(|d| d.id == doc.id) else {
                return Ok(());
            };
            match resultat {
                Ok(r) => {
                    d.propositions = trouvees.unwrap_or_default();
                    d.chapitres_confirmes = false;
                    d.resultat = Some(r);
                    d.etat = Etat::Fini;
                }
                Err(e) => {
                    d.erreur = Some(e);
                    d.etat = Etat::Erreur;
                }
            }
            Ok(())
        })?;
    }
}

/// Remet un document dans la file (bouton « Réanalyser »).
pub fn relancer(magasin: &Magasin, id: &str) -> Result<(), String> {
    magasin.modifier(|a| {
        let d = document(a, id)?;
        if d.etat != Etat::EnCours {
            d.etat = Etat::EnAttente;
            d.erreur = None;
        }
        Ok(())
    })
}

/// Retire un document et sa copie. Ses échéances déjà confirmées restent.
pub fn retirer(magasin: &Magasin, id: &str) -> Result<(), String> {
    magasin.modifier(|a| {
        a.documents.retain(|d| d.id != id);
        Ok(())
    })?;
    let dossier = magasin.dossier_du_document(id);
    if dossier.exists() {
        fs::remove_dir_all(&dossier).map_err(|e| format!("Suppression impossible : {e}"))?;
    }
    Ok(())
}

fn document<'a>(a: &'a mut Atelier, id: &str) -> Result<&'a mut Document, String> {
    a.documents
        .iter_mut()
        .find(|d| d.id == id)
        .ok_or_else(|| "Document introuvable (retiré ?).".to_string())
}

/// La proposition `index` du document `id`, encore à confirmer.
pub fn proposition(magasin: &Magasin, id: &str, index: usize) -> Result<NouvelleEcheance, String> {
    Ok(proposition_en(magasin, id, index, &[Choix::AConfirmer])?.echeance)
}

/// La proposition `index` du document `id`, si elle attend un des `choix`.
fn proposition_en(
    magasin: &Magasin,
    id: &str,
    index: usize,
    choix: &[Choix],
) -> Result<Proposition, String> {
    let mut a = magasin.charger()?;
    let d = document(&mut a, id)?;
    let p = d.propositions.get(index).ok_or("Échéance introuvable.")?;
    if !choix.contains(&p.choix) {
        return Err("Cette échéance est déjà traitée.".into());
    }
    Ok(p.clone())
}

/// Le changement que « Mettre à jour » applique à une échéance changée :
/// la date et l'heure du document, son poids s'il en donne un (sinon
/// l'ancien).
pub fn changement_de(p: &Proposition) -> Option<Changement> {
    let avant = p.avant.as_ref()?;
    Some(Changement {
        date: p.echeance.date.clone(),
        heure: p.echeance.heure.clone(),
        poids: p.echeance.poids.or(avant.poids),
        effort: avant.effort,
        ..Changement::default()
    })
}

/// Change une échéance gardée dans l'app.
pub fn modifier_locale(magasin: &Magasin, id: &str, c: &Changement) -> Result<(), String> {
    c.verifier()?;
    magasin.modifier(|a| {
        let e = a
            .echeances_locales
            .iter_mut()
            .find(|e| e.id == id)
            .ok_or("Échéance introuvable (déjà supprimée ?).")?;
        e.date = c.date.clone();
        e.heure = c.heure.clone();
        e.poids = c.poids;
        e.effort = c.effort;
        if let Some(titre) = &c.titre {
            e.titre = titre.clone();
        }
        if let Some(cours) = &c.cours {
            e.cours = Some(cours.clone()).filter(|c| !c.is_empty());
        }
        if let Some(sorte) = c.sorte {
            e.sorte = Some(sorte);
            e.genre = sorte.genre();
        }
        Ok(())
    })
}

/// Supprime une échéance gardée dans l'app.
pub fn supprimer_locale(magasin: &Magasin, id: &str) -> Result<(), String> {
    magasin.modifier(|a| {
        a.echeances_locales.retain(|e| e.id != id);
        Ok(())
    })
}

/// Note ce qui a été fait d'une proposition. Une échéance gardée dans l'app
/// rejoint les échéances locales.
pub fn noter(magasin: &Magasin, id: &str, index: usize, choix: Choix) -> Result<(), String> {
    magasin.modifier(|a| {
        let d = document(a, id)?;
        let p = d
            .propositions
            .get_mut(index)
            .ok_or("Échéance introuvable.")?;
        p.choix = choix;
        let e = p.echeance.clone();
        if choix == Choix::GardeeDansLApp {
            a.echeances_locales.retain(|l| l.id != e.id);
            a.echeances_locales.push(e);
        }
        Ok(())
    })
}

/// Garde les chapitres trouvés comme chapitres du cours.
pub fn confirmer_chapitres(magasin: &Magasin, id: &str) -> Result<(), String> {
    magasin.modifier(|a| {
        let d = document(a, id)?;
        let cours = d
            .cours()
            .ok_or("Le cours de ce document n'est pas connu.")?;
        let chapitres = d
            .resultat
            .as_ref()
            .map(|r| r.chapitres.clone())
            .unwrap_or_default();
        if chapitres.is_empty() {
            return Err("Aucun chapitre trouvé dans ce document.".into());
        }
        d.chapitres_confirmes = true;
        a.chapitres.insert(cours, chapitres);
        Ok(())
    })
}

/// Le contexte LearnHarness donné à l'analyse : chaque cours, son dossier et
/// ses notions vues ou non.
pub fn contexte(
    aujourdhui: &str,
    lecture: Option<crate::learnharness::Lecture>,
    cours_choisi: Option<&str>,
) -> Contexte {
    let mut cours = Vec::new();
    if let Some(l) = lecture {
        let noms = l.noms_cours.clone();
        for c in crate::learnharness::par_cours(l.sessions) {
            let mut vues = Vec::new();
            let mut pas_vues = Vec::new();
            for n in c.sessions.iter().flat_map(|s| &s.notions) {
                let liste = if n.vue { &mut vues } else { &mut pas_vues };
                if !liste.contains(&n.titre) && liste.len() < NOTIONS_MAX {
                    liste.push(n.titre.clone());
                }
            }
            pas_vues.retain(|n| !vues.contains(n));
            cours.push(CoursConnu {
                nom: noms.get(&c.sigle).filter(|n| **n != c.sigle).cloned(),
                sigle: c.sigle,
                notions_vues: vues,
                notions_pas_vues: pas_vues,
            });
        }
    }
    Contexte {
        aujourdhui: aujourdhui.to_string(),
        cours,
        cours_choisi: cours_choisi.map(String::from),
    }
}

// ---- Côté app ------------------------------------------------------------

/// Le magasin de l'app : `organiser/` dans son dossier de données.
pub fn magasin_de_l_app(app: &tauri::AppHandle) -> Result<Magasin, String> {
    let dossier = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Dossier de données introuvable : {e}"))?;
    Ok(Magasin::new(dossier.join("organiser")))
}

/// Toutes les échéances déjà confirmées : celles de SchoolDashboard (si
/// Google répond) et celles gardées dans l'app. Appelé hors du fil de
/// l'écran (dans le fil d'analyse).
fn echeances_confirmees(app: &tauri::AppHandle, magasin: &Magasin) -> Vec<Echeance> {
    let mut liste: Vec<Echeance> = magasin
        .charger()
        .map(|a| {
            a.echeances_locales
                .iter()
                .map(NouvelleEcheance::en_echeance)
                .collect()
        })
        .unwrap_or_default();
    if google_connecte(app) {
        let google = crate::google::jeton_d_acces_app(app).and_then(|jeton| {
            crate::calendar::lire(&crate::calendar::api_google::AgendaGoogle::depuis_hier(
                jeton,
                crate::google::maintenant(),
            ))
        });
        liste.extend(google.unwrap_or_default());
    }
    liste
}

/// L'analyseur de l'app : le vrai Claude Code, sauf si
/// `DASHBOARD_ANALYSEUR=rejeu:<dossier>` demande de rejouer des cassettes
/// (tests sans compte Claude). `DASHBOARD_ENREGISTRER=<dossier>` garde chaque
/// réponse de Claude Code en cassette.
pub fn analyseur_choisi(commande: Option<String>) -> Box<dyn Analyseur> {
    if let Some(dossier) = std::env::var("DASHBOARD_ANALYSEUR")
        .ok()
        .and_then(|v| v.strip_prefix("rejeu:").map(PathBuf::from))
    {
        return Box::new(rejeu::Rejeu { dossier });
    }
    Box::new(claude::ClaudeCode {
        commande: commande.unwrap_or_else(|| "claude".into()),
        enregistrer_dans: std::env::var_os("DASHBOARD_ENREGISTRER").map(PathBuf::from),
    })
}

/// Lance le fil d'analyse s'il ne tourne pas déjà.
pub fn demarrer(app: &tauri::AppHandle, aujourdhui: String) {
    if EN_MARCHE.swap(true, Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || loop {
        let travail = || -> Result<(), String> {
            let magasin = magasin_de_l_app(&app)?;
            let reglages = crate::settings::de_l_app(&app)?;
            let analyseur = analyseur_choisi(reglages.commande_claude);
            let lire = |choisi: Option<&str>| {
                contexte(
                    &aujourdhui,
                    crate::learnharness::lire_learnharness(&app).ok(),
                    choisi,
                )
            };
            let existantes = || echeances_confirmees(&app, &magasin);
            traiter_file(&magasin, analyseur.as_ref(), &lire, &existantes)
        };
        let _ = travail();
        EN_MARCHE.store(false, Ordering::SeqCst);
        // Un document déposé pendant la dernière analyse : on repart.
        let encore = magasin_de_l_app(&app)
            .and_then(|m| m.charger())
            .is_ok_and(|a| a.documents.iter().any(|d| d.etat == Etat::EnAttente));
        if !encore || EN_MARCHE.swap(true, Ordering::SeqCst) {
            break;
        }
    });
}

/// Ce que la page « Organiser » affiche.
#[derive(Debug, Clone, Serialize)]
pub struct VueOrganiser {
    pub documents: Vec<Document>,
    /// Sigles connus, pour choisir le cours d'un document.
    pub cours: Vec<String>,
    pub trimestres: Vec<cours::VueTrimestre>,
    /// Les sessions qu'on peut choisir pour un cours, et leur nom.
    pub sessions_offertes: Vec<(Trimestre, String)>,
    /// Chapitres confirmés par cours.
    pub chapitres: BTreeMap<String, Vec<Chapitre>>,
    /// Échéances gardées dans l'app (Google pas connecté).
    pub echeances_locales: Vec<NouvelleEcheance>,
    pub google_connecte: bool,
}

pub(crate) fn google_connecte(app: &tauri::AppHandle) -> bool {
    crate::settings::de_l_app(app).is_ok_and(|r| r.google_client_id.is_some())
        && crate::google::etat_google(app.clone()).is_ok_and(|e| e.connecte)
}

fn vue(app: &tauri::AppHandle) -> Result<VueOrganiser, String> {
    let lecture = crate::learnharness::lire_learnharness(app).ok();
    let reglages = crate::settings::de_l_app(app)?;
    let jour = Jour(AUJOURDHUI.load(Ordering::SeqCst));
    let atelier = magasin_de_l_app(app)?.charger()?;
    let google = google_connecte(app);
    Ok(composer(atelier, lecture, &reglages, jour, google))
}

/// La page, à partir de ce qui a été lu.
fn composer(
    atelier: Atelier,
    lecture: Option<Lecture>,
    reglages: &Reglages,
    jour: Jour,
    google_connecte: bool,
) -> VueOrganiser {
    let choix = &reglages.sessions_des_cours;
    let trimestres = cours::par_trimestre(&atelier, lecture.as_ref(), &reglages.plan, choix, jour);
    VueOrganiser {
        documents: atelier.documents,
        cours: cours::sigles(trimestres.iter()),
        trimestres,
        sessions_offertes: cours::offertes(choix, jour),
        chapitres: atelier.chapitres,
        echeances_locales: atelier.echeances_locales,
        google_connecte,
    }
}

/// Commande : la page « Organiser ». Relance les analyses coupées.
#[tauri::command]
pub fn organiser(app: tauri::AppHandle, aujourdhui: String) -> Result<VueOrganiser, String> {
    let jour = Jour::lire(&aujourdhui).ok_or("Date invalide.")?;
    AUJOURDHUI.store(jour.0, Ordering::SeqCst);
    let magasin = magasin_de_l_app(&app)?;
    if !EN_MARCHE.load(Ordering::SeqCst) && reprendre(&magasin)? {
        demarrer(&app, aujourdhui);
    }
    vue(&app)
}

/// Commande : ajoute un cours, ou change sa session.
#[tauri::command]
pub fn ranger_cours(app: tauri::AppHandle, demande: Demande) -> Result<VueOrganiser, String> {
    let (cle, l) = (demande.cle()?, crate::learnharness::lire_learnharness(&app));
    let dossiers = l.unwrap_or_default().dossiers_de_cours;
    crate::settings::modifier(&app, |r| demande.garder(r, cle, &dossiers))?;
    vue(&app)
}

/// Commande : dépose un document (contenu en base64) et lance son analyse.
#[tauri::command]
pub fn deposer_document(
    app: tauri::AppHandle,
    nom: String,
    contenu: String,
    cours: Option<String>,
    aujourdhui: String,
) -> Result<VueOrganiser, String> {
    use base64::Engine;
    let octets = base64::engine::general_purpose::STANDARD
        .decode(contenu.as_bytes())
        .map_err(|_| format!("« {nom} » n'a pas pu être lu."))?;
    ajouter_document(&magasin_de_l_app(&app)?, &nom, &octets, cours, &aujourdhui)?;
    demarrer(&app, aujourdhui);
    vue(&app)
}

/// Commande : relance l'analyse d'un document.
#[tauri::command]
pub fn relancer_analyse(
    app: tauri::AppHandle,
    id: String,
    aujourdhui: String,
) -> Result<VueOrganiser, String> {
    relancer(&magasin_de_l_app(&app)?, &id)?;
    demarrer(&app, aujourdhui);
    vue(&app)
}

/// Commande : retire un document.
#[tauri::command]
pub fn retirer_document(app: tauri::AppHandle, id: String) -> Result<VueOrganiser, String> {
    retirer(&magasin_de_l_app(&app)?, &id)?;
    vue(&app)
}

/// Confirme une échéance. Avec Google connecté, elle est ajoutée dans
/// SchoolDashboard (sauf si la même y est déjà) ; sinon, gardée dans l'app.
async fn confirmer_une(
    app: &tauri::AppHandle,
    magasin: &Magasin,
    id: &str,
    index: usize,
) -> Result<(), String> {
    let e = proposition(magasin, id, index)?;
    let choix = if google_connecte(app) {
        let app2 = app.clone();
        crate::google::hors_du_fil(move || {
            let jeton = crate::google::jeton_d_acces_app(&app2)?;
            let agenda = crate::calendar::api_google::AgendaGoogle::depuis_hier(
                jeton,
                crate::google::maintenant(),
            );
            let deja = crate::calendar::lire(&agenda)?;
            if deja.iter().any(|d| d.id == e.id) {
                return Ok(Choix::DejaLa);
            }
            agenda.ajouter(&e)?;
            Ok(Choix::DansSchoolDashboard)
        })
        .await?
    } else {
        Choix::GardeeDansLApp
    };
    noter(magasin, id, index, choix)
}

/// Commande : confirme une échéance.
#[tauri::command]
pub async fn confirmer_echeance(
    app: tauri::AppHandle,
    id: String,
    index: usize,
) -> Result<VueOrganiser, String> {
    let magasin = magasin_de_l_app(&app)?;
    confirmer_une(&app, &magasin, &id, index).await?;
    vue(&app)
}

/// Les échéances encore à confirmer d'un document.
pub fn a_confirmer(magasin: &Magasin, id: &str) -> Result<Vec<usize>, String> {
    let mut a = magasin.charger()?;
    let d = document(&mut a, id)?;
    Ok(d.propositions
        .iter()
        .enumerate()
        .filter(|(_, p)| p.choix == Choix::AConfirmer)
        .map(|(i, _)| i)
        .collect())
}

/// Commande : confirme d'un coup toutes les échéances à confirmer d'un
/// document (bouton « Tout confirmer »).
#[tauri::command]
pub async fn confirmer_tout(app: tauri::AppHandle, id: String) -> Result<VueOrganiser, String> {
    let magasin = magasin_de_l_app(&app)?;
    for index in a_confirmer(&magasin, &id)? {
        confirmer_une(&app, &magasin, &id, index).await?;
    }
    vue(&app)
}

/// Commande : laisse de côté une échéance proposée.
#[tauri::command]
pub fn ignorer_echeance(
    app: tauri::AppHandle,
    id: String,
    index: usize,
) -> Result<VueOrganiser, String> {
    let magasin = magasin_de_l_app(&app)?;
    proposition_en(&magasin, &id, index, &[Choix::AConfirmer, Choix::Changee])?;
    noter(&magasin, &id, index, Choix::Ignoree)?;
    vue(&app)
}

/// Change une échéance déjà confirmée : dans SchoolDashboard si elle y est
/// (`evenement` non vide), sinon dans l'app.
pub(crate) async fn changer(
    app: &tauri::AppHandle,
    id: &str,
    evenement: &str,
    c: Changement,
) -> Result<(), String> {
    c.verifier()?;
    if evenement.is_empty() {
        return modifier_locale(&magasin_de_l_app(app)?, id, &c);
    }
    let app2 = app.clone();
    let evenement = evenement.to_string();
    crate::google::hors_du_fil(move || {
        let jeton = crate::google::jeton_d_acces_app(&app2)?;
        crate::calendar::api_google::AgendaGoogle::depuis_hier(jeton, crate::google::maintenant())
            .modifier(&evenement, &c)
    })
    .await
}

/// Commande : « Mettre à jour » une échéance changée avec ce que dit le
/// document.
#[tauri::command]
pub async fn mettre_a_jour(
    app: tauri::AppHandle,
    id: String,
    index: usize,
) -> Result<VueOrganiser, String> {
    let magasin = magasin_de_l_app(&app)?;
    let p = proposition_en(&magasin, &id, index, &[Choix::Changee])?;
    let c = changement_de(&p).ok_or("Rien à mettre à jour.")?;
    let evenement = p.avant.map(|a| a.evenement).unwrap_or_default();
    changer(&app, &p.echeance.id, &evenement, c).await?;
    noter(&magasin, &id, index, Choix::MiseAJour)?;
    vue(&app)
}

/// Supprime une échéance là où elle est gardée.
pub(crate) async fn supprimer(
    app: &tauri::AppHandle,
    id: &str,
    evenement: &str,
) -> Result<(), String> {
    if evenement.is_empty() {
        return supprimer_locale(&magasin_de_l_app(app)?, id);
    }
    let app2 = app.clone();
    let evenement = evenement.to_string();
    crate::google::hors_du_fil(move || {
        let jeton = crate::google::jeton_d_acces_app(&app2)?;
        crate::calendar::api_google::AgendaGoogle::depuis_hier(jeton, crate::google::maintenant())
            .supprimer(&evenement)
    })
    .await
}

/// Ajoute une échéance écrite dans la page « Session » : dans SchoolDashboard
/// si Google est connecté (rend l'id de son événement), sinon dans l'app.
pub(crate) async fn ajouter_echeance(
    app: &tauri::AppHandle,
    e: NouvelleEcheance,
) -> Result<String, String> {
    if !google_connecte(app) {
        magasin_de_l_app(app)?.modifier(|a| {
            a.echeances_locales.retain(|l| l.id != e.id);
            a.echeances_locales.push(e);
            Ok(())
        })?;
        return Ok(String::new());
    }
    let app2 = app.clone();
    crate::google::hors_du_fil(move || {
        let jeton = crate::google::jeton_d_acces_app(&app2)?;
        crate::calendar::api_google::AgendaGoogle::depuis_hier(jeton, crate::google::maintenant())
            .ajouter(&e)
    })
    .await
}

/// Commande : garde les chapitres d'un document comme chapitres du cours.
#[tauri::command]
pub fn garder_chapitres(app: tauri::AppHandle, id: String) -> Result<VueOrganiser, String> {
    confirmer_chapitres(&magasin_de_l_app(&app)?, &id)?;
    vue(&app)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::calendar::Genre;
    use claude::EcheanceTrouvee;

    fn magasin(nom: &str) -> Magasin {
        let d = std::env::temp_dir().join(format!("organiser-{nom}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        Magasin::new(d)
    }

    /// Faux analyseur : note le contexte reçu et rend un résultat fixe, ou
    /// une erreur pour un fichier nommé « abime.pdf ».
    struct Faux(Mutex<Vec<Contexte>>);

    impl Analyseur for Faux {
        fn analyser(&self, document: &Path, contexte: &Contexte) -> Result<Resultat, String> {
            self.0.lock().unwrap().push(contexte.clone());
            assert!(document.exists(), "copie absente : {}", document.display());
            if document.ends_with("abime.pdf") {
                return Err("Claude Code introuvable".into());
            }
            Ok(Resultat {
                cours: Some("MAT-1910".into()),
                resume: None,
                echeances: vec![
                    EcheanceTrouvee {
                        titre: "Examen partiel 1".into(),
                        genre: Genre::Examen,
                        date: "2027-02-26".into(),
                        heure: Some("09:30".into()),
                        poids: Some(30.0),
                        chapitres: vec!["c1".into()],
                        sorte: None,
                    },
                    EcheanceTrouvee {
                        titre: "Quiz".into(),
                        genre: Genre::Remise,
                        date: "2027-02-01".into(),
                        heure: None,
                        poids: Some(2.0),
                        chapitres: Vec::new(),
                        sorte: None,
                    },
                    EcheanceTrouvee {
                        titre: "Quiz".into(),
                        genre: Genre::Remise,
                        date: "2027-03-01".into(),
                        heure: None,
                        poids: Some(2.0),
                        chapitres: Vec::new(),
                        sorte: None,
                    },
                ],
                chapitres: vec![Chapitre {
                    id: "c1".into(),
                    titre: "Intégrales doubles".into(),
                }],
                manque: vec!["Intégrales triples".into()],
            })
        }
    }

    #[test]
    fn deposer_analyser_confirmer() {
        let m = magasin("parcours");
        let doc =
            ajouter_document(&m, "/tmp/Plan MAT-1910.PDF", b"%PDF", None, "2026-12-18").unwrap();
        let abime = ajouter_document(
            &m,
            "abime.pdf",
            b"%PDF",
            Some("gel 1001".into()),
            "2026-12-18",
        )
        .unwrap();
        assert_eq!(abime.cours_choisi.as_deref(), Some("GEL-1001"));
        assert!(m
            .dossier_du_document(&doc.id)
            .join("Plan MAT-1910.PDF")
            .exists());

        let faux = Faux(Mutex::new(Vec::new()));
        traiter_file(
            &m,
            &faux,
            &|c| Contexte {
                cours_choisi: c.map(String::from),
                ..Default::default()
            },
            &Vec::new,
        )
        .unwrap();
        // Les deux, dans l'ordre du dépôt, chacun avec son cours choisi.
        let recus: Vec<Option<String>> = faux
            .0
            .lock()
            .unwrap()
            .iter()
            .map(|c| c.cours_choisi.clone())
            .collect();
        assert_eq!(recus, [None, Some("GEL-1001".into())]);

        let a = m.charger().unwrap();
        let d = a.documents.iter().find(|d| d.id == doc.id).unwrap();
        assert_eq!(d.etat, Etat::Fini);
        let ids: Vec<&str> = d
            .propositions
            .iter()
            .map(|p| p.echeance.id.as_str())
            .collect();
        assert_eq!(
            ids,
            [
                "MAT-1910/examen-partiel-1",
                "MAT-1910/quiz",
                "MAT-1910/quiz-2027-03-01"
            ]
        );
        let e = a.documents.iter().find(|d| d.id == abime.id).unwrap();
        assert_eq!(e.etat, Etat::Erreur);
        assert!(e.erreur.as_deref().unwrap().contains("introuvable"));

        // Confirmer sans Google : gardée dans l'app.
        let p = proposition(&m, &doc.id, 0).unwrap();
        assert_eq!(p.poids, Some(30.0));
        noter(&m, &doc.id, 0, Choix::GardeeDansLApp).unwrap();
        noter(&m, &doc.id, 1, Choix::Ignoree).unwrap();
        assert!(proposition(&m, &doc.id, 0).is_err());
        let a = m.charger().unwrap();
        assert_eq!(a.echeances_locales.len(), 1);
        assert_eq!(a.echeances_locales[0].id, "MAT-1910/examen-partiel-1");

        confirmer_chapitres(&m, &doc.id).unwrap();
        assert_eq!(
            m.charger().unwrap().chapitres["MAT-1910"][0].titre,
            "Intégrales doubles"
        );

        // Réanalyser l'erreur, puis retirer le document : sa copie part aussi.
        relancer(&m, &abime.id).unwrap();
        assert_eq!(
            m.charger()
                .unwrap()
                .documents
                .iter()
                .find(|d| d.id == abime.id)
                .unwrap()
                .etat,
            Etat::EnAttente
        );
        retirer(&m, &abime.id).unwrap();
        assert!(!m.dossier_du_document(&abime.id).exists());
        assert_eq!(m.charger().unwrap().documents.len(), 1);
        let _ = fs::remove_dir_all(&m.dossier);
    }

    #[test]
    fn documents_refuses() {
        let m = magasin("refus");
        assert!(ajouter_document(&m, "notes.docx", b"x", None, "2026-12-18").is_err());
        assert!(ajouter_document(&m, "vide.pdf", b"", None, "2026-12-18").is_err());
        assert_eq!(nom_propre("../../.bashrc"), "bashrc");
        assert_eq!(nom_propre("C:\\Users\\t\\plan?.pdf"), "plan_.pdf");
        let _ = fs::remove_dir_all(&m.dossier);
    }

    #[test]
    fn analyse_coupee_reprend() {
        let m = magasin("reprise");
        let doc = ajouter_document(&m, "plan.pdf", b"%PDF", None, "2026-12-18").unwrap();
        m.modifier(|a| {
            a.documents[0].etat = Etat::EnCours;
            Ok(())
        })
        .unwrap();
        assert!(reprendre(&m).unwrap());
        assert_eq!(m.charger().unwrap().documents[0].etat, Etat::EnAttente);
        retirer(&m, &doc.id).unwrap();
        assert!(!reprendre(&m).unwrap());
        let _ = fs::remove_dir_all(&m.dossier);
    }

    #[test]
    fn slugs() {
        assert_eq!(slug("Examen partiel 1 (écrit)"), "examen-partiel-1-ecrit");
        assert_eq!(slug("  TP 3 : filtres  "), "tp-3-filtres");
        assert_eq!(slug("!!!"), "echeance");
    }

    /// Contexte tiré des vraies données de test LearnHarness.
    #[test]
    fn contexte_depuis_learnharness() {
        use crate::today::tests::{lecture_reelle, SIGLES};
        let lecture = lecture_reelle(&SIGLES).unwrap();
        let c = contexte("2026-12-18", Some(lecture), Some("MAT-1910"));
        let mat = c.cours.iter().find(|k| k.sigle == "MAT-1910").unwrap();
        assert_eq!(mat.nom.as_deref(), Some("Math2"));
        assert!(mat.notions_vues.iter().any(|n| n == "Théorème de Fubini"));
        assert!(!mat.notions_pas_vues.is_empty());
        assert!(mat
            .notions_pas_vues
            .iter()
            .all(|n| !mat.notions_vues.contains(n)));
        assert_eq!(c.cours_choisi.as_deref(), Some("MAT-1910"));
    }

    /// Plan de cours d'une session finie : ses examens passés ne demandent
    /// rien ; une date à venir reste à confirmer.
    #[test]
    fn echeances_passees() {
        let r = claude::lire_resultat(include_str!(
            "../../tests/donnees-organiser/mat-1910-reponse.json"
        ))
        .unwrap();
        let p = propositions(&r, Some("MAT-1910"), "2026-11-20");
        let choix: Vec<(&str, Choix)> = p
            .iter()
            .map(|p| (p.echeance.id.as_str(), p.choix))
            .collect();
        assert_eq!(
            choix,
            [
                ("MAT-1910/examen-1", Choix::Passee),
                ("MAT-1910/examen-2", Choix::Passee),
                ("MAT-1910/examen-3", Choix::AConfirmer),
            ]
        );
        // Le jour même compte encore.
        let p = propositions(&r, Some("MAT-1910"), "2026-12-14");
        assert_eq!(p[2].choix, Choix::AConfirmer);
    }

    #[test]
    fn tout_confirmer_saute_le_reste() {
        let m = magasin("tout");
        let d = ajouter_document(&m, "plan.pdf", b"%PDF", None, "2026-11-20").unwrap();
        let r = claude::lire_resultat(include_str!(
            "../../tests/donnees-organiser/mat-1910-reponse.json"
        ))
        .unwrap();
        m.modifier(|a| {
            let doc = a.documents.iter_mut().find(|x| x.id == d.id).unwrap();
            doc.propositions = propositions(&r, Some("MAT-1910"), "2026-11-20");
            doc.resultat = Some(r);
            doc.etat = Etat::Fini;
            Ok(())
        })
        .unwrap();
        assert_eq!(a_confirmer(&m, &d.id).unwrap(), [2]);
        noter(&m, &d.id, 2, Choix::GardeeDansLApp).unwrap();
        assert!(a_confirmer(&m, &d.id).unwrap().is_empty());
        assert_eq!(m.charger().unwrap().echeances_locales.len(), 1);
        let _ = fs::remove_dir_all(&m.dossier);
    }

    fn deja(
        id: &str,
        evenement: &str,
        date: &str,
        heure: Option<&str>,
        poids: Option<f32>,
    ) -> Echeance {
        Echeance {
            id: id.into(),
            evenement: evenement.into(),
            genre: Genre::Examen,
            titre: "Examen".into(),
            cours: Some("MAT-1910".into()),
            date: date.into(),
            heure: heure.map(String::from),
            poids,
            effort: None,
            chapitres: Vec::new(),
            sorte: None,
        }
    }

    #[test]
    fn reanalyser_montre_ce_qui_a_change() {
        let r = claude::lire_resultat(include_str!(
            "../../tests/donnees-organiser/mat-1910-reponse.json"
        ))
        .unwrap();
        let mut p = propositions(&r, Some("MAT-1910"), "2026-09-01");
        let ids: Vec<String> = p.iter().map(|p| p.echeance.id.clone()).collect();
        let (e0, e1) = (p[0].echeance.clone(), p[1].echeance.clone());
        let existantes = vec![
            // Identique : déjà là.
            deja(&ids[0], "ev0", &e0.date, e0.heure.as_deref(), e0.poids),
            // Une semaine plus tôt dans l'agenda (et gardée aussi dans l'app).
            deja(&ids[1], "", "2026-11-06", e1.heure.as_deref(), e1.poids),
            deja(&ids[1], "ev1", "2026-11-06", e1.heure.as_deref(), e1.poids),
        ];
        comparer(&mut p, &existantes);
        assert_eq!(p[0].choix, Choix::DejaLa);
        assert_eq!(p[1].choix, Choix::Changee);
        let avant = p[1].avant.clone().unwrap();
        assert_eq!(
            (avant.evenement.as_str(), avant.date.as_str()),
            ("ev1", "2026-11-06")
        );
        assert_eq!(p[2].choix, Choix::AConfirmer);
        let c = changement_de(&p[1]).unwrap();
        assert_eq!(c.date, e1.date);
        assert_eq!(c.poids, e1.poids);

        // Un poids absent du document n'est pas un changement ; l'ancien reste.
        let mut q = propositions(&r, Some("MAT-1910"), "2026-09-01");
        q[0].echeance.poids = None;
        comparer(
            &mut q,
            &[deja(
                &ids[0],
                "ev0",
                &e0.date,
                e0.heure.as_deref(),
                Some(40.0),
            )],
        );
        assert_eq!(q[0].choix, Choix::DejaLa);
        let mut q = propositions(&r, Some("MAT-1910"), "2026-09-01");
        q[0].echeance.poids = None;
        comparer(
            &mut q,
            &[deja(
                &ids[0],
                "ev0",
                "2026-09-25",
                e0.heure.as_deref(),
                Some(40.0),
            )],
        );
        assert_eq!(changement_de(&q[0]).unwrap().poids, Some(40.0));
    }

    #[test]
    fn la_file_compare_aux_echeances_confirmees() {
        let m = magasin("comparer");
        let d = ajouter_document(&m, "plan.pdf", b"%PDF", None, "2026-11-20").unwrap();
        let faux = Faux(Mutex::new(Vec::new()));
        let existantes = || {
            vec![deja(
                "MAT-1910/examen-partiel-1",
                "ev1",
                "2027-02-19",
                Some("09:30"),
                Some(30.0),
            )]
        };
        traiter_file(&m, &faux, &|_| Contexte::default(), &existantes).unwrap();
        let a = m.charger().unwrap();
        let doc = a.documents.iter().find(|x| x.id == d.id).unwrap();
        assert_eq!(doc.propositions[0].choix, Choix::Changee);
        assert_eq!(
            doc.propositions[0].avant.as_ref().unwrap().date,
            "2027-02-19"
        );
        // Ignorer garde l'ancienne ; on ne peut plus la mettre à jour.
        noter(&m, &d.id, 0, Choix::Ignoree).unwrap();
        assert!(proposition_en(&m, &d.id, 0, &[Choix::Changee]).is_err());
        let _ = fs::remove_dir_all(&m.dossier);
    }

    #[test]
    fn modifier_et_supprimer_une_echeance_locale() {
        let m = magasin("locale");
        let d = ajouter_document(&m, "plan.pdf", b"%PDF", None, "2026-11-20").unwrap();
        let faux = Faux(Mutex::new(Vec::new()));
        traiter_file(&m, &faux, &|_| Contexte::default(), &Vec::new).unwrap();
        noter(&m, &d.id, 0, Choix::GardeeDansLApp).unwrap();
        let id = m.charger().unwrap().echeances_locales[0].id.clone();
        let c = Changement {
            date: "2027-03-05".into(),
            heure: None,
            poids: Some(35.0),
            effort: None,
            ..Changement::default()
        };
        modifier_locale(&m, &id, &c).unwrap();
        let e = m.charger().unwrap().echeances_locales[0].clone();
        assert_eq!(
            (e.date.as_str(), e.heure, e.poids),
            ("2027-03-05", None, Some(35.0))
        );
        // Depuis la page Session : le nom, le cours et la sorte aussi.
        let tout = Changement {
            titre: Some("Quiz surprise".into()),
            cours: Some(String::new()),
            sorte: Some(crate::calendar::Sorte::Quiz),
            ..c.clone()
        };
        modifier_locale(&m, &id, &tout).unwrap();
        let e = m.charger().unwrap().echeances_locales[0].clone();
        assert_eq!((e.titre.as_str(), e.cours), ("Quiz surprise", None));
        assert_eq!(
            (e.sorte, e.genre),
            (Some(crate::calendar::Sorte::Quiz), Genre::Examen)
        );
        assert!(modifier_locale(&m, "autre", &c).is_err());
        let mauvais = Changement {
            date: "mars".into(),
            ..c
        };
        assert!(modifier_locale(&m, &id, &mauvais).is_err());
        supprimer_locale(&m, &id).unwrap();
        assert!(m.charger().unwrap().echeances_locales.is_empty());
        let _ = fs::remove_dir_all(&m.dossier);
    }

    /// Un fichier d'avant la page Session se lit tel quel, et ses chapitres
    /// servent même quand ils n'ont pas été confirmés.
    #[test]
    fn chapitres_d_un_ancien_fichier() {
        let a: Atelier = serde_json::from_value(serde_json::json!({
            "documents": [],
            "echeances_locales": [{
                "id": "GEL-9999/quiz-1", "genre": "examen", "titre": "Quiz 1",
                "cours": "GEL-9999", "date": "2027-01-29", "heure": null,
                "poids": 5.0, "chapitres": ["c1"]
            }],
            "chapitres": { "GEL-9999": [{ "id": "c1", "titre": "Confirmé" }] }
        }))
        .unwrap();
        assert_eq!(a.echeances_locales[0].titre, "Quiz 1");
        assert_eq!(a.chapitres_connus()["GEL-9999"][0].titre, "Confirmé");

        let m = magasin("chapitres-connus");
        ajouter_document(&m, "plan.pdf", b"%PDF", None, "2026-11-20").unwrap();
        let faux = Faux(Mutex::new(Vec::new()));
        traiter_file(&m, &faux, &|_| Contexte::default(), &Vec::new).unwrap();
        let mut a = m.charger().unwrap();
        assert!(a.chapitres.is_empty());
        let cours = a.documents[0].cours().unwrap();
        let trouves = a.documents[0].resultat.clone().unwrap().chapitres;
        assert_eq!(
            a.chapitres_connus()
                .get(&cours)
                .cloned()
                .unwrap_or_default(),
            trouves
        );
        // Ceux qu'il a confirmés passent avant.
        let siens = vec![Chapitre {
            id: "c1".into(),
            titre: "Le mien".into(),
        }];
        a.chapitres.insert(cours.clone(), siens.clone());
        assert_eq!(a.chapitres_connus()[&cours], siens);
        let _ = fs::remove_dir_all(&m.dossier);
    }

    #[test]
    fn reanalyser_ne_defait_pas_une_modif_a_la_main() {
        let r = claude::lire_resultat(include_str!(
            "../../tests/donnees-organiser/mat-1910-reponse.json"
        ))
        .unwrap();
        let mut anciennes = propositions(&r, Some("MAT-1910"), "2026-09-01");
        for a in &mut anciennes {
            a.choix = Choix::GardeeDansLApp;
        }
        let (e0, e1) = (anciennes[0].echeance.clone(), anciennes[1].echeance.clone());
        // L'examen 1 a été mis à 40 % à la main ; l'examen 2 a été supprimé.
        let existantes = vec![
            deja(&e0.id, "", &e0.date, e0.heure.as_deref(), Some(40.0)),
            deja(
                &anciennes[2].echeance.id,
                "",
                &anciennes[2].echeance.date,
                None,
                None,
            ),
        ];
        let mut p = propositions(&r, Some("MAT-1910"), "2026-09-01");
        // Le document a changé la date de l'examen 3 seulement.
        p[2].echeance.date = "2026-12-21".into();
        suivre_l_analyse_precedente(&mut p, &anciennes, &existantes);
        comparer(&mut p, &existantes);
        assert_eq!(p[0].choix, Choix::DejaLa, "la modif à la main reste");
        assert_eq!(p[1].choix, Choix::Ignoree, "supprimée, elle ne revient pas");
        assert_eq!(p[2].choix, Choix::Changee, "le document a changé");
        assert_eq!(e1.id, p[1].echeance.id);
    }
}
