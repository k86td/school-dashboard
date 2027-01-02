//! Accès à LearnHarness, toujours en lecture seule.
//!
//! Tout passe par le trait [`Source`]. La V2 a une version « fichiers locaux »
//! ([`fichiers::FichiersLocaux`]) ; une version réseau (port de LearnHarness)
//! pourra la remplacer plus tard sans toucher au reste.

pub mod fichiers;

use serde::Serialize;

use crate::trimestre::Trimestre;

/// Le genre d'une session LearnHarness.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Genre {
    /// Session « teach » : théorie, avec un plan de notions.
    Theorie,
    /// Session « practice » : exercices.
    Pratique,
}

/// Progression sur un plan LearnHarness : notions vues sur notions du plan.
/// S'affiche « 7/12 vus ».
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize)]
pub struct Progression {
    pub vus: u32,
    pub total: u32,
}

impl std::ops::Add for Progression {
    type Output = Progression;
    fn add(self, autre: Progression) -> Progression {
        Progression {
            vus: self.vus + autre.vus,
            total: self.total + autre.total,
        }
    }
}

/// Une session LearnHarness, telle que l'app en a besoin.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Session {
    pub id: String,
    pub titre: String,
    pub genre: Genre,
    /// Sigle du cours, tiré du dossier LearnHarness (ex. « MAT-1900 »).
    /// `None` si la session n'est dans aucun dossier de cours.
    pub cours: Option<String>,
    /// Dernière modification, au format ISO 8601 de LearnHarness.
    pub modifiee: String,
    /// Notions vues sur le plan de la session. `None` tant que la session
    /// n'a pas de plan (session d'exercices, ou théorie pas encore planifiée).
    pub progression: Option<Progression>,
    /// Les notions du plan, dans l'ordre du plan, et si elles sont vues :
    /// la page « Organiser » les compare au plan de cours.
    pub notions: Vec<Notion>,
}

/// Une notion d'un plan LearnHarness (« Théorème de Fubini »).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Notion {
    pub titre: String,
    pub vue: bool,
}

/// Un cours et sa progression : la somme des plans de ses sessions.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Cours {
    /// Sigle, ex. « MAT-1900 ».
    pub sigle: String,
    /// `None` si aucune session du cours n'a de plan.
    pub progression: Option<Progression>,
    /// Les sessions du cours, la plus récente d'abord.
    pub sessions: Vec<Session>,
}

/// Regroupe les sessions par cours, par ordre de sigle. Les sessions hors de
/// tout dossier de cours sont laissées de côté.
pub fn par_cours(sessions: Vec<Session>) -> Vec<Cours> {
    let mut cours: Vec<Cours> = Vec::new();
    for s in sessions {
        let Some(sigle) = s.cours.clone() else {
            continue;
        };
        let i = match cours.iter().position(|c| c.sigle == sigle) {
            Some(i) => i,
            None => {
                cours.push(Cours {
                    sigle,
                    progression: None,
                    sessions: Vec::new(),
                });
                cours.len() - 1
            }
        };
        let c = &mut cours[i];
        if let Some(p) = s.progression {
            c.progression = Some(c.progression.unwrap_or_default() + p);
        }
        c.sessions.push(s);
    }
    cours.sort_by(|a, b| a.sigle.cmp(&b.sigle));
    cours
}

/// Un dossier de la barre latérale de LearnHarness qui range des sessions
/// sans cours : l'app demande son sigle une seule fois.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct DossierANommer {
    pub id: String,
    /// Nom du dossier, ex. « Math2 ».
    pub nom: String,
    /// Avec ses parents, ex. « Automne 2026 / Math2 ».
    pub chemin: String,
}

/// Un dossier de cours de la barre latérale, même sans session dedans.
#[derive(Debug, Clone, PartialEq)]
pub struct DossierDeCours {
    pub id: String,
    /// Nom du dossier, ex. « Math2 ».
    pub nom: String,
    pub sigle: Option<String>,
    /// Lu dans son nom ou dans ceux de ses parents, ex. « Automne 2026 ».
    pub trimestre: Option<Trimestre>,
}

/// Ce que l'écran lit de LearnHarness.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct Lecture {
    /// Toutes les sessions, la plus récente d'abord.
    pub sessions: Vec<Session>,
    /// Les dossiers dont il faut demander le sigle.
    pub a_nommer: Vec<DossierANommer>,
    /// Le dossier de données lu, et combien de dossiers de la barre
    /// latérale il contient : pour voir tout de suite si c'est le bon.
    pub dossier: std::path::PathBuf,
    pub nb_dossiers: usize,
    /// Nom du dossier de chaque cours (sigle → « Math2 »), pour l'affichage.
    pub noms_cours: std::collections::HashMap<String, String>,
    pub dossiers_de_cours: Vec<DossierDeCours>,
}

/// Ce que le reste de l'app attend de LearnHarness.
pub trait Source {
    /// Toutes les sessions connues, la plus récente d'abord.
    fn sessions(&self) -> Result<Vec<Session>, String>;

    /// Les sessions d'un cours (sigle comme « MAT-1900 »).
    fn sessions_du_cours(&self, cours: &str) -> Result<Vec<Session>, String> {
        let Some(cours) = sigle(cours) else {
            return Ok(Vec::new());
        };
        Ok(self
            .sessions()?
            .into_iter()
            .filter(|s| s.cours.as_deref() == Some(cours.as_str()))
            .collect())
    }
}

/// La source de l'app de bureau : le dossier choisi dans les réglages, sinon
/// LH_DATA_DIR, sinon celui de l'app de bureau LearnHarness.
fn source_du_bureau(app: &tauri::AppHandle) -> Result<fichiers::FichiersLocaux, String> {
    let reglages = crate::settings::de_l_app(app)?;
    let dossier = fichiers::dossier_de_donnees(reglages.dossier_learnharness.as_deref())
        .ok_or("Impossible de trouver le dossier LearnHarness.")?;
    let sigles = reglages
        .sigles_dossiers
        .into_iter()
        .map(|(id, d)| (id, d.sigle))
        .collect();
    Ok(fichiers::FichiersLocaux::new(dossier).avec_sigles(sigles))
}

/// Les sessions et les dossiers à nommer, pour l'écran « Aujourd'hui ».
pub fn lire_learnharness(app: &tauri::AppHandle) -> Result<Lecture, String> {
    source_du_bureau(app)?.lire()
}

/// Commande appelée par l'écran : les sessions du dossier LearnHarness.
#[tauri::command]
pub fn sessions_learnharness(app: tauri::AppHandle) -> Result<Vec<Session>, String> {
    source_du_bureau(&app)?.sessions()
}

/// Commande appelée par l'écran : la progression par cours, avec celle de
/// chaque session.
#[tauri::command]
pub fn progression_learnharness(app: tauri::AppHandle) -> Result<Vec<Cours>, String> {
    Ok(par_cours(source_du_bureau(&app)?.sessions()?))
}

/// Trouve un sigle de cours de l'Université Laval dans un nom de dossier :
/// trois lettres puis quatre chiffres, avec ou sans tiret ou espace
/// (« MAT-1900 », « mat 1900 », « GEL1001 Circuits »). Rend « MAT-1900 ».
pub fn sigle(nom: &str) -> Option<String> {
    let c: Vec<char> = nom.chars().collect();
    let lettre = |i: usize| c.get(i).is_some_and(|x| x.is_ascii_alphabetic());
    let chiffre = |i: usize| c.get(i).is_some_and(|x| x.is_ascii_digit());
    let suite_de_mot = |i: usize| c.get(i).is_some_and(|x| x.is_alphanumeric());
    for debut in 0..c.len() {
        // Le sigle commence au début d'un mot et finit à la fin d'un mot.
        if debut > 0 && c[debut - 1].is_alphanumeric() {
            continue;
        }
        if !(0..3).all(|k| lettre(debut + k)) {
            continue;
        }
        let mut i = debut + 3;
        if matches!(c.get(i), Some('-') | Some(' ')) {
            i += 1;
        }
        if (0..4).all(|k| chiffre(i + k)) && !suite_de_mot(i + 4) {
            let lettres = c[debut..debut + 3]
                .iter()
                .collect::<String>()
                .to_ascii_uppercase();
            // « Ete 2027 » est un trimestre.
            if lettres == "ETE" {
                continue;
            }
            let chiffres: String = c[i..i + 4].iter().collect();
            return Some(format!("{lettres}-{chiffres}"));
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sigles_reconnus() {
        assert_eq!(sigle("MAT-1900").as_deref(), Some("MAT-1900"));
        assert_eq!(sigle("mat 1900").as_deref(), Some("MAT-1900"));
        assert_eq!(sigle("GEL1001 Circuits").as_deref(), Some("GEL-1001"));
        assert_eq!(sigle("H2027 · ift-1004").as_deref(), Some("IFT-1004"));
    }

    fn session(id: &str, cours: Option<&str>, p: Option<(u32, u32)>) -> Session {
        Session {
            id: id.into(),
            titre: id.into(),
            genre: Genre::Theorie,
            cours: cours.map(Into::into),
            modifiee: String::new(),
            progression: p.map(|(vus, total)| Progression { vus, total }),
            notions: Vec::new(),
        }
    }

    #[test]
    fn regroupe_par_cours() {
        let cours = par_cours(vec![
            session("a", Some("MAT-1900"), Some((7, 12))),
            session("b", Some("GEL-1001"), None),
            session("c", None, Some((1, 1))),
            session("d", Some("MAT-1900"), Some((2, 3))),
            session("e", Some("MAT-1900"), None),
        ]);
        let sigles: Vec<&str> = cours.iter().map(|c| c.sigle.as_str()).collect();
        assert_eq!(sigles, ["GEL-1001", "MAT-1900"]);
        assert_eq!(cours[0].progression, None);
        assert_eq!(
            cours[1].progression,
            Some(Progression { vus: 9, total: 15 })
        );
        let ids: Vec<&str> = cours[1].sessions.iter().map(|s| s.id.as_str()).collect();
        assert_eq!(ids, ["a", "d", "e"]);
    }

    #[test]
    fn pas_un_sigle() {
        assert_eq!(sigle("Révisions"), None);
        assert_eq!(sigle("MAT-19000"), None);
        assert_eq!(sigle("XMAT-1900"), None);
        assert_eq!(sigle("H2027"), None);
        assert_eq!(sigle("Ete 2027"), None);
        assert_eq!(sigle("éMAT-1900"), None);
    }
}
