//! L'ordre de la liste « Aujourd'hui ».
//!
//! Ce qu'il y a à faire et combien de temps viennent de la page « Session »
//! (`vagues`) : la part du jour de chaque travail. Ici, seulement l'ordre :
//!
//! **Urgence** = pondération (% de la note) × heures qui restent ÷ jours
//! restants². Diviser par le carré des jours fait monter vite ce qui arrive
//! bientôt : un gros projet dans quatre mois ne passe pas devant une remise
//! dans un mois.

use crate::calendar::Sorte;
use crate::settings::Reglages;

/// Heures d'école par semaine quand le réglage est vide.
pub const HEURES_PAR_SEMAINE_PAR_DEFAUT: f64 = 14.0;

/// Le maximum d'heures par semaine : le réglage, sinon la valeur par défaut.
pub fn heures_par_semaine(reglages: &Reglages) -> f64 {
    reglages
        .heures_par_semaine
        .filter(|h| *h > 0.0)
        .unwrap_or(HEURES_PAR_SEMAINE_PAR_DEFAUT)
}

/// Le poids (%) pris pour l'ordre quand l'échéance n'en a pas.
fn poids_par_defaut(sorte: Sorte) -> f32 {
    match sorte {
        Sorte::Examen => 30.0,
        Sorte::Quiz | Sorte::Devoir => 5.0,
        Sorte::Projet => 20.0,
        _ => 10.0,
    }
}

/// L'urgence d'un travail. Une échéance d'aujourd'hui a encore cette journée.
pub fn urgence(poids: Option<f32>, sorte: Sorte, heures: f64, jours_restants: i64) -> f64 {
    let jours = jours_restants.max(1) as f64;
    f64::from(poids.unwrap_or_else(|| poids_par_defaut(sorte))) * heures / (jours * jours)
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

#[cfg(test)]
mod tests {
    use super::*;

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
    fn le_poids_et_la_date_classent() {
        let u = |poids, heures, jours| urgence(Some(poids), Sorte::Autre, heures, jours);
        // Une petite remise demain passe devant un gros examen dans deux semaines.
        assert!(u(10.0, 4.0, 1) > u(40.0, 10.0, 14));
        // À la même date, le poids décide.
        assert!(u(40.0, 5.0, 10) > u(10.0, 5.0, 10));
        // Un rapport final dans 115 jours reste loin derrière.
        assert!(u(15.0, 12.0, 115) < u(5.0, 3.0, 30));
        // Aujourd'hui compte comme un jour ; sans poids, selon la sorte.
        assert_eq!(u(10.0, 2.0, 0), 20.0);
        assert_eq!(urgence(None, Sorte::Examen, 1.0, 1), 30.0);
    }

    #[test]
    fn maximum_par_semaine() {
        let mut r = Reglages::default();
        assert_eq!(heures_par_semaine(&r), 14.0);
        r.heures_par_semaine = Some(10.0);
        assert_eq!(heures_par_semaine(&r), 10.0);
    }
}
