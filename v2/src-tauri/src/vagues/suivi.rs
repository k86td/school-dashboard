//! Garder le plan à jour tout seul : les échéances (SchoolDashboard ou
//! l'app), le % lu dans LearnHarness, et les journées qui passent.

use std::collections::BTreeMap;

use super::calcul::repartir;
use super::modele::{cle_neuve, quart, Effort, Jour, Lu, Manque, Partie, Plan, Propose, Travail};
use crate::calendar::{Echeance, Genre, Sorte};
use crate::learnharness::{self, Cours, Session};
use crate::organiser::claude::Chapitre;

/// Au-delà, les journées passées sans ouvrir l'app ne sont plus refaites une
/// à une (pause entre deux sessions).
const ABSENCE_MAX: i64 = 45;

/// Ce que l'app vient de lire.
pub struct Lectures<'a> {
    pub echeances: &'a [Echeance],
    /// SchoolDashboard a répondu : une échéance qui n'y est plus a été
    /// supprimée. Sinon (hors ligne, pas connecté), on garde la copie.
    pub agenda_lu: bool,
    /// `None` : LearnHarness n'a pas pu être lu, les % ne bougent pas.
    pub cours: Option<&'a [Cours]>,
    /// Chapitres de chaque cours (page « Organiser »).
    pub chapitres: &'a BTreeMap<String, Vec<Chapitre>>,
}

/// Met le plan à jour, puis passe les journées depuis la dernière fois.
pub fn synchroniser(plan: &mut Plan, lectures: &Lectures, t: i64) {
    let depuis = plan.jour.map_or(t, |j| j.0).min(t);
    suivre_les_echeances(plan, lectures, t);
    refaire_les_parties(plan, lectures.chapitres);
    if let Some(cours) = lectures.cours {
        suivre_learnharness(plan, cours, lectures.chapitres, depuis, t);
    }
    plan.ranger_les_cours();
    avancer(plan, depuis, t);
    super::series::suivre(plan, t);
    super::calcul::dater(plan, t);
    retenir_la_proposition(plan, t);
}

/// Garde ce que l'app propose aujourd'hui : demain, ce qui n'est pas noté
/// deviendra « prévu, pas noté ».
pub fn retenir_la_proposition(plan: &mut Plan, t: i64) {
    let blocs = repartir(plan, t)
        .journee(t)
        .into_iter()
        .map(|b| Manque {
            k: b.k,
            id: b.id,
            h: b.h,
        })
        .collect();
    plan.jour = Some(Jour(t));
    plan.propose = Propose {
        jour: Some(Jour(t)),
        blocs,
    };
}

fn suivre_les_echeances(plan: &mut Plan, l: &Lectures, t: i64) {
    let mut vues: Vec<&str> = Vec::new();
    for e in l.echeances {
        let Some(date) = Jour::lire(&e.date) else {
            continue;
        };
        // La même dans SchoolDashboard et dans l'app : celle de l'agenda.
        let double = e.evenement.is_empty()
            && l.echeances
                .iter()
                .any(|x| x.id == e.id && !x.evenement.is_empty());
        if double {
            continue;
        }
        let sorte = e.sorte.unwrap_or(match e.genre {
            Genre::Examen => Sorte::Examen,
            Genre::Remise => Sorte::Autre,
        });
        vues.push(&e.id);
        if let Some(i) = plan.travail_mut(&e.id) {
            i.evenement = e.evenement.clone();
            i.titre = e.titre.clone();
            i.cours = e.cours.clone();
            i.sorte = sorte;
            i.date = date;
            i.heure = e.heure.clone();
            i.poids = e.poids;
            i.chapitres = e.chapitres.clone();
            i.absent = false;
            if let Some(h) = e.effort.filter(|h| *h > 0.0) {
                if i.effort_note.is_none_or(|n| (n - h).abs() > 0.01) {
                    mettre_a_l_echelle(i, f64::from(h));
                }
            }
            i.effort_note = e.effort;
        } else if date.0 >= t {
            let h = e
                .effort
                .filter(|h| *h > 0.0)
                .map_or_else(|| plan.estimation(sorte), f64::from);
            plan.travaux.push(Travail {
                id: e.id.clone(),
                evenement: e.evenement.clone(),
                titre: e.titre.clone(),
                cours: e.cours.clone(),
                sorte,
                date,
                heure: e.heure.clone(),
                poids: e.poids,
                effort_note: e.effort,
                chapitres: e.chapitres.clone(),
                effort: Effort::Normal,
                retard: 0.0,
                parties: parties_de_depart(sorte, h, None),
                touche: false,
                retire: false,
                absent: false,
            });
        }
    }
    for i in &mut plan.travaux {
        let source_lue = i.evenement.is_empty() || l.agenda_lu;
        if i.date.0 >= t && source_lue && !vues.contains(&i.id.as_str()) {
            i.absent = true;
        }
    }
}

/// Change la durée totale d'un travail en gardant la proportion des parties.
pub fn mettre_a_l_echelle(i: &mut Travail, total: f64) {
    let avant = i.total();
    if avant <= 0.0 {
        return;
    }
    for s in &mut i.parties {
        s.h = quart(s.h * total / avant).max(0.25);
    }
    // L'arrondi va à la plus longue partie, pour que le total soit juste.
    let ecart = total - i.total();
    if let Some(s) = i
        .parties
        .iter_mut()
        .max_by(|a, b| a.h.total_cmp(&b.h))
        .filter(|s| s.h + ecart >= 0.25)
    {
        s.h += ecart;
    }
}

/// Les chapitres qu'un examen fait voir.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Matiere {
    /// Ceux qu'aucun examen d'avant ne couvre : (numéro, titre).
    pub neufs: Vec<(u32, String)>,
    /// Tous ceux qu'il couvre, par numéro.
    pub tous: Vec<u32>,
}

/// Les parties d'un travail tout neuf. Un examen dont on connaît les
/// chapitres a une partie « Voir ch. X » par chapitre, puis des exercices.
pub fn parties_de_depart(sorte: Sorte, h: f64, matiere: Option<&Matiere>) -> Vec<Partie> {
    let mut parts: Vec<(String, f64, bool)> = Vec::new();
    match sorte {
        Sorte::Examen | Sorte::Quiz => {
            let revision = if sorte == Sorte::Examen { 0.2 } else { 0.0 };
            match matiere.filter(|m| !m.tous.is_empty()) {
                Some(m) => {
                    let voir = if m.neufs.is_empty() { 0.0 } else { 0.45 };
                    for (n, titre) in &m.neufs {
                        let nom = if titre.is_empty() {
                            format!("Voir ch. {n}")
                        } else {
                            format!("Voir ch. {n} : {titre}")
                        };
                        parts.push((nom, voir / m.neufs.len() as f64, true));
                    }
                    parts.push((
                        format!("Exercices {}", plage(&m.tous)),
                        1.0 - voir - revision,
                        true,
                    ));
                }
                None => {
                    parts.push(("Voir la matière".into(), 0.5 - revision / 2.0, true));
                    parts.push(("Exercices".into(), 0.5 - revision / 2.0, true));
                }
            }
            if revision > 0.0 {
                parts.push(("Révision finale".into(), revision, true));
            }
        }
        Sorte::Rapport => parts.push(("Rédiger le rapport".into(), 1.0, false)),
        Sorte::Presentation => parts.push(("Préparer la présentation".into(), 1.0, false)),
        Sorte::Projet | Sorte::Etape => parts.push(("Avancer le projet".into(), 1.0, false)),
        Sorte::Labo => parts.push(("Faire le labo".into(), 1.0, false)),
        Sorte::Devoir => parts.push(("Faire le devoir".into(), 1.0, false)),
        Sorte::Tp => parts.push(("Faire le TP".into(), 1.0, false)),
        Sorte::Autre => parts.push(("Avancer le travail".into(), 1.0, false)),
    }
    let mut p: Vec<Partie> = parts
        .into_iter()
        .map(|(nom, part, lh)| Partie::new(nom, quart(h * part).max(0.25), lh))
        .collect();
    let ecart = h - p.iter().map(|s| s.h).sum::<f64>();
    if let Some(s) = p
        .iter_mut()
        .max_by(|a, b| a.h.total_cmp(&b.h))
        .filter(|s| s.h + ecart >= 0.25)
    {
        s.h += ecart;
    }
    p
}

/// « ch. 1 à 4 », « ch. 5 et 6 », « ch. 2, 5, 7 ».
fn plage(n: &[u32]) -> String {
    let suite = n.windows(2).all(|p| p[1] == p[0] + 1);
    match n {
        [] => String::new(),
        [a] => format!("ch. {a}"),
        [a, b] => format!("ch. {a} et {b}"),
        [a, .., b] if suite => format!("ch. {a} à {b}"),
        _ => format!(
            "ch. {}",
            n.iter().map(u32::to_string).collect::<Vec<_>>().join(", ")
        ),
    }
}

/// Les chapitres d'un cours : (id, numéro, titre).
fn chapitres_du_cours<'a>(
    chapitres: &'a BTreeMap<String, Vec<Chapitre>>,
    cours: Option<&str>,
) -> Vec<(&'a str, u32, &'a str)> {
    cours
        .and_then(|c| chapitres.get(c))
        .into_iter()
        .flatten()
        .enumerate()
        .map(|(n, c)| {
            let numero = numero_de(&c.id).unwrap_or(n as u32 + 1);
            (c.id.as_str(), numero, c.titre.as_str())
        })
        .collect()
}

/// « c12 » → 12.
fn numero_de(id: &str) -> Option<u32> {
    id.trim_start_matches(|c: char| !c.is_ascii_digit())
        .parse()
        .ok()
}

/// Refait les parties des examens pas encore touchés d'après les chapitres
/// connus : un chapitre va au premier examen (ou quiz) qui le couvre.
fn refaire_les_parties(plan: &mut Plan, chapitres: &BTreeMap<String, Vec<Chapitre>>) {
    let mut rangs: Vec<usize> = (0..plan.travaux.len())
        .filter(|&n| {
            let i = &plan.travaux[n];
            i.examen() && !i.absent
        })
        .collect();
    rangs.sort_by_key(|&n| (plan.travaux[n].date, n));
    let mut couverts: BTreeMap<String, Vec<u32>> = BTreeMap::new();
    for n in rangs {
        let i = &plan.travaux[n];
        let cours = i.cours.clone().unwrap_or_default();
        let connus = chapitres_du_cours(chapitres, i.cours.as_deref());
        let mut tous: Vec<(u32, String)> = i
            .chapitres
            .iter()
            .filter_map(|id| {
                let connu = connus.iter().find(|c| c.0 == id);
                match connu {
                    Some(c) => Some((c.1, c.2.to_string())),
                    None => numero_de(id).map(|n| (n, String::new())),
                }
            })
            .collect();
        // Un examen sans liste couvre tout le cours.
        if tous.is_empty() && i.sorte == Sorte::Examen {
            tous = connus.iter().map(|c| (c.1, c.2.to_string())).collect();
        }
        tous.sort();
        tous.dedup_by_key(|c| c.0);
        let deja = couverts.entry(cours).or_default();
        let matiere = Matiere {
            neufs: tous
                .iter()
                .filter(|c| !deja.contains(&c.0))
                .cloned()
                .collect(),
            tous: tous.iter().map(|c| c.0).collect(),
        };
        deja.extend(matiere.tous.iter());
        let i = &mut plan.travaux[n];
        if !i.touche {
            let neuves = parties_de_depart(i.sorte, i.total(), Some(&matiere));
            let memes = neuves.len() == i.parties.len()
                && neuves.iter().zip(&i.parties).all(|(a, b)| a.nom == b.nom);
            if !memes {
                i.parties = neuves;
            }
        }
    }
}

/// La progression d'un chapitre : notions vues, notions en tout, dernier
/// jour où une session qui le couvre a bougé.
type Vus = (u32, u32, Option<Jour>);

/// Le % de chaque partie faite dans LearnHarness. Chaque notion d'un cours
/// va au chapitre dont le titre lui ressemble le plus ; « Voir la matière »
/// prend tout le cours.
fn suivre_learnharness(
    plan: &mut Plan,
    cours: &[Cours],
    chapitres: &BTreeMap<String, Vec<Chapitre>>,
    depuis: i64,
    t: i64,
) {
    let mut lus: Vec<(Jour, Lu, f64)> = Vec::new();
    for c in cours {
        let mut titres: BTreeMap<u32, String> = chapitres_du_cours(chapitres, Some(&c.sigle))
            .into_iter()
            .map(|(_, n, titre)| (n, titre.to_string()))
            .collect();
        for s in plan
            .travaux
            .iter()
            .filter(|i| i.cours.as_ref() == Some(&c.sigle))
            .flat_map(|i| &i.parties)
        {
            if let Some((n, titre)) = chapitre_du_nom(&s.nom) {
                titres.entry(n).or_insert_with(|| titre.to_string());
            }
        }
        let par_chapitre = vus_par_chapitre(&c.sessions, &titres);
        let tout: Option<Vus> = c.progression.map(|p| {
            let jour = c.sessions.iter().filter_map(jour_de).max();
            (p.vus.min(p.total), p.total, jour)
        });
        for i in plan
            .travaux
            .iter_mut()
            .filter(|i| i.cours.as_ref() == Some(&c.sigle) && i.examen())
        {
            let facteur = i.effort.facteur();
            for s in i.parties.iter_mut().filter(|s| s.lh && s.est_un_chapitre()) {
                let vus = match chapitre_du_nom(&s.nom) {
                    Some((n, _)) => par_chapitre.get(&n).copied(),
                    None => tout,
                };
                let Some((vus, total, jour)) = vus.filter(|v| v.1 > 0) else {
                    s.lh_p = None;
                    continue;
                };
                let p = (100.0 * f64::from(vus) / f64::from(total)).round();
                let premiere_fois = s.lh_p.is_none();
                s.lh_p = Some(p);
                if s.main || p == s.p {
                    continue;
                }
                let de = std::mem::replace(&mut s.p, p);
                let jour = Jour(jour.map_or(t, |j| j.0).min(t));
                if p >= 100.0 {
                    s.fini = Some(jour);
                }
                if p > de && !(premiere_fois && jour.0 < depuis) {
                    let lu = Lu {
                        id: i.id.clone(),
                        partie: s.nom.clone(),
                        de,
                        a: p,
                    };
                    lus.push((
                        Jour(jour.0.max(depuis)),
                        lu,
                        s.h * (p - de) / 100.0 * facteur,
                    ));
                }
            }
        }
    }
    for (jour, lu, heures) in lus {
        if let Some(i) = plan.travail_mut(&lu.id) {
            i.retard = (i.retard - heures).max(0.0);
        }
        let l = plan.lus.entry(jour).or_default();
        match l
            .iter_mut()
            .find(|x| x.id == lu.id && x.partie == lu.partie)
        {
            Some(x) => x.a = lu.a,
            None => l.push(lu),
        }
    }
}

/// « Voir ch. 3 : Minuteries » → (3, « Minuteries »).
fn chapitre_du_nom(nom: &str) -> Option<(u32, &str)> {
    let bas = nom.to_lowercase();
    let i = bas
        .find("ch. ")
        .map(|i| i + 4)
        .or_else(|| bas.find("chapitre ").map(|i| i + 9))?;
    let reste = nom.get(i..)?;
    let fin = reste
        .find(|c: char| !c.is_ascii_digit())
        .unwrap_or(reste.len());
    let n = reste[..fin].parse().ok()?;
    Some((n, reste[fin..].trim_start_matches([' ', ':', '·'])))
}

fn jour_de(s: &Session) -> Option<Jour> {
    Jour::lire(&s.modifiee)
}

/// Classe les notions des sessions de théorie d'un cours par chapitre.
fn vus_par_chapitre(sessions: &[Session], titres: &BTreeMap<u32, String>) -> BTreeMap<u32, Vus> {
    let mots_des_titres: BTreeMap<u32, Vec<String>> =
        titres.iter().map(|(n, t)| (*n, racines(t))).collect();
    let mut vus: BTreeMap<u32, Vus> = BTreeMap::new();
    for s in sessions
        .iter()
        .filter(|s| s.genre == learnharness::Genre::Theorie)
    {
        // « Chapitre 5 : séries de Fourier » le dit elle-même.
        let dit = chapitre_du_nom(&s.titre)
            .map(|c| c.0)
            .filter(|n| titres.contains_key(n));
        let du_titre = racines(&s.titre);
        for n in &s.notions {
            let de_la_notion = racines(&n.titre);
            let chapitre = dit.or_else(|| {
                mots_des_titres
                    .iter()
                    .map(|(n, r)| {
                        let communs = |x: &[String]| x.iter().filter(|m| r.contains(m)).count();
                        (*n, 2 * communs(&de_la_notion) + communs(&du_titre))
                    })
                    .filter(|(_, score)| *score > 0)
                    .max_by_key(|(n, score)| (*score, std::cmp::Reverse(*n)))
                    .map(|(n, _)| n)
            });
            if let Some(c) = chapitre {
                let v = vus.entry(c).or_default();
                v.0 += u32::from(n.vue);
                v.1 += 1;
                v.2 = v.2.max(jour_de(s));
            }
        }
    }
    vus
}

/// Les mots utiles d'un titre, sans accent, coupés à cinq lettres pour que
/// « minuterie » et « minuteries » se ressemblent.
fn racines(texte: &str) -> Vec<String> {
    const VIDES: &[&str] = &[
        "aux",
        "avec",
        "chapitre",
        "cours",
        "dans",
        "des",
        "entre",
        "est",
        "introduction",
        "les",
        "notion",
        "notions",
        "par",
        "pour",
        "sans",
        "session",
        "sur",
        "systeme",
        "systemes",
        "theorie",
        "type",
        "types",
        "une",
        "voir",
    ];
    let mut mots: Vec<String> = crate::organiser::slug(texte)
        .split('-')
        .filter(|m| m.len() >= 3 && !VIDES.contains(m))
        .map(|m| m.chars().take(5).collect())
        .collect();
    mots.sort();
    mots.dedup();
    mots
}

/// Passe les journées de `depuis` à `t` : ce qui était prévu et n'a été ni
/// noté ni vu dans LearnHarness devient du retard, réparti de nouveau.
fn avancer(plan: &mut Plan, depuis: i64, t: i64) {
    if t - depuis > ABSENCE_MAX {
        plan.propose = Propose::default();
    }
    let premier = if t - depuis > ABSENCE_MAX { t } else { depuis };
    // Les heures gagnées dans LearnHarness depuis, par travail.
    let mut gagne: BTreeMap<String, f64> = BTreeMap::new();
    for l in plan.lus.range(Jour(premier)..).flat_map(|(_, l)| l) {
        if let Some(i) = plan.travail(&l.id) {
            let h = i
                .parties
                .iter()
                .find(|s| s.nom == l.partie)
                .map_or(0.0, |s| s.h * (l.a - l.de) / 100.0 * i.effort.facteur());
            *gagne.entry(l.id.clone()).or_default() += h.max(0.0);
        }
    }
    for d in premier..t {
        let prevus = if plan.propose.jour == Some(Jour(d)) {
            std::mem::take(&mut plan.propose).blocs
        } else {
            repartir(plan, d)
                .journee(d)
                .into_iter()
                .map(|b| Manque {
                    k: b.k,
                    id: b.id,
                    h: b.h,
                })
                .collect()
        };
        for b in prevus {
            let g = gagne.entry(b.id.clone()).or_default();
            let u = g.min(b.h);
            *g -= u;
            let Some(i) = plan.travail_mut(&b.id).filter(|i| !i.retire && !i.absent) else {
                continue;
            };
            i.retard = (i.retard + b.h - u).min(i.reste());
            if u < 0.75 * b.h && i.reste() > 0.01 {
                plan.manques.entry(Jour(d)).or_default().push(Manque {
                    k: cle_neuve(),
                    ..b
                });
            }
        }
        plan.blocs.remove(&Jour(d));
        plan.cibles.remove(&Jour(d));
    }
    plan.blocs.retain(|d, _| d.0 >= t);
    plan.cibles.retain(|d, _| d.0 >= t);
    let lundi = Jour(t).lundi();
    plan.semaines.retain(|d, _| *d >= lundi);
    // Le passé lointain ne sert plus à rien.
    plan.lus.retain(|d, _| d.0 >= t - 60);
}
