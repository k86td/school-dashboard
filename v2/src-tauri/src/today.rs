//! L'écran « Aujourd'hui » : les blocs que la page « Session » donne à cette
//! journée, le plus urgent d'abord.
//!
//! [`assembler`] fait tout le travail sans rien lire, pour se tester à la
//! main : il reçoit ce qui a été lu ([`Sources`]) et le plan, met le plan à
//! jour, puis rend la liste et, au besoin, un avis simple par source qui
//! manque. La commande [`today`] lit les sources et appelle [`assembler`].

use std::collections::{BTreeMap, HashMap};

use serde::Serialize;

use crate::calendar::{Echeance, Genre, Sorte};
use crate::learnharness::{par_cours, Cours, DossierANommer, Lecture, Progression};
use crate::organiser::claude::Chapitre;
use crate::priorities;
use crate::settings::Reglages;
use crate::vagues::actions::Etat;
use crate::vagues::suivi::{synchroniser, Lectures};
use crate::vagues::vue::{self, Vue, VueTravail};

/// Une ligne de la liste (cours · échéance · quoi faire, temps estimé…).
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Ligne {
    /// Id de l'échéance, pour l'ouvrir dans « Modifier ».
    pub id: String,
    pub cours: String,
    pub echeance: String,
    pub genre: Genre,
    pub sorte: Option<Sorte>,
    pub quoi: String,
    pub minutes: u32,
    /// Jours d'ici l'échéance.
    pub jours_restants: u32,
    /// « 7/12 vus », pour un examen.
    pub progression: Option<Progression>,
    /// % du travail déjà fait.
    pub fait: u32,
    /// Le jour et la clé du bloc dans le plan, pour « C'est fait ».
    pub jour: i64,
    pub bloc: String,
    /// Une révision courte, pas un bloc de travail.
    pub rappel: bool,
}

/// Ce que l'écran peut proposer de faire à côté d'un avis.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Action {
    OuvrirReglages,
    ConnecterGoogle,
}

/// Un message simple quand une source manque (Google, LearnHarness).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Avis {
    pub texte: String,
    pub action: Option<Action>,
}

/// Ce que l'écran « Aujourd'hui » affiche.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Aujourdhui {
    /// Temps prévu qui reste aujourd'hui, et temps déjà noté.
    pub minutes_prevues: u32,
    pub minutes_faites: u32,
    pub lignes: Vec<Ligne>,
    pub si_jai_le_temps: Vec<Ligne>,
    /// Une source qui manque, la plus bloquante d'abord.
    pub avis: Vec<Avis>,
    /// Texte à montrer quand la liste est vide et qu'aucun avis ne
    /// l'explique déjà.
    pub vide: Option<String>,
    /// Cours qui ont des échéances mais aucun dossier LearnHarness connu :
    /// l'écran demande dans quel dossier ils s'étudient.
    pub a_relier: Vec<CoursARelier>,
    /// La progression de chaque cours lue dans LearnHarness, montrée quand la
    /// liste est vide (pas encore d'échéances) : on voit que la lecture marche.
    pub cours: Vec<ApercuCours>,
    /// La bande « À venir » : les prochaines remises et les examens.
    pub a_venir: Vec<AVenir>,
    /// Toutes les échéances à venir, telles quelles : « Modifier » s'ouvre
    /// avec leur jour, leur heure et leur poids.
    pub echeances: Vec<Echeance>,
}

/// Un cours qui a des échéances (ex. GEL-9999) sans dossier LearnHarness
/// connu : « Dans quel dossier LearnHarness étudies-tu GEL-9999 ? ». Les
/// dossiers proposés sont ceux qui n'ont pas encore de sigle, le plus
/// récemment utilisé d'abord.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct CoursARelier {
    pub sigle: String,
    pub dossiers: Vec<DossierANommer>,
}

/// Les cours à relier : ceux des échéances à venir qui n'ont ni dossier
/// LearnHarness, ni la mention « pas dans LearnHarness ». Rien à demander
/// s'il n'y a aucun dossier sans sigle à proposer. Un dossier d'une session
/// finie n'est donc jamais demandé pour lui-même.
pub fn cours_a_relier(
    aujourdhui: &str,
    echeances: &[Echeance],
    connus: &[String],
    hors_learnharness: &[String],
    dossiers: &[DossierANommer],
) -> Vec<CoursARelier> {
    if dossiers.is_empty() {
        return Vec::new();
    }
    let mut sigles: Vec<String> = Vec::new();
    for e in echeances.iter().filter(|e| e.date.as_str() >= aujourdhui) {
        let Some(c) = &e.cours else { continue };
        if !connus.contains(c) && !hors_learnharness.contains(c) && !sigles.contains(c) {
            sigles.push(c.clone());
        }
    }
    sigles
        .into_iter()
        .map(|sigle| CoursARelier {
            sigle,
            dossiers: dossiers.to_vec(),
        })
        .collect()
}

/// Nombre d'échéances montrées dans « À venir ».
const A_VENIR_MAX: usize = 8;

/// Une échéance de la bande « À venir » : « MAT-1910 · Partiel 1 · 26 févr. · dans 70 jours ».
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct AVenir {
    /// Id de l'échéance, pour l'ouvrir dans « Modifier ».
    pub id: String,
    pub cours: Option<String>,
    pub titre: String,
    pub genre: Genre,
    pub sorte: Option<Sorte>,
    pub date: String,
    pub heure: Option<String>,
    pub jours_restants: u32,
    pub poids: Option<f32>,
    /// Vrai si elle est gardée dans l'app, pas encore dans SchoolDashboard.
    pub dans_l_app: bool,
}

/// Les prochaines échéances, à partir d'aujourd'hui.
pub fn a_venir(aujourdhui: &str, echeances: &[Echeance]) -> Vec<AVenir> {
    let Some(jour) = priorities::jour(aujourdhui) else {
        return Vec::new();
    };
    echeances
        .iter()
        .filter_map(|e| {
            let n = priorities::jour(&e.date)? - jour;
            (n >= 0).then(|| AVenir {
                id: e.id.clone(),
                cours: e.cours.clone(),
                titre: e.titre.clone(),
                genre: e.genre,
                sorte: e.sorte,
                date: e.date.clone(),
                heure: e.heure.clone(),
                jours_restants: n as u32,
                poids: e.poids,
                dans_l_app: e.evenement.is_empty(),
            })
        })
        .take(A_VENIR_MAX)
        .collect()
}

/// Un cours lu dans LearnHarness : « GEL-1001 · Circuits · 7/11 vus · 3 sessions ».
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct ApercuCours {
    pub sigle: String,
    /// Nom du dossier du cours dans LearnHarness, ex. « Circuits ».
    pub nom: Option<String>,
    pub progression: Option<Progression>,
    pub sessions: usize,
}

/// Les échéances de SchoolDashboard, ou pourquoi elles manquent.
#[derive(Debug, Clone, PartialEq)]
pub enum Echeances {
    /// Pas d'ID client Google dans les réglages.
    PasConfigure,
    /// ID client présent, mais pas de jeton dans le trousseau.
    PasConnecte,
    /// La lecture a échoué (réseau, agenda introuvable…).
    Erreur(String),
    Lues(Vec<Echeance>),
}

/// Ce qui a été lu, ou pourquoi ça manque.
pub struct Sources {
    pub reglages: Reglages,
    pub echeances: Echeances,
    pub learnharness: Result<Lecture, String>,
    /// Échéances gardées dans l'app (Google pas connecté).
    pub locales: Vec<Echeance>,
    /// Chapitres de chaque cours (page « Organiser »).
    pub chapitres: BTreeMap<String, Vec<Chapitre>>,
}

/// Met le plan à jour avec ce qui a été lu et construit l'écran.
pub fn assembler(aujourdhui: &str, sources: Sources, etat: &mut Etat) -> Aujourdhui {
    let Sources {
        reglages,
        echeances,
        learnharness,
        locales,
        chapitres,
    } = sources;
    let agenda_lu = matches!(echeances, Echeances::Lues(_));
    let mut avis = Vec::new();
    let liste = match echeances {
        Echeances::PasConfigure => {
            avis.push(Avis {
                texte: "Connecte Google pour lire tes échéances dans SchoolDashboard.".into(),
                action: Some(Action::OuvrirReglages),
            });
            None
        }
        Echeances::PasConnecte => {
            avis.push(Avis {
                texte: "Google n'est pas connecté : tes échéances ne sont pas lues.".into(),
                action: Some(Action::ConnecterGoogle),
            });
            None
        }
        Echeances::Erreur(e) => {
            avis.push(Avis {
                texte: format!("Échéances non lues : {e}"),
                action: None,
            });
            None
        }
        Echeances::Lues(liste) => Some(liste),
    };
    let avait_une_liste = liste.is_some() || !locales.is_empty();
    let mut liste = liste.unwrap_or_default();
    for e in locales {
        if !liste.iter().any(|x| x.id == e.id) {
            liste.push(e);
        }
    }
    let mut a_nommer = Vec::new();
    let mut noms_cours = HashMap::new();
    let learnharness_lu = learnharness.is_ok();
    let cours = match learnharness {
        Ok(l) if l.sessions.is_empty() => {
            avis.push(Avis {
                texte: "Aucune session LearnHarness dans ce dossier : vérifie-le dans les \
                        réglages. En attendant, les examens comptent comme rien vu."
                    .into(),
                action: Some(Action::OuvrirReglages),
            });
            Vec::new()
        }
        Ok(l) => {
            a_nommer = l.a_nommer;
            noms_cours = l.noms_cours;
            let nb_sessions = l.sessions.len();
            let c = par_cours(l.sessions);
            // Des dossiers sans sigle : l'écran les proposera pour les cours
            // des échéances, pas d'avis ici.
            if c.is_empty() && a_nommer.is_empty() {
                avis.push(if l.nb_dossiers == 0 {
                    Avis {
                        texte: format!(
                            "Aucun dossier de la barre latérale dans {} ({nb_sessions} \
                             session(s) lue(s)). Si tes dossiers de cours n'y sont pas, \
                             ce n'est pas le dossier de données de ton LearnHarness : \
                             corrige-le dans les réglages.",
                            l.dossier.display()
                        ),
                        action: Some(Action::OuvrirReglages),
                    }
                } else {
                    Avis {
                        texte: "Tes sessions LearnHarness ne sont dans aucun dossier de cours. \
                                Dans la barre latérale de LearnHarness, range-les dans un \
                                dossier dont le nom contient le sigle (ex. MAT-1900)."
                            .into(),
                        action: None,
                    }
                });
            }
            c
        }
        Err(e) => {
            avis.push(Avis {
                texte: format!("{e}. Les examens comptent comme rien vu."),
                action: Some(Action::OuvrirReglages),
            });
            Vec::new()
        }
    };

    let apercu: Vec<ApercuCours> = cours
        .iter()
        .map(|c| ApercuCours {
            sigle: c.sigle.clone(),
            nom: noms_cours.get(&c.sigle).filter(|n| **n != c.sigle).cloned(),
            progression: c.progression,
            sessions: c.sessions.len(),
        })
        .collect();
    let t = priorities::jour(aujourdhui).unwrap_or_default();
    synchroniser(
        &mut etat.plan,
        &Lectures {
            echeances: &liste,
            agenda_lu,
            cours: learnharness_lu.then_some(&cours),
            chapitres: &chapitres,
        },
        t,
    );
    // Hors ligne : les échéances de SchoolDashboard gardées dans le plan.
    if !agenda_lu {
        liste.extend(
            etat.plan
                .travaux
                .iter()
                .filter(|i| i.actif_ou_retire(t) && !i.evenement.is_empty())
                .map(|i| i.en_echeance()),
        );
    }
    crate::calendar::trier(&mut liste);

    let mut ecran = du_jour(&vue::vue(etat, t), &cours);
    ecran.a_venir = a_venir(aujourdhui, &liste);
    ecran.echeances = liste
        .iter()
        .filter(|e| e.date.as_str() >= aujourdhui)
        .cloned()
        .collect();
    ecran.avis = avis;
    let connus: Vec<String> = cours.iter().map(|c| c.sigle.clone()).collect();
    ecran.a_relier = cours_a_relier(
        aujourdhui,
        &liste,
        &connus,
        &reglages.cours_hors_learnharness,
        &a_nommer,
    );
    if ecran.lignes.is_empty() {
        ecran.vide = Some(
            if ecran.a_venir.is_empty() {
                if avait_une_liste {
                    "Aucune échéance à venir. Dépose un plan de cours dans Organiser."
                } else {
                    "Pour commencer, dépose un plan de cours dans Organiser."
                }
            } else if ecran.minutes_faites > 0 {
                "C'est tout pour aujourd'hui."
            } else {
                "Rien de prévu aujourd'hui."
            }
            .into(),
        );
        if ecran.a_venir.is_empty() {
            ecran.cours = apercu;
        }
    }
    ecran
}

/// Travaux montrés dans « Si j'ai le temps ».
const AVANCE_MAX: usize = 3;

fn minutes(h: f64) -> u32 {
    (h * 60.0).round().max(0.0) as u32
}

/// La liste du jour : les blocs d'aujourd'hui dans le plan, du plus urgent
/// au moins urgent, puis les révisions courtes. « Si j'ai le temps » : les
/// prochains travaux des jours suivants.
pub fn du_jour(v: &Vue, cours: &[Cours]) -> Aujourdhui {
    let t = v.aujourdhui;
    let travail = |id: &str| v.travaux.iter().find(|i| i.id == id);
    let ligne = |i: &VueTravail, d: i64, k: &str, quoi: String, h: f64, rappel: bool| Ligne {
        id: i.id.clone(),
        cours: i.cours.clone().unwrap_or_else(|| "—".into()),
        echeance: i.titre.clone(),
        genre: i.sorte.genre(),
        sorte: Some(i.sorte),
        quoi,
        minutes: minutes(h),
        jours_restants: (i.d - t).max(0) as u32,
        progression: cours
            .iter()
            .find(|c| i.examen && Some(&c.sigle) == i.cours.as_ref())
            .and_then(|c| c.progression),
        fait: i.fait as u32,
        jour: d,
        bloc: k.to_string(),
        rappel,
    };
    let mut lignes: Vec<(f64, Ligne)> = Vec::new();
    let mut rappels: Vec<Ligne> = Vec::new();
    let mut faites = 0.0;
    let mut plus_tard: Vec<Ligne> = Vec::new();
    for j in v.journees.iter().filter(|j| j.d >= t) {
        for b in &j.blocs {
            let Some(i) = travail(&b.id) else { continue };
            let l = ligne(i, j.d, &b.k, b.quoi.join(", puis "), b.h, false);
            if j.d == t {
                let u = priorities::urgence(i.poids, i.sorte, i.reste, i.d - t);
                lignes.push((u, l));
            } else if plus_tard.len() < AVANCE_MAX
                && !lignes.iter().any(|(_, x)| x.id == l.id)
                && !plus_tard.iter().any(|x| x.id == l.id)
            {
                plus_tard.push(l);
            }
        }
        if j.d == t {
            faites = j.faits.iter().map(|f| f.h).sum();
            for r in &j.rappels {
                let Some(i) = travail(&r.id) else { continue };
                let quoi = r.partie.get(5..).unwrap_or(&r.partie);
                rappels.push(ligne(i, t, &r.k, format!("Réviser {quoi}"), r.h, true));
            }
        }
    }
    lignes.sort_by(|a, b| b.0.total_cmp(&a.0));
    let mut lignes: Vec<Ligne> = lignes.into_iter().map(|l| l.1).collect();
    lignes.extend(rappels);
    Aujourdhui {
        minutes_prevues: lignes.iter().map(|l| l.minutes).sum(),
        minutes_faites: minutes(faites),
        lignes,
        si_jai_le_temps: plus_tard,
        avis: Vec::new(),
        vide: None,
        a_relier: Vec::new(),
        cours: Vec::new(),
        a_venir: Vec::new(),
        echeances: Vec::new(),
    }
}

/// Lit les échéances en disant pourquoi elles manquent, s'il y a lieu.
async fn lire_echeances(app: &tauri::AppHandle, reglages: &Reglages) -> Echeances {
    // Sans client Google, inutile d'ouvrir le trousseau (il peut manquer).
    if reglages.google_client_id.is_none() {
        return Echeances::PasConfigure;
    }
    let etat = match crate::google::etat_google(app.clone()) {
        Ok(etat) => etat,
        Err(e) => return Echeances::Erreur(e),
    };
    if !etat.configure {
        return Echeances::PasConfigure;
    }
    if !etat.connecte {
        return Echeances::PasConnecte;
    }
    match crate::calendar::echeances_schooldashboard(app.clone()).await {
        Ok(liste) => Echeances::Lues(liste),
        // Google a pu refuser le jeton (il est alors effacé) : proposer de se
        // reconnecter plutôt que de montrer l'erreur brute.
        Err(e) => match crate::google::etat_google(app.clone()) {
            Ok(etat) if !etat.connecte => Echeances::PasConnecte,
            _ => Echeances::Erreur(e),
        },
    }
}

/// Lit tout, met le plan à jour et le garde. Sert à « Aujourd'hui » comme à
/// la page « Session » : les deux montrent le même plan.
pub(crate) async fn preparer(
    app: &tauri::AppHandle,
    aujourdhui: &str,
) -> Result<(Aujourdhui, Etat), String> {
    if priorities::jour(aujourdhui).is_none() {
        return Err(format!("Date invalide : « {aujourdhui} »."));
    }
    let reglages = crate::settings::de_l_app(app)?;
    let echeances = lire_echeances(app, &reglages).await;
    let atelier = crate::organiser::magasin_de_l_app(app)?
        .charger()
        .unwrap_or_default();
    let sources = Sources {
        learnharness: crate::learnharness::lire_learnharness(app),
        echeances,
        locales: atelier
            .echeances_locales
            .iter()
            .map(crate::calendar::NouvelleEcheance::en_echeance)
            .collect(),
        chapitres: atelier.chapitres_connus(),
        reglages,
    };
    crate::vagues::mettre_a_jour(app, |etat| assembler(aujourdhui, sources, etat))
}

/// Commande appelée par l'écran. L'écran donne la date du jour
/// (AAAA-MM-JJ) à son heure locale.
#[tauri::command]
pub async fn today(app: tauri::AppHandle, aujourdhui: String) -> Result<Aujourdhui, String> {
    Ok(preparer(&app, &aujourdhui).await?.0)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::learnharness::Session;

    fn assembler(
        aujourdhui: &str,
        reglages: &Reglages,
        echeances: Echeances,
        learnharness: Result<Lecture, String>,
    ) -> Aujourdhui {
        assembler_avec(aujourdhui, reglages, echeances, learnharness, Vec::new())
    }

    /// L'écran d'un plan tout neuf, avec des échéances gardées dans l'app.
    fn assembler_avec(
        aujourdhui: &str,
        reglages: &Reglages,
        echeances: Echeances,
        learnharness: Result<Lecture, String>,
        locales: Vec<Echeance>,
    ) -> Aujourdhui {
        let mut etat = Etat {
            plan: Default::default(),
            max: priorities::heures_par_semaine(reglages),
        };
        let sources = Sources {
            reglages: reglages.clone(),
            echeances,
            learnharness,
            locales,
            chapitres: BTreeMap::new(),
        };
        super::assembler(aujourdhui, sources, &mut etat)
    }

    fn echeance(id: &str, genre: Genre, cours: &str, date: &str) -> Echeance {
        Echeance {
            id: id.into(),
            evenement: id.into(),
            genre,
            titre: id.into(),
            cours: Some(cours.into()),
            date: date.into(),
            heure: None,
            poids: Some(25.0),
            effort: Some(10.0),
            chapitres: Vec::new(),
            sorte: None,
        }
    }

    fn partiel() -> Echeance {
        echeance("MAT-1900/partiel2", Genre::Examen, "MAT-1900", "2027-02-12")
    }

    fn session(cours: Option<&str>, p: Option<Progression>) -> Session {
        Session {
            id: "s1".into(),
            titre: "Séance".into(),
            genre: crate::learnharness::Genre::Theorie,
            cours: cours.map(Into::into),
            modifiee: "2027-02-01T10:00:00Z".into(),
            progression: p,
            notions: Vec::new(),
        }
    }

    fn mat(vus: u32, total: u32) -> Vec<Session> {
        vec![session(Some("MAT-1900"), Some(Progression { vus, total }))]
    }

    /// 14 h par semaine : 2 h par jour.
    fn reglages() -> Reglages {
        Reglages {
            heures_par_semaine: Some(14.0),
            ..Reglages::default()
        }
    }

    fn ecran(echeances: Echeances, sessions: Result<Vec<Session>, String>) -> Aujourdhui {
        let lecture = sessions.map(|sessions| Lecture {
            sessions,
            nb_dossiers: 1,
            ..Lecture::default()
        });
        assembler("2027-02-06", &reglages(), echeances, lecture)
    }

    #[test]
    fn la_liste_suit_le_plan_du_jour() {
        let a = ecran(
            Echeances::Lues(vec![
                partiel(),
                // 10 h pour lundi : bien plus pressé que le partiel.
                echeance("GEL-1001/tp3", Genre::Remise, "GEL-1001", "2027-02-08"),
                // Un rapport dans 69 jours ne se mêle pas de la journée.
                echeance("GEL-1001/final", Genre::Remise, "GEL-1001", "2027-04-16"),
            ]),
            Ok(mat(4, 10)),
        );
        assert!(a.avis.is_empty());
        assert_eq!(a.vide, None);
        assert_eq!(a.lignes[0].echeance, "GEL-1001/tp3");
        assert!(a.lignes.iter().all(|l| l.echeance != "GEL-1001/final"));
        let somme: u32 = a.lignes.iter().map(|l| l.minutes).sum();
        assert_eq!(a.minutes_prevues, somme);
        assert!(a.lignes.iter().all(|l| l.minutes >= 30));
        // La progression d'un examen vient de LearnHarness.
        let toutes: Vec<&Ligne> = a.lignes.iter().chain(&a.si_jai_le_temps).collect();
        let partiel = toutes
            .iter()
            .find(|l| l.echeance == "MAT-1900/partiel2")
            .unwrap();
        assert_eq!(partiel.progression, Some(Progression { vus: 4, total: 10 }));
        assert_eq!(partiel.quoi, "Voir la matière");
    }

    #[test]
    fn hors_ligne_les_echeances_de_l_agenda_restent() {
        let mut etat = Etat {
            plan: Default::default(),
            max: 14.0,
        };
        let sources = |echeances| Sources {
            reglages: reglages(),
            echeances,
            learnharness: Ok(Lecture::default()),
            locales: Vec::new(),
            chapitres: BTreeMap::new(),
        };
        let lues = sources(Echeances::Lues(vec![partiel()]));
        super::assembler("2027-02-06", lues, &mut etat);
        let coupe = sources(Echeances::Erreur("réseau coupé".into()));
        let a = super::assembler("2027-02-06", coupe, &mut etat);
        assert_eq!(a.a_venir.len(), 1);
        assert_eq!(a.lignes.len(), 1);
        // L'agenda répond et ne l'a plus : elle a été supprimée.
        let vide = sources(Echeances::Lues(Vec::new()));
        let a = super::assembler("2027-02-06", vide, &mut etat);
        assert!(a.a_venir.is_empty() && a.lignes.is_empty());
    }

    #[test]
    fn google_pas_configure() {
        let a = ecran(Echeances::PasConfigure, Ok(mat(4, 10)));
        assert!(a.lignes.is_empty());
        assert_eq!(
            a.vide.as_deref(),
            Some("Pour commencer, dépose un plan de cours dans Organiser.")
        );
        assert_eq!(a.avis.len(), 1);
        assert_eq!(a.avis[0].action, Some(Action::OuvrirReglages));
    }

    #[test]
    fn google_pas_connecte() {
        let a = ecran(Echeances::PasConnecte, Ok(mat(4, 10)));
        assert_eq!(a.avis.len(), 1);
        assert_eq!(a.avis[0].action, Some(Action::ConnecterGoogle));
    }

    #[test]
    fn erreur_google_montree_telle_quelle() {
        let a = ecran(Echeances::Erreur("réseau coupé".into()), Ok(mat(4, 10)));
        assert_eq!(a.avis[0].texte, "Échéances non lues : réseau coupé");
        assert_eq!(a.avis[0].action, None);
    }

    #[test]
    fn learnharness_vide_n_empeche_pas_la_liste() {
        let a = ecran(Echeances::Lues(vec![partiel()]), Ok(Vec::new()));
        assert_eq!(a.avis.len(), 1);
        assert_eq!(a.avis[0].action, Some(Action::OuvrirReglages));
        assert_eq!(a.lignes.len(), 1);
        assert_eq!(a.lignes[0].fait, 0);
        assert_eq!(a.lignes[0].progression, None);
    }

    #[test]
    fn sessions_hors_dossier_de_cours() {
        let a = ecran(
            Echeances::Lues(vec![partiel()]),
            Ok(vec![session(None, Some(Progression { vus: 3, total: 5 }))]),
        );
        assert_eq!(a.avis.len(), 1);
        assert!(a.avis[0].texte.contains("aucun dossier de cours"));
        assert_eq!(a.avis[0].action, None);
        assert_eq!(a.lignes[0].progression, None);
    }

    #[test]
    fn aucun_dossier_dans_les_donnees() {
        let lecture = Lecture {
            sessions: vec![session(None, None)],
            dossier: "/home/t/lh/data".into(),
            ..Lecture::default()
        };
        let a = assembler(
            "2027-02-06",
            &reglages(),
            Echeances::Lues(Vec::new()),
            Ok(lecture),
        );
        assert!(a.avis[0].texte.starts_with(
            "Aucun dossier de la barre latérale dans /home/t/lh/data (1 session(s) lue(s))"
        ));
        assert_eq!(a.avis[0].action, Some(Action::OuvrirReglages));
    }

    #[test]
    fn dossiers_a_nommer_remplacent_l_avis() {
        let lecture = Lecture {
            sessions: vec![session(None, None)],
            a_nommer: vec![DossierANommer {
                id: "f_math".into(),
                nom: "Math2".into(),
                chemin: "Automne 2026 / Math2".into(),
            }],
            ..Lecture::default()
        };
        let a = assembler(
            "2027-02-06",
            &reglages(),
            Echeances::Lues(vec![partiel()]),
            Ok(lecture),
        );
        assert!(a.avis.is_empty());
        // MAT-1900 a une échéance mais pas de dossier : on propose Math2.
        assert_eq!(a.a_relier.len(), 1);
        assert_eq!(a.a_relier[0].sigle, "MAT-1900");
        assert_eq!(a.a_relier[0].dossiers[0].nom, "Math2");
        assert_eq!(a.lignes.len(), 1);
        // « Pas dans LearnHarness » : on ne le demande plus.
        let mut r = reglages();
        r.cours_hors_learnharness = vec!["MAT-1900".into()];
        let lecture = Lecture {
            sessions: vec![session(None, None)],
            a_nommer: vec![DossierANommer {
                id: "f_math".into(),
                nom: "Math2".into(),
                chemin: "Automne 2026 / Math2".into(),
            }],
            ..Lecture::default()
        };
        let a = assembler(
            "2027-02-06",
            &r,
            Echeances::Lues(vec![partiel()]),
            Ok(lecture),
        );
        assert!(a.a_relier.is_empty());
    }

    #[test]
    fn dossier_learnharness_introuvable() {
        let a = ecran(
            Echeances::Lues(Vec::new()),
            Err("Dossier LearnHarness introuvable : /nulle/part".into()),
        );
        assert_eq!(
            a.avis[0].texte,
            "Dossier LearnHarness introuvable : /nulle/part. Les examens comptent comme rien vu."
        );
    }

    #[test]
    fn messages_quand_la_liste_est_vide() {
        let sans = ecran(Echeances::Lues(Vec::new()), Ok(mat(0, 1)));
        assert_eq!(
            sans.vide.as_deref(),
            Some("Aucune échéance à venir. Dépose un plan de cours dans Organiser.")
        );
        // Toute la matière est vue : il reste les exercices et la révision.
        let vue = ecran(Echeances::Lues(vec![partiel()]), Ok(mat(10, 10)));
        assert_eq!(vue.lignes[0].fait, 40);
        assert!(vue.lignes[0].quoi.starts_with("Exercices"));
        // Un travail loin d'ici : rien de prévu aujourd'hui.
        let tp = echeance("GEL-1001/tp3", Genre::Remise, "GEL-1001", "2027-05-08");
        let loin = ecran(Echeances::Lues(vec![tp]), Ok(mat(0, 1)));
        assert_eq!(loin.vide.as_deref(), Some("Rien de prévu aujourd'hui."));
    }

    /// Données faites avec le code de LearnHarness, rangées comme chez Tristan :
    /// « Automne 2026 » > Math2, Circuits, Mesures, OSA, Logique, un dossier
    /// « Hiver 2027 » vide et une session hors dossier
    /// (`tests/donnees-learnharness-reelles/README.md`).
    fn reelles() -> std::path::PathBuf {
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/donnees-learnharness-reelles")
    }

    /// Id du dossier LearnHarness qui porte ce nom.
    fn id_du_dossier(nom: &str) -> String {
        let texte =
            std::fs::read_to_string(reelles().join("graph/source-organization.json")).unwrap();
        let org: serde_json::Value = serde_json::from_str(&texte).unwrap();
        org["folders"]
            .as_array()
            .unwrap()
            .iter()
            .find(|d| d["name"] == nom)
            .map(|d| d["id"].as_str().unwrap().to_string())
            .expect(nom)
    }

    pub(crate) fn lecture_reelle(sigles: &[(&str, &str)]) -> Result<Lecture, String> {
        let sigles = sigles
            .iter()
            .map(|(nom, sigle)| (id_du_dossier(nom), sigle.to_string()))
            .collect();
        crate::learnharness::fichiers::FichiersLocaux::new(reelles())
            .avec_sigles(sigles)
            .lire()
    }

    pub(crate) const SIGLES: [(&str, &str); 5] = [
        ("Math2", "MAT-1910"),
        ("Circuits", "GEL-1001"),
        ("Mesures", "GEL-1004"),
        ("OSA", "GEL-1005"),
        ("Logique", "GIF-1002"),
    ];

    #[test]
    fn premier_lancement_sur_une_vraie_structure() {
        let l = lecture_reelle(&[]).unwrap();
        assert_eq!(l.sessions.len(), 11);
        // Sans échéance, rien n'est demandé : pas de sigle pour la session
        // d'automne finie.
        let e = assembler(
            "2026-12-18",
            &reglages(),
            Echeances::PasConfigure,
            Ok(l.clone()),
        );
        assert!(e.a_relier.is_empty());
        assert!(e.cours.is_empty());
        // Une échéance de GEL-9999 : une seule question, avec les dossiers
        // sans sigle (ni le semestre, ni « Hiver 2027 » vide, ni la session
        // hors dossier), le plus récent d'abord.
        let e = assembler_avec(
            "2026-12-18",
            &reglages(),
            Echeances::PasConfigure,
            Ok(l),
            vec![echeance(
                "GEL-9999/intra",
                Genre::Examen,
                "GEL-9999",
                "2027-03-05",
            )],
        );
        assert_eq!(e.a_relier.len(), 1);
        assert_eq!(e.a_relier[0].sigle, "GEL-9999");
        let mut chemins: Vec<&str> = e.a_relier[0]
            .dossiers
            .iter()
            .map(|d| d.chemin.as_str())
            .collect();
        chemins.sort();
        assert_eq!(
            chemins,
            [
                "Automne 2026 / Circuits",
                "Automne 2026 / Logique",
                "Automne 2026 / Math2",
                "Automne 2026 / Mesures",
                "Automne 2026 / OSA",
            ]
        );
    }

    #[test]
    fn progression_par_cours_sans_google() {
        let e = assembler(
            "2026-12-18",
            &reglages(),
            Echeances::PasConfigure,
            lecture_reelle(&SIGLES),
        );
        assert!(e.a_relier.is_empty());
        let p = |vus, total| Some(Progression { vus, total });
        let vu: Vec<(&str, Option<&str>, Option<Progression>, usize)> = e
            .cours
            .iter()
            .map(|c| {
                (
                    c.sigle.as_str(),
                    c.nom.as_deref(),
                    c.progression,
                    c.sessions,
                )
            })
            .collect();
        // Notions vues selon les appels quiz/explain, plan réécrit compris
        // (« Séries » : seul le dernier plan compte).
        assert_eq!(
            vu,
            [
                ("GEL-1001", Some("Circuits"), p(7, 11), 3),
                ("GEL-1004", Some("Mesures"), p(1, 4), 2),
                ("GEL-1005", Some("OSA"), p(0, 5), 1),
                ("GIF-1002", Some("Logique"), p(3, 5), 1),
                ("MAT-1910", Some("Math2"), p(7, 14), 3),
            ]
        );
    }

    #[test]
    fn liste_avec_echeances_sur_une_vraie_structure() {
        let examen = echeance("MAT-1910/final", Genre::Examen, "MAT-1910", "2026-12-21");
        let e = assembler(
            "2026-12-18",
            &reglages(),
            Echeances::Lues(vec![examen]),
            lecture_reelle(&SIGLES),
        );
        assert_eq!(e.lignes.len(), 1, "{e:?}");
        assert_eq!(e.lignes[0].cours, "MAT-1910");
        assert_eq!(
            e.lignes[0].progression,
            Some(Progression { vus: 7, total: 14 })
        );
        // La liste a des lignes : pas besoin de montrer les cours en plus.
        assert!(e.cours.is_empty());
    }

    /// Échéances confirmées dans « Organiser » sans Google : elles font la
    /// liste du jour et la bande « À venir », avec l'avis Google en plus.
    #[test]
    fn echeances_gardees_dans_l_app_sans_google() {
        let locale = |id: &str, date: &str| {
            crate::calendar::NouvelleEcheance {
                id: id.into(),
                genre: Genre::Examen,
                titre: "Examen partiel 1".into(),
                cours: Some("MAT-1910".into()),
                date: date.into(),
                heure: Some("09:30".into()),
                poids: Some(30.0),
                chapitres: Vec::new(),
                sorte: None,
                effort: None,
            }
            .en_echeance()
        };
        let e = assembler_avec(
            "2026-12-18",
            &reglages(),
            Echeances::PasConfigure,
            lecture_reelle(&SIGLES),
            vec![
                locale("MAT-1910/final", "2027-04-20"),
                locale("MAT-1910/passe", "2026-12-01"),
                locale("MAT-1910/partiel-1", "2026-12-21"),
            ],
        );
        assert_eq!(e.avis.len(), 1);
        assert_eq!(e.lignes[0].cours, "MAT-1910");
        let a: Vec<(&str, u32, bool)> = e
            .a_venir
            .iter()
            .map(|a| (a.date.as_str(), a.jours_restants, a.dans_l_app))
            .collect();
        // Triées, sans celle qui est passée.
        assert_eq!(a, [("2026-12-21", 3, true), ("2027-04-20", 123, true)]);
    }

    #[test]
    fn a_venir_avec_l_agenda_sans_doublon() {
        let agenda = echeance("MAT-1910/final", Genre::Examen, "MAT-1910", "2027-04-20");
        let doublon = crate::calendar::NouvelleEcheance {
            id: "MAT-1910/final".into(),
            genre: Genre::Examen,
            titre: "Final".into(),
            cours: Some("MAT-1910".into()),
            date: "2027-04-20".into(),
            heure: None,
            poids: None,
            chapitres: Vec::new(),
            sorte: None,
            effort: None,
        }
        .en_echeance();
        let e = assembler_avec(
            "2026-12-18",
            &reglages(),
            Echeances::Lues(vec![agenda]),
            lecture_reelle(&SIGLES),
            vec![doublon],
        );
        assert_eq!(e.a_venir.len(), 1);
        assert!(!e.a_venir[0].dans_l_app);
    }
}
