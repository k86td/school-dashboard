//! Dashboard d'étude V2.
//!
//! Un seul écran, « Aujourd'hui ». Le code est rangé par source de données,
//! chacune derrière une petite couche, pour que le reste n'en dépende pas :
//!
//! - [`learnharness`] : progression lue dans LearnHarness (lecture seule).
//! - [`calendar`] : échéances et séances de l'agenda Google « SchoolDashboard ».
//! - [`google`] : la connexion à Google (jeton dans le trousseau du système).
//! - [`priorities`] : le calcul des priorités (score et règle d'examen).
//! - [`organiser`] : la page « Organiser » (plans de cours analysés par
//!   Claude Code en arrière-plan).
//! - [`settings`] : le fichier de réglages local.
//! - [`today`] : la liste « Aujourd'hui » envoyée à l'écran.

pub mod calendar;
pub mod google;
pub mod learnharness;
pub mod organiser;
pub mod priorities;
pub mod settings;
pub mod today;

/// Point d'entrée commun au bureau et, plus tard, au mobile.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            today::today,
            learnharness::sessions_learnharness,
            learnharness::progression_learnharness,
            settings::reglages,
            settings::enregistrer_reglages,
            settings::nommer_dossier,
            settings::oublier_dossier,
            settings::cours_hors_learnharness,
            google::etat_google,
            google::connecter_google,
            google::deconnecter_google,
            calendar::echeances_schooldashboard,
            priorities::priorites,
            organiser::organiser,
            organiser::deposer_document,
            organiser::relancer_analyse,
            organiser::retirer_document,
            organiser::confirmer_echeance,
            organiser::confirmer_tout,
            organiser::mettre_a_jour,
            organiser::modifier_echeance,
            organiser::supprimer_echeance,
            organiser::ignorer_echeance,
            organiser::garder_chapitres
        ])
        .run(tauri::generate_context!())
        .expect("erreur au lancement de l'app");
}
