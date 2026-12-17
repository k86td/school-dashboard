//! Accès à LearnHarness, toujours en lecture seule.
//!
//! Tout passe par le trait [`Source`]. La V2 aura une version « fichiers locaux »
//! ([`fichiers::FichiersLocaux`]) ; une version réseau (port de LearnHarness)
//! pourra la remplacer plus tard sans toucher au reste.

pub mod fichiers;

/// Une session LearnHarness et sa progression sur le plan.
#[derive(Debug, Clone, PartialEq)]
pub struct Session {
    pub id: String,
    pub titre: String,
    /// Sigle du cours, tiré du dossier LearnHarness (ex. « MAT-1900 »).
    pub cours: Option<String>,
    pub noeuds_vus: u32,
    pub noeuds_total: u32,
}

/// Ce que le reste de l'app attend de LearnHarness.
pub trait Source {
    /// Toutes les sessions connues.
    fn sessions(&self) -> Result<Vec<Session>, String>;
}
