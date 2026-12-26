//! Les heures en plus : une règle (combien, à quoi, quels jours, jusqu'à
//! quand) et ses blocs, un par jour, posés dans le plan. Les blocs restent de
//! vrais blocs : un jour se règle, se déplace ou s'enlève sans toucher aux
//! autres.

use std::collections::BTreeMap;

use super::modele::{cle_neuve, Bloc, Fin, Jour, Mode, Plan, Serie};

/// Aucune série ne va plus loin.
const JOURS_MAX: i64 = 280;

impl Serie {
    /// Le dernier jour voulu ; `None` si son échéance n'est plus dans le plan.
    fn dernier(&self, plan: &Plan) -> Option<i64> {
        let d = match &self.fin {
            Fin::Une => self.debut.0 + 6,
            Fin::Jour(j) => j.0,
            Fin::Travail(id) => plan.travail(id).filter(|i| !i.absent)?.fin() - 1,
        };
        Some(d.min(self.debut.0 + JOURS_MAX))
    }

    /// Ses jours, de `de` à `a` compris.
    fn dates(&self, de: i64, a: i64) -> impl Iterator<Item = i64> + '_ {
        // Le 1970-01-01 est un jeudi ; lundi = 0.
        (de.max(self.debut.0)..=a).filter(|d| self.jours.contains(&((d + 3).rem_euclid(7) as u8)))
    }
}

fn est_a(b: &Bloc, cle: &str) -> bool {
    b.serie.as_deref() == Some(cle)
}

fn poser(plan: &mut Plan, cle: &str, s: &Serie, dates: impl Iterator<Item = i64>) {
    for d in dates {
        plan.blocs.entry(Jour(d)).or_default().push(Bloc {
            k: format!("f{d}|{cle}"),
            id: s.id.clone(),
            cours: s.cours.clone(),
            ferme: true,
            h: s.h,
            serie: Some(cle.into()),
            ..Bloc::default()
        });
    }
}

fn ranger(plan: &mut Plan) {
    plan.blocs.retain(|_, l| !l.is_empty());
}

/// Pose une série, ou la remplace si `cle` existe déjà. Un jour fait, enlevé
/// ou déplacé ne revient pas ; un jour réglé à part garde ses heures, sauf si
/// celles de la série changent.
pub fn regler(plan: &mut Plan, cle: &str, mut s: Serie, t: i64) {
    let mut gardes: BTreeMap<i64, Bloc> = BTreeMap::new();
    let mut absents: Vec<i64> = Vec::new();
    if let Some(avant) = plan.series.remove(cle) {
        absents = avant.dates(t, avant.pose.0).collect();
        for (d, l) in plan.blocs.range_mut(Jour(t)..) {
            l.retain(|b| {
                if !est_a(b, cle) {
                    return true;
                }
                absents.retain(|a| *a != d.0);
                if (s.h, &s.id, &s.cours) == (avant.h, &avant.id, &avant.cours) {
                    gardes.insert(d.0, b.clone());
                }
                false
            });
        }
    }
    s.pose = Jour(s.dernier(plan).unwrap_or(s.debut.0));
    let dates: Vec<i64> = s
        .dates(t, s.pose.0)
        .filter(|d| !absents.contains(d))
        .collect();
    poser(plan, cle, &s, dates.iter().copied());
    for (d, garde) in gardes {
        let l = plan.blocs.get_mut(&Jour(d)).into_iter().flatten();
        for b in l.filter(|b| est_a(b, cle)) {
            *b = garde.clone();
        }
    }
    plan.series.insert(cle.into(), s);
    ranger(plan);
}

/// Les séries suivent leur échéance quand sa date bouge, et s'en vont avec
/// leur dernier bloc.
pub fn suivre(plan: &mut Plan, t: i64) {
    adopter(plan, t);
    for (cle, mut s) in std::mem::take(&mut plan.series) {
        if let Some(dernier) = s.dernier(plan) {
            for (_, l) in plan.blocs.range_mut(Jour(dernier + 1)..) {
                l.retain(|b| !est_a(b, &cle));
            }
            let neuves: Vec<i64> = s.dates(t.max(s.pose.0 + 1), dernier).collect();
            poser(plan, &cle, &s, neuves.into_iter());
            s.pose = Jour(dernier);
        }
        let mut reste = plan
            .blocs
            .range(Jour(t)..)
            .flat_map(|(_, l)| l)
            .filter(|b| est_a(b, &cle));
        let (premier, autre) = (reste.next(), reste.next());
        let Some(b) = premier else { continue };
        // Un seul jour, réglé au curseur : la règle dit la même chose.
        if s.fin == Fin::Une && autre.is_none() && b.mode == Mode::Heures && b.h > 0.0 {
            s.h = b.h;
        }
        plan.series.insert(cle, s);
    }
    ranger(plan);
}

/// Des heures en plus sans règle (posées par une version d'avant, ou un bloc
/// déplacé hors de sa série) en reçoivent une.
fn adopter(plan: &mut Plan, t: i64) {
    let Plan { blocs, series, .. } = plan;
    for (d, l) in blocs.range_mut(Jour(t)..) {
        for b in l
            .iter_mut()
            .filter(|b| b.ferme && (b.serie.is_some() || b.mode == Mode::Heures))
        {
            let neuve = Serie {
                // Le travail d'un bloc « pour un cours » est choisi au calcul.
                id: b.id.clone().filter(|_| b.cours.is_none()),
                cours: b.cours.clone(),
                h: b.h,
                debut: *d,
                jours: vec![((d.0 + 3).rem_euclid(7)) as u8],
                fin: Fin::Une,
                pose: Jour(d.0 + 6),
            };
            match &b.serie {
                None => {
                    let cle = cle_neuve();
                    series.insert(cle.clone(), neuve);
                    b.serie = Some(cle);
                }
                // Une ancienne série de chaque jour : jusqu'à son dernier bloc.
                Some(cle) => {
                    let s = series.entry(cle.clone()).or_insert(Serie {
                        jours: (0..7).collect(),
                        fin: Fin::Jour(*d),
                        pose: Jour(i64::MIN),
                        ..neuve
                    });
                    if s.pose.0 == i64::MIN {
                        s.fin = Fin::Jour(*d);
                    }
                }
            }
        }
    }
    for s in series.values_mut().filter(|s| s.pose.0 == i64::MIN) {
        if let Fin::Jour(j) = s.fin {
            s.pose = j;
        }
    }
}
