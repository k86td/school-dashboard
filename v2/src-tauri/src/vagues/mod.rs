//! La page « Session » : les vagues d'effort, la semaine jour par jour et le
//! plan, que l'app propose et que Tristan règle comme il veut.
//!
//! - [`modele`] : ce qui est gardé (dans le fichier de réglages, clé `plan`).
//! - [`calcul`] : la répartition en semaines, puis en journées.
//! - [`suivi`] : les échéances, LearnHarness et les journées qui passent.
//! - [`actions`] : les gestes de Tristan.
//! - [`retours`] : ce qui est resté après une révision courte.
//! - [`series`] : les heures en plus, un jour ou plusieurs semaines.
//! - [`vue`] : ce que l'écran reçoit.
//! - [`aide`] : Claude par-dessus, facultatif. Tout le reste marche sans lui.
//!
//! L'écran demande un aperçu (`essayer_action`, rien n'est gardé) pendant un
//! geste, puis le geste pour de vrai (`agir`). `annuler_action` revient en
//! arrière.

pub mod actions;
pub mod aide;
pub mod calcul;
pub mod modele;
pub mod plafond;
pub mod retours;
pub mod series;
pub mod suivi;
pub mod vue;

use std::collections::BTreeSet;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use crate::calendar::{api_google::AgendaGoogle, Changement, NouvelleEcheance, Seance};
use actions::{Action, Etat};
use modele::{Fait, Jour, Plan, Travail};
use vue::Vue;

/// Gestes qu'on peut annuler.
const ANNULER_MAX: usize = 60;

/// Séances plus vieilles que ça : pas recopiées dans l'agenda.
const COPIES_JOURS: i64 = 60;

/// Le plan ouvert, et ses versions d'avant.
struct Ouvert {
    etat: Etat,
    avant: Vec<Etat>,
}

static OUVERT: Mutex<Option<Ouvert>> = Mutex::new(None);

/// Vrai pendant qu'un fil recopie les séances dans SchoolDashboard.
static COPIE_EN_COURS: AtomicBool = AtomicBool::new(false);

fn ouvert() -> std::sync::MutexGuard<'static, Option<Ouvert>> {
    OUVERT.lock().unwrap_or_else(|e| e.into_inner())
}

/// Lit le plan gardé, le met à jour avec `suivre`, et le garde s'il a changé.
pub fn mettre_a_jour<R>(
    app: &tauri::AppHandle,
    suivre: impl FnOnce(&mut Etat) -> R,
) -> Result<(R, Etat), String> {
    let mut o = ouvert();
    let reglages = crate::settings::de_l_app(app)?;
    let max = crate::priorities::heures_par_semaine(&reglages);
    let mut etat = Etat {
        plan: reglages.plan,
    };
    etat.plan.max = max;
    let garde = etat.clone();
    etat.plan.cles_en_jours();
    let r = suivre(&mut etat);
    if etat != garde {
        garder(app, &etat)?;
    }
    let mut avant = o.take().map(|o| o.avant).unwrap_or_default();
    // Une nouvelle journée : on n'annule plus les gestes d'hier.
    avant.retain(|a| a.plan.jour == etat.plan.jour);
    *o = Some(Ouvert {
        etat: etat.clone(),
        avant,
    });
    Ok((r, etat))
}

fn garder(app: &tauri::AppHandle, etat: &Etat) -> Result<(), String> {
    crate::settings::modifier(app, |r| {
        r.plan = etat.plan.clone();
        if (crate::priorities::heures_par_semaine(r) - etat.plan.max).abs() > 0.001 {
            r.heures_par_semaine = Some(etat.plan.max);
        }
    })
}

/// Un changement à faire dans la source des échéances (SchoolDashboard, ou
/// l'app sans Google) pour qu'elle suive le plan.
#[derive(Debug, Clone, PartialEq)]
pub enum Suite {
    Ajouter(NouvelleEcheance),
    Modifier {
        id: String,
        evenement: String,
        changement: Changement,
    },
    Supprimer {
        id: String,
        evenement: String,
    },
}

fn nouvelle(i: &Travail) -> NouvelleEcheance {
    NouvelleEcheance {
        id: i.id.clone(),
        genre: i.sorte.genre(),
        titre: i.titre.clone(),
        cours: i.cours.clone(),
        date: i.date.to_string(),
        heure: i.heure.clone(),
        poids: i.poids,
        chapitres: i.chapitres.clone(),
        sorte: Some(i.sorte),
        effort: i.effort_note,
    }
}

/// Ce que la source des échéances doit suivre, entre deux versions du plan.
pub fn suites(avant: &Plan, apres: &Plan) -> Vec<Suite> {
    let mut s = Vec::new();
    for i in &apres.travaux {
        let Some(a) = avant.travail(&i.id) else {
            s.push(Suite::Ajouter(nouvelle(i)));
            continue;
        };
        if a.absent != i.absent {
            s.push(if i.absent {
                Suite::Supprimer {
                    id: a.id.clone(),
                    evenement: a.evenement.clone(),
                }
            } else {
                Suite::Ajouter(nouvelle(i))
            });
            continue;
        }
        let (x, y) = (nouvelle(a), nouvelle(i));
        if x == y || i.absent {
            continue;
        }
        s.push(Suite::Modifier {
            id: i.id.clone(),
            evenement: a.evenement.clone(),
            changement: Changement {
                date: y.date,
                heure: y.heure,
                poids: y.poids,
                effort: y.effort,
                titre: (x.titre != y.titre).then_some(y.titre),
                cours: (x.cours != y.cours).then(|| y.cours.unwrap_or_default()),
                sorte: (x.sorte != y.sorte).then_some(i.sorte),
            },
        });
    }
    for a in avant.travaux.iter().filter(|a| !a.absent) {
        if apres.travail(&a.id).is_none() {
            s.push(Suite::Supprimer {
                id: a.id.clone(),
                evenement: a.evenement.clone(),
            });
        }
    }
    s
}

/// Prépare les copies des séances dans SchoolDashboard : une séance enlevée
/// ou corrigée y perd sa copie, une séance revenue en reçoit une neuve.
pub fn suivre_les_copies(avant: &Plan, apres: &mut Plan) {
    let copies = |p: &Plan| -> BTreeSet<String> {
        p.faits
            .values()
            .flatten()
            .filter_map(|f| f.evenement.clone())
            .collect()
    };
    let la = copies(avant);
    for f in apres.faits.values_mut().flatten() {
        if f.evenement.as_ref().is_some_and(|e| !la.contains(e)) {
            f.evenement = None;
        }
    }
    let restent = copies(apres);
    let mut a_enlever: BTreeSet<String> = avant.copies_a_enlever.iter().cloned().collect();
    a_enlever.extend(la.difference(&restent).cloned());
    apres.copies_a_enlever = a_enlever.into_iter().collect();
    for i in &mut apres.travaux {
        if let Some(a) = avant.travail(&i.id) {
            i.evenement = a.evenement.clone();
        }
    }
}

/// Fait suivre la source des échéances, puis garde le plan.
async fn appliquer(app: &tauri::AppHandle, avant: &Etat, mut apres: Etat) -> Result<Etat, String> {
    suivre_les_copies(&avant.plan, &mut apres.plan);
    for s in suites(&avant.plan, &apres.plan) {
        match s {
            Suite::Ajouter(e) => {
                let id = e.id.clone();
                let evenement = crate::organiser::ajouter_echeance(app, e).await?;
                if let Some(i) = apres.plan.travail_mut(&id) {
                    i.evenement = evenement;
                }
            }
            Suite::Modifier {
                id,
                evenement,
                changement,
            } => crate::organiser::changer(app, &id, &evenement, changement).await?,
            Suite::Supprimer { id, evenement } => {
                crate::organiser::supprimer(app, &id, &evenement).await?
            }
        }
    }
    garder(app, &apres)?;
    Ok(apres)
}

fn etat_ouvert() -> Result<Etat, String> {
    ouvert()
        .as_ref()
        .map(|o| o.etat.clone())
        .ok_or_else(|| "Le plan n'est pas encore ouvert.".into())
}

fn jour_du_plan(e: &Etat) -> i64 {
    e.plan.jour.unwrap_or_default().0
}

/// Ce que les pages « Aujourd'hui » et « Session » reçoivent en s'ouvrant.
#[derive(serde::Serialize)]
pub struct Ouverture {
    pub vue: Vue,
    #[serde(flatten)]
    pub autour: crate::today::Autour,
}

/// Commande : ouvre « Aujourd'hui » ou « Session », tout relu.
#[tauri::command]
pub async fn session(app: tauri::AppHandle, aujourdhui: String) -> Result<Ouverture, String> {
    let (autour, etat) = crate::today::preparer(&app, &aujourdhui).await?;
    copier_les_seances(&app);
    Ok(Ouverture {
        vue: vue::vue(&etat, jour_du_plan(&etat)),
        autour,
    })
}

/// Commande : l'effet d'une action, sans rien garder (pendant un geste).
#[tauri::command]
pub fn essayer_action(action: Action) -> Result<Vue, String> {
    let mut etat = etat_ouvert()?;
    let t = jour_du_plan(&etat);
    etat.appliquer(&action, t)?;
    Ok(vue::vue(&etat, t))
}

/// Commande : fait une action et la garde.
#[tauri::command]
pub async fn agir(app: tauri::AppHandle, action: Action) -> Result<Vue, String> {
    let avant = etat_ouvert()?;
    let t = jour_du_plan(&avant);
    let mut apres = avant.clone();
    apres.appliquer(&action, t)?;
    suivi::retenir_la_proposition(&mut apres.plan, t);
    let apres = appliquer(&app, &avant, apres).await?;
    let v = vue::vue(&apres, t);
    if let Some(o) = ouvert().as_mut() {
        o.etat = apres;
        o.avant.push(avant);
        if o.avant.len() > ANNULER_MAX {
            o.avant.remove(0);
        }
    }
    copier_les_seances(&app);
    Ok(v)
}

/// Commande : revient à avant la dernière action.
#[tauri::command]
pub async fn annuler_action(app: tauri::AppHandle) -> Result<Vue, String> {
    let (actuel, avant) = {
        let mut o = ouvert();
        let o = o.as_mut().ok_or("Le plan n'est pas encore ouvert.")?;
        let avant = o.avant.pop().ok_or("Rien à annuler.")?;
        (o.etat.clone(), avant)
    };
    let t = jour_du_plan(&actuel);
    let revenu = appliquer(&app, &actuel, avant).await?;
    let v = vue::vue(&revenu, t);
    if let Some(o) = ouvert().as_mut() {
        o.etat = revenu;
    }
    copier_les_seances(&app);
    Ok(v)
}

// ---- Les séances dans SchoolDashboard --------------------------------------

/// La copie d'une séance pour l'agenda : un événement d'une journée, avec la
/// balise `[sd] type=etude`, que Claude lit pendant la revue du soir.
fn seance(plan: &Plan, d: Jour, f: &Fait) -> Option<Seance> {
    let i = plan.travail(&f.id)?;
    let mut quoi: Vec<String> = f
        .avances
        .iter()
        .map(|a| {
            format!(
                "{} : {}{} %",
                a.partie,
                if a.v < 0.0 { "" } else { "+" },
                a.v
            )
        })
        .collect();
    if let Some((_, partie, _)) = f.rev.as_deref().and_then(calcul::lire_cle_de_revision) {
        let reste = f.retenu.map(|p| format!(", {p} % resté"));
        quoi.push(format!(
            "Révision courte : {partie}{}",
            reste.unwrap_or_default()
        ));
    }
    Some(Seance {
        date: d.to_string(),
        echeance: i.id.clone(),
        titre: i.titre.clone(),
        cours: i.cours.clone(),
        heures: f.h,
        quoi,
        note: f.note.clone(),
    })
}

/// Recopie les séances notées dans SchoolDashboard, en arrière-plan, si
/// Google est connecté. Une copie ratée est reprise la fois d'après.
fn copier_les_seances(app: &tauri::AppHandle) {
    let a_faire = ouvert().as_ref().is_some_and(|o| {
        !o.etat.plan.copies_a_enlever.is_empty() || prochaine_copie(&o.etat.plan).is_some()
    });
    if !a_faire || COPIE_EN_COURS.swap(true, Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        if crate::organiser::google_connecte(&app) {
            let _ = copier(&app);
        }
        COPIE_EN_COURS.store(false, Ordering::SeqCst);
    });
}

fn prochaine_copie(plan: &Plan) -> Option<(String, Seance)> {
    let depuis = Jour(plan.jour?.0 - COPIES_JOURS);
    plan.faits
        .range(depuis..)
        .flat_map(|(d, l)| l.iter().map(move |f| (d, f)))
        .filter(|(_, f)| f.evenement.is_none())
        .find_map(|(d, f)| Some((f.k.clone(), seance(plan, *d, f)?)))
}

fn copier(app: &tauri::AppHandle) -> Result<(), String> {
    let jeton = crate::google::jeton_d_acces_app(app)?;
    let agenda = AgendaGoogle::depuis_hier(jeton, crate::google::maintenant());
    loop {
        let (enlever, ajouter) = match ouvert().as_ref() {
            Some(o) => (
                o.etat.plan.copies_a_enlever.first().cloned(),
                prochaine_copie(&o.etat.plan),
            ),
            None => return Ok(()),
        };
        if let Some(e) = enlever {
            agenda.supprimer(&e)?;
            changer_les_copies(app, |p| p.copies_a_enlever.retain(|x| *x != e))?;
        } else if let Some((k, s)) = ajouter {
            let e = agenda.ajouter_seance(&s)?;
            changer_les_copies(app, |p| ranger_la_copie(p, &k, &s, e))?;
        } else {
            return Ok(());
        }
    }
}

/// La copie `e` vient d'arriver dans l'agenda. Enlevée ou changée pendant ce
/// temps-là, la séance ne la garde pas : une neuve se fera au tour d'après.
fn ranger_la_copie(p: &mut Plan, k: &str, envoyee: &Seance, e: String) {
    let trouvee = (p.faits.iter()).find_map(|(d, l)| Some((*d, l.iter().find(|f| f.k == k)?)));
    if trouvee.and_then(|(d, f)| seance(p, d, f)).as_ref() != Some(envoyee) {
        return p.copies_a_enlever.push(e);
    }
    let siennes = p.faits.values_mut().flatten().filter(|f| f.k == k);
    siennes.for_each(|f| f.evenement = Some(e.clone()));
}

fn changer_les_copies(
    app: &tauri::AppHandle,
    changer: impl FnOnce(&mut Plan),
) -> Result<(), String> {
    let mut o = ouvert();
    let Some(o) = o.as_mut() else {
        return Ok(());
    };
    changer(&mut o.etat.plan);
    garder(app, &o.etat)
}

#[cfg(test)]
mod tests;
