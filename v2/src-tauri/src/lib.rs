//! Dashboard d'étude V2.
//!
//! Un seul écran, « Aujourd'hui ». Le code est rangé par source de données,
//! chacune derrière une petite couche, pour que le reste n'en dépende pas :
//!
//! - [`learnharness`] : progression lue dans LearnHarness (lecture seule).
//! - [`calendar`] : échéances et séances de l'agenda Google « SchoolDashboard ».
//! - [`settings`] : le fichier de réglages local.
//! - [`today`] : la liste « Aujourd'hui » envoyée à l'écran.

pub mod calendar;
pub mod learnharness;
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
            settings::enregistrer_reglages
        ])
        .run(tauri::generate_context!())
        .expect("erreur au lancement de l'app");
}
