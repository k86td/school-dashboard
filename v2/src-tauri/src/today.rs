//! La liste « Aujourd'hui ». La commande `today` reste vide tant que
//! l'écran n'est pas branché ; [`repartir`] range déjà les priorités
//! calculées dans [`crate::priorities`].

use serde::Serialize;

use crate::learnharness::Progression;
use crate::priorities::Priorite;

/// Une ligne de la liste (cours · échéance · quoi faire, temps estimé…).
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Ligne {
    pub cours: String,
    pub echeance: String,
    pub quoi: String,
    pub minutes: u32,
    /// Jours d'ici l'échéance (« J-6 »).
    pub jours_restants: u32,
    /// « 7/12 vus », pour un examen.
    pub progression: Option<Progression>,
}

/// Ce que l'écran « Aujourd'hui » affiche.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Aujourdhui {
    pub minutes_dispo: u32,
    pub lignes: Vec<Ligne>,
    pub si_jai_le_temps: Vec<Ligne>,
}

/// Construit l'écran. Rien à montrer tant que les sources ne sont pas branchées.
pub fn construire() -> Aujourdhui {
    Aujourdhui {
        minutes_dispo: 0,
        lignes: Vec::new(),
        si_jai_le_temps: Vec::new(),
    }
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
            quoi: p.quoi.clone(),
            minutes: p.minutes_du_jour,
            jours_restants: p.jours_restants,
            progression: p.progression,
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
    }
}

/// Commande appelée par l'écran.
#[tauri::command]
pub fn today() -> Aujourdhui {
    construire()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vide_au_depart() {
        let a = construire();
        assert_eq!(a.minutes_dispo, 0);
        assert!(a.lignes.is_empty());
        assert!(a.si_jai_le_temps.is_empty());
    }

    fn priorite(titre: &str, minutes_du_jour: u32) -> Priorite {
        Priorite {
            echeance: titre.into(),
            titre: titre.into(),
            cours: Some("MAT-1900".into()),
            genre: crate::calendar::Genre::Examen,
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
}
