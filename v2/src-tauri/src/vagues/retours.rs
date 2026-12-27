//! Le retour après une révision courte : ce qui est resté du chapitre, en %,
//! rapproche ou éloigne la prochaine. Rien d'autre ne bouge, et rien n'est
//! gardé ici : tout se déduit des séances notées.

use std::collections::BTreeMap;

use super::calcul::{lire_cle_de_revision, Rev};
use super::modele::Plan;

/// À ce %, la prochaine révision reste où elle était.
const COMME_PREVU: f64 = 75.0;
/// La dernière révision s'est mal passée : une autre suit, au plus tard après
/// ce nombre de jours.
const UNE_DE_PLUS: i64 = 21;

/// La dernière révision faite d'un chapitre.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Faite {
    pub jour: i64,
    /// Ce qui était resté, en %, s'il l'a dit.
    pub retenu: Option<f64>,
}

/// Par chapitre : (id de l'examen, partie).
pub fn dernieres(plan: &Plan) -> BTreeMap<(&str, &str), Faite> {
    let mut l = BTreeMap::new();
    for (d, f) in (plan.faits.iter()).flat_map(|(d, l)| l.iter().map(move |f| (d.0, f))) {
        if let Some((id, partie, _)) = f.rev.as_deref().and_then(lire_cle_de_revision) {
            let retenu = f.retenu;
            l.insert((id, partie), Faite { jour: d, retenu });
        }
    }
    l
}

/// Par combien l'écart jusqu'à la prochaine est multiplié : 0,2 quand rien
/// n'est resté, 1 à 75 %, 1,6 quand tout est là.
fn facteur(retenu: f64) -> f64 {
    if retenu <= COMME_PREVU {
        0.2 + 0.8 * retenu / COMME_PREVU
    } else {
        1.0 + 0.6 * (retenu - COMME_PREVU) / (100.0 - COMME_PREVU)
    }
}

/// Les révisions d'un chapitre après celle qui vient d'être faite. `ajouter`
/// en pose une de plus, un jour donné.
pub fn suivre(mut l: Vec<Rev>, faite: Faite, ajouter: impl Fn(i64) -> Option<Rev>) -> Vec<Rev> {
    // Celle qui vient d'être faite vaut pour celles d'avant.
    l.retain(|r| r.due > faite.jour);
    l.sort_by_key(|r| r.due);
    let Some(retenu) = faite.retenu else {
        return l;
    };
    let dans = |jours: i64| {
        let n = (jours as f64 * facteur(retenu)).round() as i64;
        faite.jour + n.max(1)
    };
    let Some(r) = l.first() else {
        if retenu < COMME_PREVU {
            l.extend(ajouter(dans(UNE_DE_PLUS)));
        }
        return l;
    };
    // Un jour choisi à la main reste, comme une révision sautée.
    let (avant, due) = (r.due, dans(r.due - faite.jour));
    if r.deplacee || r.sautee || due == avant {
        return l;
    }
    // Si elle en rejoint une autre, une seule reste.
    if l.iter().skip(1).any(|s| !s.sautee && s.due <= due) {
        l.remove(0);
    } else {
        l[0].due = due;
    }
    if let Some(r) = l.iter_mut().find(|r| !r.sautee) {
        r.sans_retour = Some(avant);
    }
    l
}
