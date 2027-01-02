use std::collections::BTreeMap;

use super::actions::{Action, Etat, PartieModifiee, Rendu};
use super::calcul::*;
use super::modele::*;
use super::suivi::*;
use super::{suites, suivre_les_copies, Suite};
use crate::calendar::{Echeance, Genre, Sorte};
use crate::learnharness::{par_cours, Cours, Notion, Progression, Session};
use crate::organiser::claude::Chapitre;

#[derive(serde::Deserialize)]
struct Cas {
    nom: String,
    plan: Plan,
    total: Vec<f64>,
    retard: Vec<f64>,
    jours: BTreeMap<Jour, Vec<(String, f64, bool)>>,
    revisions: BTreeMap<Jour, Vec<String>>,
}

fn maquette() -> Vec<Cas> {
    let texte = include_str!("../../tests/donnees-vagues/maquette.json");
    let mut cas: Vec<Cas> = serde_json::from_str(texte).unwrap();
    cas.iter_mut().for_each(|c| c.plan.cles_en_jours());
    cas
}

/// Le plan de départ de la maquette, le mercredi 24 février 2027.
fn depart() -> (Etat, i64) {
    let plan = maquette().remove(0).plan;
    let t = plan.jour.unwrap().0;
    (avec_max(plan, 16.0), t)
}

fn avec_max(plan: Plan, max: f64) -> Etat {
    Etat {
        plan: Plan { max, ..plan },
    }
}

fn faire(e: &mut Etat, t: i64, a: Action) {
    e.appliquer(&a, t).unwrap();
}

fn proche(a: f64, b: f64) -> bool {
    (a - b).abs() < 0.13
}

fn heures(e: &Etat, t: i64, d: i64) -> f64 {
    let c = repartir(&e.plan, t);
    c.heures_du_jour(d, &c.ranger(c.semaine_de(d)))
}

fn semaine(e: &Etat, t: i64, d: i64) -> f64 {
    let c = repartir(&e.plan, t);
    c.total[c.semaine_de(d)]
}

fn premier_bloc(e: &Etat, t: i64, d: i64) -> Prevu {
    repartir(&e.plan, t).journee(d).remove(0)
}

#[test]
fn comme_la_maquette() {
    for cas in maquette() {
        let t = cas.plan.jour.unwrap().0;
        let c = repartir(&cas.plan, t);
        let proches = |a: &[f64], b: &[f64]| {
            a.len() == b.len() && a.iter().zip(b).all(|(x, y)| (x - y).abs() < 0.01)
        };
        assert!(proches(&c.total, &cas.total), "{} : total", cas.nom);
        assert!(proches(&c.retard, &cas.retard), "{} : retard", cas.nom);
        let rev: BTreeMap<Jour, Vec<String>> = c
            .revisions
            .iter()
            .map(|(d, l)| (Jour(*d), l.iter().map(|r| r.k.clone()).collect()))
            .collect();
        // La maquette dit la place du rappel, l'app le nombre de jours.
        let en_jours = |k: &String| {
            let (debut, place) = k.rsplit_once('|').unwrap();
            let e = cas.plan.retention.ecarts[place.parse::<usize>().unwrap()];
            format!("{debut}|{e}j")
        };
        let attendues: BTreeMap<Jour, Vec<String>> = (cas.revisions.iter())
            .map(|(d, l)| (*d, l.iter().map(en_jours).collect()))
            .collect();
        assert_eq!(rev, attendues, "{} : révisions", cas.nom);
        for w in c.w0..c.semaines {
            for (d, blocs) in c.ranger(w) {
                let blocs: Vec<(String, f64, bool)> =
                    blocs.into_iter().map(|b| (b.id, b.h, b.moi)).collect();
                assert_eq!(blocs, cas.jours[&Jour(d)], "{} : {}", cas.nom, Jour(d));
            }
        }
    }
}

/// Un petit générateur, pour des suites de gestes au hasard mais répétables.
struct Hasard(u64);
impl Hasard {
    fn sur(&mut self, n: u64) -> u64 {
        self.0 = self.0.wrapping_mul(16807) % 2_147_483_647;
        self.0 % n
    }
}

/// Quoi qu'on règle : rien après une échéance, pas de doublon, la semaine
/// et ses journées disent la même chose, et rien n'est négatif.
#[test]
fn le_calcul_tient_debout_apres_n_importe_quels_gestes() {
    let mut r = Hasard(7);
    for essai in 0..60 {
        let (mut e, t) = depart();
        for _ in 0..6 {
            let d = t + r.sur(20) as i64;
            let a = match r.sur(9) {
                0 | 1 => Action::Semaine {
                    d,
                    h: r.sur(24) as f64,
                },
                2 | 3 => Action::Journee {
                    d,
                    h: r.sur(12) as f64 / 2.0,
                },
                4 => Action::Serie {
                    cle: format!("s{}", r.sur(2)),
                    regle: Serie {
                        cours: Some(["GEL-9999", "MAT-9998", "PHY-9997"][r.sur(3) as usize].into()),
                        jours: (0..=r.sur(7) as u8).collect(),
                        fin: [Fin::Une, Fin::Jour(Jour(d + 15))][r.sur(2) as usize].clone(),
                        ..pour_mat(d, 1.5)
                    },
                },
                n => {
                    let Some(b) = repartir(&e.plan, t).journee(d).first().cloned() else {
                        continue;
                    };
                    match n {
                        5 => Action::Bloc {
                            d,
                            k: b.k,
                            mode: Mode::Pourcent,
                            v: r.sur(100) as f64,
                        },
                        6 => Action::Deplacer {
                            d,
                            k: b.k,
                            vers: t + r.sur(9) as i64,
                            mode: Mode::Heures,
                            v: None,
                        },
                        7 => Action::Enlever { d, k: b.k },
                        _ => Action::Noter {
                            d: t,
                            id: b.id,
                            h: r.sur(8) as f64 / 4.0,
                            parties: None,
                            note: String::new(),
                            bloc: None,
                            manque: None,
                        },
                    }
                }
            };
            // Un geste impossible est refusé sans rien changer.
            let avant = e.clone();
            if e.appliquer(&a, t).is_err() {
                assert_eq!(e, avant);
            }
        }
        let c = repartir(&e.plan, t);
        for w in c.w0..c.semaines {
            let mut somme = 0.0;
            for (d, blocs) in c.ranger(w) {
                let mut vus: Vec<&str> = Vec::new();
                for b in &blocs {
                    somme += b.h;
                    assert!(b.h.is_finite() && b.h > 0.0);
                    let fin = e.plan.travail(&b.id).unwrap().fin();
                    assert!(
                        b.moi || d < fin || d == t,
                        "{essai} : {} le {}",
                        b.id,
                        Jour(d)
                    );
                    if !b.moi {
                        assert!(!vus.contains(&b.id.as_str()), "{essai} : doublon");
                        vus.push(&b.id);
                    }
                }
            }
            let x: f64 = c.x.iter().map(|x| x[w]).sum();
            assert!(
                (somme - x).abs() < 0.31,
                "{essai} : semaine {w}, {somme} et {x}"
            );
            assert!(c.total[w].is_finite() && c.total[w] >= -1e-9);
        }
    }
}

#[test]
fn tirer_une_semaine_deplace_le_travail_sans_en_perdre() {
    let (mut e, t) = depart();
    let total = |e: &Etat| repartir(&e.plan, t).total.iter().sum::<f64>();
    let avant = total(&e);
    let d = t + 7;
    faire(&mut e, t, Action::Semaine { d, h: 9.0 });
    assert!(proche(semaine(&e, t, d), 9.0));
    assert!(proche(total(&e), avant));
    // Tirer une journée de cette semaine la change d'autant.
    let mardi = Jour(d).lundi().0 + 1;
    let (j, s) = (heures(&e, t, mardi), semaine(&e, t, d));
    faire(
        &mut e,
        t,
        Action::Journee {
            d: mardi,
            h: j + 2.0,
        },
    );
    assert!(proche(heures(&e, t, mardi), j + 2.0));
    assert!(proche(semaine(&e, t, d), s + 2.0));
    // Tout revient en automatique.
    faire(&mut e, t, Action::JourneeAuto { d: mardi });
    faire(&mut e, t, Action::SemaineAuto { d });
    assert_eq!(total(&e), avant);
    assert!(e.plan.semaines.is_empty() && e.plan.cibles.is_empty());
    assert!(e
        .appliquer(&Action::Semaine { d: t - 7, h: 3.0 }, t)
        .is_err());
}

#[test]
fn un_bloc_se_regle_en_temps_ou_en_pourcent() {
    let (mut e, t) = depart();
    let b = premier_bloc(&e, t, t);
    faire(
        &mut e,
        t,
        Action::Bloc {
            d: t,
            k: b.k,
            mode: Mode::Heures,
            v: 2.5,
        },
    );
    let mien = premier_bloc(&e, t, t);
    assert!(mien.moi && mien.h == 2.5 && mien.id == b.id);
    // En % : les heures qu'il faut pour y arriver, qui suivent l'avancement.
    let i = e.plan.travail(&b.id).unwrap().clone();
    let vise = (i.fait() + 40.0).min(100.0).round();
    faire(
        &mut e,
        t,
        Action::Bloc {
            d: t,
            k: mien.k,
            mode: Mode::Pourcent,
            v: vise,
        },
    );
    let h = premier_bloc(&e, t, t).h;
    assert!((i.fait() + h * i.par_heure() - vise).abs() < 0.13 * i.par_heure());
    let s = i.suite()[0].clone();
    faire(
        &mut e,
        t,
        Action::Pourcent {
            id: b.id.clone(),
            partie: s.nom,
            p: 100.0,
        },
    );
    let c = repartir(&e.plan, t);
    let encore = c.journee(t).into_iter().find(|x| x.id == b.id && x.moi);
    assert!(encore.map_or(0.0, |b| b.h) < h);
}

#[test]
fn deplacer_enlever_et_heures_en_plus() {
    let (mut e, t) = depart();
    let b = premier_bloc(&e, t, t);
    let semaine_avant = semaine(&e, t, t);
    let vers = t + 1;
    faire(
        &mut e,
        t,
        Action::Deplacer {
            d: t,
            k: b.k.clone(),
            vers,
            mode: Mode::Heures,
            v: None,
        },
    );
    let c = repartir(&e.plan, t);
    assert!(c.journee(t).iter().all(|x| x.id != b.id));
    let la = c.journee(vers).into_iter().find(|x| x.id == b.id).unwrap();
    assert!(la.moi && la.h >= b.h);
    assert!(proche(semaine(&e, t, t), semaine_avant));
    // Trop tard après l'échéance.
    let i = e.plan.travail(&b.id).unwrap();
    let trop_tard = Action::Deplacer {
        d: vers,
        k: la.k.clone(),
        vers: i.fin(),
        mode: Mode::Heures,
        v: None,
    };
    assert!(e.appliquer(&trop_tard, t).is_err());
    faire(&mut e, t, Action::Enlever { d: vers, k: la.k });
    assert!(repartir(&e.plan, t)
        .journee(vers)
        .iter()
        .all(|x| x.id != b.id));

    // Deux heures de plus pour un cours : la journée grossit d'autant.
    let (mut e, t) = depart();
    let j = heures(&e, t, t + 2);
    faire(
        &mut e,
        t,
        Action::Serie {
            cle: "s".into(),
            regle: Serie {
                jours: (0..7).collect(),
                fin: Fin::Jour(Jour(t + 2)),
                ..pour_mat(t + 2, 2.0)
            },
        },
    );
    let plus = heures(&e, t, t + 2) - j;
    assert!((1.5..=2.5).contains(&plus), "{plus}");
    let ferme = repartir(&e.plan, t)
        .journee(t + 2)
        .into_iter()
        .find(|b| b.ferme)
        .unwrap();
    assert_eq!(
        e.plan.travail(&ferme.id).unwrap().cours.as_deref(),
        Some("MAT-9998")
    );
    faire(
        &mut e,
        t,
        Action::Enlever {
            d: t + 2,
            k: ferme.k,
        },
    );
    assert_eq!(e.plan.blocs.len(), 0);
}

fn pour_mat(d: i64, h: f64) -> Serie {
    Serie {
        cours: Some("MAT-9998".into()),
        h,
        debut: Jour(d),
        jours: vec![0, 2],
        ..Serie::default()
    }
}

/// Les jours où la série « s » a un bloc, et ses heures.
fn poses(e: &Etat) -> Vec<(i64, f64)> {
    let l = e.plan.blocs.iter();
    l.flat_map(|(d, l)| l.iter().map(move |b| (d.0, b)))
        .filter(|(_, b)| b.serie.as_deref() == Some("s"))
        .map(|(d, b)| (d, b.h))
        .collect()
}

fn regler(e: &mut Etat, t: i64, regle: Serie) {
    faire(
        e,
        t,
        Action::Serie {
            cle: "s".into(),
            regle,
        },
    );
}

/// Le plan part un mercredi ; `jours: [0, 2]` = lundi et mercredi.
#[test]
fn des_heures_en_plus_certains_jours_jusqu_a_une_date() {
    let (mut e, t) = depart();
    let avant = heures(&e, t, t);
    regler(&mut e, t, pour_mat(t, 1.0));
    assert_eq!(poses(&e), [(t, 1.0), (t + 5, 1.0)], "une seule fois chacun");
    assert!(proche(heures(&e, t, t), avant + 1.0));
    // La même clé remplace la règle, sans doubler.
    let fin = Fin::Jour(Jour(t + 14));
    regler(
        &mut e,
        t,
        Serie {
            fin,
            ..pour_mat(t, 1.5)
        },
    );
    let attendu = [t, t + 5, t + 7, t + 12, t + 14].map(|d| (d, 1.5));
    assert_eq!(poses(&e), attendu);
    let vue = super::vue::vue(&e, t);
    assert_eq!(vue.series["s"].jours, [0, 2]);

    let mut refuse = |r: Serie| {
        let a = Action::Serie {
            cle: "s".into(),
            regle: r,
        };
        assert!(e.appliquer(&a, t).is_err());
    };
    refuse(pour_mat(t - 1, 1.0));
    refuse(pour_mat(t, 99.0));
    refuse(Serie {
        jours: vec![],
        ..pour_mat(t, 1.0)
    });
    refuse(Serie {
        cours: None,
        ..pour_mat(t, 1.0)
    });
    assert_eq!(poses(&e), attendu);

    faire(&mut e, t, Action::ArreterSerie { serie: "s".into() });
    assert!(e.plan.series.is_empty() && e.plan.blocs.is_empty());
}

/// Ce qui est réglé un jour reste, même si la règle change ensuite.
#[test]
fn changer_la_regle_garde_les_jours_regles_a_part() {
    let (mut e, t) = depart();
    let fin = Fin::Jour(Jour(t + 14));
    let regle = |h: f64| Serie {
        fin: fin.clone(),
        ..pour_mat(t, h)
    };
    regler(&mut e, t, regle(1.0));
    let k = |d: i64| format!("f{d}|s");
    faire(
        &mut e,
        t,
        Action::Enlever {
            d: t + 5,
            k: k(t + 5),
        },
    );
    let v = 2.0;
    faire(
        &mut e,
        t,
        Action::Bloc {
            d: t + 7,
            k: k(t + 7),
            mode: Mode::Heures,
            v,
        },
    );
    // Un jour de plus : le jeudi. Le lundi enlevé ne revient pas.
    let jours = vec![0, 2, 3];
    regler(
        &mut e,
        t,
        Serie {
            jours,
            ..regle(1.0)
        },
    );
    let attendu = [
        (t, 1.0),
        (t + 1, 1.0),
        (t + 7, 2.0),
        (t + 8, 1.0),
        (t + 12, 1.0),
        (t + 14, 1.0),
    ];
    assert_eq!(poses(&e), attendu);
    // D'autres heures : elles valent pour tous les jours.
    regler(&mut e, t, regle(0.5));
    assert_eq!(poses(&e), [t, t + 7, t + 12, t + 14].map(|d| (d, 0.5)));
    // Un jour déplacé quitte la série, avec sa propre règle.
    let (d, vers) = (t + 7, t + 6);
    faire(
        &mut e,
        t,
        Action::Deplacer {
            d,
            k: k(d),
            vers,
            mode: Mode::Heures,
            v: None,
        },
    );
    assert_eq!(e.plan.series.len(), 2);
    let seule = e.plan.series.values().find(|s| s.fin == Fin::Une).unwrap();
    assert_eq!((seule.debut, seule.h), (Jour(vers), 0.5));
    // Son curseur change sa règle.
    let b = e.plan.blocs[&Jour(vers)].iter().find(|b| b.ferme).unwrap();
    let k = b.k.clone();
    faire(
        &mut e,
        t,
        Action::Bloc {
            d: vers,
            k,
            mode: Mode::Heures,
            v: 1.25,
        },
    );
    assert!(e.plan.series.values().any(|s| s.h == 1.25));
}

/// « Jusqu'à la remise » suit la remise quand sa date bouge.
#[test]
fn la_fin_suit_l_echeance() {
    let (mut e, t) = depart();
    let i = e
        .plan
        .travaux
        .iter()
        .find(|i| i.date.0 > t + 10 && !i.examen());
    let (id, date) = i.map(|i| (i.id.clone(), i.date.0)).unwrap();
    let fin = Fin::Travail(id.clone());
    let regle = Serie {
        cours: None,
        id: Some(id.clone()),
        fin,
        ..pour_mat(t, 0.25)
    };
    regler(&mut e, t, regle);
    let n = poses(&e).len();
    assert!(poses(&e).iter().all(|(d, _)| *d <= date));
    let mut bouger = |a: i64| {
        e.plan.travail_mut(&id).unwrap().date = Jour(a);
        super::series::suivre(&mut e.plan, t);
        poses(&e).len()
    };
    assert_eq!(bouger(date + 14), n + 4);
    assert_eq!(bouger(date), n);
    // L'échéance disparaît : ce qui est posé ne bouge plus.
    e.plan.travail_mut(&id).unwrap().absent = true;
    super::series::suivre(&mut e.plan, t);
    assert_eq!(poses(&e).len(), n);
}

/// Un plan gardé avant les règles : ses heures en plus en reçoivent une.
#[test]
fn les_heures_en_plus_d_avant_recoivent_leur_regle() {
    let (mut e, t) = depart();
    let bloc = |d: i64, serie: Option<&str>| Bloc {
        k: format!("f{d}|0"),
        cours: Some("MAT-9998".into()),
        ferme: true,
        h: 1.0,
        serie: serie.map(String::from),
        ..Bloc::default()
    };
    e.plan.blocs.insert(Jour(t + 1), vec![bloc(t + 1, None)]);
    for d in [t + 3, t + 4, t + 6] {
        e.plan.blocs.insert(Jour(d), vec![bloc(d, Some("s"))]);
    }
    // Le dernier jour, réglé en %.
    e.plan.blocs.get_mut(&Jour(t + 6)).unwrap()[0].mode = Mode::Pourcent;
    let blocs = e.plan.blocs.len();
    super::series::suivre(&mut e.plan, t);
    assert_eq!(e.plan.blocs.len(), blocs);
    let s = &e.plan.series["s"];
    assert_eq!((s.debut, &s.fin), (Jour(t + 3), &Fin::Jour(Jour(t + 6))));
    assert_eq!(s.jours.len(), 7);
    let seule = e.plan.series.values().find(|s| s.fin == Fin::Une).unwrap();
    assert_eq!((seule.debut, seule.jours.len()), (Jour(t + 1), 1));
    // Une fois adoptées, rien ne bouge plus.
    let garde = e.plan.clone();
    super::series::suivre(&mut e.plan, t);
    assert_eq!(e.plan, garde);
}

#[test]
fn plus_et_moins_reglent_les_heures_du_jour() {
    let blocs = |e: &Etat, t: i64| -> BTreeMap<String, f64> {
        let l = repartir(&e.plan, t).journee(t);
        l.into_iter().map(|b| (b.id, b.h)).collect()
    };
    for cas in maquette() {
        let debut = cas.plan.jour.unwrap().0;
        for t in debut..debut + 6 {
            for sens in [[0.5; 4], [-0.5; 4], [0.5, -0.5, -0.5, 0.5]] {
                let mut e = avec_max(cas.plan.clone(), 16.0);
                for h in sens {
                    let avant = heures(&e, t, t);
                    let ou = format!("{} : {}, {h}", cas.nom, Jour(t));
                    if e.appliquer(&Action::PlusOuMoins { h }, t).is_err() {
                        // Tout ce qui reste est dû aujourd'hui ou demain.
                        let i = |id: &String| e.plan.travail(id).unwrap().fin();
                        assert!(h < 0.0 && blocs(&e, t).keys().all(|id| i(id) <= t + 1));
                        break;
                    }
                    assert!((heures(&e, t, t) - avant - h).abs() < 0.01, "{ou}");
                }
            }
        }
    }
    let (depart, t) = depart();
    let avant = blocs(&depart, t);
    // « − » enlève le moins pressé et ne touche pas au reste.
    let mut e = depart.clone();
    faire(&mut e, t, Action::PlusOuMoins { h: -0.5 });
    let urgence = |id: &String| depart.plan.travail(id).unwrap().urgence(t);
    let dernier = avant
        .keys()
        .min_by(|a, b| urgence(a).total_cmp(&urgence(b)))
        .unwrap();
    let mut reste = avant.clone();
    assert_eq!(reste.remove(dernier), Some(0.5));
    assert_eq!(blocs(&e, t), reste);
    // « + » puis « − » revient au même.
    let mut e = depart.clone();
    faire(&mut e, t, Action::PlusOuMoins { h: 0.5 });
    faire(&mut e, t, Action::PlusOuMoins { h: -0.5 });
    assert_eq!(blocs(&e, t), avant);
    // « − » puis « + » aussi, même deux fois.
    let mut e = depart.clone();
    for h in [-0.5, -0.5, 0.5, 0.5] {
        faire(&mut e, t, Action::PlusOuMoins { h });
    }
    assert_eq!(blocs(&e, t), avant);
    // Ce qui est fait aujourd'hui reste fait.
    let mut e = depart;
    let b = premier_bloc(&e, t, t);
    faire(&mut e, t, noter(t, &b.id, 1.0));
    let faits = e.plan.faits.clone();
    faire(&mut e, t, Action::PlusOuMoins { h: -0.5 });
    assert_eq!(e.plan.faits, faits);
}

#[test]
fn une_journee_reglee_change_ce_jour_la() {
    // Un seul projet, déjà 2 h de faites aujourd'hui, le soir du 22 décembre.
    let t = Jour::lire("2026-12-22").unwrap().0;
    let mut projet = Etat {
        plan: Plan {
            jour: Some(Jour(t)),
            max: 14.0,
            ..Plan::default()
        },
    };
    faire(
        &mut projet,
        t,
        Action::Ajouter {
            titre: "Projet".into(),
            cours: Some("GEL-9999".into()),
            sorte: Sorte::Projet,
            d: t + 21,
            h: 12.0,
            poids: None,
        },
    );
    let id = projet.plan.travaux[0].id.clone();
    faire(&mut projet, t, noter(t, &id, 1.0));
    faire(&mut projet, t, noter(t, &id, 1.0));
    let demain = heures(&projet, t, t + 1);
    let mut e = projet.clone();
    for n in 1..=6 {
        let h = heures(&e, t, t) + 0.25;
        faire(&mut e, t, Action::Journee { d: t, h });
        assert_eq!(heures(&e, t, t), 2.0 + 0.25 * n as f64);
        assert!(heures(&e, t, t + 1) <= demain);
    }

    // Partout ailleurs aussi : après « C'est fait », « Plus tard » ou « − ».
    let mut departs = vec![(projet, t)];
    for cas in maquette() {
        let t = cas.plan.jour.unwrap().0;
        departs.push((avec_max(cas.plan.clone(), f64::INFINITY), t));
        departs.push((avec_max(cas.plan, 16.0), t));
    }
    let bloc = |e: &Etat, t: i64| repartir(&e.plan, t).journee(t).first().cloned();
    let avant: [fn(&mut Etat, i64, Option<Prevu>); 4] = [
        |_, _, _| {},
        |e, t, b| {
            let Some(b) = b else { return };
            let mut a = noter(t, &b.id, b.h);
            if let Action::Noter { bloc, .. } = &mut a {
                *bloc = Some(b.k);
            }
            faire(e, t, a);
        },
        |e, t, b| {
            let Some(b) = b else { return };
            faire(e, t, Action::Enlever { d: t, k: b.k });
        },
        |e, t, _| {
            let _ = e.appliquer(&Action::PlusOuMoins { h: -0.5 }, t);
        },
    ];
    for (depart, t) in departs {
        for (n, preparer) in avant.iter().enumerate() {
            let mut base = depart.clone();
            let b = bloc(&base, t);
            preparer(&mut base, t, b);
            for d in t..t + 3 {
                for pas in [0.25, 0.5, -0.25, -0.5] {
                    let mut e = base.clone();
                    for tour in 0..4 {
                        let h = heures(&e, t, d);
                        let suivant = heures(&e, t, d + 1);
                        let voulu = h + pas;
                        if voulu < repartir(&e.plan, t).plancher_du_jour(d) {
                            break;
                        }
                        faire(&mut e, t, Action::Journee { d, h: voulu });
                        let ecart = (heures(&e, t, d) - voulu).abs();
                        let ou = format!("cas {n}, {} : {h} {pas:+}, tour {tour}", Jour(d));
                        // Plus loin, ce qui est dû le lendemain peut empêcher
                        // de baisser autant.
                        if d < t + 2 {
                            assert!(ecart < 0.01, "{ou}");
                        }
                        if d == t && pas > 0.0 {
                            // Une semaine pleine fait bouger un bloc entier, de 30 minutes.
                            let marge = if e.plan.max.is_finite() { 0.51 } else { 0.26 };
                            assert!(heures(&e, t, d + 1) < suivant + marge, "{ou}");
                        }
                    }
                }
            }
        }
    }
}

fn noter(d: i64, id: &str, h: f64) -> Action {
    Action::Noter {
        d,
        id: id.into(),
        h,
        parties: None,
        note: String::new(),
        bloc: None,
        manque: None,
    }
}

#[test]
fn noter_corriger_et_enlever_une_seance() {
    let (mut e, t) = depart();
    let depart = e.plan.travail("tp2").unwrap().fait();
    // « C'est fait » : le bloc devient une séance, la journée garde ses heures.
    let c = repartir(&e.plan, t);
    let b = c.journee(t).into_iter().find(|b| b.id == "tp2").unwrap();
    let h = heures(&e, t, t);
    let mut a = noter(t, "tp2", b.h);
    if let Action::Noter { bloc, .. } = &mut a {
        *bloc = Some(b.k);
    }
    faire(&mut e, t, a);
    assert!(proche(heures(&e, t, t), h));
    let apres = e.plan.travail("tp2").unwrap().fait();
    assert!(apres > depart);
    // Corriger : une autre durée, la veille, avec un % choisi.
    let k = e.plan.faits[&Jour(t)][0].k.clone();
    faire(
        &mut e,
        t,
        Action::Corriger {
            d: t,
            k,
            vers: t - 1,
            id: "tp2".into(),
            h: 0.5,
            parties: Some(BTreeMap::from([("Rapport du TP".into(), 50.0)])),
            note: "Alex a commencé le rapport.".into(),
        },
    );
    assert!(!e.plan.faits.contains_key(&Jour(t)));
    let f = e.plan.faits[&Jour(t - 1)].last().unwrap().clone();
    assert!(f.apres && f.h == 0.5 && f.note.starts_with("Alex"));
    let i = e.plan.travail("tp2").unwrap();
    assert_eq!(i.parties[3].p, 50.0);
    // Enlever remet les % d'avant.
    faire(&mut e, t, Action::RetirerSeance { d: t - 1, k: f.k });
    assert_eq!(e.plan.travail("tp2").unwrap().fait(), depart);
    // Pas de séance dans le futur.
    assert!(e.appliquer(&noter(t + 1, "tp2", 1.0), t).is_err());
}

#[test]
fn les_noms_changes_suivent_partout() {
    let (mut e, t) = depart();
    let i = e.plan.travail("intra").unwrap().clone();
    let parties: Vec<PartieModifiee> = i
        .parties
        .iter()
        .map(|s| PartieModifiee {
            avant: Some(s.nom.clone()),
            nom: s.nom.replace("ch. 1 : microcontrôleurs", "ch. 1 : puces"),
            h: s.h,
            lh: s.lh,
        })
        .collect();
    let champs = |parties| Action::Champs {
        id: "intra".into(),
        titre: "Intra".into(),
        cours: Some("gel 9999".into()),
        sorte: Sorte::Examen,
        d: t + 12,
        heure: Some("13:30".into()),
        poids: Some(20.0),
        parties,
    };
    faire(&mut e, t, champs(parties));
    let n = e.plan.travail("intra").unwrap();
    assert_eq!(n.titre, "Intra");
    assert_eq!(n.cours.as_deref(), Some("GEL-9999"));
    assert_eq!(n.fait(), i.fait());
    assert_eq!(n.effort_note, None, "la durée n'a pas changé");
    let noms: Vec<&str> = e
        .plan
        .faits
        .values()
        .flatten()
        .filter(|f| f.id == "intra")
        .flat_map(|f| f.avances.iter().map(|a| a.partie.as_str()))
        .collect();
    assert!(noms.contains(&"Voir ch. 1 : puces"));
    assert!(!e
        .plan
        .rappels
        .keys()
        .any(|k| k.contains("microcontrôleurs")));
    assert!(e.appliquer(&champs(Vec::new()), t).is_err());
}

#[test]
fn revisions_courtes_faites_deplacees_sautees() {
    let (mut e, t) = depart();
    let c = repartir(&e.plan, t);
    let toutes = |e: &Etat| -> Vec<String> {
        repartir(&e.plan, t)
            .revisions
            .values()
            .flatten()
            .map(|r| r.k.clone())
            .collect()
    };
    let (d, r) = c
        .revisions
        .iter()
        .flat_map(|(d, l)| l.iter().map(move |r| (*d, r.clone())))
        .find(|(_, r)| !r.prevue)
        .unwrap();
    faire(
        &mut e,
        t,
        Action::DeplacerRevision {
            k: r.k.clone(),
            vers: d + 1,
        },
    );
    let c = repartir(&e.plan, t);
    assert!(c.revisions[&(d + 1)]
        .iter()
        .any(|x| x.k == r.k && x.deplacee));
    faire(
        &mut e,
        t,
        Action::RevisionFaite {
            d: t,
            k: r.k.clone(),
        },
    );
    assert!(!toutes(&e).contains(&r.k));
    let f = e.plan.faits[&Jour(t)][0].clone();
    assert_eq!(f.h, 0.25);
    faire(&mut e, t, Action::RetirerSeance { d: t, k: f.k });
    assert!(toutes(&e).contains(&r.k));
    faire(&mut e, t, Action::SauterRevision { k: r.k.clone() });
    assert!(!toutes(&e).contains(&r.k));
    faire(
        &mut e,
        t,
        Action::Retention {
            retention: Retention {
                active: false,
                ..Retention::default()
            },
        },
    );
    assert!(toutes(&e).is_empty());
}

/// Règle les jours des révisions, le reste comme au départ.
fn regler_les_jours(e: &mut Etat, t: i64, ecarts: &[i64]) {
    let retention = Retention {
        ecarts: ecarts.to_vec(),
        ..Retention::default()
    };
    faire(e, t, Action::Retention { retention });
}

/// Les jours des révisions à venir d'un chapitre.
fn ecarts_a_venir(e: &Etat, t: i64, id: &str, partie: &str) -> Vec<i64> {
    let c = repartir(&e.plan, t);
    (c.revisions.values().flatten())
        .filter(|r| r.id == id && r.partie == partie)
        .map(|r| r.ecart)
        .collect()
}

/// Comme si aucune révision n'avait encore été faite, sautée ou déplacée.
fn sans_revision_faite(e: &mut Etat) {
    e.plan.rappels.clear();
    for l in e.plan.faits.values_mut() {
        l.retain(|f| f.rev.is_none());
    }
}

/// Le premier chapitre fini du plan : (id de l'examen, partie, jour).
fn chapitre_fini(e: &Etat) -> (String, String, i64) {
    (e.plan.travaux.iter().filter(|i| i.examen()))
        .flat_map(|i| i.parties.iter().map(move |s| (i, s)))
        .find_map(|(i, s)| Some((i.id.clone(), s.nom.clone(), s.fini?.0)))
        .unwrap()
}

#[test]
fn changer_les_jours_garde_les_revisions_faites() {
    let (mut e, t) = depart();
    faire(&mut e, t, Action::AideClaude { active: true }); // date les chapitres
    let (id, partie, fin) = chapitre_fini(&e);
    let t = t.max(fin);
    let k = cle_de_revision(&id, &partie, 21);
    assert!(ecarts_a_venir(&e, t, &id, &partie).contains(&21));
    faire(&mut e, t, Action::RevisionFaite { d: t, k });
    // 21 devient le deuxième de la liste, puis le quatrième : toujours fait.
    for ecarts in [vec![2, 21], vec![2, 7, 14, 21, 30]] {
        regler_les_jours(&mut e, t, &ecarts);
        assert!(!ecarts_a_venir(&e, t, &id, &partie).contains(&21));
    }
}

#[test]
fn un_intervalle_ajoute_apres_sa_date_ne_revient_pas() {
    let (mut e, t) = depart();
    faire(&mut e, t, Action::AideClaude { active: true });
    let (id, partie, fin) = chapitre_fini(&e);
    let t = fin + 12;
    sans_revision_faite(&mut e);
    let depart = e.clone();
    for coupees in [false, true] {
        e = depart.clone();
        if coupees {
            let retention = Retention {
                active: false,
                ..Retention::default()
            };
            faire(&mut e, t, Action::Retention { retention });
        }
        regler_les_jours(&mut e, t, &[2, 7, 11, 21, 21]);
        assert_eq!(e.plan.retention.ecarts, [2, 7, 11, 21]);
        // Celle qu'on a manquée, elle, revient encore.
        assert_eq!(ecarts_a_venir(&e, t, &id, &partie), [7, 21]);
    }
    // Fini le même jour ou plus tôt, 11 reste passé ; fini plus tard, il compte.
    // Ce que Tristan a sauté le reste.
    let k = cle_de_revision(&id, &partie, 21);
    faire(&mut e, t, Action::SauterRevision { k });
    e.plan.faits.clear(); // sinon la date vient des séances notées
    for (fini, attendu) in [(fin, vec![7]), (fin - 1, vec![7]), (t, vec![2, 7, 11])] {
        let i = e.plan.travail_mut(&id).unwrap();
        for s in i.parties.iter_mut().filter(|s| s.nom == partie) {
            s.fini = Some(Jour(fini));
        }
        assert_eq!(ecarts_a_venir(&e, t, &id, &partie), attendu);
    }
}

#[test]
fn une_revision_deplacee_revient_avec_son_intervalle() {
    let (mut e, t) = depart();
    faire(&mut e, t, Action::AideClaude { active: true });
    let (id, partie, fin) = chapitre_fini(&e);
    let t = fin + 12;
    e.plan.rappels.clear();
    let k = cle_de_revision(&id, &partie, 7);
    faire(&mut e, t, Action::DeplacerRevision { k, vers: t + 3 });
    regler_les_jours(&mut e, t, &[21]);
    regler_les_jours(&mut e, t, &[7, 21]);
    let c = repartir(&e.plan, t);
    let la = c.revisions[&(t + 3)].iter();
    assert!(la.into_iter().any(|r| r.partie == partie && r.ecart == 7));
}

/// Garde des jours propres à un cours ou à un chapitre.
fn regler_a_part(e: &mut Etat, t: i64, propres: &[(&str, &[i64])]) {
    let propres = (propres.iter())
        .map(|(k, l)| (k.to_string(), l.to_vec()))
        .collect();
    let retention = Retention {
        propres,
        ..Retention::default()
    };
    faire(e, t, Action::Retention { retention });
}

#[test]
fn un_chapitre_passe_avant_son_cours_et_un_cours_avant_les_autres() {
    let (mut e, t) = depart();
    e.plan.rappels.clear();
    let (id, partie, _) = chapitre_fini(&e);
    let cle = Retention::cle_du_chapitre(e.plan.travail(&id).unwrap(), &partie);
    let (jours, cours): (Vec<i64>, &str) = ((1..=60).collect(), "GEL-9999");
    regler_a_part(&mut e, t, &[(cours, &[200, 5, 5]), (&cle, &jours)]);
    assert_eq!(e.plan.retention.propres[cours], [5, 90]);
    let revs: Vec<Rev> = (repartir(&e.plan, t).revisions.into_values().flatten()).collect();
    let mut vus = [0; 3];
    for r in &revs {
        let du_cours = e.plan.travail(&r.id).unwrap().cours.as_deref() == Some(cours);
        let (n, permis): (_, &[i64]) = match (r.id == id && r.partie == partie, du_cours) {
            (true, _) => (0, &jours),
            (_, true) => (1, &[5, 90]),
            _ => (2, &[2, 7, 21]),
        };
        assert!(permis.contains(&r.ecart), "{r:?}");
        vus[n] += 1;
    }
    assert!(vus.iter().all(|n| *n > 0), "{vus:?}");
    // Sans jour, plus de révision pour ce cours.
    regler_a_part(&mut e, t, &[(cours, &[])]);
    let c = repartir(&e.plan, t);
    let du_cours = |r: &Rev| e.plan.travail(&r.id).unwrap().cours.as_deref() == Some(cours);
    assert!(!c.revisions.values().flatten().any(du_cours));
}

/// Renomme (ou enlève : « ») les parties d'un examen.
fn renommer(e: &mut Etat, t: i64, id: &str, noms: &[(&str, &str)]) {
    let cours = e.plan.travail(id).unwrap().cours.clone();
    modifier(e, t, id, noms, cours);
}

fn changer_de_cours(e: &mut Etat, t: i64, id: &str, cours: &str) {
    modifier(e, t, id, &[], Some(cours.into()));
}

fn modifier(e: &mut Etat, t: i64, id: &str, noms: &[(&str, &str)], cours: Option<String>) {
    let i = e.plan.travail(id).unwrap().clone();
    let nom = |s: &Partie| match noms.iter().find(|n| n.0 == s.nom) {
        Some((_, neuf)) => neuf.to_string(),
        None => s.nom.clone(),
    };
    let parties = (i.parties.iter())
        .filter(|s| !nom(s).is_empty())
        .map(|s| PartieModifiee {
            avant: Some(s.nom.clone()),
            nom: nom(s),
            h: s.h,
            lh: s.lh,
        })
        .collect();
    let champs = Action::Champs {
        id: i.id,
        titre: i.titre,
        cours,
        sorte: i.sorte,
        d: i.date.0,
        heure: None,
        poids: i.poids,
        parties,
    };
    faire(e, t, champs);
}

#[test]
fn renommer_un_chapitre_garde_ses_jours_et_ses_rappels() {
    let (mut e, t) = depart();
    let (id, un, _) = chapitre_fini(&e);
    let i = e.plan.travail(&id).unwrap().clone();
    let deux = &(i
        .parties
        .iter()
        .filter(|s| s.est_un_chapitre())
        .nth(1)
        .unwrap()
        .nom);
    // Sans numéro, les jours suivent le nom. Le chapitre qui prend le nom d'un
    // chapitre enlevé ne prend ni ses jours ni ses révisions faites.
    renommer(
        &mut e,
        t,
        &id,
        &[(&un, "Voir les ports"), (deux, "Voir les puces")],
    );
    let [ports, puces] = ["ports", "puces"].map(|n| format!("{id}|Voir les {n}"));
    regler_a_part(
        &mut e,
        t,
        &[(&ports, &[3]), (&puces, &[9]), ("GEL-9999", &[4])],
    );
    e.plan.rappels.clear();
    let fait = Rappel {
        fait: true,
        ..Rappel::default()
    };
    e.plan.rappels.insert(format!("{puces}|9j"), fait);
    e.plan
        .rappels
        .insert(format!("{ports}|3j"), Rappel::default());
    let noms = [("Voir les ports", "Voir les puces"), ("Voir les puces", "")];
    renommer(&mut e, t, &id, &noms);
    let propres: Vec<_> = (e.plan.retention.propres.iter()).collect();
    assert_eq!(
        propres,
        [(&"GEL-9999".to_string(), &vec![4]), (&puces, &vec![3])]
    );
    let rappels: Vec<_> = e.plan.rappels.iter().collect();
    assert_eq!(rappels, [(&format!("{puces}|3j"), &Rappel::default())]);
    // Avec un numéro, le titre peut changer. Un vieux nom ne ramène rien.
    renommer(&mut e, t, &id, &[("Voir les puces", "Voir ch. 71 : puces")]);
    renommer(&mut e, t, &id, &[("Voir ch. 71 : puces", "Voir ch. 71")]);
    let jours = |e: &Etat, partie: &str| {
        let i = e.plan.travail(&id).unwrap();
        e.plan.retention.ecarts_de(i, partie).to_vec()
    };
    assert_eq!(jours(&e, "Voir ch. 71"), [3]);
    renommer(&mut e, t, &id, &[("Voir ch. 71", "Voir les puces")]);
    regler_a_part(&mut e, t, &[(&puces, &[5])]);
    renommer(&mut e, t, &id, &[("Voir les puces", "Voir ch. 71")]);
    assert_eq!(jours(&e, "Voir ch. 71"), [5]);
    // « Exercices ch. 71 » n'est pas le chapitre 71, et un chapitre qui prend un
    // numéro déjà là ne change pas ses jours.
    let i = e.plan.travail_mut(&id).unwrap();
    for nom in ["Exercices ch. 71 et 73", "Voir ch. 73"] {
        i.parties.push(Partie::new(nom, 1.0, true));
    }
    let cles = [71, 73].map(|n| format!("GEL-9999|{n}"));
    regler_a_part(&mut e, t, &[(&cles[0], &[5]), (&cles[1], &[6])]);
    let exercices = ("Exercices ch. 71 et 73", "Exercices ch. 73");
    renommer(
        &mut e,
        t,
        &id,
        &[exercices, ("Voir ch. 71", "Voir ch. 73 bis")],
    );
    assert_eq!(jours(&e, "Voir ch. 73"), [6]);
    renommer(
        &mut e,
        t,
        &id,
        &[("Voir ch. 73", ""), ("Voir ch. 73 bis", "Voir ch. 71")],
    );
    assert_eq!(jours(&e, "Voir ch. 71"), [6]);
    assert_eq!(e.plan.retention.propres.len(), 1);
    // Un autre cours : les jours du chapitre suivent, ceux du cours changent
    // sans ramener une révision passée.
    let fini = Partie {
        p: 100.0,
        fini: Some(Jour(t - 30)),
        ..Partie::new("Voir ch. 72", 1.0, true)
    };
    e.plan.travail_mut(&id).unwrap().parties.push(fini);
    e.plan.travail_mut(&id).unwrap().cours = None;
    regler_a_part(
        &mut e,
        t,
        &[(&format!("{id}|Voir ch. 71"), &[5]), ("MAT-9998", &[9])],
    );
    changer_de_cours(&mut e, t, &id, "MAT-9998");
    assert_eq!(jours(&e, "Voir ch. 71"), [5]);
    assert_eq!(jours(&e, "Voir ch. 72"), [9]);
    assert!(ecarts_a_venir(&e, t, &id, "Voir ch. 72").is_empty());
}

#[test]
fn la_vue_dit_quand_un_chapitre_est_fini() {
    let (mut e, t) = depart();
    faire(&mut e, t, Action::AideClaude { active: true });
    let (id, partie, fin) = chapitre_fini(&e);
    let v = super::vue::vue(&e, t);
    let mut prevus = 0;
    for i in &v.travaux {
        for s in &i.parties {
            let examen = i.examen && s.partie.est_un_chapitre();
            assert_eq!(s.chapitre.is_some(), examen);
            let Some(ch) = &s.chapitre else { continue };
            if let (Some(d), true) = (ch.jour, ch.prevu) {
                assert!(d >= t && d <= i.d && s.partie.p < 100.0);
                prevus += 1;
            }
            if i.id == id && s.partie.nom == partie {
                assert_eq!((ch.jour, ch.prevu), (Some(fin), false));
                let i = e.plan.travail(&id).unwrap();
                assert_eq!(ch.cle, Retention::cle_du_chapitre(i, &partie));
            }
        }
    }
    assert!(prevus > 0);
}

#[test]
fn un_reglage_d_avant_se_relit() {
    // Un réglage d'avant, sans jours propres, se relit ; et rien de plus ne s'écrit.
    let texte = serde_json::to_string(&Retention::default()).unwrap();
    assert_eq!(texte, r#"{"active":true,"h":0.25,"ecarts":[2,7,21]}"#);
    assert_eq!(
        serde_json::from_str::<Retention>(&texte).unwrap(),
        Retention::default()
    );
}

#[test]
fn les_vieilles_cles_se_lisent_en_jours() {
    let mut p = Plan::default();
    let fait = Rappel {
        fait: true,
        ..Rappel::default()
    };
    p.rappels.insert("GEL/intra|Voir ch. 1|1".into(), fait);
    p.rappels
        .insert("GEL/intra|Voir ch. 1|21j".into(), Rappel::default());
    // Deux fois 7 jours : ce qui est fait le reste.
    p.retention.ecarts = vec![2, 7, 7, 21];
    p.rappels
        .insert("GEL/intra|Voir ch. 1|2".into(), Rappel::default());
    let seance = |rev: &str| Fait {
        rev: Some(rev.into()),
        ..Fait::default()
    };
    let l = vec![seance("GEL/intra|Voir ch. 1|1"), seance("x|Voir ch. 2|9")];
    p.faits.insert(Jour(5), l);
    for _ in 0..2 {
        p.cles_en_jours();
        assert_eq!(p.retention.ecarts, [2, 7, 21]);
        let cles: Vec<&str> = p.rappels.keys().map(String::as_str).collect();
        assert_eq!(
            cles,
            ["GEL/intra|Voir ch. 1|21j", "GEL/intra|Voir ch. 1|7j"]
        );
        assert!(p.rappels["GEL/intra|Voir ch. 1|7j"].fait);
        let revs: Vec<_> = p.faits[&Jour(5)]
            .iter()
            .map(|f| f.rev.clone().unwrap())
            .collect();
        assert_eq!(revs, ["GEL/intra|Voir ch. 1|7j", "x|Voir ch. 2|0j"]);
    }
}

// ---- Le suivi --------------------------------------------------------------

fn echeance(id: &str, sorte: Sorte, date: &str, chapitres: &[&str]) -> Echeance {
    Echeance {
        id: format!("GEL-9999/{id}"),
        evenement: String::new(),
        genre: sorte.genre(),
        titre: id.into(),
        cours: Some("GEL-9999".into()),
        date: date.into(),
        heure: None,
        poids: Some(10.0),
        effort: None,
        chapitres: chapitres.iter().map(|c| c.to_string()).collect(),
        sorte: Some(sorte),
    }
}

fn chapitres() -> BTreeMap<String, Vec<Chapitre>> {
    let c = [
        "Microcontrôleurs et chaîne de compilation",
        "Entrées-sorties numériques et interruptions",
        "Minuteries et modulation PWM",
        "Communication série : UART, SPI, I2C",
        "Conversion analogique-numérique",
    ];
    BTreeMap::from([(
        "GEL-9999".to_string(),
        c.iter()
            .enumerate()
            .map(|(n, t)| Chapitre {
                id: format!("c{}", n + 1),
                titre: t.to_string(),
            })
            .collect(),
    )])
}

/// Une session LearnHarness : (titre, [(notion, vue)], jour).
fn session(titre: &str, notions: &[(&str, bool)], jour: &str) -> Session {
    Session {
        id: titre.into(),
        titre: titre.into(),
        genre: crate::learnharness::Genre::Theorie,
        cours: Some("GEL-9999".into()),
        modifiee: format!("{jour}T20:00:00.000Z"),
        progression: Some(Progression {
            vus: notions.iter().filter(|n| n.1).count() as u32,
            total: notions.len() as u32,
        }),
        notions: notions
            .iter()
            .map(|(t, vue)| Notion {
                titre: t.to_string(),
                vue: *vue,
            })
            .collect(),
    }
}

fn suivre(p: &mut Plan, e: &[Echeance], cours: Option<&[Cours]>, jour: &str) {
    synchroniser(
        p,
        &Lectures {
            echeances: e,
            agenda_lu: false,
            cours,
            chapitres: &chapitres(),
        },
        Jour::lire(jour).unwrap().0,
    );
}

fn noms(p: &Plan, id: &str) -> Vec<String> {
    let i = p.travail(&format!("GEL-9999/{id}")).unwrap();
    i.parties.iter().map(|s| s.nom.clone()).collect()
}

#[test]
fn les_parties_viennent_du_plan_de_cours() {
    let mut p = Plan::default();
    let e = [
        echeance("Quiz 1", Sorte::Quiz, "2027-01-29", &["c1", "c2"]),
        echeance(
            "Intra",
            Sorte::Examen,
            "2027-03-05",
            &["c1", "c2", "c3", "c4"],
        ),
        echeance("Final", Sorte::Examen, "2027-04-23", &[]),
        echeance("TP 1", Sorte::Tp, "2027-02-05", &[]),
    ];
    suivre(&mut p, &e, None, "2027-01-11");
    // Un chapitre va au premier examen qui le couvre.
    assert_eq!(
        noms(&p, "Quiz 1"),
        [
            "Voir ch. 1 : Microcontrôleurs et chaîne de compilation",
            "Voir ch. 2 : Entrées-sorties numériques et interruptions",
            "Exercices ch. 1 et 2"
        ]
    );
    assert_eq!(
        noms(&p, "Intra"),
        [
            "Voir ch. 3 : Minuteries et modulation PWM",
            "Voir ch. 4 : Communication série : UART, SPI, I2C",
            "Exercices ch. 1 à 4",
            "Révision finale"
        ]
    );
    // Sans liste, l'examen final couvre tout le cours.
    assert_eq!(
        noms(&p, "Final")[0],
        "Voir ch. 5 : Conversion analogique-numérique"
    );
    assert_eq!(noms(&p, "TP 1"), ["Faire le TP"]);
    // Les durées standard, au total.
    let total = |id: &str| p.travail(&format!("GEL-9999/{id}")).unwrap().total();
    assert_eq!(
        (total("Quiz 1"), total("Intra"), total("TP 1")),
        (3.0, 14.0, 5.0)
    );
}

#[test]
fn les_jours_d_un_chapitre_suivent_le_plan_de_cours() {
    let mut p = Plan::default();
    let intra = echeance("Intra", Sorte::Examen, "2027-03-05", &["c1", "c2"]);
    suivre(&mut p, std::slice::from_ref(&intra), None, "2027-01-11");
    let jours = |p: &Plan, id: &str| {
        let i = p.travail(&format!("GEL-9999/{id}")).unwrap();
        p.retention.ecarts_de(i, &i.parties[0].nom).to_vec()
    };
    let i = p.travail("GEL-9999/Intra").unwrap();
    let cle = Retention::cle_du_chapitre(i, "Voir ch. 1");
    p.retention.propres.insert(cle, vec![3]);
    assert_eq!(jours(&p, "Intra"), [3]);
    // Un quiz ajouté avant prend le chapitre 1 : ses jours suivent.
    let quiz = echeance("Quiz 1", Sorte::Quiz, "2027-01-29", &["c1"]);
    suivre(&mut p, &[quiz, intra], None, "2027-01-11");
    assert_eq!(jours(&p, "Quiz 1"), [3]);
    assert_eq!(jours(&p, "Intra"), [2, 7, 21]);
}

#[test]
fn une_duree_changee_dans_l_agenda_change_les_parties() {
    let mut p = Plan::default();
    let mut e = [echeance(
        "Intra",
        Sorte::Examen,
        "2027-03-05",
        &["c1", "c2"],
    )];
    suivre(&mut p, &e, None, "2027-02-01");
    e[0].effort = Some(7.0);
    e[0].date = "2027-03-09".into();
    suivre(&mut p, &e, None, "2027-02-01");
    let i = p.travail("GEL-9999/Intra").unwrap();
    assert!((i.total() - 7.0).abs() < 0.01);
    assert_eq!(i.date.to_string(), "2027-03-09");
    // Elle n'est plus dans l'app : hors du plan, sans perdre ce qu'on sait.
    suivre(&mut p, &[], None, "2027-02-01");
    assert!(p.travail("GEL-9999/Intra").unwrap().absent);
    suivre(&mut p, &e, None, "2027-02-01");
    assert!(!p.travail("GEL-9999/Intra").unwrap().absent);
}

#[test]
fn le_pourcent_vient_de_learnharness_sauf_s_il_est_mis_a_la_main() {
    let e = [echeance(
        "Intra",
        Sorte::Examen,
        "2027-03-05",
        &["c1", "c2", "c3"],
    )];
    let lire = |minuteries: bool| {
        par_cours(vec![
            // Une session peut couvrir des bouts de deux chapitres.
            session(
                "Bases des systèmes embarqués",
                &[
                    ("Registres d'un microcontrôleur", true),
                    ("Compilation croisée", true),
                    ("Interruptions matérielles", false),
                ],
                "2027-02-03",
            ),
            session(
                "Chapitre 3 : le temps",
                &[("Compteur", true), ("Rapport cyclique", minuteries)],
                "2027-02-04",
            ),
        ])
    };
    let mut p = Plan::default();
    suivre(&mut p, &e, Some(&lire(false)), "2027-02-04");
    let pc = |p: &Plan| -> Vec<f64> {
        p.travail("GEL-9999/Intra")
            .unwrap()
            .parties
            .iter()
            .map(|s| s.p)
            .collect()
    };
    assert_eq!(pc(&p)[..3], [100.0, 0.0, 50.0]);
    let fini = p.travail("GEL-9999/Intra").unwrap().parties[0].fini;
    assert_eq!(fini, Jour::lire("2027-02-03"));

    // « C'est fait » note le temps, mais laisse le % à LearnHarness.
    let t = Jour::lire("2027-02-04").unwrap().0;
    let mut etat = avec_max(p, 14.0);
    faire(&mut etat, t, noter(t, "GEL-9999/Intra", 0.5));
    assert_eq!(pc(&etat.plan)[1..3], [0.0, 50.0]);
    assert_eq!(etat.plan.heures_faites(t), 0.5);

    // À la main : c'est lui qui a raison, jusqu'à ce qu'il rende la partie.
    let partie = noms(&etat.plan, "Intra")[2].clone();
    let id = "GEL-9999/Intra".to_string();
    faire(
        &mut etat,
        t,
        Action::Pourcent {
            id: id.clone(),
            partie: partie.clone(),
            p: 20.0,
        },
    );
    suivre(&mut etat.plan, &e, Some(&lire(true)), "2027-02-04");
    assert_eq!(pc(&etat.plan)[2], 20.0);
    faire(&mut etat, t, Action::SuivreLearnharness { id, partie });
    assert_eq!(pc(&etat.plan)[2], 100.0);
}

#[test]
fn ce_qui_n_est_pas_note_devient_du_retard() {
    let e = [echeance("TP 1", Sorte::Tp, "2027-02-10", &[])];
    let mut p = Plan::default();
    suivre(&mut p, &e, None, "2027-02-03");
    let prevu: f64 = p.propose.blocs.iter().map(|b| b.h).sum();
    assert!(prevu > 0.0);
    suivre(&mut p, &e, None, "2027-02-05");
    let d = Jour::lire("2027-02-03").unwrap();
    assert_eq!(p.manques[&d].iter().map(|m| m.h).sum::<f64>(), prevu);
    assert_eq!(p.manques.len(), 2, "le 3 et le 4 février");
    let retard = p.travail("GEL-9999/TP 1").unwrap().retard;
    assert!(retard > prevu);
    // Relire le même jour ne change rien.
    let avant = p.clone();
    suivre(&mut p, &e, None, "2027-02-05");
    assert_eq!(p, avant);
    // « Je l'avais fait » : la séance va au bon jour, le retard baisse.
    let t = Jour::lire("2027-02-05").unwrap().0;
    let m = p.manques[&d][0].clone();
    let mut etat = avec_max(p, 14.0);
    faire(
        &mut etat,
        t,
        Action::Noter {
            d: d.0,
            id: m.id.clone(),
            h: m.h,
            parties: None,
            note: String::new(),
            bloc: None,
            manque: Some((d.0, m.k)),
        },
    );
    assert!(!etat.plan.manques.contains_key(&d));
    assert_eq!(etat.plan.faits[&d][0].h, m.h);
    assert!(etat.plan.travail(&m.id).unwrap().retard < retard);
    // L'ajouter après coup, sans passer par ce qui était prévu, suffit aussi.
    faire(
        &mut etat,
        t,
        Action::Noter {
            d: d.0 + 1,
            id: m.id.clone(),
            h: 0.5,
            parties: None,
            note: String::new(),
            bloc: None,
            manque: None,
        },
    );
    assert!(etat.plan.manques.is_empty());
}

#[test]
fn etudier_dans_learnharness_suffit_a_ne_pas_etre_en_retard() {
    let e = [echeance(
        "Intra",
        Sorte::Examen,
        "2027-02-12",
        &["c1", "c2"],
    )];
    let lire = |vues: usize, jour: &str| {
        let notions: Vec<(&str, bool)> = ["Registres", "Compilation", "Éditeur de liens", "Flash"]
            .into_iter()
            .enumerate()
            .map(|(n, t)| (t, n < vues))
            .collect();
        par_cours(vec![session("Chapitre 1", &notions, jour)])
    };
    let mut p = Plan::default();
    suivre(&mut p, &e, Some(&lire(0, "2027-02-02")), "2027-02-03");
    let mut sans = p.clone();
    // Le lendemain, LearnHarness a vu tout le chapitre 1 la veille.
    suivre(&mut p, &e, Some(&lire(4, "2027-02-03")), "2027-02-04");
    suivre(&mut sans, &e, Some(&lire(0, "2027-02-02")), "2027-02-04");
    let retard = |p: &Plan| p.travail("GEL-9999/Intra").unwrap().retard;
    assert!(retard(&p) < retard(&sans));
    let hier = Jour::lire("2027-02-03").unwrap();
    assert_eq!(p.lus[&hier][0].a, 100.0);
    assert!(sans.manques.contains_key(&hier));
}

#[test]
fn une_longue_absence_ne_fait_pas_une_montagne() {
    let e = [echeance("Rapport", Sorte::Rapport, "2027-04-10", &[])];
    let mut p = Plan::default();
    suivre(&mut p, &e, None, "2026-12-20");
    suivre(&mut p, &e, None, "2027-04-01");
    assert!(p.manques.is_empty());
    assert_eq!(p.travail("GEL-9999/Rapport").unwrap().retard, 0.0);
    // L'horloge recule (voyage) : rien ne casse.
    suivre(&mut p, &e, None, "2027-03-31");
    assert_eq!(p.jour, Jour::lire("2027-03-31"));
}

// ---- La source des échéances et les copies ---------------------------------

#[test]
fn l_agenda_suit_le_plan_et_l_annulation() {
    let (mut e, t) = depart();
    for i in &mut e.plan.travaux {
        i.evenement = format!("ev-{}", i.id);
    }
    let avant = e.clone();
    // Régler le plan ne touche pas aux échéances.
    faire(&mut e, t, Action::Semaine { d: t + 7, h: 9.0 });
    faire(&mut e, t, noter(t, "tp2", 1.0));
    assert!(suites(&avant.plan, &e.plan).is_empty());

    let i = e.plan.travail("tp2").unwrap().clone();
    let mut parties: Vec<PartieModifiee> = i
        .parties
        .iter()
        .map(|s| PartieModifiee {
            avant: Some(s.nom.clone()),
            nom: s.nom.clone(),
            h: s.h,
            lh: s.lh,
        })
        .collect();
    parties[1].h += 2.0;
    faire(
        &mut e,
        t,
        Action::Champs {
            id: "tp2".into(),
            titre: "TP 2 bis".into(),
            cours: i.cours.clone(),
            sorte: Sorte::Projet,
            d: i.date.0 + 1,
            heure: None,
            poids: i.poids,
            parties,
        },
    );
    let s = suites(&avant.plan, &e.plan);
    let [Suite::Modifier {
        evenement,
        changement,
        ..
    }] = s.as_slice()
    else {
        panic!("{s:?}");
    };
    assert_eq!(evenement, "ev-tp2");
    assert_eq!(changement.titre.as_deref(), Some("TP 2 bis"));
    assert_eq!(changement.sorte, Some(Sorte::Projet));
    assert_eq!(changement.effort, Some(7.0));
    assert_eq!(changement.cours, None);
    // Annuler demande le changement inverse.
    let s = suites(&e.plan, &avant.plan);
    assert!(matches!(&s[..], [Suite::Modifier { changement, .. }]
        if changement.titre.as_deref() == Some("TP 2") && changement.effort.is_none()));

    // Ajouter, puis annuler : l'échéance est créée, puis supprimée.
    let avant = e.clone();
    faire(
        &mut e,
        t,
        Action::Ajouter {
            titre: "Devoir 5".into(),
            cours: Some("MAT-9998".into()),
            sorte: Sorte::Devoir,
            d: t + 20,
            h: 3.0,
            poids: None,
        },
    );
    let s = suites(&avant.plan, &e.plan);
    assert!(matches!(&s[..], [Suite::Ajouter(n)] if n.id == "MAT-9998/devoir-5"));
    let s = suites(&e.plan, &avant.plan);
    assert!(matches!(&s[..], [Suite::Supprimer { id, .. }] if id == "MAT-9998/devoir-5"));
    // Supprimer enlève aussi l'échéance, mais garde ce qui a été noté ;
    // annuler la remet.
    let mut sans = e.clone();
    faire(&mut sans, t, Action::Supprimer { id: "tp2".into() });
    let s = suites(&e.plan, &sans.plan);
    assert!(matches!(&s[..], [Suite::Supprimer { evenement, .. }] if evenement == "ev-tp2"));
    assert!(sans.plan.travail("tp2").is_some());
    assert!(repartir(&sans.plan, t)
        .journee(t)
        .iter()
        .all(|b| b.id != "tp2"));
    let s = suites(&sans.plan, &e.plan);
    assert!(matches!(&s[..], [Suite::Ajouter(n)] if n.id == "tp2"));
    // Retirer du plan garde l'échéance.
    let avant = e.clone();
    faire(&mut e, t, Action::Retirer { id: "tp2".into() });
    assert!(suites(&avant.plan, &e.plan).is_empty());
    assert!(repartir(&e.plan, t)
        .journee(t)
        .iter()
        .all(|b| b.id != "tp2"));
}

#[test]
fn les_copies_des_seances_suivent() {
    let (mut e, t) = depart();
    e.plan.faits.clear();
    faire(&mut e, t, noter(t, "tp2", 1.0));
    e.plan.faits.get_mut(&Jour(t)).unwrap()[0].evenement = Some("ev1".into());
    let k = e.plan.faits[&Jour(t)][0].k.clone();
    let avant = e.clone();
    faire(&mut e, t, Action::RetirerSeance { d: t, k });
    suivre_les_copies(&avant.plan, &mut e.plan);
    assert_eq!(e.plan.copies_a_enlever, ["ev1"]);
    // Annuler : la séance revient, sa copie sera refaite.
    let mut revenu = avant.plan.clone();
    suivre_les_copies(&e.plan, &mut revenu);
    assert_eq!(revenu.faits[&Jour(t)][0].evenement, None);
    assert_eq!(revenu.copies_a_enlever, ["ev1"]);
}

#[test]
fn claude_propose_et_le_plan_avance_une_fois_confirme() {
    let (mut e, t) = depart();
    let rendus = vec![Rendu {
        id: "proj".into(),
        parties: BTreeMap::from([("Firmware".into(), 70.0), ("Boîtier".into(), 100.0)]),
        h: 1.5,
    }];
    faire(
        &mut e,
        t,
        Action::Rendre {
            d: t,
            rendus,
            note: "Alex a terminé le boîtier.".into(),
        },
    );
    let i = e.plan.travail("proj").unwrap();
    assert_eq!((i.parties[1].p, i.parties[2].p), (70.0, 100.0));
    let f = &e.plan.faits[&Jour(t)][0];
    assert_eq!((f.note.as_str(), f.h), ("Alex a terminé le boîtier.", 1.5));
}

#[test]
fn genre_et_sorte_vont_ensemble() {
    assert_eq!(Sorte::Quiz.genre(), Genre::Examen);
    for s in Sorte::TOUTES {
        assert!(estimation_standard(s) > 0.0);
        let p = parties_de_depart(s, estimation_standard(s), None);
        let total: f64 = p.iter().map(|s| s.h).sum();
        assert_eq!(total, estimation_standard(s));
    }
}

// ---- Le retour après une révision ----------------------------------------------

/// Un chapitre fini, rien de révisé, et sa première révision (2 jours) faite
/// à temps : (état, ce jour-là, id, partie, clé de la séance).
fn une_revision_faite() -> (Etat, i64, String, String, String) {
    let (mut e, t) = depart();
    faire(&mut e, t, Action::AideClaude { active: true });
    let (id, partie, fin) = chapitre_fini(&e);
    sans_revision_faite(&mut e);
    let t = fin + 2;
    let k = cle_de_revision(&id, &partie, 2);
    faire(&mut e, t, Action::RevisionFaite { d: t, k: k.clone() });
    let f = e.plan.faits[&Jour(t)].last().unwrap();
    assert_eq!(f.rev.as_ref(), Some(&k));
    let k = f.k.clone();
    (e, t, id, partie, k)
}

fn retour(e: &mut Etat, d: i64, k: &str, retenu: impl Into<Option<f64>>) {
    let action = Action::RetourRevision {
        d,
        k: k.into(),
        retenu: retenu.into(),
        note: " Les priorités ".into(),
    };
    faire(e, d, action);
}

/// Les révisions à venir d'un chapitre : dans combien de jours, et le jour où
/// la prochaine serait sans le retour.
fn a_venir(e: &Etat, t: i64, id: &str, partie: &str) -> Vec<(i64, Option<i64>)> {
    let c = repartir(&e.plan, t);
    (c.revisions.iter())
        .flat_map(|(d, l)| l.iter().map(move |r| (*d, r)))
        .filter(|(_, r)| r.id == id && r.partie == partie)
        .map(|(d, r)| (d - t, r.sans_retour.map(|s| s - t)))
        .collect()
}

#[test]
fn ce_qui_est_reste_bouge_seulement_la_prochaine_revision() {
    let (mut e, t, id, partie, k) = une_revision_faite();
    // Prévues 5 et 19 jours plus tard.
    let cas = [
        (None, 5, None),
        (Some(0.0), 1, Some(5)),
        (Some(30.0), 3, Some(5)),
        (Some(75.0), 5, None),
        (Some(100.0), 8, Some(5)),
        (Some(250.0), 8, Some(5)),
    ];
    for (retenu, prochaine, sans) in cas {
        retour(&mut e, t, &k, retenu);
        let attendu = [(prochaine, sans), (19, None)];
        assert_eq!(a_venir(&e, t, &id, &partie), attendu, "{retenu:?}");
    }
    let f = e.plan.faits[&Jour(t)].last().unwrap();
    assert_eq!((f.retenu, f.note.as_str()), (Some(100.0), "Les priorités"));
    // La vue le dit : à la séance, et à la prochaine.
    let v = super::vue::vue(&e, t);
    let jour = |d: i64| &v.journees[(d - v.debut) as usize];
    let fait = jour(t).faits.iter().find(|f| f.k == k).unwrap();
    assert_eq!(fait.retenu, Some(100.0));
    assert_eq!(fait.rev, Some(cle_de_revision(&id, &partie, 2)));
    let mut prochaines = jour(t + 8).rappels.iter();
    assert!(prochaines.any(|r| r.sans_retour == Some(t + 5) && !r.ajoutee));
    // Remise à faire : le retour s'en va avec elle.
    faire(&mut e, t, Action::RetirerSeance { d: t, k: k.clone() });
    assert_eq!(
        a_venir(&e, t, &id, &partie),
        [(0, None), (5, None), (19, None)]
    );
    let parti = Action::RetourRevision {
        d: t,
        k,
        retenu: None,
        note: String::new(),
    };
    assert!(e.appliquer(&parti, t).is_err());
}

#[test]
fn une_revision_qui_en_rejoint_une_autre_lui_laisse_la_place() {
    let (mut e, t, id, partie, k) = une_revision_faite();
    regler_les_jours(&mut e, t, &[2, 7, 9]);
    retour(&mut e, t, &k, 100.0);
    assert_eq!(a_venir(&e, t, &id, &partie), [(7, Some(5))]);
    // Faite, elle vaut aussi pour celle qui lui a laissé la place.
    let k = cle_de_revision(&id, &partie, 9);
    faire(&mut e, t + 7, Action::RevisionFaite { d: t + 7, k });
    assert_eq!(a_venir(&e, t + 7, &id, &partie), []);
}

#[test]
fn un_jour_choisi_ou_saute_ne_bouge_pas_avec_le_retour() {
    let (e, t, id, partie, k) = une_revision_faite();
    let prochaine = cle_de_revision(&id, &partie, 7);
    let mut choisie = e.clone();
    let vers = t + 6;
    faire(
        &mut choisie,
        t,
        Action::DeplacerRevision {
            k: prochaine.clone(),
            vers,
        },
    );
    retour(&mut choisie, t, &k, 10.0);
    assert_eq!(a_venir(&choisie, t, &id, &partie), [(6, None), (19, None)]);
    let mut sautee = e.clone();
    faire(&mut sautee, t, Action::SauterRevision { k: prochaine });
    retour(&mut sautee, t, &k, 10.0);
    assert_eq!(a_venir(&sautee, t, &id, &partie), [(19, None)]);
}

#[test]
fn la_derniere_revision_mal_passee_en_ajoute_une() {
    let (mut e, t, id, partie, k) = une_revision_faite();
    regler_les_jours(&mut e, t, &[2]);
    for (retenu, attendu) in [(None, vec![]), (Some(75.0), vec![]), (Some(50.0), vec![15])] {
        retour(&mut e, t, &k, retenu);
        let jours: Vec<i64> = a_venir(&e, t, &id, &partie).iter().map(|r| r.0).collect();
        assert_eq!(jours, attendu, "{retenu:?}");
    }
    let r = repartir(&e.plan, t).revisions[&(t + 15)].clone();
    let r = r.into_iter().find(|r| r.ajoutee).unwrap();
    assert_eq!(r.ecart, 17);
    // Elle se fait comme les autres, avec son propre retour.
    let t2 = t + 15;
    faire(&mut e, t2, Action::RevisionFaite { d: t2, k: r.k });
    assert_eq!(a_venir(&e, t2, &id, &partie), []);
    let k = e.plan.faits[&Jour(t2)].last().unwrap().k.clone();
    retour(&mut e, t2, &k, 0.0);
    assert_eq!(a_venir(&e, t2, &id, &partie), [(4, None)]);
    // Jamais après l'examen du cours.
    e.plan
        .travaux
        .iter_mut()
        .filter(|i| i.examen())
        .for_each(|i| i.date = Jour(t2 + 3));
    assert_eq!(a_venir(&e, t2, &id, &partie), []);
}

#[test]
fn une_revision_faite_vaut_pour_celles_manquees_avant() {
    let (mut e, _, id, partie, _) = une_revision_faite();
    sans_revision_faite(&mut e);
    let fin = chapitre_fini(&e).2;
    let t = fin + 8;
    assert_eq!(
        a_venir(&e, t, &id, &partie).len(),
        2,
        "une seule manquée revient"
    );
    let k = cle_de_revision(&id, &partie, 7);
    faire(&mut e, t, Action::RevisionFaite { d: t, k });
    assert_eq!(a_venir(&e, t, &id, &partie), [(13, None)]);
}

#[test]
fn un_chapitre_repris_oublie_le_retour_d_avant() {
    let (mut e, t, id, partie, k) = une_revision_faite();
    retour(&mut e, t, &k, 0.0);
    assert_eq!(a_venir(&e, t, &id, &partie)[0], (1, Some(5)));
    let (id, partie) = (id.clone(), partie.clone());
    let p = 50.0;
    faire(
        &mut e,
        t,
        Action::Pourcent {
            id: id.clone(),
            partie: partie.clone(),
            p,
        },
    );
    let fin = repartir(&e.plan, t).fins[&(id.clone(), partie.clone())];
    for (jours, sans) in a_venir(&e, t, &id, &partie) {
        assert!(t + jours > fin && sans.is_none(), "{jours} {fin}");
    }
}

#[test]
fn ce_qui_change_une_revision_en_plus_suit_celle_d_avant() {
    let (mut e, t, id, partie, k) = une_revision_faite();
    regler_les_jours(&mut e, t, &[2]);
    retour(&mut e, t, &k, 10.0);
    let en_plus = cle_de_revision(&id, &partie, t);
    faire(&mut e, t, Action::SauterRevision { k: en_plus });
    assert_eq!(a_venir(&e, t, &id, &partie), []);
    // La séance change de jour : toujours sautée.
    faire(
        &mut e,
        t,
        Action::DeplacerSeance {
            d: t,
            k: k.clone(),
            vers: t - 1,
        },
    );
    assert_eq!(a_venir(&e, t, &id, &partie), []);
    // Faite, elle aussi garde son lien : remise à faire, elle revient.
    let mut faite = e.clone();
    faire(
        &mut faite,
        t,
        Action::DeplacerSeance {
            d: t - 1,
            k: k.clone(),
            vers: t,
        },
    );
    let en_plus = cle_de_revision(&id, &partie, t);
    faite.plan.rappels.remove(&en_plus);
    let t6 = t + 6;
    faire(&mut faite, t6, Action::RevisionFaite { d: t6, k: en_plus });
    faire(
        &mut faite,
        t6,
        Action::DeplacerSeance {
            d: t,
            k: k.clone(),
            vers: t - 1,
        },
    );
    assert_eq!(a_venir(&faite, t6, &id, &partie), []);
    let k6 = faite.plan.faits[&Jour(t6)].last().unwrap().k.clone();
    faire(&mut faite, t6, Action::RetirerSeance { d: t6, k: k6 });
    assert_eq!(a_venir(&faite, t6, &id, &partie).len(), 1);
    // Remise à faire, puis refaite : le nouveau retour en pose une autre.
    faire(&mut e, t, Action::RetirerSeance { d: t - 1, k });
    let (d, k) = (t - 1, cle_de_revision(&id, &partie, 2));
    faire(&mut e, t, Action::RevisionFaite { d, k });
    let k = e.plan.faits[&Jour(d)].last().unwrap().k.clone();
    let note = String::new();
    faire(
        &mut e,
        t,
        Action::RetourRevision {
            d,
            k,
            retenu: Some(10.0),
            note,
        },
    );
    assert_eq!(a_venir(&e, t, &id, &partie).len(), 1);
}

#[test]
fn le_retour_refait_la_copie_de_la_seance() {
    let (mut e, t, _, _, k) = une_revision_faite();
    let copie = |e: &mut Etat| {
        let f = e.plan.faits.get_mut(&Jour(t)).unwrap();
        f.last_mut().unwrap().evenement.replace("E1".into())
    };
    copie(&mut e);
    retour(&mut e, t, &k, 30.0);
    assert_eq!(copie(&mut e), None);
    let f = e.plan.faits[&Jour(t)].last().unwrap();
    let s = super::seance(&e.plan, Jour(t), f).unwrap();
    assert!(
        s.quoi.iter().any(|q| q.ends_with(", 30 % resté")),
        "{:?}",
        s.quoi
    );
    // Le retour arrive pendant qu'une copie part : elle est refaite.
    e.plan.copies_a_enlever.clear();
    e.plan.jour = Some(Jour(t));
    retour(&mut e, t, &k, 50.0);
    super::ranger_la_copie(&mut e.plan, &k, &s, "E2".into());
    assert_eq!(e.plan.copies_a_enlever, ["E2"]);
    let f = e.plan.faits[&Jour(t)].last().unwrap();
    let neuve = super::seance(&e.plan, Jour(t), f).unwrap();
    super::ranger_la_copie(&mut e.plan, &k, &neuve, "E3".into());
    assert_eq!(copie(&mut e), Some("E3".to_string()));
    assert_eq!(e.plan.copies_a_enlever, ["E2"]);
}
/// Une session de cinq cours, avec cinq examens en onze jours (les données de
/// `perf.mjs`), sans rien de réglé à la main.
fn session_chargee(max: f64) -> (Etat, i64) {
    let json = include_str!("../../tests/donnees-perf/ca.k86td.dashboard-etude/reglages.json");
    let v: serde_json::Value = serde_json::from_str(json).unwrap();
    let plan: Plan = serde_json::from_value(v["plan"].clone()).unwrap();
    let t = plan.jour.unwrap().0;
    let mut e = avec_max(plan, max);
    e.plan.semaines.clear();
    e.plan.cibles.clear();
    e.plan.blocs.clear();
    (e, t)
}

#[test]
fn le_maximum_tient_tout_seul() {
    let (e, t) = session_chargee(f64::INFINITY);
    let libre = repartir(&e.plan, t);
    assert!(semaine(&e, t, t) > 52.0);
    for max in [45.0, 40.0, 35.0] {
        let (e, t) = session_chargee(max);
        let c = repartir(&e.plan, t);
        let a_venir = &c.total[c.w0..];
        assert!(
            a_venir.iter().all(|h| *h < max + 0.1),
            "{max} : {a_venir:?}"
        );
        let (a, b): (f64, f64) = (libre.total.iter().sum(), c.total.iter().sum());
        assert!((a - b).abs() < 0.1, "{max} : {a} et {b}");
        assert!(c.manque.is_empty());
    }
    // Rien ne dépasse : rien ne bouge, même à la fin d'une semaine.
    let (e, t) = session_chargee(60.0);
    for d in t..t + 7 {
        let mut libre = e.plan.clone();
        libre.max = f64::INFINITY;
        assert_eq!(repartir(&e.plan, d).x, repartir(&libre, d).x);
    }
}

#[test]
fn une_semaine_entamee_compte_ce_qui_est_fait() {
    let (mut e, t) = session_chargee(40.0);
    // Le vendredi, 36 h de faites, et rien de pressé : 4 h au plus d'ici lundi.
    for d in t..t + 4 {
        faire(
            &mut e,
            d,
            noter(d, "GEL-9999/projet-d-equipe-rapport-final", 9.0),
        );
    }
    let dus = |i: &&mut Travail| i.date.0 <= t + 7;
    for i in e.plan.travaux.iter_mut().filter(dus) {
        i.parties.iter_mut().for_each(|s| s.p = 98.0);
    }
    let c = repartir(&e.plan, t + 4);
    assert_eq!(c.faites[c.w0], 36.0);
    assert!(c.total[c.w0] < 40.1, "{:?}", c.total);
    assert!(c.total[c.w0 + 1] > 39.0, "{:?}", c.total);
}

#[test]
fn ce_que_tristan_regle_gagne_sur_le_maximum() {
    let (depart, t) = session_chargee(40.0);
    let d = t + 14;
    let mut e = depart.clone();
    faire(&mut e, t, Action::Semaine { d, h: 48.0 });
    assert!(proche(semaine(&e, t, d), 48.0));
    // Deux heures de plus un jour d'une semaine déjà pleine.
    let mut e = depart.clone();
    let h = heures(&e, t, t + 1) + 2.0;
    faire(&mut e, t, Action::Journee { d: t + 1, h });
    assert!(proche(heures(&e, t, t + 1), h));
    assert!((semaine(&e, t, t) - 42.0).abs() < 0.3);
    // Après un examen, les heures ajoutées vont à ce qui reste à faire.
    let plan = maquette().remove(7).plan;
    let e = avec_max(plan, 14.0);
    let t = e.plan.jour.unwrap().0;
    for d in t + 9..t + 12 {
        for h in [1.0, 2.0, 3.0, 4.0] {
            let mut e = e.clone();
            faire(&mut e, t, Action::Journee { d, h });
            assert_eq!(heures(&e, t, d), h, "{} : {h}", Jour(d));
        }
    }
}

#[test]
fn quand_tout_ne_rentre_pas_l_app_depasse_juste_assez() {
    let (mut e, t) = session_chargee(30.0);
    let c = repartir(&e.plan, t);
    let v = super::vue::vue(&e, t);
    let trop = v.depasse.unwrap();
    // Les examens du 27 février au 2 mars demandent 35 h, pas 52.
    assert_eq!((trop.de, trop.a), (c.w0, c.w0));
    assert_eq!(Jour(trop.date).to_string(), "2027-03-02");
    assert!(trop.h > 3.0 && trop.h < 5.5, "{}", trop.h);
    // Ce qui est ajouté à la main n'est pas « pour finir » à temps.
    let mut plus = e.clone();
    let h = heures(&e, t, t + 2) + 5.0;
    faire(&mut plus, t, Action::Journee { d: t + 2, h });
    let encore = super::vue::vue(&plus, t).depasse.unwrap();
    assert!(
        (encore.h - trop.h).abs() < 0.3,
        "{} et {}",
        encore.h,
        trop.h
    );
    assert!(c.total[c.w0 + 1..].iter().all(|h| *h < 30.6));
    assert!(v.manque.is_none() && c.manque.is_empty());
    // La veille de l'examen du mardi : au plus le double d'une journée moyenne.
    assert!(heures(&e, t, t + 7) <= 9.0);
    // Une semaine plus basse à la main : l'autre prend le reste.
    faire(&mut e, t, Action::Semaine { d: t + 7, h: 25.0 });
    assert!(proche(semaine(&e, t, t + 7), 25.0));
    assert!(semaine(&e, t, t) > 38.0);
    assert!(super::vue::vue(&e, t).manque.is_none());
    // Une semaine trop basse à la main ne charge pas celles d'après.
    let mut basse = e.clone();
    faire(&mut basse, t, Action::Semaine { d: t, h: 10.0 });
    faire(&mut basse, t, Action::SemaineAuto { d: t + 7 });
    let c = repartir(&basse.plan, t);
    assert!(
        c.total[c.w0 + 2..].iter().all(|h| *h < 31.0),
        "{:?}",
        c.total
    );
    // Et si les deux sont réglées, il manque vraiment des heures.
    faire(&mut e, t, Action::Semaine { d: t, h: 25.0 });
    let v = super::vue::vue(&e, t);
    assert!(v.manque.is_some() && v.depasse.is_none());
    // Avec assez de place, rien à dire.
    let (e, t) = session_chargee(40.0);
    assert_eq!(super::vue::vue(&e, t).depasse, None);
}

#[test]
fn des_semaines_serrees_depassent_egalement() {
    let (mut e, t) = session_chargee(30.0);
    // Un seul travail, bien trop gros pour ses quatre semaines.
    e.plan
        .travaux
        .retain(|i| i.id == "GEL-9999/projet-d-equipe-rapport-d-etape");
    e.plan.travaux[0]
        .parties
        .iter_mut()
        .for_each(|s| s.h = 100.0);
    e.plan.faits.clear();
    e.plan.manques.clear();
    let i = &e.plan.travaux[0];
    let (d, reste) = (i.date.0, i.reste());
    e.plan.max = 20.0;
    let c = repartir(&e.plan, t);
    let p = c.depassements[0];
    assert_eq!((p.de, p.a, p.fin), (c.w0, c.semaine_de(d), d + 1));
    let h = &c.total[p.de..=p.a];
    assert!(
        h.iter().all(|x| *x > 20.6 && (x - h[0]).abs() < 0.5),
        "{h:?} {reste}"
    );
    assert!((h.iter().sum::<f64>() - reste).abs() < 0.1);
}

#[test]
fn la_phrase_s_arrete_aux_semaines_reglees() {
    let (mut e, t) = session_chargee(20.0);
    faire(&mut e, t, Action::Semaine { d: t, h: 48.0 });
    faire(&mut e, t, Action::Semaine { d: t + 21, h: 5.0 });
    let c = repartir(&e.plan, t);
    let p = super::vue::vue(&e, t).depasse.unwrap();
    assert_eq!((p.de, p.a), (c.w0 + 1, c.w0 + 2));
}

/// Noté tout l'automne, avec un rapport d'automne encore à remettre en janvier.
#[test]
fn la_vague_commence_a_la_session_courante_sans_perdre_de_travail() {
    let jour = |j: &str| Jour::lire(j).unwrap().0;
    let e = [
        echeance("TP 1", Sorte::Tp, "2026-12-10", &[]),
        echeance("Rapport", Sorte::Rapport, "2027-01-15", &[]),
        echeance("Intra", Sorte::Examen, "2027-03-05", &[]),
    ];
    let mut p = Plan::default();
    suivre(&mut p, &e, None, "2026-12-01");
    let mut etat = avec_max(p, 14.0);
    let tp = "GEL-9999/TP 1";
    faire(
        &mut etat,
        jour("2026-12-01"),
        noter(jour("2026-12-01"), tp, 2.0),
    );
    let c = repartir(&etat.plan, jour("2026-12-20"));
    assert_eq!(c.debut, jour("2026-11-30"), "en automne, l'automne est là");

    let avant = etat.plan.clone();
    suivre(&mut etat.plan, &e, None, "2027-01-02");
    let v = super::vue::vue(&etat, jour("2027-01-02"));
    assert_eq!((v.debut, v.w0), (jour("2026-12-28"), 0));
    // Les deux travaux à venir sont là au complet, et rien d'ancien n'est effacé.
    let c = repartir(&etat.plan, jour("2027-01-02"));
    let prevu: f64 = c.x.iter().flatten().sum();
    let reste: f64 = v.travaux.iter().filter(|i| i.actif).map(|i| i.reste).sum();
    assert_eq!(v.travaux.iter().filter(|i| i.actif).count(), 2);
    assert!(reste > 0.0 && proche(prevu, reste), "{prevu} {reste}");
    assert!(v.total[0] > 0.0);
    assert_eq!(etat.plan.faits, avant.faits);
    assert!(etat.plan.travail(tp).is_some());

    // Le lundi d'après, rien de noté encore : on peut noter hier, ou le 1er.
    for lundi in ["2027-01-04", "2027-01-11"] {
        let c = repartir(&etat.plan, jour(lundi));
        assert_eq!(c.debut, jour("2026-12-28"), "{lundi}");
    }
    // Le 1er janvier 2029 est un lundi : hier est dans la semaine d'avant.
    let c = repartir(&etat.plan, jour("2029-01-01"));
    assert_eq!(c.debut, jour("2028-12-25"));
    let neuf = repartir(&Plan::default(), jour("2027-01-11"));
    assert_eq!(neuf.debut, jour("2027-01-11"), "rien de noté du tout");

    // Plus tard, la vague garde ce qui est noté depuis le 1er janvier.
    faire(
        &mut etat,
        jour("2027-01-02"),
        noter(jour("2027-01-02"), "GEL-9999/Rapport", 1.0),
    );
    let c = repartir(&etat.plan, jour("2027-02-20"));
    assert_eq!(c.debut, jour("2026-12-28"));
    assert!(proche(c.faites[0], 1.0), "sans les heures de décembre");
}
