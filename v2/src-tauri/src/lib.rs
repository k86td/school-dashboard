//! Dashboard d'étude V2.
//!
//! Quatre pages : Aujourd'hui, Session, Organiser, Réglages. Le code est rangé par source de données,
//! chacune derrière une petite couche, pour que le reste n'en dépende pas :
//!
//! - [`learnharness`] : progression lue dans LearnHarness (lecture seule).
//! - [`calendar`] : échéances et séances de l'agenda Google « SchoolDashboard ».
//! - [`google`] : la connexion à Google (jeton dans le trousseau du système).
//! - [`vagues`] : la page « Session » : les vagues d'effort, la semaine jour
//!   par jour, le plan automatique et ce que Tristan règle à la main.
//! - [`priorities`] : l'ordre de la liste du jour.
//! - [`organiser`] : la page « Organiser » (plans de cours analysés par
//!   Claude Code en arrière-plan).
//! - [`settings`] : le fichier de réglages local.
//! - [`today`] : la liste « Aujourd'hui » envoyée à l'écran.
//! - [`trimestre`] : les sessions d'université, comme « Hiver 2027 ».

pub mod calendar;
pub mod google;
pub mod learnharness;
pub mod organiser;
#[cfg(feature = "perf")]
pub mod perf;
pub mod priorities;
pub mod settings;
pub mod today;
pub mod trimestre;
pub mod vagues;

/// Point d'entrée commun au bureau et, plus tard, au mobile.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let constructeur = tauri::Builder::default();
    #[cfg(feature = "perf")]
    let constructeur = constructeur.plugin(perf::scenario());
    constructeur
        .invoke_handler(tauri::generate_handler![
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
            organiser::organiser,
            organiser::deposer_document,
            organiser::relancer_analyse,
            organiser::retirer_document,
            organiser::confirmer_echeance,
            organiser::confirmer_tout,
            organiser::mettre_a_jour,
            organiser::ignorer_echeance,
            organiser::garder_chapitres,
            organiser::ranger_cours,
            vagues::session,
            vagues::essayer_action,
            vagues::agir,
            vagues::annuler_action,
            vagues::aide::aide_disponible,
            vagues::aide::raconter,
            vagues::aide::verifier_learnharness,
            #[cfg(feature = "perf")]
            perf::perf_rapport
        ])
        .run(tauri::generate_context!())
        .expect("erreur au lancement de l'app");
}
