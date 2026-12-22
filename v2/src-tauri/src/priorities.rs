//! Le calcul des priorités : quelle échéance travailler aujourd'hui, et
//! combien de temps.
//!
//! Le calcul suit la conception, en trois nombres faciles à expliquer :
//!
//! - **Travail restant** = effort estimé × (1 − progression) × écart
//!   réel/prévu du cours.
//! - **Pression** = travail restant ÷ heures d'école d'ici l'échéance.
//!   Au-dessus de 1, le temps ne suffit pas.
//! - **Urgence** (le score) = pondération (% de la note) × travail restant
//!   ÷ jours restants². Diviser par le carré des jours fait monter vite ce
//!   qui arrive bientôt : un gros projet dans quatre mois ne passe pas
//!   devant une remise dans un mois.
//!
//! La liste suit l'urgence, de la plus haute à la plus basse. Le temps
//! proposé pour aujourd'hui part de la part du jour du travail restant
//! (travail restant ÷ jours restants), en blocs d'au moins 30 minutes (voir
//! `today::repartir`).
//!
//! Règle d'examen : tant que toute la matière d'un examen n'est pas vue, sa
//! ligne propose de voir la matière non vue. Une fois tout vu, il ne reste
//! rien à voir ; les lignes de révision viendront avec la vue « Matière ».
//!
//! Les TP, labos et projets d'équipe sont des remises : même liste, même
//! score, puisqu'ils comptent dans la note du cours.
//!
//! Ce qui viendra plus tard sans changer la formule : l'écart réel/prévu
//! (minuteur), le vrai temps libre tiré de l'agenda, et la progression par
//! chapitre pour un examen qui n'en couvre que quelques-uns.

use std::collections::HashMap;

use serde::Serialize;

use crate::calendar::{self, Echeance, Genre, Sorte};
use crate::learnharness::{self, Cours, Progression};
use crate::settings::Reglages;

/// Heures d'école par semaine quand le réglage est vide (2 h par jour).
pub const HEURES_PAR_SEMAINE_PAR_DEFAUT: f64 = 14.0;

/// Valeurs prises quand la balise d'une échéance n'a pas de `poids` ou
/// d'`effort` (échéances de la V1, par exemple). La ligne le signale.
const POIDS_EXAMEN: f32 = 30.0;
const POIDS_REMISE: f32 = 10.0;
const EFFORT_EXAMEN_H: f32 = 10.0;
const EFFORT_REMISE_H: f32 = 5.0;

/// Le temps proposé est arrondi aux 5 minutes du dessus.
const PAS_MINUTES: u32 = 5;

/// Une échéance classée, avec tout ce qu'il faut pour sa ligne.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Priorite {
    /// Id de l'échéance (ex. « MAT-1900/partiel2 »).
    pub echeance: String,
    /// Titre de l'échéance (ex. « Partiel 2 »).
    pub titre: String,
    pub cours: Option<String>,
    pub genre: Genre,
    pub sorte: Option<Sorte>,
    /// Jour de l'échéance, AAAA-MM-JJ.
    pub date: String,
    /// Jours d'ici l'échéance : 0 aujourd'hui, 6 pour « J-6 ».
    pub jours_restants: u32,
    /// Quoi faire (ex. « Voir la matière non vue »).
    pub quoi: String,
    /// Progression LearnHarness du cours (examens seulement).
    pub progression: Option<Progression>,
    /// Travail restant, en minutes.
    pub minutes_restantes: u32,
    /// Part du jour : le temps proposé aujourd'hui, en minutes.
    pub minutes_du_jour: u32,
    /// Travail restant ÷ heures d'école d'ici l'échéance.
    pub pression: f32,
    /// Pondération × pression. La liste est triée là-dessus.
    pub score: f32,
    /// Vrai si le poids ou l'effort manquait dans la balise et qu'une
    /// valeur par défaut a été prise.
    pub estimation_par_defaut: bool,
}

/// Ce que le calcul reçoit. Tout vient des autres modules ; rien n'est lu
/// ici, pour que le calcul se teste à la main.
pub struct Entrees<'a> {
    /// Aujourd'hui, AAAA-MM-JJ, à l'heure de Tristan.
    pub aujourdhui: &'a str,
    pub echeances: &'a [Echeance],
    /// Progression par cours, lue dans LearnHarness.
    pub cours: &'a [Cours],
    /// Heures d'école par jour.
    pub heures_par_jour: f32,
    /// Écart réel/prévu par sigle (1,2 = 20 % plus long que prévu). Un
    /// cours absent compte pour 1.
    pub ecarts: &'a HashMap<String, f32>,
}

/// Heures d'école par jour : le réglage par semaine ÷ 7, sinon la valeur
/// par défaut.
pub fn heures_par_jour(reglages: &Reglages) -> f32 {
    let semaine = reglages
        .heures_par_semaine
        .filter(|h| *h > 0.0)
        .unwrap_or(HEURES_PAR_SEMAINE_PAR_DEFAUT);
    (semaine / 7.0) as f32
}

/// Calcule et trie les priorités. Les échéances passées et celles où il ne
/// reste rien à faire sont laissées de côté.
pub fn calculer(entrees: &Entrees) -> Vec<Priorite> {
    let Some(aujourdhui) = jour(entrees.aujourdhui) else {
        return Vec::new();
    };
    let mut liste: Vec<Priorite> = entrees
        .echeances
        .iter()
        .filter_map(|e| priorite(e, aujourdhui, entrees))
        .collect();
    liste.sort_by(|a, b| {
        b.score
            .total_cmp(&a.score)
            .then_with(|| a.date.cmp(&b.date))
            .then_with(|| a.echeance.cmp(&b.echeance))
    });
    liste
}

/// Poids (%) et effort (h) pris quand la balise ne les donne pas : selon la
/// sorte si elle est connue, sinon selon le genre.
fn defauts(e: &Echeance) -> (f32, f32) {
    match e.sorte {
        Some(Sorte::Quiz) => (5.0, 2.0),
        Some(Sorte::Devoir) => (5.0, 3.0),
        Some(Sorte::Labo) => (10.0, 4.0),
        Some(Sorte::Rapport) | Some(Sorte::Etape) => (10.0, 6.0),
        Some(Sorte::Projet) => (20.0, 15.0),
        Some(Sorte::Presentation) => (10.0, 4.0),
        _ => match e.genre {
            Genre::Examen => (POIDS_EXAMEN, EFFORT_EXAMEN_H),
            Genre::Remise => (POIDS_REMISE, EFFORT_REMISE_H),
        },
    }
}

/// Quoi faire aujourd'hui pour cette échéance.
fn quoi_faire(e: &Echeance) -> &'static str {
    match (e.sorte, e.genre) {
        (Some(Sorte::Rapport), _) => "Rédiger le rapport",
        (Some(Sorte::Presentation), _) => "Préparer la présentation",
        (Some(Sorte::Projet) | Some(Sorte::Etape), _) => "Avancer le projet",
        (Some(Sorte::Quiz), _) => "Réviser la matière du quiz",
        (_, Genre::Examen) => "Voir la matière non vue",
        (_, Genre::Remise) => "Avancer le travail",
    }
}

fn priorite(e: &Echeance, aujourdhui: i64, entrees: &Entrees) -> Option<Priorite> {
    let jours_restants = u32::try_from(jour(&e.date)? - aujourdhui).ok()?;
    // Une échéance d'aujourd'hui a encore cette journée.
    let jours = jours_restants.max(1) as f32;

    let (poids_defaut, effort_defaut) = defauts(e);
    let poids = e.poids.unwrap_or(poids_defaut);
    let effort = e.effort.unwrap_or(effort_defaut);

    // Seul un examen se mesure à la progression LearnHarness du cours. Une
    // remise n'est pas encore liée à des sessions : tout son effort reste.
    let progression = match e.genre {
        Genre::Examen => e
            .cours
            .as_deref()
            .and_then(|c| entrees.cours.iter().find(|x| x.sigle == c))
            .and_then(|c| c.progression),
        Genre::Remise => None,
    };
    let fait = progression.map_or(0.0, fraction_vue);
    let ecart = e
        .cours
        .as_deref()
        .and_then(|c| entrees.ecarts.get(c))
        .copied()
        .filter(|x| x.is_finite() && *x > 0.0)
        .unwrap_or(1.0);

    let heures_restantes = effort * (1.0 - fait) * ecart;
    let minutes_restantes = (heures_restantes * 60.0).round() as u32;
    if minutes_restantes == 0 {
        return None;
    }
    let pression = heures_restantes / (jours * entrees.heures_par_jour.max(0.1));
    let minutes_du_jour = arrondir((minutes_restantes as f32 / jours).ceil() as u32);

    let quoi = quoi_faire(e);
    Some(Priorite {
        echeance: e.id.clone(),
        titre: e.titre.clone(),
        cours: e.cours.clone(),
        genre: e.genre,
        sorte: e.sorte,
        date: e.date.clone(),
        jours_restants,
        quoi: quoi.into(),
        progression,
        minutes_restantes,
        minutes_du_jour,
        pression,
        score: poids * heures_restantes / (jours * jours),
        estimation_par_defaut: e.poids.is_none() || e.effort.is_none(),
    })
}

/// Part du plan vue, de 0 à 1. Un plan vide compte comme vu.
fn fraction_vue(p: Progression) -> f32 {
    if p.total == 0 {
        1.0
    } else {
        (p.vus.min(p.total) as f32) / (p.total as f32)
    }
}

fn arrondir(minutes: u32) -> u32 {
    minutes.div_ceil(PAS_MINUTES) * PAS_MINUTES
}

/// Numéro du jour (jours depuis le 1970-01-01) d'une date AAAA-MM-JJ.
pub(crate) fn jour(date: &str) -> Option<i64> {
    let mut parties = date.get(..10)?.split('-');
    let a: i64 = parties.next()?.parse().ok()?;
    let m: i64 = parties.next()?.parse().ok()?;
    let j: i64 = parties.next()?.parse().ok()?;
    if !(1..=12).contains(&m) || !(1..=31).contains(&j) {
        return None;
    }
    // Calcul classique (H. Hinnant, « days_from_civil »).
    let a = if m <= 2 { a - 1 } else { a };
    let ere = a.div_euclid(400);
    let annee_de_l_ere = a - ere * 400;
    let jour_de_l_annee = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + j - 1;
    let jour_de_l_ere =
        annee_de_l_ere * 365 + annee_de_l_ere / 4 - annee_de_l_ere / 100 + jour_de_l_annee;
    Some(ere * 146_097 + jour_de_l_ere - 719_468)
}

/// Commande appelée par l'écran : les priorités du jour. L'écran donne la
/// date d'aujourd'hui (AAAA-MM-JJ) à son heure locale.
#[tauri::command]
pub async fn priorites(app: tauri::AppHandle, aujourdhui: String) -> Result<Vec<Priorite>, String> {
    let reglages = crate::settings::de_l_app(&app)?;
    let cours = learnharness::progression_learnharness(app.clone())?;
    let echeances = calendar::echeances_schooldashboard(app).await?;
    Ok(calculer(&Entrees {
        aujourdhui: &aujourdhui,
        echeances: &echeances,
        cours: &cours,
        heures_par_jour: heures_par_jour(&reglages),
        ecarts: &HashMap::new(),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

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

    fn cours(sigle: &str, vus: u32, total: u32) -> Cours {
        Cours {
            sigle: sigle.into(),
            progression: Some(Progression { vus, total }),
            sessions: Vec::new(),
        }
    }

    fn calcul(echeances: &[Echeance], tous: &[Cours]) -> Vec<Priorite> {
        calculer(&Entrees {
            aujourdhui: "2027-02-06",
            echeances,
            cours: tous,
            heures_par_jour: 2.0,
            ecarts: &HashMap::new(),
        })
    }

    #[test]
    fn numeros_de_jour() {
        assert_eq!(jour("1970-01-01"), Some(0));
        assert_eq!(jour("2027-03-01").unwrap() - jour("2027-02-28").unwrap(), 1);
        assert_eq!(jour("2028-03-01").unwrap() - jour("2028-02-28").unwrap(), 2);
        assert_eq!(jour("2027-01-01").unwrap() - jour("2026-12-31").unwrap(), 1);
        assert_eq!(jour("2027-02-12T09:00:00-05:00"), jour("2027-02-12"));
        assert_eq!(jour("pas une date"), None);
        assert_eq!(jour("2027-13-01"), None);
    }

    #[test]
    fn exemple_de_la_conception() {
        // Partiel 2 dans 6 jours, 25 %, 10 h d'effort, 4/10 vus.
        let p = calcul(
            &[echeance(
                "MAT-1900/partiel2",
                Genre::Examen,
                "MAT-1900",
                "2027-02-12",
            )],
            &[cours("MAT-1900", 4, 10)],
        );
        let p = &p[0];
        assert_eq!(p.jours_restants, 6);
        assert_eq!(p.minutes_restantes, 360); // 10 h × 60 %
        assert_eq!(p.minutes_du_jour, 60); // 360 ÷ 6
        assert!((p.pression - 0.5).abs() < 1e-6); // 6 h ÷ (6 j × 2 h)
        assert!((p.score - 25.0 * 6.0 / 36.0).abs() < 1e-4); // 25 % × 6 h ÷ 6 j²
        assert_eq!(p.quoi, "Voir la matière non vue");
        assert_eq!(p.progression, Some(Progression { vus: 4, total: 10 }));
        assert!(!p.estimation_par_defaut);
    }

    #[test]
    fn le_poids_et_l_urgence_classent() {
        let mut gros = echeance("gros", Genre::Examen, "MAT-1900", "2027-02-20");
        gros.poids = Some(40.0);
        let mut petit_proche = echeance("tp", Genre::Remise, "GEL-1001", "2027-02-07");
        petit_proche.poids = Some(10.0);
        petit_proche.effort = Some(4.0);
        let loin = echeance("loin", Genre::Examen, "IFT-1004", "2027-04-20");
        let liste = calcul(&[loin, gros, petit_proche], &[]);
        let ids: Vec<&str> = liste.iter().map(|p| p.echeance.as_str()).collect();
        // tp : 10 × 4/(1×2) = 20 ; gros : 40 × 10/(14×2) ≈ 14,3 ; loin ≈ 1,7.
        assert_eq!(ids, ["tp", "gros", "loin"]);
    }

    #[test]
    fn projet_d_equipe_dans_la_meme_liste() {
        let mut projet = echeance("IFT-1004/projet", Genre::Remise, "IFT-1004", "2027-02-10");
        projet.poids = Some(30.0);
        projet.effort = Some(8.0);
        let examen = echeance("MAT-1900/partiel2", Genre::Examen, "MAT-1900", "2027-02-12");
        let liste = calcul(&[examen, projet], &[cours("MAT-1900", 4, 10)]);
        assert_eq!(liste[0].echeance, "IFT-1004/projet"); // 30 × 8/8 = 30
        assert_eq!(liste[0].quoi, "Avancer le travail");
        // La progression LearnHarness ne compte que pour un examen.
        assert_eq!(liste[0].progression, None);
        assert_eq!(liste[0].minutes_restantes, 480);
    }

    #[test]
    fn regle_d_examen() {
        let e = echeance("MAT-1900/partiel2", Genre::Examen, "MAT-1900", "2027-02-12");
        // Rien vu (ou pas de plan) : tout l'effort reste, voir la matière.
        let p = calcul(std::slice::from_ref(&e), &[]);
        assert_eq!(p[0].minutes_restantes, 600);
        assert_eq!(p[0].quoi, "Voir la matière non vue");
        // Tout vu : plus rien à voir, la ligne sort de la liste.
        assert!(calcul(&[e], &[cours("MAT-1900", 10, 10)]).is_empty());
    }

    #[test]
    fn echeances_passees_et_du_jour() {
        let hier = echeance("hier", Genre::Remise, "MAT-1900", "2027-02-05");
        let aujourdhui = echeance("aujourdhui", Genre::Remise, "MAT-1900", "2027-02-06");
        let liste = calcul(&[hier, aujourdhui], &[]);
        assert_eq!(liste.len(), 1);
        let p = &liste[0];
        assert_eq!(p.jours_restants, 0);
        // Il reste la journée : tout le travail aujourd'hui.
        assert_eq!(p.minutes_du_jour, 600);
        assert!((p.pression - 5.0).abs() < 1e-6);
    }

    #[test]
    fn ce_qui_arrive_bientot_passe_devant() {
        // Un projet de 15 h dans 115 jours contre une étape de 6 h dans 31.
        let mut projet = echeance("projet", Genre::Remise, "GEL-9999", "2027-06-01");
        projet.poids = Some(15.0);
        projet.effort = Some(15.0);
        let mut etape = echeance("etape", Genre::Remise, "GEL-9999", "2027-03-08");
        etape.poids = Some(5.0);
        etape.effort = Some(6.0);
        let liste = calcul(&[projet, etape], &[]);
        assert_eq!(liste[0].echeance, "etape");
    }

    #[test]
    fn valeurs_par_defaut_signalees() {
        let mut v1 = echeance("v1", Genre::Examen, "MAT-1900", "2027-02-16");
        v1.poids = None;
        v1.effort = None;
        let p = &calcul(&[v1], &[])[0];
        assert!(p.estimation_par_defaut);
        assert_eq!(p.minutes_restantes, (EFFORT_EXAMEN_H * 60.0) as u32);
        assert!((p.score - POIDS_EXAMEN * 10.0 / 100.0).abs() < 1e-4); // 10 h ÷ 10 j²
    }

    #[test]
    fn ecart_du_cours() {
        let e = echeance("MAT-1900/partiel2", Genre::Examen, "MAT-1900", "2027-02-12");
        let ecarts = HashMap::from([("MAT-1900".to_string(), 1.5)]);
        let p = calculer(&Entrees {
            aujourdhui: "2027-02-06",
            echeances: &[e],
            cours: &[cours("MAT-1900", 4, 10)],
            heures_par_jour: 2.0,
            ecarts: &ecarts,
        });
        assert_eq!(p[0].minutes_restantes, 540); // 360 × 1,5
        assert_eq!(p[0].minutes_du_jour, 90);
    }

    #[test]
    fn minutes_arrondies_aux_cinq() {
        let mut e = echeance("tp", Genre::Remise, "GEL-1001", "2027-02-13");
        e.effort = Some(1.0); // 60 min sur 7 jours ≈ 8,6 → 10
        assert_eq!(calcul(&[e], &[])[0].minutes_du_jour, 10);
    }

    #[test]
    fn heures_par_jour_des_reglages() {
        let mut r = Reglages::default();
        assert!((heures_par_jour(&r) - 2.0).abs() < 1e-6);
        r.heures_par_semaine = Some(21.0);
        assert!((heures_par_jour(&r) - 3.0).abs() < 1e-6);
        r.heures_par_semaine = Some(0.0);
        assert!((heures_par_jour(&r) - 2.0).abs() < 1e-6);
    }

    #[test]
    fn date_illisible() {
        let e = echeance("x", Genre::Examen, "MAT-1900", "2027-02-12");
        let p = calculer(&Entrees {
            aujourdhui: "demain",
            echeances: &[e],
            cours: &[],
            heures_par_jour: 2.0,
            ecarts: &HashMap::new(),
        });
        assert!(p.is_empty());
    }

    /// Sans poids ni effort, la sorte choisit les valeurs par défaut et ce
    /// qu'il y a à faire.
    #[test]
    fn defauts_selon_la_sorte() {
        let mut quiz = echeance("quiz", Genre::Examen, "GEL-9999", "2027-01-29");
        quiz.poids = None;
        quiz.effort = None;
        quiz.sorte = Some(Sorte::Quiz);
        assert_eq!(defauts(&quiz), (5.0, 2.0));
        assert_eq!(quoi_faire(&quiz), "Réviser la matière du quiz");
        let mut rapport = echeance("rapport", Genre::Remise, "GEL-9999", "2027-02-12");
        rapport.sorte = Some(Sorte::Rapport);
        assert_eq!(quoi_faire(&rapport), "Rédiger le rapport");
        let sans = echeance("x", Genre::Examen, "MAT-1900", "2027-02-12");
        assert_eq!(defauts(&sans), (POIDS_EXAMEN, EFFORT_EXAMEN_H));
    }
}
