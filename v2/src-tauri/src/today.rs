//! La liste « Aujourd'hui ». Pour l'instant vide : le calcul des priorités
//! viendra quand LearnHarness et l'agenda seront lus.

use serde::Serialize;

/// Une ligne de la liste (cours · échéance · quoi faire, temps estimé…).
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Ligne {
    pub cours: String,
    pub echeance: String,
    pub quoi: String,
    pub minutes: u32,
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
}
