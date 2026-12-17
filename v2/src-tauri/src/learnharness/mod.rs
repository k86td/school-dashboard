//! Accès à LearnHarness, toujours en lecture seule.
//!
//! Tout passe par le trait [`Source`]. La V2 a une version « fichiers locaux »
//! ([`fichiers::FichiersLocaux`]) ; une version réseau (port de LearnHarness)
//! pourra la remplacer plus tard sans toucher au reste.

pub mod fichiers;

use serde::Serialize;

/// Le genre d'une session LearnHarness.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Genre {
    /// Session « teach » : théorie, avec un plan de notions.
    Theorie,
    /// Session « practice » : exercices.
    Pratique,
}

/// Une session LearnHarness, telle que l'app en a besoin.
/// La progression sur le plan vient dans une tâche suivante.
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

/// Commande appelée par l'écran : les sessions du dossier LearnHarness de
/// l'app de bureau. Le dossier choisi dans les réglages viendra avec eux.
#[tauri::command]
pub fn sessions_learnharness() -> Result<Vec<Session>, String> {
    let dossier = fichiers::dossier_de_donnees(None)
        .ok_or("Impossible de trouver le dossier LearnHarness.")?;
    fichiers::FichiersLocaux::new(dossier).sessions()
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

    #[test]
    fn pas_un_sigle() {
        assert_eq!(sigle("Révisions"), None);
        assert_eq!(sigle("MAT-19000"), None);
        assert_eq!(sigle("XMAT-1900"), None);
        assert_eq!(sigle("H2027"), None);
        assert_eq!(sigle("éMAT-1900"), None);
    }
}
