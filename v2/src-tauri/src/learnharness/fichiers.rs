//! Source LearnHarness qui lit les fichiers du dossier de données sur le disque.
//! La lecture réelle (chats/*.json, graph/source-organization.json) vient
//! dans une tâche suivante.

use std::path::PathBuf;

use super::{Session, Source};

/// Lit le dossier de données de LearnHarness (celui de LH_DATA_DIR).
pub struct FichiersLocaux {
    pub dossier: PathBuf,
}

impl FichiersLocaux {
    pub fn new(dossier: impl Into<PathBuf>) -> Self {
        Self { dossier: dossier.into() }
    }
}

impl Source for FichiersLocaux {
    fn sessions(&self) -> Result<Vec<Session>, String> {
        Ok(Vec::new())
    }
}
