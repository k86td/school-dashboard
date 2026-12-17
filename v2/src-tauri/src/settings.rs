//! Le fichier de réglages local (pas de base de données).
//! Chargement et sauvegarde viennent dans une tâche suivante.

use std::path::PathBuf;

/// Réglages de l'app.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Reglages {
    /// Heures d'école par semaine.
    pub heures_par_semaine: Option<f32>,
    /// Dossier de données de LearnHarness.
    pub dossier_learnharness: Option<PathBuf>,
}
