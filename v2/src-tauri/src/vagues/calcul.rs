//! Le calcul des vagues d'effort : répartir le travail qui reste dans les
//! semaines, puis ranger chaque semaine en journées. Rien n'est lu ni gardé
//! ici ; tout part d'un [`Plan`].
//!
//! - Pour un examen, la vague commence basse et monte juste avant ; pour une
//!   remise, elle est plus étalée.
//! - Ce que Tristan a réglé (semaines, journées, blocs, heures en plus)
//!   l'emporte ; le reste du travail s'ajuste autour.
//! - Les autres semaines restent sous le maximum : le surplus va dans celles
//!   qui ont de la place, avant la date de chaque travail.
//! - Les révisions courtes s'ajoutent à côté du travail réparti.
//!
//! C'est le calcul de la maquette « Vagues de la session », validée le
//! 22 décembre 2026.

use std::collections::BTreeMap;

use super::modele::{quart, Bloc, Jour, Mode, Partie, Plan, Travail};
use super::plafond::{Depassement, Limite, Semaines};
use super::retours;
use crate::trimestre::Trimestre;

/// Semaines montrées au plus, à partir de la première.
const SEMAINES_MAX: usize = 40;
const SEMAINES_MIN: usize = 6;
/// Passes de l'ajustement au plus.
const PASSES_MAX: usize = 160;

/// Une révision courte, posée un jour.
#[derive(Debug, Clone, PartialEq)]
pub struct Rev {
    /// « id de l'examen|partie|7j » : 7 jours après la fin du chapitre.
    pub k: String,
    pub id: String,
    pub partie: String,
    /// Jours après la fin du chapitre.
    pub ecart: i64,
    pub h: f64,
    /// Le chapitre n'est pas fini : la date suit le plan.
    pub prevue: bool,
    /// Déplacée à la main.
    pub deplacee: bool,
    pub sautee: bool,
    /// Le jour où elle devait se faire.
    pub due: i64,
    /// Le jour où la prochaine révision serait, sans le dernier retour.
    pub sans_retour: Option<i64>,
    /// Posée en plus, parce que peu était resté à la dernière.
    pub ajoutee: bool,
}

/// Un bloc d'une journée : réglé à la main (`moi`) ou proposé.
#[derive(Debug, Clone, PartialEq)]
pub struct Prevu {
    pub k: String,
    pub id: String,
    pub h: f64,
    /// Ce que l'app proposait à sa place.
    pub b: f64,
    pub moi: bool,
    pub ferme: bool,
    pub cours: Option<String>,
    pub serie: Option<String>,
    pub mode: Mode,
    pub vise: f64,
}

/// Le résultat du calcul.
#[derive(Debug, Clone)]
pub struct Calcul {
    pub t: i64,
    /// Lundi de la première semaine montrée.
    pub debut: i64,
    pub semaines: usize,
    /// Numéro de la semaine d'aujourd'hui.
    pub w0: usize,
    /// Le plan, avec les heures en plus attribuées à leur travail.
    pub plan: Plan,
    /// Les travaux qui ont du travail à répartir (positions dans le plan).
    pub l: Vec<usize>,
    /// Heures par travail (lignes de `l`) et par semaine.
    pub x: Vec<Vec<f64>>,
    /// Dont celles réglées à la main.
    pub main: Vec<Vec<f64>>,
    /// Effet des blocs réglés, par semaine.
    pub dls: Vec<f64>,
    /// Effet des journées réglées, par semaine.
    pub dj: Vec<f64>,
    /// Heures par cours et par semaine : faites, rappels et travail prévu.
    pub couches: Vec<Vec<f64>>,
    pub total: Vec<f64>,
    /// La part de la vague qui est du retard.
    pub retard: Vec<f64>,
    pub faites: Vec<f64>,
    pub rappels: Vec<f64>,
    pub revisions: BTreeMap<i64, Vec<Rev>>,
    /// Vers quand un chapitre pas fini le sera : (id de l'examen, partie).
    pub fins: BTreeMap<(String, String), i64>,
    /// Les semaines où l'app dépasse le maximum, pour finir à temps.
    pub depassements: Vec<Depassement>,
    /// Ce qui ne rentre plus avant son échéance.
    pub manque: Vec<(String, f64)>,
}

impl Calcul {
    pub fn semaine_de(&self, d: i64) -> usize {
        ((d - self.debut).div_euclid(7)).max(0) as usize
    }

    pub fn lundi(&self, w: usize) -> i64 {
        self.debut + 7 * w as i64
    }

    pub fn travail(&self, k: usize) -> &Travail {
        &self.plan.travaux[self.l[k]]
    }

    fn rang(&self, id: &str) -> Option<usize> {
        self.l.iter().position(|&i| self.plan.travaux[i].id == id)
    }

    /// Heures des rappels d'un jour.
    pub fn heures_rappels(&self, d: i64) -> f64 {
        self.revisions
            .get(&d)
            .map_or(0.0, |r| r.iter().map(|r| r.h).sum())
    }

    /// Effet des blocs réglés d'un jour sur ses heures.
    pub fn en_plus(&self, d: i64) -> f64 {
        vivants(&self.plan, d).map(|b| b.h - b.b).sum()
    }

    /// Le moins d'heures possible un jour : ce qui est fait, réglé ou rappelé.
    pub fn minimum_du_jour(&self, d: i64) -> f64 {
        self.plan.heures_faites(d)
            + self.heures_rappels(d)
            + vivants(&self.plan, d).map(|b| b.h).sum::<f64>()
    }

    /// Ce bloc ne fait que garder la proposition du jour (« − » le pose) : il
    /// peut encore céder, si le travail peut attendre un autre jour.
    pub fn cede(&self, d: i64, b: &Bloc) -> bool {
        !b.ferme
            && b.h > 0.0
            && b.h == b.b
            && b.id
                .as_ref()
                .and_then(|id| self.plan.travail(id))
                .is_some_and(|i| i.fin() > d + 1)
    }

    /// Jusqu'où une journée peut baisser quand on la tire.
    pub fn plancher_du_jour(&self, d: i64) -> f64 {
        let cede: f64 = vivants(&self.plan, d)
            .filter(|b| self.cede(d, b))
            .map(|b| b.h)
            .sum();
        self.minimum_du_jour(d) - cede
    }

    /// Le moins d'heures possible une semaine.
    pub fn minimum_de_la_semaine(&self, w: usize) -> f64 {
        self.faites[w] + self.rappels[w] + self.main.iter().map(|m| m[w]).sum::<f64>()
    }

    /// Heures d'une journée : faites, rappels et blocs.
    pub fn heures_du_jour(&self, d: i64, journees: &BTreeMap<i64, Vec<Prevu>>) -> f64 {
        self.plan.heures_faites(d)
            + self.heures_rappels(d)
            + journees
                .get(&d)
                .map_or(0.0, |b| b.iter().map(|b| b.h).sum())
    }

    /// Les blocs d'une journée.
    pub fn journee(&self, d: i64) -> Vec<Prevu> {
        if d < self.t {
            return Vec::new();
        }
        self.ranger(self.semaine_de(d))
            .remove(&d)
            .unwrap_or_default()
    }

    /// Heures prévues pour ce travail avant ce bloc.
    pub fn avant(&self, d: i64, k: &str, id: &str) -> f64 {
        let Some(rang) = self.rang(id) else {
            return 0.0;
        };
        let w = self.semaine_de(d);
        let mut h: f64 = self.x[rang][self.w0.min(w)..w].iter().sum();
        for (e, blocs) in self.ranger(w) {
            if e > d {
                break;
            }
            for b in blocs {
                if e == d && b.k == k {
                    return h;
                }
                if b.id == id {
                    h += b.h;
                }
            }
        }
        h
    }
}

fn vivants(plan: &Plan, d: i64) -> impl Iterator<Item = &Bloc> {
    plan.blocs
        .get(&Jour(d))
        .into_iter()
        .flatten()
        .filter(|b| !b.dort)
}

/// Quand le travail d'une échéance commence : cinq semaines avant un examen
/// (mais pas avant l'examen précédent du cours), deux ou quatre semaines
/// avant une remise.
pub fn debut_du_travail(plan: &Plan, i: &Travail) -> i64 {
    use crate::calendar::Sorte::*;
    let avance = match i.sorte {
        Examen => 35,
        Quiz | Devoir | Tp | Labo | Presentation | Autre => 14,
        Rapport => 21,
        Projet | Etape => 28,
    };
    let depart = i.date.0 - avance;
    if i.sorte != Examen {
        return depart;
    }
    plan.travaux
        .iter()
        .filter(|z| {
            z.sorte == Examen && z.cours == i.cours && z.date < i.date && !z.absent && !z.retire
        })
        .map(|z| z.date.0 + 1)
        .fold(depart, i64::max)
}

/// Donne à chaque bloc d'heures en plus « pour un cours » le prochain
/// travail de ce cours qui a encore quelque chose à avancer. Ce qui est dû
/// cette semaine-là est déjà prévu : les heures en plus prennent d'abord de
/// l'avance sur la suite, sinon la journée ne grossirait pas.
fn attribuer_les_heures_en_plus(plan: &mut Plan, t: i64) {
    let mut libre: Vec<f64> = plan
        .travaux
        .iter()
        .map(|i| if i.actif(t) { i.reste() } else { 0.0 })
        .collect();
    let Plan { travaux, blocs, .. } = plan;
    for (_, l) in blocs.range(Jour(t)..) {
        for b in l.iter().filter(|b| !b.ferme) {
            if let Some(i) = travaux
                .iter()
                .position(|i| Some(&i.id) == b.id.as_ref() && i.actif(t))
            {
                libre[i] -= b.h;
            }
        }
    }
    for (d, l) in blocs.range_mut(Jour(t)..) {
        for b in l.iter_mut().filter(|b| b.ferme) {
            let choisi = travaux
                .iter()
                .enumerate()
                .filter(|(n, i)| {
                    i.actif(t)
                        && d.0 < i.fin()
                        && libre[*n] >= 0.25
                        && match &b.cours {
                            Some(c) => i.cours.as_deref().unwrap_or("") == c,
                            None => Some(&i.id) == b.id.as_ref(),
                        }
                })
                .min_by_key(|(_, i)| {
                    let du_cette_semaine = b.cours.is_some() && i.fin() <= d.lundi().0 + 7;
                    (du_cette_semaine, i.date)
                })
                .map(|(n, _)| n);
            b.dort = choisi.is_none();
            if let Some(n) = choisi {
                b.id = Some(travaux[n].id.clone());
                libre[n] -= b.h;
            }
        }
    }
}

/// Note le jour où chaque chapitre a été fini, d'après les séances notées.
pub fn dater(plan: &mut Plan, t: i64) {
    let Plan { travaux, faits, .. } = plan;
    for i in travaux.iter_mut().filter(|i| i.examen()) {
        let id = i.id.clone();
        for s in i.parties.iter_mut().filter(|s| s.est_un_chapitre()) {
            if s.p < 100.0 {
                s.fini = None;
                continue;
            }
            let mut gagne = 0.0;
            let mut dernier = None;
            for (d, l) in faits.iter() {
                for a in l.iter().filter(|f| f.id == id).flat_map(|f| &f.avances) {
                    if a.partie == s.nom {
                        gagne += a.v;
                        dernier = Some(*d);
                    }
                }
            }
            s.fini = match dernier {
                Some(d) if gagne >= 99.0 => Some(d),
                _ => s.fini.or(Some(Jour(t))),
            };
        }
    }
}

/// « id|partie|7j ». Une révision posée en plus prend, à la place des jours, le
/// jour de celle qu'elle suit : bien plus grand que tout nombre de jours permis.
pub fn cle_de_revision(id: &str, partie: &str, ecart: i64) -> String {
    format!("{id}|{partie}|{ecart}j")
}

/// « id|partie|7j », dans l'autre sens.
pub fn lire_cle_de_revision(k: &str) -> Option<(&str, &str, i64)> {
    let (id, reste) = k.split_once('|')?;
    let (partie, ecart) = reste.rsplit_once('|')?;
    Some((id, partie, ecart.strip_suffix('j')?.parse().ok()?))
}

/// Répartit le travail qui reste dans les semaines.
pub fn repartir(plan: &Plan, t: i64) -> Calcul {
    let mut plan = plan.clone();
    plan.ranger_les_cours();
    dater(&mut plan, t);
    attribuer_les_heures_en_plus(&mut plan, t);

    // La fenêtre : du premier jour noté à la dernière échéance, sans remonter
    // avant la session d'université courante. Ce qui est noté avant reste dans
    // le plan. Le premier jour d'une session, hier se voit encore.
    let premier = [plan.faits.keys().next(), plan.manques.keys().next()]
        .into_iter()
        .flatten()
        .fold(t, |a, d| a.min(d.0));
    let session = Trimestre::du_jour(Jour(t)).debut().0.min(t - 1);
    let debut = Jour(premier.max(session)).lundi().0;
    let lundi = Jour(t).lundi().0;
    let derniere = plan
        .travaux
        .iter()
        .filter(|i| i.actif(t))
        .map(|i| i.date.0)
        .fold(t, i64::max);
    let nb = (((derniere - debut) / 7 + 1) as usize).clamp(SEMAINES_MIN, SEMAINES_MAX);
    let w0 = ((t - debut) / 7) as usize;
    let sem = |d: i64| ((d - debut).div_euclid(7)).clamp(0, nb as i64 - 1) as usize;
    let dedans = |d: i64| d >= debut && d < debut + 7 * nb as i64;
    let zero = || vec![0.0f64; nb];
    let nc = plan.cours.len().max(1);

    let l: Vec<usize> = (0..plan.travaux.len())
        .filter(|&i| {
            let i = &plan.travaux[i];
            i.actif(t) && dedans(i.date.0) && i.reste() > 0.01
        })
        .collect();

    let mut faites_c = vec![zero(); nc];
    for (d, liste) in plan.faits.iter().filter(|(d, _)| dedans(d.0)) {
        for f in liste {
            if let Some(i) = plan.travail(&f.id) {
                faites_c[plan.numero(i)][sem(d.0)] += f.h;
            }
        }
    }
    let faites: Vec<f64> = (0..nb)
        .map(|w| faites_c.iter().map(|c| c[w]).sum())
        .collect();

    // Ce que les réglages à la main changent, par travail et par semaine.
    let mut dl = vec![zero(); l.len()];
    let mut main = vec![zero(); l.len()];
    for d in plan.blocs.range(Jour(t)..).map(|(d, _)| d.0) {
        if !dedans(d) {
            continue;
        }
        for b in vivants(&plan, d) {
            let k = l
                .iter()
                .position(|&i| Some(&plan.travaux[i].id) == b.id.as_ref());
            if let Some(k) = k {
                dl[k][sem(d)] += b.h - b.b;
                main[k][sem(d)] += b.h;
            }
        }
    }
    let mut dj = zero();
    for (d, c) in plan.cibles.range(Jour(t)..) {
        if dedans(d.0) {
            dj[sem(d.0)] += c.h - c.b;
        }
    }

    // La forme naturelle de chaque vague.
    let mut q: Vec<f64> = l
        .iter()
        .enumerate()
        .map(|(k, &i)| {
            let moins: f64 = dl[k].iter().map(|v| v.min(0.0)).sum();
            (plan.travaux[i].reste() - moins).max(0.0)
        })
        .collect();
    let base: Vec<Vec<f64>> = l
        .iter()
        .enumerate()
        .map(|(k, &n)| {
            let i = &plan.travaux[n];
            let mut r = zero();
            let fin = i.fin();
            let commence = debut_du_travail(&plan, i);
            for (w, v) in r.iter_mut().enumerate().skip(w0) {
                let lun = debut + 7 * w as i64;
                let a = t.max(lun);
                let b = fin.min(lun + 7);
                let mut jours = (b - a) as f64;
                if w == w0 && fin <= t {
                    jours = 0.3;
                }
                if jours <= 0.0 {
                    continue;
                }
                let ouverts = (b - a.max(commence)).max(0) as f64;
                let avant = ((fin as f64 - (a + b) as f64 / 2.0) / 7.0).max(0.0);
                let mut g = if i.examen() {
                    0.1 + 2.4 * (-avant / 0.6).exp()
                } else {
                    0.6 + 0.7 * (-avant).exp()
                };
                let pres = (-((w - w0) as f64) / 1.2).exp();
                match i.effort {
                    super::modele::Effort::Plus => g *= 1.0 + 0.9 * pres,
                    super::modele::Effort::Moins => g *= 1.0 - 0.5 * pres,
                    super::modele::Effort::Normal => {}
                }
                *v = (ouverts + 0.004 * jours) * g;
            }
            let s: f64 = r.iter().sum();
            if s > 0.0 {
                r.iter_mut().for_each(|v| *v *= q[k] / s);
            }
            // Des heures ajoutées une semaine allègent d'abord les semaines
            // d'après.
            for w in (w0..nb).rev() {
                let mut m = dl[k][w].max(0.0);
                let zones: [std::ops::Range<usize>; 3] = [w + 1..nb, w..w + 1, 0..w];
                for z in zones {
                    let tas: f64 = r[z.clone()].iter().sum();
                    if m < 0.001 || tas < 0.001 {
                        continue;
                    }
                    let u = m.min(tas);
                    r[z].iter_mut().for_each(|v| *v *= 1.0 - u / tas);
                    m -= u;
                }
            }
            q[k] = r.iter().sum();
            r
        })
        .collect();

    // Tenir les heures voulues d'une semaine, et des limites, sans changer le
    // total de chaque travail (ajustement proportionnel itéré).
    let dates: Vec<i64> = l.iter().map(|&i| plan.travaux[i].fin()).collect();
    let colonne = |x: &[Vec<f64>], w: usize| x.iter().map(|r| r[w]).sum::<f64>();
    let ajuster = |voulues: &[(usize, f64)], limites: &[Limite]| {
        let mut x = base.clone();
        for _ in 0..PASSES_MAX {
            let mut tenu = voulues.is_empty();
            for l in limites {
                let s = l.somme(&x);
                if s > l.h + 0.01 {
                    l.qui.iter().for_each(|&k| x[k][l.w] *= l.h / s);
                    tenu = false;
                }
            }
            if tenu {
                break;
            }
            for &(w, h) in voulues {
                let s = colonne(&x, w);
                if s > 0.0 {
                    x.iter_mut().for_each(|r| r[w] *= h.max(1e-6) / s);
                }
            }
            for (k, r) in x.iter_mut().enumerate() {
                let s: f64 = r.iter().sum();
                if s > 1e-9 {
                    r.iter_mut().for_each(|v| *v *= q[k] / s);
                }
            }
        }
        for &(w, h) in voulues {
            let s = colonne(&x, w);
            if s > h {
                x.iter_mut().for_each(|r| r[w] *= h / s);
            }
        }
        x
    };
    // Si une semaine dépasse le maximum, elle cède aux autres. `jours` : les
    // limites déjà connues, si on sait que ça déborde.
    let resoudre = |voulues: &[(usize, f64)], rv: &[f64], jours: Option<Vec<Limite>>| {
        let prises: Vec<f64> = faites.iter().zip(rv).map(|(f, r)| f + r).collect();
        let mut reglees = vec![None; nb];
        voulues.iter().for_each(|&(w, h)| reglees[w] = Some(h));
        if jours.is_none() {
            let x = ajuster(voulues, &[]);
            let trop = |w: usize| colonne(&x, w) + prises[w] > plan.max + 0.01;
            if !(w0..nb).any(|w| reglees[w].is_none() && trop(w)) {
                return (x, None);
            }
        }
        let semaines = Semaines {
            t,
            debut,
            w0,
            max: plan.max,
            prises,
            voulues: reglees,
            fins: &dates,
            heures: &q,
            base: &base,
        };
        let (plus, mut limites) = semaines.limites();
        limites.extend(jours.into_iter().flatten());
        (ajuster(voulues, &limites), Some(plus))
    };
    let calculer = |rv: &[f64]| {
        let tirees: Vec<(usize, f64)> = plan
            .semaines
            .iter()
            .filter(|(d, _)| d.0 >= lundi && dedans(d.0))
            .map(|(d, h)| {
                let w = sem(d.0);
                (w, (h + dj[w] - faites[w] - rv[w]).max(0.0))
            })
            .collect();
        let (mut x, mut plus) = resoudre(&tirees, rv, None);
        let mut toutes = tirees.clone();
        for (w, ecart) in dj.iter().enumerate().skip(w0) {
            if !tirees.iter().any(|v| v.0 == w) && ecart.abs() > 0.01 {
                toutes.push((w, (colonne(&x, w) + ecart).max(0.0)));
            }
        }
        if toutes.len() > tirees.len() {
            // Des heures ajoutées un jour vont à ce qui peut encore s'y faire.
            let jours = plus.is_some().then(|| {
                let mut ajoutees = zero();
                let mut limites = Vec::new();
                let plus_longs = plan.cibles.range(Jour(t)..).filter(|(_, c)| c.h > c.b);
                for (d, c) in plus_longs.filter(|(d, _)| dedans(d.0)) {
                    let w = sem(d.0);
                    let qui = (0..l.len()).filter(|&k| dates[k] <= d.0).collect();
                    let mut limite = Limite { w, qui, h: 0.0 };
                    limite.h = limite.somme(&x) + ajoutees[w];
                    limites.push(limite);
                    ajoutees[w] += c.h - c.b;
                }
                limites
            });
            let (autre, encore) = resoudre(&toutes, rv, jours);
            x = autre;
            plus = plus.filter(|p| !p.is_empty()).or(encore);
        }
        for (k, r) in x.iter_mut().enumerate() {
            for (w, v) in r.iter_mut().enumerate() {
                *v = (*v + dl[k][w]).max(main[k][w]).max(0.0);
            }
        }
        (x, plus.unwrap_or_default())
    };

    let (mut x, mut depassements) = calculer(&zero());
    let fenetre = Fenetre {
        t,
        debut,
        nb,
        w0,
        l: &l,
        x: &x,
    };
    let fins = fins_des_examens(&plan, &fenetre);
    let revisions = revisions(&plan, &fins, t);
    let mut rappels_c = vec![zero(); nc];
    let mut rappels = zero();
    for (d, liste) in revisions.iter().filter(|(d, _)| dedans(**d)) {
        for r in liste {
            let c = plan.travail(&r.id).map_or(0, |i| plan.numero(i));
            rappels_c[c][sem(*d)] += r.h;
            rappels[sem(*d)] += r.h;
        }
    }
    if rappels.iter().any(|&h| h > 0.0) {
        (x, depassements) = calculer(&rappels);
    }

    let manque = l
        .iter()
        .enumerate()
        .map(|(k, &i)| {
            let i = &plan.travaux[i];
            (i.id.clone(), i.reste() - x[k].iter().sum::<f64>())
        })
        .filter(|m| m.1 >= 0.4)
        .collect();
    let mut couches = faites_c;
    for (c, couche) in couches.iter_mut().enumerate() {
        for (w, v) in couche.iter_mut().enumerate() {
            *v += rappels_c[c][w];
        }
    }
    let mut retard = zero();
    for (k, &n) in l.iter().enumerate() {
        let i = &plan.travaux[n];
        let c = plan.numero(i);
        let part = (i.retard / i.reste().max(0.01)).min(1.0);
        for w in 0..nb {
            couches[c][w] += x[k][w];
            retard[w] += x[k][w] * part;
        }
    }
    let total = (0..nb)
        .map(|w| couches.iter().map(|c| c[w]).sum())
        .collect();
    let dls = (0..nb).map(|w| dl.iter().map(|d| d[w]).sum()).collect();
    Calcul {
        t,
        debut,
        semaines: nb,
        w0,
        plan,
        l,
        x,
        main,
        dls,
        dj,
        couches,
        total,
        retard,
        faites,
        rappels,
        revisions,
        fins,
        depassements,
        manque,
    }
}

struct Fenetre<'a> {
    t: i64,
    debut: i64,
    nb: usize,
    w0: usize,
    l: &'a [usize],
    x: &'a [Vec<f64>],
}

/// Les révisions courtes : 2, 7 et 21 jours (ou ceux que Tristan a choisis,
/// pour un cours ou un chapitre aussi) après la fin d'un chapitre,
/// jusqu'au dernier examen du cours.
fn revisions(
    plan: &Plan,
    fins: &BTreeMap<(String, String), i64>,
    t: i64,
) -> BTreeMap<i64, Vec<Rev>> {
    let mut poses: BTreeMap<i64, Vec<Rev>> = BTreeMap::new();
    if !plan.retention.active {
        return poses;
    }
    let examens: Vec<&Travail> = plan
        .travaux
        .iter()
        .filter(|i| i.examen() && !i.retire && !i.absent)
        .collect();
    let dernier_du_cours = |i: &Travail| {
        examens
            .iter()
            .filter(|z| z.cours == i.cours)
            .map(|z| z.date.0)
            .max()
            .unwrap_or(-1)
    };
    let faites = retours::dernieres(plan);
    let mut en_retard: Vec<(i64, Rev)> = Vec::new();
    for i in &examens {
        let dernier = dernier_du_cours(i);
        for s in i.parties.iter().filter(|s| s.est_un_chapitre()) {
            let prevu = || fins.get(&(i.id.clone(), s.nom.clone())).copied();
            let Some(fin) = s.fini.map(|d| d.0).or_else(prevu) else {
                continue;
            };
            // `n` : ce que dit la clé ; `jour` : sa date, si rien ne la change.
            let poser = |n: i64, jour: i64| {
                let k = cle_de_revision(&i.id, &s.nom, n);
                let change = plan.rappels.get(&k).cloned().unwrap_or_default();
                let due = change.jour.map_or(jour, |d| d.0);
                let trop_tard = change.ajoute.is_some_and(|d| due < d.0);
                (!change.fait && !trop_tard && due <= dernier).then(|| Rev {
                    k,
                    id: i.id.clone(),
                    partie: s.nom.clone(),
                    ecart: jour - fin,
                    h: plan.retention.h,
                    prevue: s.fini.is_none(),
                    deplacee: change.jour.is_some(),
                    sautee: change.saute,
                    due,
                    sans_retour: None,
                    ajoutee: false,
                })
            };
            let ecarts = plan.retention.ecarts_de(i, &s.nom).iter();
            let mut siennes: Vec<Rev> = ecarts.filter_map(|&e| poser(e, fin + e)).collect();
            // D'avant la fin du chapitre (il a été repris depuis) : rien à en tirer.
            let faite = faites.get(&(i.id.as_str(), s.nom.as_str()));
            if let Some(&faite) = faite.filter(|f| s.fini.is_some_and(|fini| fini.0 <= f.jour)) {
                siennes = retours::suivre(siennes, faite, |jour| {
                    let r = poser(faite.jour, jour)?;
                    Some(Rev { ajoutee: true, ..r })
                });
            }
            let mut manquee: Option<Rev> = None;
            for r in siennes {
                if r.sautee || r.due > dernier {
                    continue;
                }
                if r.due < t {
                    // Plusieurs manquées pour un chapitre : une seule revient.
                    manquee = Some(r);
                } else {
                    poses.entry(r.due).or_default().push(r);
                }
            }
            if let Some(r) = manquee {
                en_retard.push((dernier, r));
            }
        }
    }
    // Celles qu'on a manquées reviennent, deux par jour au plus.
    en_retard.retain(|(dernier, _)| *dernier >= t);
    en_retard.sort_by_key(|(_, r)| std::cmp::Reverse(r.due));
    for (n, (dernier, r)) in en_retard.into_iter().enumerate() {
        let d = dernier.min(t + n as i64 / 2);
        poses.entry(d).or_default().push(r);
    }
    poses
}

fn fins_des_examens(plan: &Plan, f: &Fenetre) -> BTreeMap<(String, String), i64> {
    let examens = (f.l.iter().zip(f.x)).filter(|(&n, _)| plan.travaux[n].examen());
    examens
        .flat_map(|(&n, x)| {
            let i = &plan.travaux[n];
            let fins = fins_prevues(i, x, f).into_iter();
            fins.map(move |(nom, d)| ((i.id.clone(), nom), d))
        })
        .collect()
}

/// Vers quand chaque chapitre pas fini le sera, d'après le plan.
fn fins_prevues(i: &Travail, x: &[f64], f: &Fenetre) -> BTreeMap<String, i64> {
    let mut fins = BTreeMap::new();
    let mut besoin = 0.0;
    for s in i.suite() {
        besoin += s.h * (1.0 - s.p / 100.0) * i.effort.facteur();
        if !s.est_un_chapitre() {
            continue;
        }
        let mut cumul = 0.0;
        for (w, &v) in x.iter().enumerate().take(f.nb).skip(f.w0) {
            if v > 0.0 && cumul + v >= besoin - 0.01 {
                let lun = f.debut + 7 * w as i64;
                let a = f.t.max(lun);
                let b = i.fin().min(lun + 7);
                let n = ((besoin - cumul) / v * (b - a) as f64 - 0.001).floor() as i64;
                fins.insert(s.nom.clone(), (b - 1).min(a.max(a + n)));
                break;
            }
            cumul += v;
        }
    }
    fins
}

/// Les parties qui se font pendant `h` heures, après `avant` heures d'avance.
pub fn quoi_faire(i: &Travail, h: f64, avant: f64) -> Vec<&Partie> {
    let mut saute = avant / i.effort.facteur();
    let mut reste = h / i.effort.facteur();
    let suite = i.suite();
    let mut q = Vec::new();
    for s in &suite {
        let mut m = s.h * (1.0 - s.p / 100.0);
        let u = m.min(saute);
        saute -= u;
        m -= u;
        if m < 0.05 {
            continue;
        }
        if reste < 0.12 {
            break;
        }
        q.push(*s);
        reste -= m;
    }
    if q.is_empty() {
        q.extend(suite.last().copied());
    }
    q
}

/// Le % au début et à la fin d'un bloc.
pub fn de_a(i: &Travail, h: f64, avant: f64) -> (f64, f64) {
    let de = (i.fait() + avant * i.par_heure()).min(100.0);
    (de.round(), (de + h * i.par_heure()).min(100.0).round())
}

/// Les parties qui avancent si on y met `h` heures : leur nouveau %. Une
/// partie qui suit LearnHarness prend sa part des heures, mais son % reste
/// celui que LearnHarness dit.
pub fn simuler(i: &Travail, h: f64) -> BTreeMap<String, f64> {
    let mut reste = h / i.effort.facteur();
    let mut avance = BTreeMap::new();
    for s in i.suite() {
        if reste < 0.01 {
            break;
        }
        let u = (s.h * (1.0 - s.p / 100.0)).min(reste);
        reste -= u;
        let mut p = (s.p + u / s.h * 100.0).round().min(100.0);
        if p >= 98.0 {
            p = 100.0;
        }
        if p > s.p && !s.suit_learnharness() {
            avance.insert(s.nom.clone(), p);
        }
    }
    avance
}

/// Ajoute des heures proposées à une journée (un seul bloc proposé par
/// travail et par jour).
fn poser(journee: &mut Vec<Prevu>, id: &str, d: i64, h: f64) {
    if let Some(b) = journee.iter_mut().find(|b| b.id == id && !b.moi) {
        b.h = quart(b.h + h);
        return;
    }
    journee.push(Prevu {
        k: format!("a{d}|{id}"),
        id: id.to_string(),
        h,
        b: h,
        moi: false,
        ferme: false,
        cours: None,
        serie: None,
        mode: Mode::Heures,
        vise: 0.0,
    });
}

impl Calcul {
    /// Range une semaine en journées : d'abord les blocs réglés à la main,
    /// puis ceux que l'app propose (30 minutes au moins, trois travaux par
    /// jour au plus, en gros).
    pub fn ranger(&self, w: usize) -> BTreeMap<i64, Vec<Prevu>> {
        if w < self.w0 || w >= self.semaines {
            return BTreeMap::new();
        }
        let t = self.t;
        let jours: Vec<i64> = (t.max(self.lundi(w))..self.lundi(w) + 7).collect();
        let mut journees: Vec<Vec<Prevu>> = jours.iter().map(|&d| self.mes_blocs(d)).collect();
        self.proposer(w, &jours, &mut journees);
        jours.into_iter().zip(journees).collect()
    }

    /// Les blocs réglés à la main d'un jour.
    fn mes_blocs(&self, d: i64) -> Vec<Prevu> {
        vivants(&self.plan, d)
            .filter(|b| b.h > 0.0)
            .filter_map(|b| {
                let id = b.id.clone()?;
                self.rang(&id)?;
                Some(Prevu {
                    k: b.k.clone(),
                    id,
                    h: b.h,
                    b: b.b,
                    moi: true,
                    ferme: b.ferme,
                    cours: b.cours.clone(),
                    serie: b.serie.clone(),
                    mode: b.mode,
                    vise: b.vise,
                })
            })
            .collect()
    }

    /// Ce travail peut-il se faire ce jour-là ? Pas après son échéance, ni un
    /// jour où il est déjà réglé à la main.
    fn permis(&self, k: usize, d: i64) -> bool {
        let i = self.travail(k);
        (d < i.fin() || (d == self.t && i.fin() <= self.t))
            && !self
                .plan
                .blocs
                .get(&Jour(d))
                .into_iter()
                .flatten()
                .any(|b| !b.ferme && b.id.as_ref() == Some(&i.id))
    }

    /// Complète les journées d'une semaine avec les blocs proposés.
    fn proposer(&self, w: usize, jours: &[i64], journees: &mut [Vec<Prevu>]) {
        let t = self.t;
        let (n, nj) = (self.l.len(), jours.len());
        let libre: Vec<f64> = (0..n)
            .map(|k| (self.x[k][w] - self.main[k][w]).max(0.0))
            .collect();
        let total = quart(libre.iter().sum());
        let mut ordre: Vec<usize> = (0..n).filter(|&k| libre[k] >= 0.3).collect();
        ordre.sort_by(|&a, &b| libre[b].total_cmp(&libre[a]));
        if ordre.is_empty() {
            match (0..n).max_by(|&a, &b| libre[a].total_cmp(&libre[b])) {
                Some(k) if total >= 0.25 => ordre.push(k),
                _ => return,
            }
        }

        // Des quarts d'heure entiers, sans changer le total de la semaine.
        let mut q = vec![0.0f64; n];
        for &k in &ordre {
            q[k] = (libre[k] * 4.0).floor() / 4.0;
        }
        let mut m = quart(total - q.iter().sum::<f64>());
        let mut arrondi = ordre.clone();
        arrondi.sort_by(|&a, &b| (libre[b] - q[b]).total_cmp(&(libre[a] - q[a])));
        let mut tour = 0;
        while m >= 0.25 {
            let liste = if tour < arrondi.len() {
                &arrondi
            } else {
                &ordre
            };
            q[liste[tour % ordre.len()]] += 0.25;
            m -= 0.25;
            tour += 1;
        }

        let (charge, part) = self.niveler(jours, &ordre, &q);

        // Des parts du jour aux blocs d'au moins 30 minutes.
        let mut du = vec![0.0f64; n];
        let mut report = 0.0;
        for (j, &d) in jours.iter().enumerate() {
            report += charge[j];
            for &k in &ordre {
                du[k] += part[k][j];
            }
            let mut c = quart(report);
            let candidats = |q: &[f64]| -> Vec<usize> {
                ordre
                    .iter()
                    .copied()
                    .filter(|&k| q[k] >= 0.25 && self.permis(k, d))
                    .collect()
            };
            // Dernier jour possible : tout ce qui reste.
            for k in candidats(&q) {
                if !jours[j + 1..].iter().any(|&e| self.permis(k, e)) {
                    let h = q[k];
                    poser(&mut journees[j], &self.travail(k).id, d, h);
                    q[k] = 0.0;
                    du[k] -= h;
                    c -= h;
                    report -= h;
                }
            }
            let vus = candidats(&q);
            let dus: Vec<usize> = vus.iter().copied().filter(|&k| du[k] >= 0.2).collect();
            let assez = !dus.is_empty() && dus.iter().map(|&k| q[k]).sum::<f64>() >= c - 0.25;
            let deja = |id: &str| {
                d == t
                    && self
                        .plan
                        .faits
                        .get(&Jour(d))
                        .into_iter()
                        .flatten()
                        .any(|f| f.id == id)
            };
            let mut choix: Vec<(usize, f64)> = (if assez { dus } else { vus })
                .into_iter()
                .map(|k| {
                    let i = self.travail(k);
                    let repos = if deja(&i.id) { 0.3 } else { 1.0 };
                    (k, du[k].max(0.01) * i.effort.facteur() * repos)
                })
                .collect();
            choix.sort_by(|a, b| b.1.total_cmp(&a.1));
            let mut combien = (c / 0.75).round().min((c / 0.5).floor()).clamp(1.0, 3.0) as usize;
            while c >= 0.25 && !choix.is_empty() {
                if c < 0.5 {
                    // Trop court pour un bloc : on allonge un travail du jour.
                    let allonge = journees[j]
                        .iter()
                        .filter(|b| !b.moi)
                        .filter_map(|b| self.rang(&b.id))
                        .filter(|&k| q[k] >= c)
                        .max_by(|&a, &b| q[a].total_cmp(&q[b]));
                    let seul = choix[0].0;
                    // Une journée réglée à la main garde ses 15 minutes : sans
                    // ça, elles partiraient au lendemain.
                    let voulu = self.plan.cibles.contains_key(&Jour(d));
                    if let Some(k) = allonge.or((voulu || q[seul] == 0.25).then_some(seul)) {
                        poser(&mut journees[j], &self.travail(k).id, d, 0.25);
                        q[k] = quart(q[k] - 0.25);
                        du[k] -= 0.25;
                        report -= 0.25;
                    }
                    break;
                }
                let groupe: Vec<(usize, f64)> = choix.drain(..combien.min(choix.len())).collect();
                let somme: f64 = groupe.iter().map(|v| v.1).sum();
                let mut u = c;
                for (g, &(k, p)) in groupe.iter().enumerate() {
                    let suivants = (groupe.len() - 1 - g) as f64;
                    let mut h = if suivants == 0.0 {
                        u
                    } else {
                        quart(c * p / somme).max(0.5)
                    };
                    h = h.min((u - 0.5 * suivants).max(0.5)).min(u).min(q[k]);
                    if q[k] - h < 0.5 && q[k] - h > 0.0 && q[k] <= u {
                        h = q[k];
                    }
                    h = quart(h);
                    if h >= 0.25 {
                        poser(&mut journees[j], &self.travail(k).id, d, h);
                        q[k] = quart(q[k] - h);
                        du[k] -= h;
                        u -= h;
                    }
                }
                report -= c - u;
                c = u;
                combien = 1;
            }
        }
        // Les restes, dans la journée la moins chargée.
        let heures = |b: &[Prevu]| b.iter().map(|b| b.h).sum::<f64>();
        for &k in &ordre {
            while q[k] >= 0.25 {
                let permis: Vec<usize> = (0..nj).filter(|&j| self.permis(k, jours[j])).collect();
                let libres: Vec<usize> = permis
                    .iter()
                    .copied()
                    .filter(|&j| !self.plan.cibles.contains_key(&Jour(jours[j])))
                    .collect();
                let choix = if libres.is_empty() { permis } else { libres };
                let Some(j) = choix
                    .into_iter()
                    .min_by(|&a, &b| heures(&journees[a]).total_cmp(&heures(&journees[b])))
                else {
                    break;
                };
                let h = q[k].min(1.0);
                poser(&mut journees[j], &self.travail(k).id, jours[j], h);
                q[k] = quart(q[k] - h);
            }
        }
    }

    /// Répartit les heures de chaque travail pour égaliser les journées :
    /// ceux qui ont le moins de jours possibles d'abord, les autres comblent
    /// les creux. Une journée réglée à la main prend ensuite un peu de chaque
    /// travail aux autres jours, ou leur en rend.
    fn niveler(&self, jours: &[i64], ordre: &[usize], q: &[f64]) -> (Vec<f64>, Vec<Vec<f64>>) {
        let nj = jours.len();
        let socle: Vec<f64> = jours
            .iter()
            .map(|&d| {
                vivants(&self.plan, d).map(|b| b.b).sum::<f64>()
                    + self.heures_rappels(d)
                    + if d == self.t {
                        self.plan.heures_faites(d)
                    } else {
                        0.0
                    }
            })
            .collect();
        let ouverts =
            |k: usize| -> Vec<usize> { (0..nj).filter(|&j| self.permis(k, jours[j])).collect() };
        let mut charge = vec![0.0f64; nj];
        let mut part = vec![vec![0.0f64; nj]; self.l.len()];
        let mut serres = ordre.to_vec();
        serres.sort_by_key(|&k| ouverts(k).len());
        for k in serres {
            let ouverts = ouverts(k);
            if ouverts.is_empty() {
                continue;
            }
            let pris = |j: usize, niveau: f64| (niveau - socle[j] - charge[j]).max(0.0);
            let (mut bas, mut haut) = (0.0, 99.0);
            for _ in 0..40 {
                let c = (bas + haut) / 2.0;
                if ouverts.iter().map(|&j| pris(j, c)).sum::<f64>() < q[k] {
                    bas = c;
                } else {
                    haut = c;
                }
            }
            let parts: Vec<f64> = ouverts.iter().map(|&j| pris(j, haut)).collect();
            let manque = q[k] - parts.iter().sum::<f64>();
            let ajout = if manque > 0.01 {
                manque / ouverts.len() as f64
            } else {
                0.0
            };
            for (&j, v) in ouverts.iter().zip(&parts) {
                charge[j] += v + ajout;
                part[k][j] = v + ajout;
            }
        }

        let voulue = |j: usize| {
            self.plan
                .cibles
                .get(&Jour(jours[j]))
                .map(|c| c.h.max(socle[j]))
        };
        let fixes: Vec<usize> = (0..nj).filter(|&j| voulue(j).is_some()).collect();
        for &f in &fixes {
            let ecart = voulue(f).unwrap_or(0.0) - socle[f] - charge[f];
            // Les échanges possibles : (travail, autre jour).
            let mut paires: Vec<(usize, usize)> = Vec::new();
            for &k in ordre.iter().filter(|&&k| self.permis(k, jours[f])) {
                paires.extend(
                    ouverts(k)
                        .into_iter()
                        .filter(|j| !fixes.contains(j))
                        .map(|j| (k, j)),
                );
            }
            let mut echanges: Vec<(usize, usize, f64)> = Vec::new();
            if ecart > 0.0 {
                let dispo: f64 = paires.iter().map(|&(k, j)| part[k][j]).sum();
                if dispo > 0.0 {
                    let r = (ecart / dispo).min(1.0);
                    echanges.extend(paires.iter().map(|&(k, j)| (k, j, part[k][j] * r)));
                }
            } else if ecart < 0.0 && charge[f] > 0.0 {
                let r = (-ecart / charge[f]).min(1.0);
                for &k in ordre {
                    let autres: Vec<usize> =
                        paires.iter().filter(|p| p.0 == k).map(|p| p.1).collect();
                    let h = part[k][f] * r / autres.len().max(1) as f64;
                    echanges.extend(autres.into_iter().map(|j| (k, j, -h)));
                }
            }
            for (k, j, h) in echanges {
                part[k][j] -= h;
                part[k][f] += h;
                charge[j] -= h;
                charge[f] += h;
            }
        }
        (charge, part)
    }
}
