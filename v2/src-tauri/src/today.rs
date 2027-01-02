//! Ce que les pages « Aujourd'hui » et « Session » lisent en s'ouvrant : les
//! échéances, LearnHarness et le plan. Les deux montrent la même vue du plan.
//!
//! [`assembler`] fait tout le travail sans rien lire, pour se tester à la
//! main : il reçoit ce qui a été lu ([`Sources`]) et le plan, met le plan à
//! jour, puis rend un avis simple par source qui manque et ce qu'il y a à
//! demander. La commande `vagues::session` lit les sources par [`preparer`].

use std::collections::{BTreeMap, HashMap};

use serde::Serialize;

use crate::calendar::Echeance;
use crate::learnharness::{par_cours, DossierANommer, Lecture, Progression};
use crate::organiser::claude::Chapitre;
use crate::organiser::cours::sigles_a_venir;
use crate::priorities;
use crate::settings::Reglages;
use crate::vagues::actions::Etat;
use crate::vagues::modele::Jour;
use crate::vagues::suivi::{synchroniser, Lectures};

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

/// Ce que la page « Aujourd'hui » montre à côté du plan.
#[derive(Debug, Clone, Default, Serialize, PartialEq)]
pub struct Autour {
    /// Une source qui manque, la plus bloquante d'abord.
    pub avis: Vec<Avis>,
    /// Cours qui ont des échéances mais aucun dossier LearnHarness connu :
    /// l'écran demande dans quel dossier ils s'étudient.
    pub a_relier: Vec<CoursARelier>,
    /// La progression de chaque cours lue dans LearnHarness, tant que le plan
    /// est vide : on voit que la lecture marche.
    pub cours: Vec<ApercuCours>,
    /// Sigles des cours de la session courante et des suivantes, pour les
    /// offrir quand on ajoute un travail.
    pub sigles: Vec<String>,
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

/// Met le plan à jour avec ce qui a été lu, et dit ce qui manque.
pub fn assembler(aujourdhui: &str, sources: Sources, etat: &mut Etat) -> Autour {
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

    let connus: Vec<String> = cours.iter().map(|c| c.sigle.clone()).collect();
    let plan_vide = !etat.plan.travaux.iter().any(|i| i.actif_ou_retire(t));
    Autour {
        avis,
        a_relier: cours_a_relier(
            aujourdhui,
            &liste,
            &connus,
            &reglages.cours_hors_learnharness,
            &a_nommer,
        ),
        cours: if plan_vide { apercu } else { Vec::new() },
        sigles: Vec::new(),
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

/// Lit tout, met le plan à jour et le garde.
pub(crate) async fn preparer(
    app: &tauri::AppHandle,
    aujourdhui: &str,
) -> Result<(Autour, Etat), String> {
    let Some(jour) = priorities::jour(aujourdhui).map(Jour) else {
        return Err(format!("Date invalide : « {aujourdhui} »."));
    };
    let reglages = crate::settings::de_l_app(app)?;
    let echeances = lire_echeances(app, &reglages).await;
    let atelier = crate::organiser::magasin_de_l_app(app)?
        .charger()
        .unwrap_or_default();
    let learnharness = crate::learnharness::lire_learnharness(app);
    let sigles = sigles_a_venir(&atelier, learnharness.as_ref().ok(), &reglages, jour);
    let sources = Sources {
        learnharness,
        echeances,
        locales: atelier
            .echeances_locales
            .iter()
            .map(crate::calendar::NouvelleEcheance::en_echeance)
            .collect(),
        chapitres: atelier.chapitres_connus(),
        reglages,
    };
    crate::vagues::mettre_a_jour(app, |etat| Autour {
        sigles,
        ..assembler(aujourdhui, sources, etat)
    })
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::calendar::Genre;
    use crate::learnharness::Session;
    use crate::vagues::vue;

    /// Ce que l'écran reçoit : l'autour et la vue du plan.
    struct Ecran {
        autour: Autour,
        vue: vue::Vue,
    }

    impl std::ops::Deref for Ecran {
        type Target = Autour;
        fn deref(&self) -> &Autour {
            &self.autour
        }
    }

    impl Ecran {
        /// (travail, heures) de chaque bloc d'aujourd'hui.
        fn blocs(&self) -> Vec<(&str, f64)> {
            let j = |j: &&vue::VueJournee| j.d == self.vue.aujourdhui;
            let jour = self.vue.journees.iter().find(j).unwrap();
            jour.blocs.iter().map(|b| (b.id.as_str(), b.h)).collect()
        }

        fn travail(&self, id: &str) -> &vue::VueTravail {
            self.vue.travaux.iter().find(|i| i.id == id).unwrap()
        }

        /// Ids des échéances à venir.
        fn a_venir(&self) -> Vec<&str> {
            let l = self.vue.travaux.iter().filter(|i| i.actif);
            l.map(|i| i.id.as_str()).collect()
        }
    }

    fn assembler(
        aujourdhui: &str,
        reglages: &Reglages,
        echeances: Echeances,
        learnharness: Result<Lecture, String>,
    ) -> Ecran {
        assembler_avec(aujourdhui, reglages, echeances, learnharness, Vec::new())
    }

    /// L'écran d'un plan tout neuf, avec des échéances gardées dans l'app.
    fn assembler_avec(
        aujourdhui: &str,
        reglages: &Reglages,
        echeances: Echeances,
        learnharness: Result<Lecture, String>,
        locales: Vec<Echeance>,
    ) -> Ecran {
        let mut etat = Etat {
            plan: Default::default(),
        };
        etat.plan.max = priorities::heures_par_semaine(reglages);
        let sources = Sources {
            reglages: reglages.clone(),
            echeances,
            learnharness,
            locales,
            chapitres: BTreeMap::new(),
        };
        ouvrir(aujourdhui, sources, &mut etat)
    }

    fn ouvrir(aujourdhui: &str, sources: Sources, etat: &mut Etat) -> Ecran {
        let autour = super::assembler(aujourdhui, sources, etat);
        let t = priorities::jour(aujourdhui).unwrap();
        Ecran {
            autour,
            vue: vue::vue(etat, t),
        }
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

    fn ecran(echeances: Echeances, sessions: Result<Vec<Session>, String>) -> Ecran {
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
        let blocs = a.blocs();
        assert!(blocs.iter().any(|b| b.0 == "GEL-1001/tp3"));
        assert!(blocs.iter().all(|b| b.0 != "GEL-1001/final" && b.1 >= 0.5));
        // Le TP de lundi est le plus urgent, le rapport le moins.
        let u = |id| a.travail(id).urgence;
        assert!(u("GEL-1001/tp3") > u("MAT-1900/partiel2"));
        assert!(u("MAT-1900/partiel2") > u("GEL-1001/final"));
        // La progression d'un examen vient de LearnHarness.
        assert!(a.travail("MAT-1900/partiel2").parties[0].suit);
        assert_eq!(a.travail("MAT-1900/partiel2").parties[0].partie.p, 40.0);
    }

    #[test]
    fn hors_ligne_les_echeances_de_l_agenda_restent() {
        let mut etat = Etat {
            plan: Default::default(),
        };
        etat.plan.max = 14.0;
        let sources = |echeances| Sources {
            reglages: reglages(),
            echeances,
            learnharness: Ok(Lecture::default()),
            locales: Vec::new(),
            chapitres: BTreeMap::new(),
        };
        let lues = sources(Echeances::Lues(vec![partiel()]));
        ouvrir("2027-02-06", lues, &mut etat);
        let coupe = sources(Echeances::Erreur("réseau coupé".into()));
        let a = ouvrir("2027-02-06", coupe, &mut etat);
        assert_eq!(a.a_venir().len(), 1);
        assert_eq!(a.blocs().len(), 1);
        // L'agenda répond et ne l'a plus : elle a été supprimée.
        let vide = sources(Echeances::Lues(Vec::new()));
        let a = ouvrir("2027-02-06", vide, &mut etat);
        assert!(a.a_venir().is_empty() && a.blocs().is_empty());
    }

    #[test]
    fn google_pas_configure() {
        let a = ecran(Echeances::PasConfigure, Ok(mat(4, 10)));
        assert!(a.blocs().is_empty());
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
        assert_eq!(a.blocs().len(), 1);
        assert_eq!(a.travail("MAT-1900/partiel2").fait, 0.0);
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
        assert_eq!(a.travail("MAT-1900/partiel2").fait, 0.0);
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
        assert_eq!(a.blocs().len(), 1);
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
    fn les_cours_tant_que_le_plan_est_vide() {
        let sans = ecran(Echeances::Lues(Vec::new()), Ok(mat(0, 1)));
        assert_eq!(sans.cours.len(), 1);
        // Toute la matière est vue : il reste les exercices et la révision.
        let vue = ecran(Echeances::Lues(vec![partiel()]), Ok(mat(10, 10)));
        assert!(vue.cours.is_empty());
        assert_eq!(vue.travail("MAT-1900/partiel2").fait, 40.0);
        // Un travail loin d'ici : rien de prévu aujourd'hui.
        let tp = echeance("GEL-1001/tp3", Genre::Remise, "GEL-1001", "2027-05-08");
        let loin = ecran(Echeances::Lues(vec![tp]), Ok(mat(0, 1)));
        assert!(loin.blocs().is_empty());
        assert_eq!(loin.a_venir().len(), 1);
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
        assert_eq!(e.blocs().len(), 1);
        let i = e.travail("MAT-1910/final");
        assert_eq!(i.cours.as_deref(), Some("MAT-1910"));
        assert_eq!(i.parties[0].partie.p, 50.0, "7 notions vues sur 14");
        // Le plan a un travail : pas besoin de montrer les cours en plus.
        assert!(e.cours.is_empty());
    }

    /// Échéances confirmées dans « Organiser » sans Google : elles font le
    /// plan, avec l'avis Google en plus.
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
        // Sans celle qui est passée.
        let mut a = e.a_venir();
        a.sort();
        assert_eq!(a, ["MAT-1910/final", "MAT-1910/partiel-1"]);
        assert!(e.travail("MAT-1910/final").dans_l_app);
        assert_eq!(e.blocs()[0].0, "MAT-1910/partiel-1");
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
        assert_eq!(e.a_venir(), ["MAT-1910/final"]);
        assert!(!e.travail("MAT-1910/final").dans_l_app);
    }
}
