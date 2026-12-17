//! La liste « Aujourd'hui » : le seul écran de l'app.
//!
//! [`assembler`] fait tout le travail sans rien lire, pour se tester à la
//! main : il reçoit les échéances (ou pourquoi elles manquent), la
//! progression LearnHarness (ou pourquoi elle manque) et les réglages, puis
//! rend la liste triée et, au besoin, un avis simple par source qui manque.
//! La commande [`today`] lit les sources et appelle [`assembler`].
//!
//! Le temps disponible est pour l'instant les heures d'école par jour
//! (réglage par semaine ÷ 7). Le vrai temps libre tiré de l'agenda viendra
//! plus tard.

use std::collections::HashMap;

use serde::Serialize;

use crate::calendar::{Echeance, Genre};
use crate::learnharness::{par_cours, DossierANommer, Lecture, Progression};
use crate::priorities::{self, Entrees, Priorite};
use crate::settings::Reglages;

/// Une ligne de la liste (cours · échéance · quoi faire, temps estimé…).
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Ligne {
    pub cours: String,
    pub echeance: String,
    pub genre: Genre,
    pub quoi: String,
    pub minutes: u32,
    /// Jours d'ici l'échéance (« J-6 »).
    pub jours_restants: u32,
    /// « 7/12 vus », pour un examen.
    pub progression: Option<Progression>,
    /// Vrai si le poids ou l'effort manquait et qu'une valeur par défaut a
    /// été prise : la ligne le signale.
    pub estimation_par_defaut: bool,
}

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

/// Ce que l'écran « Aujourd'hui » affiche.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Aujourdhui {
    pub minutes_dispo: u32,
    pub lignes: Vec<Ligne>,
    pub si_jai_le_temps: Vec<Ligne>,
    /// Une source qui manque, la plus bloquante d'abord.
    pub avis: Vec<Avis>,
    /// Texte à montrer quand la liste est vide et qu'aucun avis ne
    /// l'explique déjà.
    pub vide: Option<String>,
    /// Dossiers LearnHarness dont l'écran demande le sigle.
    pub a_nommer: Vec<DossierANommer>,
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

/// Minutes disponibles aujourd'hui : les heures d'école par jour, arrondies
/// aux 5 minutes du dessus.
pub fn minutes_dispo(reglages: &Reglages) -> u32 {
    let minutes = (priorities::heures_par_jour(reglages) * 60.0).round() as u32;
    minutes.div_ceil(5) * 5
}

/// Construit l'écran à partir de ce qui a été lu.
pub fn assembler(
    aujourdhui: &str,
    reglages: &Reglages,
    echeances: Echeances,
    learnharness: Result<Lecture, String>,
) -> Aujourdhui {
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
    let mut a_nommer = Vec::new();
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
            let nb_sessions = l.sessions.len();
            let c = par_cours(l.sessions);
            // Des dossiers à nommer : l'écran demande leur sigle à la place.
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

    let dispo = minutes_dispo(reglages);
    let Some(echeances) = liste else {
        return Aujourdhui {
            minutes_dispo: dispo,
            lignes: Vec::new(),
            si_jai_le_temps: Vec::new(),
            avis,
            vide: None,
            a_nommer,
        };
    };
    let classees = priorities::calculer(&Entrees {
        aujourdhui,
        echeances: &echeances,
        cours: &cours,
        heures_par_jour: priorities::heures_par_jour(reglages),
        ecarts: &HashMap::new(),
    });
    let mut ecran = repartir(&classees, dispo);
    ecran.avis = avis;
    ecran.a_nommer = a_nommer;
    if classees.is_empty() {
        ecran.vide = Some(if echeances.is_empty() {
            "Aucune échéance à venir dans SchoolDashboard.".into()
        } else {
            "Rien à faire aujourd'hui.".into()
        });
    }
    ecran
}

/// Range les priorités (déjà triées) dans le temps disponible : chaque
/// ligne prend sa part du jour, coupée au temps encore libre. Quand il n'en
/// reste plus, la suite va dans « Si j'ai le temps », avec sa part du jour.
pub fn repartir(priorites: &[Priorite], minutes_dispo: u32) -> Aujourdhui {
    let mut libre = minutes_dispo;
    let mut lignes = Vec::new();
    let mut si_jai_le_temps = Vec::new();
    for p in priorites {
        let mut ligne = Ligne {
            cours: p.cours.clone().unwrap_or_else(|| "—".into()),
            echeance: p.titre.clone(),
            genre: p.genre,
            quoi: p.quoi.clone(),
            minutes: p.minutes_du_jour,
            jours_restants: p.jours_restants,
            progression: p.progression,
            estimation_par_defaut: p.estimation_par_defaut,
        };
        if libre == 0 {
            si_jai_le_temps.push(ligne);
        } else {
            ligne.minutes = ligne.minutes.min(libre);
            libre -= ligne.minutes;
            lignes.push(ligne);
        }
    }
    Aujourdhui {
        minutes_dispo,
        lignes,
        si_jai_le_temps,
        avis: Vec::new(),
        vide: None,
        a_nommer: Vec::new(),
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

/// Commande appelée par l'écran. L'écran donne la date du jour
/// (AAAA-MM-JJ) à son heure locale.
#[tauri::command]
pub async fn today(app: tauri::AppHandle, aujourdhui: String) -> Result<Aujourdhui, String> {
    let reglages = crate::settings::de_l_app(&app)?;
    let learnharness = crate::learnharness::lire_learnharness(&app);
    let echeances = lire_echeances(&app, &reglages).await;
    Ok(assembler(&aujourdhui, &reglages, echeances, learnharness))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::learnharness::Session;

    fn priorite(titre: &str, minutes_du_jour: u32) -> Priorite {
        Priorite {
            echeance: titre.into(),
            titre: titre.into(),
            cours: Some("MAT-1900".into()),
            genre: Genre::Examen,
            date: "2027-02-12".into(),
            jours_restants: 6,
            quoi: "Voir la matière non vue".into(),
            progression: Some(Progression { vus: 7, total: 12 }),
            minutes_restantes: minutes_du_jour * 6,
            minutes_du_jour,
            pression: 0.5,
            score: 12.5,
            estimation_par_defaut: false,
        }
    }

    #[test]
    fn remplit_le_temps_dispo() {
        let a = repartir(
            &[priorite("a", 70), priorite("b", 60), priorite("c", 30)],
            120,
        );
        assert_eq!(a.minutes_dispo, 120);
        let lignes: Vec<(&str, u32)> = a
            .lignes
            .iter()
            .map(|l| (l.echeance.as_str(), l.minutes))
            .collect();
        // b est coupée au temps qui reste ; c attend.
        assert_eq!(lignes, [("a", 70), ("b", 50)]);
        assert_eq!(a.si_jai_le_temps.len(), 1);
        assert_eq!(a.si_jai_le_temps[0].echeance, "c");
        assert_eq!(a.si_jai_le_temps[0].minutes, 30);
        assert_eq!(a.lignes[0].jours_restants, 6);
        assert_eq!(
            a.lignes[0].progression,
            Some(Progression { vus: 7, total: 12 })
        );
    }

    #[test]
    fn sans_temps_tout_attend() {
        let a = repartir(&[priorite("a", 70)], 0);
        assert!(a.lignes.is_empty());
        assert_eq!(a.si_jai_le_temps.len(), 1);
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

    fn ecran(echeances: Echeances, sessions: Result<Vec<Session>, String>) -> Aujourdhui {
        let lecture = sessions.map(|sessions| Lecture {
            sessions,
            nb_dossiers: 1,
            ..Lecture::default()
        });
        assembler("2027-02-06", &reglages(), echeances, lecture)
    }

    #[test]
    fn temps_dispo_des_reglages() {
        assert_eq!(minutes_dispo(&reglages()), 120);
        // Réglage vide : 14 h par semaine par défaut.
        assert_eq!(minutes_dispo(&Reglages::default()), 120);
        let r = Reglages {
            heures_par_semaine: Some(10.0),
            ..Reglages::default()
        };
        assert_eq!(minutes_dispo(&r), 90); // 85,7 arrondi aux 5 min du dessus
    }

    #[test]
    fn liste_triee_dans_le_temps_du_jour() {
        let a = ecran(
            Echeances::Lues(vec![
                // Partiel : 6 h restantes sur 6 jours, 25 %.
                partiel(),
                // TP : 10 h sur 2 jours, 25 % : bien plus pressé.
                echeance("GEL-1001/tp3", Genre::Remise, "GEL-1001", "2027-02-08"),
            ]),
            Ok(mat(4, 10)),
        );
        assert!(a.avis.is_empty());
        assert_eq!(a.vide, None);
        assert_eq!(a.minutes_dispo, 120);
        let ordre: Vec<(&str, u32)> = a
            .lignes
            .iter()
            .map(|l| (l.echeance.as_str(), l.minutes))
            .collect();
        // Le TP veut 300 min aujourd'hui : il prend les 120 dispo.
        assert_eq!(ordre, [("GEL-1001/tp3", 120)]);
        assert_eq!(a.si_jai_le_temps.len(), 1);
        assert_eq!(a.si_jai_le_temps[0].echeance, "MAT-1900/partiel2");
        assert_eq!(
            a.si_jai_le_temps[0].progression,
            Some(Progression { vus: 4, total: 10 })
        );
    }

    #[test]
    fn google_pas_configure() {
        let a = ecran(Echeances::PasConfigure, Ok(mat(4, 10)));
        assert!(a.lignes.is_empty());
        assert_eq!(a.vide, None);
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
        // Rien vu : 10 h sur 6 jours, part du jour 100 min.
        assert_eq!(a.lignes.len(), 1);
        assert_eq!(a.lignes[0].minutes, 100);
        assert_eq!(a.lignes[0].progression, None);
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
        assert_eq!(a.lignes[0].progression, None);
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
        assert_eq!(a.a_nommer.len(), 1);
        assert_eq!(a.lignes.len(), 1);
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
    fn messages_quand_la_liste_est_vide() {
        let sans = ecran(Echeances::Lues(Vec::new()), Ok(mat(0, 1)));
        assert_eq!(
            sans.vide.as_deref(),
            Some("Aucune échéance à venir dans SchoolDashboard.")
        );
        // Un examen dont toute la matière est vue : rien à faire.
        let fini = ecran(Echeances::Lues(vec![partiel()]), Ok(mat(10, 10)));
        assert_eq!(fini.vide.as_deref(), Some("Rien à faire aujourd'hui."));
    }

    #[test]
    fn ligne_signale_l_estimation_par_defaut() {
        let mut e = partiel();
        e.poids = None;
        let a = ecran(Echeances::Lues(vec![e]), Ok(mat(4, 10)));
        assert!(a.lignes[0].estimation_par_defaut);
    }
}
