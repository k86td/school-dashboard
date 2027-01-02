//! Source LearnHarness qui lit les fichiers du dossier de données sur le disque.
//!
//! Format lu (dépôt amosblomqvist/learnharness, `config.ts` et `src/store/`) :
//! - `chats/<id>.json` : une session (id, title, kind, updatedAt, version…).
//!   LearnHarness écrit chaque fichier à côté puis le renomme, donc un fichier
//!   en cours d'écriture s'appelle `<id>.json.tmp-…` et n'est pas lu.
//! - Dans une session, `tree.nodes` est le plan (les notions) et `messages`
//!   la conversation. LearnHarness ne garde aucun compteur de progression :
//!   il la déduit des appels de question (voir [`noeuds_vus`]).
//! - `graph/source-organization.json` : dossiers (`folders`, avec `parentId`)
//!   et rangement des sessions (`placements[id].folderId`). Ce sont les
//!   dossiers de la barre latérale, rangés comme Tristan veut (ex. un dossier
//!   « Automne 2026 » qui contient « Math2 », « Circuits »…).
//!
//! Rien n'est gardé en mémoire : chaque appel relit les fichiers, donc l'app
//! voit toujours l'état actuel de LearnHarness.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use serde::Deserialize;
use serde_json::Value;

use super::{sigle, DossierANommer, DossierDeCours, Genre, Lecture, Progression, Session, Source};
use crate::trimestre::Trimestre;

/// Lit le dossier de données de LearnHarness (celui de LH_DATA_DIR).
pub struct FichiersLocaux {
    pub dossier: PathBuf,
    /// Sigle donné dans l'app à un dossier LearnHarness, par id de dossier.
    /// Un sigle vide veut dire « pas un cours » : on regarde le dossier parent.
    pub sigles: HashMap<String, String>,
}

impl FichiersLocaux {
    pub fn new(dossier: impl Into<PathBuf>) -> Self {
        Self {
            dossier: dossier.into(),
            sigles: HashMap::new(),
        }
    }

    /// Les sigles donnés dans l'app (id du dossier → sigle, vide = pas un cours).
    pub fn avec_sigles(mut self, sigles: HashMap<String, String>) -> Self {
        self.sigles = sigles;
        self
    }

    /// Les sessions, et les dossiers dont l'app doit demander le sigle : ceux
    /// qui rangent une session sans cours, le plus proche de la session d'abord.
    pub fn lire(&self) -> Result<Lecture, String> {
        if !self.dossier.is_dir() {
            return Err(format!(
                "Dossier LearnHarness introuvable : {}. Si tu lances LearnHarness depuis \
                 son code (npm run dev), ses données sont dans le dossier data du dépôt : \
                 mets ce chemin dans les réglages",
                self.dossier.display()
            ));
        }
        let dossier = dossier_reel(&self.dossier);
        let org = lire_organisation(&dossier)?;
        let mut sessions = lire_sessions(&dossier.join("chats"))?;
        // La plus récente d'abord : les dossiers à nommer suivent cet ordre,
        // pour que le dossier du semestre en cours vienne en premier.
        sessions.sort_by(|a, b| b.modifiee.cmp(&a.modifiee).then_with(|| a.id.cmp(&b.id)));
        let mut a_nommer: Vec<DossierANommer> = Vec::new();
        let mut noms_cours = HashMap::new();
        let mut cours = Vec::new();
        if let Some(org) = &org {
            let dossiers: HashMap<&str, &Dossier> =
                org.folders.iter().map(|d| (d.id.as_str(), d)).collect();
            cours = dossiers_de_cours(&org.folders, &dossiers, &self.sigles);
            for s in &mut sessions {
                let depart = org
                    .placements
                    .get(&s.id)
                    .and_then(|p| p.folder_id.as_deref());
                match ranger(&dossiers, &self.sigles, depart) {
                    Some(Rangement::Cours(c, nom)) => {
                        noms_cours.entry(c.clone()).or_insert(nom);
                        s.cours = Some(c);
                    }
                    Some(Rangement::ANommer(id)) if !a_nommer.iter().any(|d| d.id == id) => {
                        a_nommer.push(DossierANommer {
                            chemin: chemin_du_dossier(&dossiers, &id),
                            nom: dossiers[id.as_str()].name.clone(),
                            id,
                        });
                    }
                    Some(Rangement::ANommer(_)) | None => {}
                }
            }
        }
        Ok(Lecture {
            sessions,
            a_nommer,
            dossier,
            nb_dossiers: org.as_ref().map_or(0, |o| o.folders.len()),
            noms_cours,
            dossiers_de_cours: cours,
        })
    }
}

/// Le dossier de données à lire : celui des réglages s'il y en a un, sinon
/// LH_DATA_DIR, sinon celui de l'app de bureau LearnHarness
/// (`<dossier de config>/LearnHarness/data`, ex. `~/.config/LearnHarness/data`
/// sous Linux, `~/Library/Application Support/LearnHarness/data` sous macOS).
pub fn dossier_de_donnees(reglage: Option<&Path>) -> Option<PathBuf> {
    choisir_dossier(
        reglage,
        std::env::var_os("LH_DATA_DIR").map(PathBuf::from),
        dirs::config_dir(),
    )
}

fn choisir_dossier(
    reglage: Option<&Path>,
    variable: Option<PathBuf>,
    config: Option<PathBuf>,
) -> Option<PathBuf> {
    let non_vide = |p: &PathBuf| !p.as_os_str().is_empty();
    reglage
        .map(Path::to_path_buf)
        .filter(non_vide)
        .or(variable.filter(non_vide))
        .map(|p| sans_tilde(&p, dirs::home_dir()))
        .or_else(|| config.map(|c| c.join("LearnHarness").join("data")))
}

/// « ~/LearnHarness/data » écrit dans les réglages : le `~` est le dossier
/// personnel (le système ne le remplace pas tout seul).
fn sans_tilde(chemin: &Path, maison: Option<PathBuf>) -> PathBuf {
    match (chemin.strip_prefix("~"), maison) {
        (Ok(reste), Some(maison)) => maison.join(reste),
        _ => chemin.to_path_buf(),
    }
}

/// Le dossier de données dans le dossier donné. On accepte aussi le dossier
/// qui le contient : celui de l'app de bureau (`~/.config/LearnHarness`) ou
/// le dépôt quand LearnHarness est lancé depuis son code. Leurs données sont
/// dans `data/`.
fn dossier_reel(dossier: &Path) -> PathBuf {
    let a_des_donnees = |d: &Path| d.join("chats").is_dir() || d.join("graph").is_dir();
    let data = dossier.join("data");
    if !a_des_donnees(dossier) && a_des_donnees(&data) {
        data
    } else {
        dossier.to_path_buf()
    }
}

impl Source for FichiersLocaux {
    fn sessions(&self) -> Result<Vec<Session>, String> {
        Ok(self.lire()?.sessions)
    }
}

/// Les champs d'une session dont l'app a besoin ; le reste est ignoré.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FicheSession {
    id: String,
    title: String,
    updated_at: String,
    kind: Option<String>,
    /// Gardé brut : seuls quelques champs des appels de question servent.
    #[serde(default)]
    messages: Value,
    tree: Option<Plan>,
}

#[derive(Deserialize)]
struct Plan {
    #[serde(default)]
    nodes: Vec<Notion>,
}

#[derive(Deserialize)]
struct Notion {
    id: String,
    #[serde(default)]
    title: Option<String>,
}

/// Lit `chats/*.json`. Un fichier illisible ou d'un format plus récent est
/// sauté : une seule session abîmée ne doit pas vider toute la liste.
fn lire_sessions(dossier: &Path) -> Result<Vec<Session>, String> {
    let entrees = match fs::read_dir(dossier) {
        Ok(e) => e,
        // Pas encore de session : LearnHarness crée ce dossier à la première.
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(format!("Lecture de {} impossible : {e}", dossier.display())),
    };
    let mut sessions = Vec::new();
    for entree in entrees.flatten() {
        let chemin = entree.path();
        let Some(id) = chemin
            .file_name()
            .and_then(|n| n.to_str())
            .and_then(|n| n.strip_suffix(".json"))
        else {
            continue;
        };
        if !entree.file_type().is_ok_and(|t| t.is_file()) {
            continue;
        }
        if let Some(s) = lire_session(&chemin, id) {
            sessions.push(s);
        }
    }
    Ok(sessions)
}

fn lire_session(chemin: &Path, id: &str) -> Option<Session> {
    let texte = fs::read_to_string(chemin).ok()?;
    let fiche: FicheSession = serde_json::from_str(&texte).ok()?;
    // Une version plus récente que la 2 (LearnHarness 0.9) est lue quand même :
    // l'app ne fait que lire, et une mise à jour de LearnHarness ne doit pas
    // vider la liste. Si un champ lu change de forme, la session est sautée.
    if fiche.id != id {
        return None;
    }
    let genre = match fiche.kind.as_deref() {
        Some("practice") => Genre::Pratique,
        // Un kind absent se lit « teach » dans LearnHarness.
        _ => Genre::Theorie,
    };
    let (progression, notions) = match &fiche.tree {
        Some(plan) => (
            progression(plan, &fiche.messages),
            notions(plan, &fiche.messages),
        ),
        None => (None, Vec::new()),
    };
    Some(Session {
        id: fiche.id,
        titre: fiche.title,
        genre,
        cours: None,
        modifiee: fiche.updated_at,
        progression,
        notions,
    })
}

/// Les notions du plan avec leur titre (l'id si le titre manque) et si
/// elles sont vues.
fn notions(plan: &Plan, messages: &Value) -> Vec<super::Notion> {
    let vus = noeuds_vus(messages);
    plan.nodes
        .iter()
        .map(|n| super::Notion {
            titre: n
                .title
                .as_deref()
                .map(str::trim)
                .filter(|t| !t.is_empty())
                .unwrap_or(&n.id)
                .to_string(),
            vue: vus.contains(&n.id),
        })
        .collect()
}

/// Notions vues sur notions du plan ; `None` si le plan est vide.
fn progression(plan: &Plan, messages: &Value) -> Option<Progression> {
    let notions: HashSet<&str> = plan.nodes.iter().map(|n| n.id.as_str()).collect();
    if notions.is_empty() {
        return None;
    }
    let vus = noeuds_vus(messages)
        .iter()
        .filter(|id| notions.contains(id.as_str()))
        .count();
    Some(Progression {
        vus: vus as u32,
        total: notions.len() as u32,
    })
}

/// Ce que disent les questions d'une session, notion par notion, pour que
/// Claude juge la compréhension (« Vérifier LearnHarness avec Claude »).
#[derive(Debug, Clone, PartialEq)]
pub struct Bilan {
    /// Id de la session.
    pub id: String,
    pub notions: Vec<BilanNotion>,
    /// Exercices de la session : l'issue de chacun, ex. « solved ».
    pub exercices: Vec<String>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct BilanNotion {
    pub titre: String,
    pub vue: bool,
    /// Questions réussies, ratées, ou posées sans résultat connu.
    pub reussies: u32,
    pub ratees: u32,
    pub sans_resultat: u32,
}

/// Lit le bilan des sessions données. Une session illisible est sautée.
pub fn bilans(donnees: &Path, sessions: &[Session]) -> Vec<Bilan> {
    sessions
        .iter()
        .filter_map(|s| {
            let chemin = donnees.join("chats").join(format!("{}.json", s.id));
            let fiche: FicheSession =
                serde_json::from_str(&fs::read_to_string(chemin).ok()?).ok()?;
            Some(bilan(&fiche))
        })
        .collect()
}

fn bilan(fiche: &FicheSession) -> Bilan {
    // L'appel dit la notion (ou l'issue d'un exercice), son résultat dit si
    // la réponse était bonne.
    let mut appels: HashMap<&str, Option<bool>> = HashMap::new();
    for m in fiche.messages.as_array().into_iter().flatten() {
        if let (Some("toolResult"), Some(id)) = (m["role"].as_str(), m["toolCallId"].as_str()) {
            appels.insert(id, m["details"]["correct"].as_bool());
        }
    }
    let vus = noeuds_vus(&fiche.messages);
    let mut notions: Vec<(String, BilanNotion)> = fiche
        .tree
        .iter()
        .flat_map(|p| &p.nodes)
        .map(|n| {
            let b = BilanNotion {
                titre: n.title.clone().unwrap_or_else(|| n.id.clone()),
                vue: vus.contains(&n.id),
                ..Default::default()
            };
            (n.id.clone(), b)
        })
        .collect();
    let mut exercices = Vec::new();
    for bloc in fiche
        .messages
        .as_array()
        .into_iter()
        .flatten()
        .filter(|m| m["role"] == "assistant")
        .filter_map(|m| m["content"].as_array())
        .flatten()
        .filter(|b| b["type"] == "toolCall")
    {
        match bloc["name"].as_str() {
            Some("quiz" | "explain") => {
                let noeud = bloc["arguments"]["nodeId"].as_str();
                let Some((_, n)) = notions
                    .iter_mut()
                    .find(|(id, _)| Some(id.as_str()) == noeud)
                else {
                    continue;
                };
                match bloc["id"]
                    .as_str()
                    .and_then(|id| appels.get(id))
                    .copied()
                    .flatten()
                {
                    Some(true) => n.reussies += 1,
                    Some(false) => n.ratees += 1,
                    None => n.sans_resultat += 1,
                }
            }
            Some("conclude") => {
                if let Some(o) = bloc["arguments"]["outcome"].as_str() {
                    exercices.push(o.to_string());
                }
            }
            _ => {}
        }
    }
    Bilan {
        id: fiche.id.clone(),
        notions: notions.into_iter().map(|(_, b)| b).collect(),
        exercices,
    }
}

/// Les notions citées par un appel de question de théorie, comme LearnHarness
/// les déduit (`derivePlanStatusesLh`, `src/core/contracts/plan.ts`) :
/// - dans un message `assistant`, chaque bloc `toolCall` nommé `quiz` ou
///   `explain` porte la notion dans `arguments.nodeId` ;
/// - une question de plugin est décrite dans `lhQuestions[<index du bloc>]` ;
///   elle compte si sa `variant` est `teach`, avec `input.nodeId`.
///
/// Seul l'appel compte, jamais la réponse : une question ratée suivie d'une
/// autre notion laisse la première vue. La notion en cours (celle de la
/// dernière question) compte aussi comme vue, comme le veut la conception ;
/// le panneau de LearnHarness, lui, la montre « en cours ».
fn noeuds_vus(messages: &Value) -> HashSet<String> {
    let mut vus = HashSet::new();
    for m in messages.as_array().into_iter().flatten() {
        if m["role"] != "assistant" {
            continue;
        }
        let Some(blocs) = m["content"].as_array() else {
            continue;
        };
        for (i, bloc) in blocs.iter().enumerate() {
            if bloc["type"] != "toolCall" {
                continue;
            }
            let noeud = match m["lhQuestions"].get(i.to_string()) {
                Some(q) if q["variant"] == "teach" => &q["input"]["nodeId"],
                Some(_) => continue,
                None if matches!(bloc["name"].as_str(), Some("quiz" | "explain")) => {
                    &bloc["arguments"]["nodeId"]
                }
                None => continue,
            };
            if let Some(id) = noeud.as_str() {
                vus.insert(id.to_string());
            }
        }
    }
    vus
}

#[derive(Deserialize)]
struct Organisation {
    #[serde(default)]
    folders: Vec<Dossier>,
    #[serde(default)]
    placements: HashMap<String, Placement>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Dossier {
    id: String,
    name: String,
    parent_id: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Placement {
    folder_id: Option<String>,
}

/// Lit les dossiers de la barre latérale ; `None` si LearnHarness n'en a
/// encore aucun.
fn lire_organisation(donnees: &Path) -> Result<Option<Organisation>, String> {
    let chemin = donnees.join("graph").join("source-organization.json");
    let texte = match fs::read_to_string(&chemin) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(format!("Lecture de {} impossible : {e}", chemin.display())),
    };
    let org: Organisation = serde_json::from_str(&texte).map_err(|e| {
        format!(
            "Dossiers LearnHarness illisibles ({}) : {e}",
            chemin.display()
        )
    })?;
    // Comme pour les sessions, une version plus récente est lue si ses champs
    // n'ont pas changé de forme.
    Ok(Some(org))
}

#[derive(Debug, PartialEq)]
enum Rangement {
    /// La session est dans ce cours (sigle, nom du dossier du cours).
    Cours(String, String),
    /// Aucun cours trouvé : l'app demande le sigle de ce dossier.
    ANommer(String),
}

/// Le cours d'une session rangée dans `depart`. On remonte du dossier de la
/// session vers ses parents ; le premier dossier qui a un sigle (donné dans
/// l'app, sinon dans son nom) donne le cours. Un dossier marqué « pas un
/// cours » est sauté. Sans cours, le premier dossier sans sigle est à nommer.
/// Une session hors de tout dossier n'a ni cours ni dossier à nommer.
fn ranger(
    dossiers: &HashMap<&str, &Dossier>,
    sigles: &HashMap<String, String>,
    depart: Option<&str>,
) -> Option<Rangement> {
    let mut suivant = depart;
    let mut a_nommer = None;
    // Borné par le nombre de dossiers, au cas où les parents feraient une boucle.
    for _ in 0..dossiers.len() {
        let Some(d) = suivant.and_then(|id| dossiers.get(id)) else {
            break;
        };
        match sigles.get(&d.id) {
            Some(s) if s.is_empty() => {}
            Some(s) => return Some(Rangement::Cours(s.clone(), d.name.clone())),
            None => match sigle(&d.name) {
                Some(s) => return Some(Rangement::Cours(s, d.name.clone())),
                None => {
                    a_nommer.get_or_insert_with(|| d.id.clone());
                }
            },
        }
        suivant = d.parent_id.as_deref();
    }
    a_nommer.map(Rangement::ANommer)
}

/// Les dossiers de cours : ceux qui ont un sigle, et ceux rangés directement
/// dans un trimestre (« Automne 2026 / Math2 »), sauf s'ils rangent eux-mêmes
/// des cours. Un dossier marqué « pas un cours » n'en est pas un.
fn dossiers_de_cours(
    liste: &[Dossier],
    dossiers: &HashMap<&str, &Dossier>,
    sigles: &HashMap<String, String>,
) -> Vec<DossierDeCours> {
    let parents = |d: &Dossier| {
        let de = |d: &&Dossier| {
            d.parent_id
                .as_deref()
                .and_then(|p| dossiers.get(p))
                .copied()
        };
        // Borné, au cas où les parents feraient une boucle.
        std::iter::successors(de(&d), de).take(liste.len())
    };
    let le_sigle = |d: &Dossier| match sigles.get(&d.id) {
        Some(s) => Some(s.clone()).filter(|s| !s.is_empty()),
        None => sigle(&d.name),
    };
    let range_des_cours: HashSet<&str> = (liste.iter())
        .filter(|d| le_sigle(d).is_some())
        .flat_map(|d| parents(d).map(|p| p.id.as_str()))
        .collect();
    let un_cours = |d: &Dossier| {
        let trimestre = |d: &Dossier| Trimestre::lire(&d.name);
        let sigle = le_sigle(d);
        let dans_un_trimestre = || {
            !sigles.contains_key(&d.id)
                && !range_des_cours.contains(d.id.as_str())
                && trimestre(d).is_none()
                && parents(d).next().and_then(trimestre).is_some()
        };
        (sigle.is_some() || dans_un_trimestre()).then(|| DossierDeCours {
            id: d.id.clone(),
            nom: d.name.clone(),
            sigle,
            trimestre: trimestre(d).or_else(|| parents(d).find_map(trimestre)),
        })
    };
    liste.iter().filter_map(un_cours).collect()
}

/// « Automne 2026 / Math2 » : le nom du dossier précédé de ses parents.
fn chemin_du_dossier(dossiers: &HashMap<&str, &Dossier>, id: &str) -> String {
    let mut noms = Vec::new();
    let mut suivant = Some(id);
    for _ in 0..dossiers.len() {
        let Some(d) = suivant.and_then(|id| dossiers.get(id)) else {
            break;
        };
        noms.push(d.name.as_str());
        suivant = d.parent_id.as_deref();
    }
    noms.reverse();
    noms.join(" / ")
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Les fichiers d'exemple, écrits à la main dans le format de LearnHarness.
    fn exemple() -> FichiersLocaux {
        FichiersLocaux::new(
            Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/donnees-learnharness"),
        )
    }

    fn par_id(sessions: &[Session], id: &str) -> Session {
        sessions.iter().find(|s| s.id == id).cloned().expect(id)
    }

    #[test]
    fn lit_les_sessions_et_leur_cours() {
        let sessions = exemple().sessions().unwrap();
        let ids: Vec<&str> = sessions.iter().map(|s| s.id.as_str()).collect();
        // La plus récente d'abord ; les fichiers abîmés ou temporaires sont sautés.
        // Une session d'un format plus récent est lue quand même.
        assert_eq!(
            ids,
            [
                "chat_futur",
                "chat_mat_ch5",
                "chat_gel_exos",
                "chat_mat_ch4",
                "chat_sans_dossier",
                "chat_hors_cours"
            ]
        );

        let ch5 = par_id(&sessions, "chat_mat_ch5");
        assert_eq!(ch5.titre, "Chapitre 5 : séries de Fourier");
        assert_eq!(ch5.genre, Genre::Theorie);
        assert_eq!(ch5.cours.as_deref(), Some("MAT-1900"));
        assert_eq!(ch5.modifiee, "2026-12-15T20:10:00.000Z");

        // Dans un sous-dossier « Exercices » du dossier « GEL-1001 Circuits ».
        let exos = par_id(&sessions, "chat_gel_exos");
        assert_eq!(exos.genre, Genre::Pratique);
        assert_eq!(exos.cours.as_deref(), Some("GEL-1001"));

        assert_eq!(par_id(&sessions, "chat_sans_dossier").cours, None);
        assert_eq!(par_id(&sessions, "chat_hors_cours").cours, None);
    }

    #[test]
    fn progression_par_session() {
        let sessions = exemple().sessions().unwrap();
        let p = |id| par_id(&sessions, id).progression;
        // 5 notions ; vues : a (quiz), b (explain), d (question de plugin teach).
        // Pas vues : c (seulement dans un probe et une question de plugin probe),
        // e (seulement dans un message de l'utilisateur). « zz » n'est pas au plan.
        assert_eq!(p("chat_mat_ch5"), Some(Progression { vus: 3, total: 5 }));
        assert_eq!(p("chat_mat_ch4"), Some(Progression { vus: 1, total: 3 }));
        // Exercices sans plan, et plan vide.
        assert_eq!(p("chat_gel_exos"), None);
        assert_eq!(p("chat_sans_dossier"), None);
    }

    #[test]
    fn progression_par_cours() {
        let cours = super::super::par_cours(exemple().sessions().unwrap());
        let mat = cours.iter().find(|c| c.sigle == "MAT-1900").unwrap();
        assert_eq!(mat.progression, Some(Progression { vus: 4, total: 8 }));
        let gel = cours.iter().find(|c| c.sigle == "GEL-1001").unwrap();
        assert_eq!(gel.progression, None);
    }

    #[test]
    fn messages_inattendus() {
        let plan = Plan {
            nodes: vec![Notion {
                id: "a".into(),
                title: None,
            }],
        };
        let rien = Some(Progression { vus: 0, total: 1 });
        assert_eq!(progression(&plan, &Value::Null), rien);
        assert_eq!(progression(&plan, &serde_json::json!({"x": 1})), rien);
        let bizarre = serde_json::json!([
            "texte",
            {"role": "assistant", "content": "pas une liste"},
            {"role": "assistant", "content": [{"type": "toolCall", "name": "quiz", "arguments": {"nodeId": 3}}]},
            {"role": "assistant", "content": [{"type": "toolCall", "name": "quiz", "arguments": {"nodeId": "a"}}]}
        ]);
        assert_eq!(
            progression(&plan, &bizarre),
            Some(Progression { vus: 1, total: 1 })
        );
    }

    #[test]
    fn filtre_par_cours() {
        let mat = exemple().sessions_du_cours("mat-1900").unwrap();
        let ids: Vec<&str> = mat.iter().map(|s| s.id.as_str()).collect();
        assert_eq!(ids, ["chat_mat_ch5", "chat_mat_ch4"]);
        assert!(exemple().sessions_du_cours("Révisions").unwrap().is_empty());
    }

    #[test]
    fn dossier_absent() {
        let err = FichiersLocaux::new("/nexiste/pas").sessions().unwrap_err();
        assert!(err.contains("introuvable"), "{err}");
    }

    #[test]
    fn dossier_vide_sans_session() {
        let dossier = std::env::temp_dir().join(format!("lh-vide-{}", std::process::id()));
        fs::create_dir_all(&dossier).unwrap();
        assert_eq!(FichiersLocaux::new(&dossier).sessions(), Ok(Vec::new()));
        fs::remove_dir(&dossier).unwrap();
    }

    #[test]
    fn choix_du_dossier() {
        let config = Some(PathBuf::from("/home/t/.config"));
        let var = Some(PathBuf::from("/var/lh"));
        assert_eq!(
            choisir_dossier(Some(Path::new("/reglage")), var.clone(), config.clone()),
            Some(PathBuf::from("/reglage"))
        );
        assert_eq!(
            choisir_dossier(None, var, config.clone()),
            Some(PathBuf::from("/var/lh"))
        );
        assert_eq!(
            choisir_dossier(None, Some(PathBuf::new()), config),
            Some(PathBuf::from("/home/t/.config/LearnHarness/data"))
        );
        assert_eq!(choisir_dossier(None, None, None), None);
    }

    #[test]
    fn tilde_et_dossier_parent() {
        let maison = Some(PathBuf::from("/home/t"));
        assert_eq!(
            sans_tilde(Path::new("~/.config/LearnHarness/data"), maison.clone()),
            PathBuf::from("/home/t/.config/LearnHarness/data")
        );
        assert_eq!(
            sans_tilde(Path::new("~"), maison.clone()),
            PathBuf::from("/home/t")
        );
        assert_eq!(
            sans_tilde(Path::new("/srv/~lh"), maison),
            PathBuf::from("/srv/~lh")
        );

        // Le dossier qui contient data/ (dépôt, ou dossier de l'app de bureau).
        let racine = std::env::temp_dir().join(format!("lh-racine-{}", std::process::id()));
        fs::create_dir_all(racine.join("data/chats")).unwrap();
        assert_eq!(dossier_reel(&racine), racine.join("data"));
        assert_eq!(dossier_reel(&racine.join("data")), racine.join("data"));
        let l = FichiersLocaux::new(&racine).lire().unwrap();
        assert_eq!(l.dossier, racine.join("data"));
        fs::remove_dir_all(&racine).unwrap();
    }

    fn dossier(id: &str, nom: &str, parent: Option<&str>) -> Dossier {
        Dossier {
            id: id.into(),
            name: nom.into(),
            parent_id: parent.map(Into::into),
        }
    }

    /// La barre latérale de Tristan : « Automne 2026 » > « Math2 » > « Exercices »,
    /// et « Automne 2026 » > « GEL-1001 Circuits ».
    fn automne() -> Vec<Dossier> {
        vec![
            dossier("f_aut", "Automne 2026", None),
            dossier("f_math", "Math2", Some("f_aut")),
            dossier("f_exos", "Exercices", Some("f_math")),
            dossier("f_gel", "GEL-1001 Circuits", Some("f_aut")),
        ]
    }

    #[test]
    fn dossiers_imbriques_sans_sigle() {
        let liste = automne();
        let d: HashMap<&str, &Dossier> = liste.iter().map(|d| (d.id.as_str(), d)).collect();
        let rien = HashMap::new();
        let r = |sigles: &HashMap<String, String>, depart| ranger(&d, sigles, Some(depart));
        // Sigle dans le nom, même sous un dossier de session.
        assert_eq!(
            r(&rien, "f_gel"),
            Some(Rangement::Cours(
                "GEL-1001".into(),
                "GEL-1001 Circuits".into()
            ))
        );
        // Sans sigle : on demande le dossier le plus proche de la session.
        assert_eq!(
            r(&rien, "f_math"),
            Some(Rangement::ANommer("f_math".into()))
        );
        assert_eq!(
            r(&rien, "f_exos"),
            Some(Rangement::ANommer("f_exos".into()))
        );
        assert_eq!(ranger(&d, &rien, None), None);

        // Math2 → MAT-1900 donné dans l'app : ses sous-dossiers suivent.
        let math = HashMap::from([("f_math".to_string(), "MAT-1900".to_string())]);
        assert_eq!(
            r(&math, "f_math"),
            Some(Rangement::Cours("MAT-1900".into(), "Math2".into()))
        );
        assert_eq!(
            r(&math, "f_exos"),
            Some(Rangement::Cours("MAT-1900".into(), "Math2".into()))
        );

        // « Exercices » n'est pas un cours : on demande alors son parent.
        let exos = HashMap::from([("f_exos".to_string(), String::new())]);
        assert_eq!(
            r(&exos, "f_exos"),
            Some(Rangement::ANommer("f_math".into()))
        );

        // Tout marqué « pas un cours » : plus rien à demander.
        let aucun = HashMap::from([
            ("f_aut".to_string(), String::new()),
            ("f_math".to_string(), String::new()),
        ]);
        assert_eq!(r(&aucun, "f_math"), None);

        assert_eq!(
            chemin_du_dossier(&d, "f_exos"),
            "Automne 2026 / Math2 / Exercices"
        );
    }

    /// (id, nom, parent) → (nom, sigle, trimestre).
    fn cours_de(
        liste: &[(&str, &str, Option<&str>)],
        sigles: &[(&str, &str)],
    ) -> Vec<(String, Option<String>, Option<String>)> {
        let liste: Vec<Dossier> = (liste.iter())
            .map(|(id, nom, parent)| Dossier {
                id: id.to_string(),
                name: nom.to_string(),
                parent_id: parent.map(String::from),
            })
            .collect();
        let par_id = liste.iter().map(|d| (d.id.as_str(), d)).collect();
        let sigles = (sigles.iter())
            .map(|(id, s)| (id.to_string(), s.to_string()))
            .collect();
        dossiers_de_cours(&liste, &par_id, &sigles)
            .into_iter()
            .map(|d| (d.nom, d.sigle, d.trimestre.map(|t| t.to_string())))
            .collect()
    }

    #[test]
    fn les_cours_viennent_des_dossiers_et_de_leurs_parents() {
        let barre = [
            ("a", "A2026", None),
            ("math", "Math2", Some("a")),
            ("ch1", "Chapitre 1", Some("math")),
            ("osa", "OSA", Some("a")),
            ("club", "Club", Some("a")),
            ("h", "Hiver 2027", None),
            ("genie", "Génie", Some("h")),
            ("gel", "GEL-9999", Some("genie")),
            ("labos", "Labos", Some("gel")),
            ("ift", "E2027 · IFT-1004", None),
            ("mat", "MAT-1900", None),
            ("rev", "Révisions", None),
        ];
        let sigles = [("osa", "GEL-1002"), ("club", "")];
        let attendu = [
            ("Math2", None, Some("Automne 2026")),
            ("OSA", Some("GEL-1002"), Some("Automne 2026")),
            ("GEL-9999", Some("GEL-9999"), Some("Hiver 2027")),
            ("E2027 · IFT-1004", Some("IFT-1004"), Some("Été 2027")),
            ("MAT-1900", Some("MAT-1900"), None),
        ]
        .map(|(n, s, t)| (n.to_string(), s.map(String::from), t.map(String::from)));
        assert_eq!(cours_de(&barre, &sigles), attendu);
        // Des parents en boucle ne bloquent rien.
        let boucle = [("x", "H2027", Some("y")), ("y", "Cours", Some("x"))];
        assert_eq!(cours_de(&boucle, &[]).len(), 1);
    }

    /// La barre latérale de Tristan : cinq cours sans sigle sous l'automne.
    #[test]
    fn les_cinq_cours_d_automne_sans_rien_entrer() {
        let donnees =
            Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/donnees-learnharness-reelles");
        let l = FichiersLocaux::new(donnees).lire().unwrap();
        let noms: Vec<&str> = l.dossiers_de_cours.iter().map(|d| d.nom.as_str()).collect();
        assert_eq!(noms, ["Math2", "Circuits", "Mesures", "OSA", "Logique"]);
        let automne = Trimestre::lire("Automne 2026");
        assert!(l.dossiers_de_cours.iter().all(|d| d.trimestre == automne));
    }

    #[test]
    fn dossiers_a_nommer_dans_les_fichiers() {
        // « Révisions » range une session et n'a pas de sigle.
        let l = exemple().lire().unwrap();
        assert_eq!(
            l.a_nommer,
            [DossierANommer {
                id: "folder_revisions".into(),
                nom: "Révisions".into(),
                chemin: "Révisions".into(),
            }]
        );

        let sigles = HashMap::from([("folder_revisions".to_string(), "MAT-1900".to_string())]);
        let l = exemple().avec_sigles(sigles).lire().unwrap();
        assert!(l.a_nommer.is_empty());
        assert_eq!(
            par_id(&l.sessions, "chat_hors_cours").cours.as_deref(),
            Some("MAT-1900")
        );

        let sigles = HashMap::from([("folder_revisions".to_string(), String::new())]);
        let l = exemple().avec_sigles(sigles).lire().unwrap();
        assert!(l.a_nommer.is_empty());
        assert_eq!(par_id(&l.sessions, "chat_hors_cours").cours, None);
    }
}
