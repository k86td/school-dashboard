//! Ce que les pages « Aujourd'hui » et « Session » reçoivent : le plan et son calcul, prêts à
//! dessiner. Les jours sont des numéros de jour (voir [`Jour`]).

use std::collections::BTreeMap;

use serde::Serialize;

use super::actions::Etat;
use super::calcul::{
    de_a, debut_du_travail, lire_cle_de_revision, quoi_faire, repartir, Calcul, Rev,
};
use super::modele::{Effort, Jour, Mode, Partie, Retention, Serie, Travail};
use crate::calendar::Sorte;

/// Un dépassement plus petit ne vaut pas la peine d'être dit.
const DEPASSEMENT: f64 = 0.6;

#[derive(Debug, Clone, Serialize)]
pub struct Vue {
    pub aujourdhui: i64,
    pub debut: i64,
    /// Numéro de la semaine d'aujourd'hui.
    pub w0: usize,
    /// Heures par semaine au plus (réglage).
    pub max: f64,
    pub cours: Vec<VueCours>,
    pub travaux: Vec<VueTravail>,
    /// Par cours, puis par semaine.
    pub couches: Vec<Vec<f64>>,
    pub total: Vec<f64>,
    pub retard: Vec<f64>,
    /// Le moins d'heures que chaque semaine peut avoir.
    pub minimum: Vec<f64>,
    /// Semaines tirées à la main.
    pub tirees: Vec<usize>,
    pub journees: Vec<VueJournee>,
    /// Le travail qui ne rentre plus avant son échéance, le pire d'abord.
    pub manque: Option<(String, f64)>,
    /// L'app dépasse le maximum, pour finir à temps.
    pub depasse: Option<VueDepassement>,
    pub retard_total: f64,
    /// Les règles des heures en plus, par clé (`serie` d'un bloc).
    pub series: BTreeMap<String, Serie>,
    pub retention: Retention,
    pub estimations: Vec<VueEstimation>,
    pub aide_claude: bool,
    pub vu: bool,
}

/// De la semaine `de` à la semaine `a`, jusqu'à `h` heures de trop, à cause de
/// ce qui est dû le jour `date`.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct VueDepassement {
    pub de: usize,
    pub a: usize,
    pub h: f64,
    pub date: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct VueCours {
    pub sigle: String,
    /// Pour les étiquettes : « GEL », ou le sigle entier s'il y a deux GEL.
    pub court: String,
    /// Il lui reste quelque chose à venir.
    pub actif: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct VueEstimation {
    pub sorte: Sorte,
    pub h: f64,
    pub depart: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct VueTravail {
    pub id: String,
    /// Numéro du cours (sa couleur).
    pub c: usize,
    pub cours: Option<String>,
    pub sorte: Sorte,
    pub examen: bool,
    pub titre: String,
    /// « Intra », pour l'étiquette sur la vague ; seulement les examens.
    pub etiquette: Option<String>,
    pub d: i64,
    pub debut: i64,
    pub heure: Option<String>,
    pub poids: Option<f32>,
    pub effort: Effort,
    pub retard: f64,
    pub fait: f64,
    pub reste: f64,
    pub total: f64,
    pub par_heure: f64,
    pub actif: bool,
    pub retire: bool,
    pub absent: bool,
    /// Gardée dans l'app, pas dans SchoolDashboard.
    pub dans_l_app: bool,
    /// Pour mettre le plus pressé en haut de la journée.
    pub urgence: f64,
    pub parties: Vec<VuePartie>,
}

#[derive(Debug, Clone, Serialize)]
pub struct VuePartie {
    #[serde(flatten)]
    pub partie: Partie,
    /// Le % vient de LearnHarness.
    pub suit: bool,
    /// Le prochain rappel de ce chapitre, et s'il dépend du plan.
    pub rappel: Option<(i64, bool)>,
    pub chapitre: Option<VueChapitre>,
}

/// Un chapitre d'examen : ses révisions se comptent à partir de son jour.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct VueChapitre {
    /// Où se gardent ses propres jours (`Retention::propres`).
    pub cle: String,
    /// Le jour où il a été fini, ou le sera d'après le plan (`prevu`).
    pub jour: Option<i64>,
    pub prevu: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct VueJournee {
    pub d: i64,
    pub h: f64,
    /// Le moins d'heures que la poignée permet.
    pub min: f64,
    /// Tristan a réglé quelque chose ce jour-là.
    pub reglee: bool,
    pub faits: Vec<VueFait>,
    pub blocs: Vec<VueBloc>,
    pub rappels: Vec<VueRappel>,
    pub manques: Vec<VueManque>,
    /// Ce que LearnHarness a fait monter : « Voir ch. 3 : 30 % → 70 % ».
    pub lus: Vec<super::modele::Lu>,
}

#[derive(Debug, Clone, Serialize)]
pub struct VueFait {
    pub k: String,
    pub id: String,
    pub h: f64,
    pub avances: Vec<super::modele::Avance>,
    pub note: String,
    pub apres: bool,
    /// Partie révisée, si c'est une révision courte.
    pub rappel: Option<String>,
    /// La clé qu'avait cette révision avant d'être faite.
    pub rev: Option<String>,
    pub retenu: Option<f64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct VueManque {
    pub k: String,
    pub id: String,
    pub h: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct VueBloc {
    pub k: String,
    pub id: String,
    pub h: f64,
    pub moi: bool,
    pub ferme: bool,
    pub cours: Option<String>,
    pub serie: Option<String>,
    pub mode: Mode,
    pub vise: f64,
    /// % avant et après ce bloc.
    pub de: f64,
    pub a: f64,
    /// Les parties à faire.
    pub quoi: Vec<String>,
    pub lh: bool,
    /// Le plus long possible, au curseur.
    pub max: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct VueRappel {
    pub k: String,
    pub id: String,
    pub partie: String,
    pub ecart: i64,
    pub h: f64,
    pub prevue: bool,
    pub deplacee: bool,
    pub due: i64,
    pub sans_retour: Option<i64>,
    pub ajoutee: bool,
}

impl From<&Rev> for VueRappel {
    fn from(r: &Rev) -> Self {
        VueRappel {
            k: r.k.clone(),
            id: r.id.clone(),
            partie: r.partie.clone(),
            ecart: r.ecart,
            h: r.h,
            prevue: r.prevue,
            deplacee: r.deplacee,
            due: r.due,
            sans_retour: r.sans_retour,
            ajoutee: r.ajoutee,
        }
    }
}

/// « Examen intra (chapitres 1 à 4) » → « Intra » ; « Examen partiel 2 » →
/// « Partiel 2 » ; « Examen 2 » → « Ex. 2 ».
pub fn etiquette(titre: &str) -> String {
    let court = titre.split('(').next().unwrap_or(titre).trim();
    let bas = court.to_lowercase();
    if bas.contains("intra") {
        return "Intra".into();
    }
    let numero: String = bas
        .split_whitespace()
        .rev()
        .find(|m| m.chars().all(|c| c.is_ascii_digit()))
        .map(|n| format!(" {n}"))
        .unwrap_or_default();
    if bas.contains("partiel") {
        return format!("Partiel{numero}");
    }
    if bas.contains("final") {
        return "Final".into();
    }
    match numero.as_str() {
        "" => "Examen".into(),
        n => format!("Ex.{n}"),
    }
}

fn chapitre(c: &Calcul, i: &Travail, s: &Partie) -> Option<VueChapitre> {
    if !i.examen() || !s.est_un_chapitre() {
        return None;
    }
    let prevu = || c.fins.get(&(i.id.clone(), s.nom.clone())).copied();
    Some(VueChapitre {
        cle: Retention::cle_du_chapitre(i, &s.nom),
        jour: s.fini.map(|d| d.0).or_else(prevu),
        prevu: s.fini.is_none(),
    })
}

/// Construit la vue.
pub fn vue(etat: &Etat, t: i64) -> Vue {
    let c = repartir(&etat.plan, t);
    let plan = &c.plan;
    let mut prochains: BTreeMap<(&str, &str), (i64, bool)> = BTreeMap::new();
    for (d, l) in &c.revisions {
        for r in l {
            prochains
                .entry((r.id.as_str(), r.partie.as_str()))
                .or_insert((*d, r.prevue));
        }
    }
    let travaux: Vec<VueTravail> = plan
        .travaux
        .iter()
        .map(|i| VueTravail {
            id: i.id.clone(),
            c: plan.numero(i),
            cours: i.cours.clone(),
            sorte: i.sorte,
            examen: i.examen(),
            titre: i.titre.clone(),
            etiquette: (i.sorte == Sorte::Examen).then(|| etiquette(&i.titre)),
            d: i.date.0,
            debut: debut_du_travail(plan, i),
            heure: i.heure.clone(),
            poids: i.poids,
            effort: i.effort,
            retard: i.retard,
            fait: i.fait().round(),
            reste: i.reste(),
            total: i.total(),
            par_heure: i.par_heure(),
            actif: i.actif(t),
            retire: i.retire,
            absent: i.absent,
            dans_l_app: i.evenement.is_empty(),
            urgence: i.urgence(t),
            parties: i
                .parties
                .iter()
                .map(|s| VuePartie {
                    partie: s.clone(),
                    suit: s.suit_learnharness(),
                    rappel: prochains.get(&(i.id.as_str(), s.nom.as_str())).copied(),
                    chapitre: chapitre(&c, i, s),
                })
                .collect(),
        })
        .collect();
    let journees = journees(&c);
    let manque = c.manque.iter().max_by(|a, b| a.1.total_cmp(&b.1)).cloned();
    let depasse = c.depassements.iter().find_map(|p| {
        // Sans les heures ajoutées à la main, et sans les semaines réglées.
        let trop = |w: usize| match plan.semaines.contains_key(&Jour(c.lundi(w))) {
            true => 0.0,
            false => c.total[w] - c.dj[w].max(0.0) - c.dls[w].max(0.0) - plan.max,
        };
        let de = (p.de..=p.a).find(|&w| trop(w) > DEPASSEMENT)?;
        let suite = (de..=p.a).take_while(|&w| trop(w) > DEPASSEMENT);
        let dus = (0..c.l.len()).map(|k| c.travail(k));
        Some(VueDepassement {
            de,
            a: suite.clone().last()?,
            h: suite.map(trop).fold(0.0, f64::max),
            date: (dus.filter(|i| i.fin() <= p.fin).map(|i| i.date.0)).max()?,
        })
    });
    Vue {
        aujourdhui: t,
        debut: c.debut,
        w0: c.w0,
        max: plan.max,
        cours: noms_courts(&plan.cours)
            .into_iter()
            .zip(&plan.cours)
            .map(|(court, sigle)| VueCours {
                court,
                sigle: sigle.clone(),
                actif: plan
                    .travaux
                    .iter()
                    .any(|i| i.actif(t) && i.cours.as_deref().unwrap_or("") == sigle),
            })
            .collect(),
        travaux,
        couches: c.couches.clone(),
        total: c.total.clone(),
        retard: c.retard.clone(),
        minimum: (0..c.semaines)
            .map(|w| c.minimum_de_la_semaine(w))
            .collect(),
        tirees: plan
            .semaines
            .keys()
            .filter(|d| d.0 >= c.debut)
            .map(|d| c.semaine_de(d.0))
            .collect(),
        journees,
        manque,
        depasse,
        retard_total: plan
            .travaux
            .iter()
            .filter(|i| i.actif(t))
            .map(|i| i.retard)
            .sum(),
        series: plan.series.clone(),
        retention: plan.retention.clone(),
        estimations: Sorte::TOUTES
            .iter()
            .map(|&s| VueEstimation {
                sorte: s,
                h: plan.estimation(s),
                depart: super::modele::estimation_standard(s),
            })
            .collect(),
        aide_claude: plan.aide_claude,
        vu: plan.vu,
    }
}

/// Toutes les journées de la session, passées et à venir.
pub fn journees(c: &Calcul) -> Vec<VueJournee> {
    let plan = &c.plan;
    let mut avant: BTreeMap<String, f64> = BTreeMap::new();
    let mut toutes = Vec::with_capacity(7 * c.semaines);
    for w in 0..c.semaines {
        let semaine = c.ranger(w);
        for d in c.lundi(w)..c.lundi(w) + 7 {
            let j = Jour(d);
            let blocs: Vec<VueBloc> = semaine
                .get(&d)
                .into_iter()
                .flatten()
                .filter_map(|b| {
                    let i = plan.travail(&b.id)?;
                    let av = avant.entry(b.id.clone()).or_default();
                    let v = bloc(i, b, *av);
                    *av += b.h;
                    Some(v)
                })
                .collect();
            let faits: Vec<VueFait> = plan
                .faits
                .get(&j)
                .into_iter()
                .flatten()
                .filter(|f| plan.travail(&f.id).is_some())
                .map(|f| VueFait {
                    k: f.k.clone(),
                    id: f.id.clone(),
                    h: f.h,
                    avances: f.avances.clone(),
                    note: f.note.clone(),
                    apres: f.apres,
                    rappel: f
                        .rev
                        .as_deref()
                        .and_then(lire_cle_de_revision)
                        .map(|r| r.1.to_string()),
                    rev: f.rev.clone(),
                    retenu: f.retenu,
                })
                .collect();
            toutes.push(VueJournee {
                d,
                h: c.heures_du_jour(d, &semaine),
                min: c.plancher_du_jour(d),
                reglee: d >= c.t && (plan.cibles.contains_key(&j) || plan.blocs.contains_key(&j)),
                faits,
                blocs,
                rappels: c
                    .revisions
                    .get(&d)
                    .into_iter()
                    .flatten()
                    .map(VueRappel::from)
                    .collect(),
                manques: plan
                    .manques
                    .get(&j)
                    .into_iter()
                    .flatten()
                    .filter(|m| plan.travail(&m.id).is_some())
                    .map(|m| VueManque {
                        k: m.k.clone(),
                        id: m.id.clone(),
                        h: m.h,
                    })
                    .collect(),
                lus: plan.lus.get(&j).cloned().unwrap_or_default(),
            });
        }
        // Les arrondis d'une semaine ne se reportent pas sur la suivante.
        for (k, x) in c.x.iter().enumerate() {
            let cumul: f64 = x[c.w0.min(w)..=w].iter().sum();
            avant.insert(c.travail(k).id.clone(), cumul);
        }
    }
    toutes
}

fn bloc(i: &Travail, b: &super::calcul::Prevu, avant: f64) -> VueBloc {
    let (de, a) = de_a(i, b.h, avant);
    let quoi = quoi_faire(i, b.h, avant);
    VueBloc {
        k: b.k.clone(),
        id: b.id.clone(),
        h: b.h,
        moi: b.moi,
        ferme: b.ferme,
        cours: b.cours.clone(),
        serie: b.serie.clone(),
        mode: b.mode,
        vise: b.vise,
        de,
        a,
        lh: quoi.first().is_some_and(|s| s.lh),
        quoi: quoi
            .iter()
            .enumerate()
            .map(|(n, s)| {
                if n > 0 {
                    en_suite(&s.nom)
                } else {
                    s.nom.clone()
                }
            })
            .collect(),
        max: ((i.reste() - avant) * 4.0).ceil().clamp(2.0, 24.0) / 4.0,
    }
}

/// « GEL », sauf si deux cours commencent par GEL.
fn noms_courts(sigles: &[String]) -> Vec<String> {
    let tete = |s: &str| s.split('-').next().unwrap_or(s).to_string();
    sigles
        .iter()
        .map(|s| match s.as_str() {
            "" => "Autre".to_string(),
            s if sigles.iter().filter(|z| tete(z) == tete(s)).count() > 1 => s.to_string(),
            s => tete(s),
        })
        .collect()
}

/// Le nom d'une partie dans une phrase : « Voir ch. 1, puis voir ch. 2 ». Un
/// nom qui ne commence pas par un mot de l'app reste tel quel.
fn en_suite(nom: &str) -> String {
    const MOTS: [&str; 6] = [
        "Voir ",
        "Exercices",
        "Réviser ",
        "Révision",
        "Faire ",
        "Examen ",
    ];
    match nom.chars().next() {
        Some(c) if MOTS.iter().any(|m| nom.starts_with(m)) => {
            c.to_lowercase().chain(nom.chars().skip(1)).collect()
        }
        _ => nom.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn etiquettes_des_examens() {
        for (titre, attendu) in [
            ("Examen intra (chapitres 1 à 4)", "Intra"),
            ("Examen partiel 2", "Partiel 2"),
            ("Partiel 1", "Partiel 1"),
            ("Examen final", "Final"),
            ("Examen 3", "Ex. 3"),
            ("Examen", "Examen"),
        ] {
            assert_eq!(etiquette(titre), attendu);
        }
    }

    #[test]
    fn sigles_courts() {
        let s = |v: &[&str]| noms_courts(&v.iter().map(|s| s.to_string()).collect::<Vec<_>>());
        assert_eq!(s(&["GEL-1001", "MAT-1910"]), ["GEL", "MAT"]);
        assert_eq!(
            s(&["GEL-1001", "GEL-1004", ""]),
            ["GEL-1001", "GEL-1004", "Autre"]
        );
    }
}
