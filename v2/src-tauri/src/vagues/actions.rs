//! Les gestes de Tristan sur le plan : tirer une semaine ou une journée,
//! régler un bloc, noter une séance, corriger le passé, changer un travail.
//!
//! L'écran envoie une [`Action`]. La même sert à l'aperçu (on montre l'effet
//! sans garder) et au geste pour de vrai. Ce qui est réglé ici l'emporte
//! toujours sur ce que l'app propose.

use std::collections::BTreeMap;

use serde::Deserialize;

use super::calcul::{
    cle_de_revision, dater, lire_cle_de_revision, repartir, simuler, Calcul, Prevu,
};
use super::modele::{
    cle_neuve, estimation_standard, quart, Avance, Bloc, Cible, Effort, Fait, Jour, Mode, Partie,
    Plan, Rappel, Retention, Serie, Travail,
};
use super::series;
use crate::calendar::Sorte;

/// Heures par jour au plus, à la poignée.
const JOURNEE_MAX: f64 = 16.0;

/// Ce qu'une action change : le plan, et le maximum d'heures par semaine
/// (le réglage « heures d'école par semaine »).
#[derive(Debug, Clone, PartialEq)]
pub struct Etat {
    pub plan: Plan,
    pub max: f64,
}

/// Une partie, telle que l'écran la renvoie dans « Modifier les champs ».
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct PartieModifiee {
    /// Son nom avant ; vide pour une nouvelle.
    #[serde(default)]
    pub avant: Option<String>,
    pub nom: String,
    pub h: f64,
    #[serde(default)]
    pub lh: bool,
}

/// Ce que Claude (ou un compte rendu) propose pour un travail.
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct Rendu {
    pub id: String,
    pub parties: BTreeMap<String, f64>,
    /// Temps passé, s'il est connu.
    #[serde(default)]
    pub h: f64,
}

/// Les jours sont des numéros de jour (voir [`Jour`]), les clés de bloc
/// celles que l'écran a reçues.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Action {
    /// Tirer la vague : heures voulues d'une semaine (n'importe lequel de ses jours).
    Semaine {
        d: i64,
        h: f64,
    },
    SemaineAuto {
        d: i64,
    },
    /// Remettre toutes les semaines, journées et blocs en automatique.
    ToutAuto,
    /// Tirer une journée.
    Journee {
        d: i64,
        h: f64,
    },
    JourneeAuto {
        d: i64,
    },
    /// Le + et le − d'« Aujourd'hui » : des heures de plus ou de moins.
    PlusOuMoins {
        h: f64,
    },
    /// Régler un bloc : son temps, ou le % visé.
    Bloc {
        d: i64,
        k: String,
        mode: Mode,
        v: f64,
    },
    /// Déplacer un bloc, et le régler au passage si `v` est donné.
    Deplacer {
        d: i64,
        k: String,
        vers: i64,
        #[serde(default)]
        mode: Mode,
        #[serde(default)]
        v: Option<f64>,
    },
    /// « Plus tard », « Pas ce jour-là », ou enlever des heures en plus.
    Enlever {
        d: i64,
        k: String,
    },
    /// Régler des heures en plus : combien, à quoi, quels jours, jusqu'à
    /// quand. Une clé déjà connue remplace la règle.
    Serie {
        cle: String,
        regle: Serie,
    },
    /// Enlever une règle et tous ses blocs.
    ArreterSerie {
        serie: String,
    },
    /// Noter une séance. `bloc` : elle prend la place de ce bloc du jour ;
    /// `manque` : elle répond à ce « prévu, pas noté ». Sans `parties`, l'app
    /// avance les parties d'après le temps.
    Noter {
        d: i64,
        id: String,
        h: f64,
        #[serde(default)]
        parties: Option<BTreeMap<String, f64>>,
        #[serde(default)]
        note: String,
        #[serde(default)]
        bloc: Option<String>,
        #[serde(default)]
        manque: Option<(i64, String)>,
    },
    /// Remplacer une séance notée.
    Corriger {
        d: i64,
        k: String,
        vers: i64,
        id: String,
        h: f64,
        #[serde(default)]
        parties: Option<BTreeMap<String, f64>>,
        #[serde(default)]
        note: String,
    },
    RetirerSeance {
        d: i64,
        k: String,
    },
    DeplacerSeance {
        d: i64,
        k: String,
        vers: i64,
    },
    /// « Pas fait » : le prévu pas noté disparaît de la journée.
    OublierManque {
        d: i64,
        k: String,
    },
    RevisionFaite {
        d: i64,
        k: String,
    },
    /// Ce qui est resté du chapitre à une révision faite, et une note.
    RetourRevision {
        d: i64,
        k: String,
        #[serde(default)]
        retenu: Option<f64>,
        #[serde(default)]
        note: String,
    },
    DeplacerRevision {
        k: String,
        vers: i64,
    },
    SauterRevision {
        k: String,
    },
    Effort {
        id: String,
        effort: Effort,
    },
    /// Le % d'une partie, mis à la main.
    Pourcent {
        id: String,
        partie: String,
        p: f64,
    },
    /// Rendre une partie à LearnHarness.
    SuivreLearnharness {
        id: String,
        partie: String,
    },
    EnPremier {
        id: String,
        partie: String,
    },
    AjouterPartie {
        id: String,
        nom: String,
    },
    Champs {
        id: String,
        titre: String,
        cours: Option<String>,
        sorte: Sorte,
        d: i64,
        /// HH:MM ; rien : toute la journée.
        #[serde(default)]
        heure: Option<String>,
        poids: Option<f32>,
        parties: Vec<PartieModifiee>,
    },
    Ajouter {
        titre: String,
        cours: Option<String>,
        sorte: Sorte,
        d: i64,
        h: f64,
        poids: Option<f32>,
    },
    /// Sortir un travail du plan ; son échéance reste.
    Retirer {
        id: String,
    },
    Remettre {
        id: String,
    },
    /// Supprimer un travail et son échéance. Ce qui a été noté reste.
    Supprimer {
        id: String,
    },
    /// Le prof a publié un examen : des parties de plus à préparer.
    ExamenPublie {
        id: String,
        document: String,
        parties: Vec<(String, f64)>,
    },
    Retention {
        retention: Retention,
    },
    Estimations {
        estimations: BTreeMap<String, f64>,
        /// Changer aussi les travaux pas commencés.
        aussi: bool,
    },
    Maximum {
        h: f64,
    },
    AideClaude {
        active: bool,
    },
    /// Appliquer ce que Claude a compris, une fois confirmé.
    Rendre {
        d: i64,
        rendus: Vec<Rendu>,
        #[serde(default)]
        note: String,
    },
}

const INCONNU: &str = "Ce travail n'est plus dans le plan.";
const BLOC_INCONNU: &str = "Ce bloc a changé. Réessaie.";

impl Etat {
    /// Applique une action. En cas d'erreur, l'état ne change pas.
    pub fn appliquer(&mut self, action: &Action, t: i64) -> Result<(), String> {
        let mut neuf = self.clone();
        let totaux: BTreeMap<String, f64> = neuf
            .plan
            .travaux
            .iter()
            .map(|i| (i.id.clone(), i.total()))
            .collect();
        neuf.agir(action, t)?;
        let p = &mut neuf.plan;
        // La durée changée à la main devient l'effort de l'échéance.
        let standard = matches!(action, Action::Estimations { .. });
        for i in &mut p.travaux {
            let avant = totaux.get(&i.id).copied().unwrap_or(i.total());
            if (avant - i.total()).abs() > 0.01 && !(standard && i.effort_note.is_none()) {
                i.effort_note = Some(i.total() as f32);
            }
        }
        suivre_les_buts(p, t);
        series::suivre(p, t);
        for i in &mut p.travaux {
            i.retard = i.retard.min(i.reste()).max(0.0);
        }
        dater(p, t);
        p.ranger_les_cours();
        *self = neuf;
        Ok(())
    }

    /// Enlève des heures à aujourd'hui, le moins pressé en premier. Ce qui est
    /// dû aujourd'hui ou demain reste : il n'y a plus de jour où le reporter.
    fn alleger(&mut self, t: i64, h: f64) -> Result<(), String> {
        let mut reste = quart(heures(h, JOURNEE_MAX)?);
        let c = repartir(&self.plan, t);
        let actuel = c.heures_du_jour(t, &c.ranger(c.semaine_de(t)));
        let urgence = |b: &Prevu| self.plan.travail(&b.id).map_or(0.0, |i| i.urgence(t));
        let mut blocs = c.journee(t);
        blocs.sort_by(|a, b| urgence(a).total_cmp(&urgence(b)));
        let attend = |b: &Prevu| self.plan.travail(&b.id).is_some_and(|i| i.fin() > t + 1);
        let attendent: Vec<bool> = blocs.iter().map(attend).collect();
        if !attendent.contains(&true) {
            return Err("Ce qui reste ne peut pas attendre à demain.".into());
        }
        // Ce qui reste aujourd'hui est fixé, et la journée aussi.
        self.agir(&Action::Journee { d: t, h: actuel }, t)?;
        for (src, attend) in blocs.iter().zip(attendent) {
            let garde = if attend {
                quart(src.h - reste).max(0.0)
            } else {
                src.h
            };
            let b = mon_bloc(&mut self.plan, t, src);
            (b.h, b.mode, b.vise) = (garde, Mode::Heures, 0.0);
            reste -= src.h - garde;
        }
        // Le dernier jour d'une semaine, un autre travail peut vouloir la
        // place libérée : il attend aussi.
        for _ in 0..self.plan.travaux.len() {
            let intrus: Vec<Prevu> = repartir(&self.plan, t)
                .journee(t)
                .into_iter()
                .filter(|b| !b.moi)
                .collect();
            if intrus.is_empty() {
                break;
            }
            for src in &intrus {
                mon_bloc(&mut self.plan, t, src).h = 0.0;
            }
        }
        Ok(())
    }

    fn agir(&mut self, action: &Action, t: i64) -> Result<(), String> {
        let futur = |d: i64| {
            if d < t {
                Err("Cette journée est passée.".to_string())
            } else {
                Ok(())
            }
        };
        let passe = |d: i64| {
            if d > t {
                Err("Une séance faite se note aujourd'hui ou dans le passé.".to_string())
            } else {
                Ok(())
            }
        };
        let p = &mut self.plan;
        match action {
            Action::Semaine { d, h } => {
                let lundi = Jour(*d).lundi();
                if lundi < Jour(t).lundi() {
                    return Err("Cette semaine est passée.".into());
                }
                let c = repartir(p, t);
                let w = c.semaine_de(lundi.0);
                if w >= c.semaines {
                    return Err("Cette semaine est après ta dernière échéance.".into());
                }
                let h = heures(*h, 168.0)?.max(c.minimum_de_la_semaine(w));
                p.semaines
                    .insert(lundi, (h * 2.0).round() / 2.0 - c.dj[w] - c.dls[w]);
                p.vu = true;
            }
            Action::SemaineAuto { d } => {
                p.semaines.remove(&Jour(*d).lundi());
            }
            Action::ToutAuto => {
                p.semaines.clear();
                p.cibles.clear();
                for l in p.blocs.values_mut() {
                    l.retain(|b| b.ferme);
                }
                p.blocs.retain(|_, l| !l.is_empty());
            }
            Action::Journee { d, h } => {
                futur(*d)?;
                let c = repartir(p, t);
                let voulu = quart(heures(*h, JOURNEE_MAX)?.max(c.plancher_du_jour(*d)));
                let h = voulu.max(c.minimum_du_jour(*d));
                let plus = c.en_plus(*d);
                let journees = c.ranger(c.semaine_de(*d));
                let b = match p.cibles.get(&Jour(*d)) {
                    Some(cible) => cible.b,
                    None => c.heures_du_jour(*d, &journees) - plus,
                };
                p.cibles.insert(
                    Jour(*d),
                    Cible {
                        h: quart(h - plus).max(0.0),
                        b,
                    },
                );
                ajuster_les_blocs(p, t, *d, voulu);
                viser_juste(p, t, *d, voulu);
                p.vu = true;
            }
            Action::PlusOuMoins { h } => {
                let du_jour = |p: &Plan| {
                    let c = repartir(p, t);
                    c.heures_du_jour(t, &c.ranger(c.semaine_de(t)))
                };
                let actuel = du_jour(p);
                let ajoute = p.cibles.get(&Jour(t)).is_some_and(|c| c.h - c.b > 0.01);
                if *h > 0.0 {
                    remettre(p, t, *h);
                } else if !ajoute {
                    return self.alleger(t, -h);
                }
                // Enlever ce qui avait été ajouté défait l'ajout.
                let h = (actuel + h).max(0.0);
                self.agir(&Action::Journee { d: t, h }, t)?;
                let ecart = du_jour(&self.plan) - h;
                if ecart >= 0.25 {
                    return self.alleger(t, ecart);
                }
            }
            Action::JourneeAuto { d } => {
                p.cibles.remove(&Jour(*d));
                p.blocs.remove(&Jour(*d));
            }
            Action::Bloc { d, k, mode, v } => {
                futur(*d)?;
                let c = repartir(p, t);
                let src = bloc(&c, *d, k)?;
                let (h, vise) = valeur(&c, *d, &src, *mode, *v)?;
                let b = mon_bloc(p, *d, &src);
                b.h = h;
                b.mode = *mode;
                b.vise = vise;
                p.vu = true;
            }
            Action::Deplacer {
                d,
                k,
                vers,
                mode,
                v,
            } => {
                futur(*d)?;
                futur(*vers)?;
                let c = repartir(p, t);
                let src = bloc(&c, *d, k)?;
                let i = p.travail(&src.id).ok_or(INCONNU)?;
                if *vers >= i.fin() && *vers > t {
                    return Err(format!("{} : trop tard ce jour-là.", i.titre));
                }
                let pose = deplacer(p, *d, &src, *vers);
                if let Some(v) = v {
                    let c = repartir(p, t);
                    let src = bloc(&c, *vers, &pose)?;
                    let (h, vise) = valeur(&c, *vers, &src, *mode, *v)?;
                    let b = mon_bloc(p, *vers, &src);
                    b.h = h;
                    b.mode = *mode;
                    b.vise = vise;
                }
                p.vu = true;
            }
            Action::Enlever { d, k } => {
                futur(*d)?;
                let c = repartir(p, t);
                let src = bloc(&c, *d, k)?;
                let l = p.blocs.entry(Jour(*d)).or_default();
                l.retain(|b| b.k != *k);
                if !src.ferme {
                    l.push(Bloc {
                        k: cle_de_bloc(*d, &src.id),
                        id: Some(src.id),
                        ..Bloc::default()
                    });
                }
                if l.is_empty() {
                    p.blocs.remove(&Jour(*d));
                }
            }
            Action::Serie { cle, regle } => {
                futur(regle.debut.0)?;
                if regle.cours.is_some() == regle.id.is_some() {
                    return Err("Choisis un cours ou un travail.".into());
                }
                if cle.is_empty() || regle.jours.is_empty() {
                    return Err("Choisis au moins un jour.".into());
                }
                let h = heures(regle.h, JOURNEE_MAX)?.max(0.25);
                series::regler(p, cle, Serie { h, ..regle.clone() }, t);
                p.vu = true;
            }
            Action::ArreterSerie { serie } => {
                for l in p.blocs.values_mut() {
                    l.retain(|b| b.serie.as_ref() != Some(serie));
                }
                p.blocs.retain(|_, l| !l.is_empty());
            }
            Action::Noter {
                d,
                id,
                h,
                parties,
                note,
                bloc: k,
                manque,
            } => {
                passe(*d)?;
                let h = heures(*h, 24.0)?;
                match k {
                    Some(k) if *d == t => {
                        let c = repartir(p, t);
                        let src = bloc(&c, *d, k)?;
                        faire_le_bloc(p, &c, *d, &src, h);
                    }
                    _ => {}
                }
                noter(p, *d, id, h, parties.as_ref(), note, *d < t)?;
                if let Some((j, k)) = manque {
                    oublier(p, *j, k);
                } else if let Some(l) = p.manques.get_mut(&Jour(*d)) {
                    // Noter le même travail ce jour-là répond à ce qui était
                    // prévu et pas noté.
                    l.retain(|m| m.id != *id);
                    p.manques.retain(|_, l| !l.is_empty());
                }
            }
            Action::Corriger {
                d,
                k,
                vers,
                id,
                h,
                parties,
                note,
            } => {
                passe(*vers)?;
                let h = heures(*h, 24.0)?;
                let f = retirer(p, *d, k).ok_or("Cette séance n'est plus là.")?;
                noter(
                    p,
                    *vers,
                    id,
                    h,
                    parties.as_ref(),
                    note,
                    f.apres || *vers < t,
                )?;
            }
            Action::RetirerSeance { d, k } => {
                let f = retirer(p, *d, k).ok_or("Cette séance n'est plus là.")?;
                if let Some(r) = f.rev {
                    p.rappels.remove(&r);
                    // Et ce qui avait été changé à celle posée en plus après elle.
                    p.rappels.remove(&posee_en_plus(&r, *d));
                }
            }
            Action::DeplacerSeance { d, k, vers } => {
                passe(*vers)?;
                let l = p.faits.get_mut(&Jour(*d));
                let n = l
                    .as_ref()
                    .and_then(|l| l.iter().position(|f| f.k == *k))
                    .ok_or("Cette séance n'est plus là.")?;
                let mut f = l.map(|l| l.remove(n)).unwrap_or_default();
                p.faits.retain(|_, l| !l.is_empty());
                f.evenement = None;
                if let Some(r) = &f.rev {
                    let (de, a) = (posee_en_plus(r, *d), posee_en_plus(r, *vers));
                    if let Some(change) = p.rappels.remove(&de) {
                        p.rappels.insert(a.clone(), change);
                    }
                    let revs = p
                        .faits
                        .values_mut()
                        .flatten()
                        .filter_map(|f| f.rev.as_mut());
                    revs.filter(|r| **r == de).for_each(|r| r.clone_from(&a));
                }
                p.faits.entry(Jour(*vers)).or_default().push(f);
            }
            Action::OublierManque { d, k } => oublier(p, *d, k),
            Action::RevisionFaite { d, k } => {
                passe(*d)?;
                let (id, _, _) = lire_cle_de_revision(k).ok_or(INCONNU)?;
                let h = p.retention.h;
                p.rappels.insert(
                    k.clone(),
                    Rappel {
                        fait: true,
                        ..Rappel::default()
                    },
                );
                let f = Fait {
                    k: cle_neuve(),
                    id: id.to_string(),
                    h,
                    rev: Some(k.clone()),
                    ..Fait::default()
                };
                p.faits.entry(Jour(*d)).or_default().push(f);
            }
            Action::RetourRevision { d, k, retenu, note } => {
                let mut l = p.faits.get_mut(&Jour(*d)).into_iter().flatten();
                let f = (l.find(|f| f.k == *k && f.rev.is_some()))
                    .ok_or("Cette révision n'est plus là.")?;
                f.retenu = retenu.map(|r| r.clamp(0.0, 100.0).round());
                f.note = note.trim().to_string();
                f.evenement = None;
            }
            Action::DeplacerRevision { k, vers } => {
                futur(*vers)?;
                p.rappels.entry(k.clone()).or_default().jour = Some(Jour(*vers));
            }
            Action::SauterRevision { k } => {
                p.rappels.insert(
                    k.clone(),
                    Rappel {
                        saute: true,
                        ..Rappel::default()
                    },
                );
            }
            Action::Effort { id, effort } => {
                p.travail_mut(id).ok_or(INCONNU)?.effort = *effort;
            }
            Action::Pourcent { id, partie, p: v } => {
                let i = p.travail_mut(id).ok_or(INCONNU)?;
                let avant = i.reste();
                let s = i.partie_mut(partie).ok_or(INCONNU)?;
                s.p = v.clamp(0.0, 100.0).round();
                s.main = true;
                s.premier &= s.p < 100.0;
                i.touche = true;
                i.retard = (i.retard - (avant - i.reste()).max(0.0)).max(0.0);
            }
            Action::SuivreLearnharness { id, partie } => {
                let i = p.travail_mut(id).ok_or(INCONNU)?;
                let s = i.partie_mut(partie).ok_or(INCONNU)?;
                s.main = false;
                if let Some(v) = s.lh_p {
                    s.p = v;
                }
            }
            Action::EnPremier { id, partie } => {
                let i = p.travail_mut(id).ok_or(INCONNU)?;
                let deja = i.partie_mut(partie).ok_or(INCONNU)?.premier;
                for s in &mut i.parties {
                    s.premier = !deja && s.nom == *partie;
                }
                i.touche = true;
            }
            Action::AjouterPartie { id, nom } => {
                let i = p.travail_mut(id).ok_or(INCONNU)?;
                let nom = nom_libre(i, nom)?;
                let lh = i.examen();
                i.parties.push(Partie::new(nom, 1.5, lh));
                i.touche = true;
            }
            Action::Champs {
                id,
                titre,
                cours,
                sorte,
                d,
                heure,
                poids,
                parties,
            } => {
                let ancien = p.travail(id).ok_or(INCONNU)?.clone();
                let jours = jours_par_chapitre(p);
                let noms = changer_les_champs(p, id, parties)?;
                let mut avant = jours.clone();
                for (a, n) in &noms {
                    if let Some(l) = jours.get(&format!("{id}|{a}")) {
                        avant.insert(format!("{id}|{n}"), l.clone());
                    }
                }
                let i = p.travail_mut(id).ok_or(INCONNU)?;
                if titre.trim().is_empty() {
                    return Err("Donne un nom à ce travail.".into());
                }
                if poids.is_some_and(|p| !(p.is_finite() && (0.0..=100.0).contains(&p))) {
                    return Err("Le poids doit être entre 0 et 100 %.".into());
                }
                i.titre = titre.trim().to_string();
                i.cours = sigle(cours)?;
                i.sorte = *sorte;
                i.date = Jour(*d);
                i.heure = heure.clone().filter(|h| !h.is_empty());
                i.poids = *poids;
                i.touche = true;
                porter_les_jours(p, &ancien, &noms);
                ne_pas_rattraper(p, &avant, t);
            }
            Action::Ajouter {
                titre,
                cours,
                sorte,
                d,
                h,
                poids,
            } => {
                futur(*d)?;
                let titre = titre.trim();
                if titre.is_empty() {
                    return Err("Donne un nom à ce travail.".into());
                }
                let cours = sigle(cours)?;
                let base = format!(
                    "{}/{}",
                    cours.as_deref().unwrap_or("cours"),
                    crate::organiser::slug(titre)
                );
                let id = if p.travail(&base).is_some() {
                    format!("{base}-{}", Jour(*d))
                } else {
                    base
                };
                if p.travail(&id).is_some() {
                    return Err("Il y a déjà une échéance de ce nom ce jour-là.".into());
                }
                let h = heures(*h, 500.0)?.max(0.25);
                p.travaux.push(Travail {
                    id,
                    evenement: String::new(),
                    titre: titre.to_string(),
                    cours,
                    sorte: *sorte,
                    date: Jour(*d),
                    heure: None,
                    poids: *poids,
                    effort_note: Some(h as f32),
                    chapitres: Vec::new(),
                    effort: Effort::Normal,
                    retard: 0.0,
                    parties: super::suivi::parties_de_depart(*sorte, h, None),
                    touche: false,
                    retire: false,
                    absent: false,
                });
            }
            Action::Retirer { id } => {
                p.travail_mut(id).ok_or(INCONNU)?.retire = true;
                vider(p, id);
            }
            Action::Supprimer { id } => {
                p.travail_mut(id).ok_or(INCONNU)?.absent = true;
                vider(p, id);
            }
            Action::Remettre { id } => {
                p.travail_mut(id).ok_or(INCONNU)?.retire = false;
            }
            Action::ExamenPublie {
                id,
                document,
                parties,
            } => {
                let i = p.travail_mut(id).ok_or(INCONNU)?;
                let document = match document.trim() {
                    "" => "Examen du prof",
                    d => d,
                };
                for (nom, h) in parties {
                    let nom = nom_libre(i, &format!("{nom} ({document})"))?;
                    let h = heures(*h, 99.0)?.max(0.25);
                    i.parties.push(Partie::new(nom, h, true));
                }
                i.touche = true;
            }
            Action::Retention { retention } => {
                let mut r = retention.clone();
                r.h = quart(heures(r.h, 4.0)?).max(0.25);
                for l in std::iter::once(&mut r.ecarts).chain(r.propres.values_mut()) {
                    l.iter_mut().for_each(|e| *e = (*e).clamp(1, 90));
                    l.sort_unstable();
                    l.dedup();
                }
                let jours = jours_par_chapitre(p);
                p.retention = r;
                ne_pas_rattraper(p, &jours, t);
            }
            Action::Estimations { estimations, aussi } => {
                for s in Sorte::TOUTES {
                    let Some(h) = estimations.get(s.cle()) else {
                        continue;
                    };
                    let h = heures(*h, 99.0)?.max(0.5);
                    if (h - estimation_standard(s)).abs() < 0.01 {
                        p.estimations.remove(s.cle());
                    } else {
                        p.estimations.insert(s.cle().into(), h);
                    }
                }
                if *aussi {
                    let voulues: Vec<f64> =
                        p.travaux.iter().map(|i| p.estimation(i.sorte)).collect();
                    for (i, h) in p.travaux.iter_mut().zip(voulues) {
                        if i.actif(t) && i.fait() == 0.0 {
                            super::suivi::mettre_a_l_echelle(i, h);
                        }
                    }
                }
            }
            Action::Maximum { h } => self.max = heures(*h, 168.0)?.max(1.0),
            Action::AideClaude { active } => p.aide_claude = *active,
            Action::Rendre { d, rendus, note } => {
                passe(*d)?;
                for r in rendus {
                    let h = heures(r.h, 24.0)?;
                    let i = p.travail(&r.id).ok_or(INCONNU)?;
                    let (reste, retard) = (i.reste(), i.retard);
                    noter(p, *d, &r.id, h, Some(&r.parties), note, *d < t)?;
                    if let Some(i) = p.travail_mut(&r.id) {
                        // Le travail avancé compte, même sans temps noté.
                        i.retard = (retard - (reste - i.reste()).max(h)).max(0.0);
                    }
                }
            }
        }
        Ok(())
    }
}

/// Un nombre d'heures possible.
fn heures(h: f64, max: f64) -> Result<f64, String> {
    if h.is_finite() && (0.0..=max).contains(&h) {
        Ok(h)
    } else {
        Err(format!("Le temps doit être entre 0 et {max} heures."))
    }
}

/// Un sigle normalisé ; vide : pas de cours.
fn sigle(cours: &Option<String>) -> Result<Option<String>, String> {
    match cours.as_deref().map(str::trim) {
        None | Some("") => Ok(None),
        Some(c) => crate::learnharness::sigle(c)
            .map(Some)
            .ok_or_else(|| format!("« {c} » n'est pas un sigle (ex. MAT-1900).")),
    }
}

fn nom_libre(i: &Travail, nom: &str) -> Result<String, String> {
    let nom = nom.trim();
    if nom.is_empty() {
        return Err("Donne un nom à cette partie.".into());
    }
    if i.parties.iter().all(|s| s.nom != nom) {
        return Ok(nom.to_string());
    }
    Ok((2..)
        .map(|n| format!("{nom} ({n})"))
        .find(|n| i.parties.iter().all(|s| s.nom != *n))
        .unwrap_or_default())
}

fn bloc(c: &Calcul, d: i64, k: &str) -> Result<Prevu, String> {
    c.journee(d)
        .into_iter()
        .find(|b| b.k == k)
        .ok_or_else(|| BLOC_INCONNU.to_string())
}

fn heures_du_jour(p: &Plan, t: i64, d: i64) -> f64 {
    let c = repartir(p, t);
    c.heures_du_jour(d, &c.ranger(c.semaine_de(d)))
}

/// Une journée tirée à la main doit atteindre `voulu`, même quand ses travaux
/// ont déjà un bloc réglé ou ont été mis de côté : le calcul ne touche pas à
/// ces blocs, et la différence irait à un autre jour.
fn ajuster_les_blocs(p: &mut Plan, t: i64, d: i64, voulu: f64) {
    if voulu - heures_du_jour(p, t, d) >= 0.25 {
        // « Plus tard » : on redemande du travail, donc il peut revenir.
        if let Some(l) = p.blocs.get_mut(&Jour(d)) {
            l.retain(|b| b.ferme || b.h > 0.0 || b.b > 0.0);
        }
        p.blocs.retain(|_, l| !l.is_empty());
    }
    let mut ecart = voulu - heures_du_jour(p, t, d);
    if ecart.abs() < 0.25 {
        return;
    }
    let c = repartir(p, t);
    // Ce que chaque bloc peut prendre ou céder, le plus pressé d'abord.
    let mut blocs: Vec<(f64, usize, f64)> = Vec::new();
    for (n, b) in p.blocs.get(&Jour(d)).into_iter().flatten().enumerate() {
        let Some(i) = b.id.as_ref().and_then(|id| p.travail(id)) else {
            continue;
        };
        let place = if ecart < 0.0 {
            if c.cede(d, b) {
                b.h
            } else {
                0.0
            }
        } else if b.ferme || !i.actif(t) || d >= i.fin() {
            0.0
        } else {
            let pris: f64 = p
                .blocs
                .range(Jour(t)..)
                .flat_map(|(_, l)| l)
                .filter(|x| x.id == b.id)
                .map(|x| x.h)
                .sum();
            quart(i.reste() - pris).max(0.0)
        };
        blocs.push((i.urgence(t), n, place));
    }
    blocs.sort_by(|a, b| b.0.total_cmp(&a.0));
    if ecart < 0.0 {
        blocs.reverse();
    }
    for (_, n, place) in blocs {
        let v = quart(place.min(ecart.abs())) * ecart.signum();
        let Some(b) = p.blocs.get_mut(&Jour(d)).and_then(|l| l.get_mut(n)) else {
            continue;
        };
        b.h += v;
        // Ce que le bloc prend n'est plus à trouver ailleurs. Ce qu'il cède
        // était déjà hors du réglage de la journée.
        if let Some(cible) = p.cibles.get_mut(&Jour(d)).filter(|_| v > 0.0) {
            cible.h -= v;
        }
        ecart -= v;
    }
}

/// Les arrondis au quart d'heure peuvent laisser la journée un peu à côté de
/// `voulu` : on garde le réglage voisin qui en approche le plus.
fn viser_juste(p: &mut Plan, t: i64, d: i64, voulu: f64) {
    let ecart = |p: &Plan| (voulu - heures_du_jour(p, t, d)).abs();
    let mut mieux = ecart(p);
    let depart = p.clone();
    for vise in [-0.25, 0.25, -0.5, 0.5, -0.75, 0.75] {
        if mieux < 0.01 {
            return;
        }
        let mut essai = depart.clone();
        let Some(cible) = essai.cibles.get_mut(&Jour(d)) else {
            return;
        };
        cible.h = (cible.h + vise).max(0.0);
        let reste = ecart(&essai);
        if reste < mieux {
            mieux = reste;
            *p = essai;
        }
    }
}

/// Rend aux blocs d'aujourd'hui ce que « − » leur avait pris, le plus pressé
/// d'abord, jusqu'à `h` heures.
fn remettre(p: &mut Plan, t: i64, h: f64) {
    let Plan { travaux, blocs, .. } = p;
    let Some(l) = blocs.get_mut(&Jour(t)) else {
        return;
    };
    let urgence = |b: &Bloc| {
        let i = travaux.iter().find(|i| Some(&i.id) == b.id.as_ref());
        i.map_or(0.0, |i| i.urgence(t))
    };
    let mut reduits: Vec<&mut Bloc> = l.iter_mut().filter(|b| b.h < b.b).collect();
    reduits.sort_by(|a, b| urgence(b).total_cmp(&urgence(a)));
    let mut reste = h;
    for b in reduits {
        let plus = quart(reste.min(b.b - b.h));
        b.h += plus;
        reste -= plus;
    }
}

fn cle_de_bloc(d: i64, id: &str) -> String {
    format!("m{d}|{id}")
}

/// Les heures d'un bloc réglé en temps ou en %.
fn valeur(c: &Calcul, d: i64, src: &Prevu, mode: Mode, v: f64) -> Result<(f64, f64), String> {
    if mode == Mode::Heures {
        return Ok((heures(v, JOURNEE_MAX)?.max(0.25), 0.0));
    }
    let i = c.plan.travail(&src.id).ok_or(INCONNU)?;
    let vise = if v.is_finite() {
        v.clamp(1.0, 100.0).round()
    } else {
        100.0
    };
    let de = i.fait() + c.avant(d, &src.k, &src.id) * i.par_heure();
    let h = quart((vise - de) / i.par_heure().max(1e-9)).max(0.25);
    Ok((h, vise))
}

/// Le bloc réglé à la main qui correspond à un bloc montré ; créé s'il
/// était seulement proposé.
fn mon_bloc<'a>(p: &'a mut Plan, d: i64, src: &Prevu) -> &'a mut Bloc {
    let l = p.blocs.entry(Jour(d)).or_default();
    let n = match l.iter().position(|b| b.k == src.k) {
        Some(n) => n,
        None => {
            l.push(Bloc {
                k: cle_de_bloc(d, &src.id),
                id: Some(src.id.clone()),
                h: src.h,
                b: src.h,
                ..Bloc::default()
            });
            l.len() - 1
        }
    };
    &mut l[n]
}

/// Déplace un bloc et rend sa nouvelle clé.
fn deplacer(p: &mut Plan, d: i64, src: &Prevu, vers: i64) -> String {
    let l = p.blocs.entry(Jour(d)).or_default();
    let ancien = l.iter().position(|b| b.k == src.k).map(|n| l.remove(n));
    if src.ferme {
        let b = ancien.unwrap_or_default();
        let cible = p.blocs.entry(Jour(vers)).or_default();
        let mut n = cible.len();
        while cible.iter().any(|b| b.k == format!("f{vers}|{n}")) {
            n += 1;
        }
        let k = format!("f{vers}|{n}");
        cible.push(Bloc {
            k: k.clone(),
            serie: None,
            ..b
        });
        p.blocs.retain(|_, l| !l.is_empty());
        return k;
    }
    let base = ancien.as_ref().map_or(src.h, |b| b.b);
    if base > 0.0 {
        // Le jour quitté garde la trace de ce qui était proposé.
        l.push(Bloc {
            k: cle_de_bloc(d, &src.id),
            id: Some(src.id.clone()),
            b: base,
            ..Bloc::default()
        });
    }
    let k = cle_de_bloc(vers, &src.id);
    let cible = p.blocs.entry(Jour(vers)).or_default();
    let deja = cible
        .iter_mut()
        .find(|b| !b.ferme && b.id.as_ref() == Some(&src.id));
    match deja {
        Some(b) => {
            b.h = quart(b.h + src.h);
            b.mode = Mode::Heures;
            b.vise = 0.0;
        }
        None => cible.push(Bloc {
            k: k.clone(),
            id: Some(src.id.clone()),
            h: src.h,
            mode: ancien.as_ref().map(|b| b.mode).unwrap_or_default(),
            vise: ancien.as_ref().map_or(0.0, |b| b.vise),
            ..Bloc::default()
        }),
    }
    p.blocs.retain(|_, l| !l.is_empty());
    k
}

/// Un bloc devient fait : il quitte le plan, la séance prend sa place et la
/// journée garde ses heures.
fn faire_le_bloc(p: &mut Plan, c: &Calcul, d: i64, src: &Prevu, h: f64) {
    let journees = c.ranger(c.semaine_de(d));
    let effet = if src.moi { src.h - src.b } else { 0.0 };
    let n = c.heures_du_jour(d, &journees) - src.h + h - (c.en_plus(d) - effet);
    let ecart = p.cibles.get(&Jour(d)).map_or(0.0, |c| c.h - c.b);
    p.cibles.insert(Jour(d), Cible { h: n, b: n - ecart });
    if let Some(l) = p.blocs.get_mut(&Jour(d)) {
        l.retain(|b| b.k != src.k);
    }
    p.blocs.retain(|_, l| !l.is_empty());
}

/// Note une séance et avance les parties.
fn noter(
    p: &mut Plan,
    d: i64,
    id: &str,
    h: f64,
    parties: Option<&BTreeMap<String, f64>>,
    note: &str,
    apres: bool,
) -> Result<(), String> {
    let i = p.travail_mut(id).ok_or(INCONNU)?;
    let voulues = match parties {
        Some(v) => v.clone(),
        None => simuler(i, h),
    };
    let mut avances = Vec::new();
    for (nom, v) in voulues {
        let Some(s) = i.partie_mut(&nom) else {
            continue;
        };
        let v = v.clamp(0.0, 100.0).round();
        if v == s.p {
            continue;
        }
        avances.push(Avance {
            partie: nom,
            v: v - s.p,
            lh: s.suit_learnharness(),
        });
        s.p = v;
        // Un % donné à la main l'emporte sur LearnHarness ; un % déduit du
        // temps lui laisse la place dès qu'il en sait plus.
        s.main |= parties.is_some();
        s.premier &= v < 100.0;
    }
    i.touche |= !avances.is_empty();
    i.retard = (i.retard - h).max(0.0);
    p.faits.entry(Jour(d)).or_default().push(Fait {
        k: cle_neuve(),
        id: id.to_string(),
        h,
        avances,
        note: note.trim().to_string(),
        apres,
        rev: None,
        retenu: None,
        evenement: None,
    });
    Ok(())
}

/// La clé de la révision posée en plus après celle-ci, faite le jour `d`.
fn posee_en_plus(rev: &str, d: i64) -> String {
    let (id, partie, _) = lire_cle_de_revision(rev).unwrap_or_default();
    cle_de_revision(id, partie, d)
}

/// Enlève une séance et ce qu'elle avait fait avancer.
fn retirer(p: &mut Plan, d: i64, k: &str) -> Option<Fait> {
    let l = p.faits.get_mut(&Jour(d))?;
    let f = l.remove(l.iter().position(|f| f.k == k)?);
    p.faits.retain(|_, l| !l.is_empty());
    if let Some(i) = p.travail_mut(&f.id) {
        for a in &f.avances {
            if let Some(s) = i.partie_mut(&a.partie) {
                match (a.lh, s.lh_p) {
                    (true, Some(lh)) => {
                        s.main = false;
                        s.p = lh;
                    }
                    _ => s.p = (s.p - a.v).clamp(0.0, 100.0),
                }
            }
        }
    }
    Some(f)
}

/// Enlève du plan ce qui était prévu pour un travail.
fn vider(p: &mut Plan, id: &str) {
    for l in p.blocs.values_mut() {
        l.retain(|b| b.id.as_deref() != Some(id) || b.cours.is_some());
    }
    p.blocs.retain(|_, l| !l.is_empty());
    for l in p.manques.values_mut() {
        l.retain(|m| m.id != id);
    }
    p.manques.retain(|_, l| !l.is_empty());
}

fn oublier(p: &mut Plan, d: i64, k: &str) {
    if let Some(l) = p.manques.get_mut(&Jour(d)) {
        l.retain(|m| m.k != k);
    }
    p.manques.retain(|_, l| !l.is_empty());
}

/// Remplace les parties d'un travail ; un changement de nom suit partout
/// (séances notées, révisions). Rend le nouveau nom de chaque partie gardée.
fn changer_les_champs(
    p: &mut Plan,
    id: &str,
    neuves: &[PartieModifiee],
) -> Result<BTreeMap<String, String>, String> {
    if neuves.is_empty() {
        return Err("Garde au moins une partie.".into());
    }
    let i = p.travail_mut(id).ok_or(INCONNU)?;
    let anciennes = std::mem::take(&mut i.parties);
    let mut noms: BTreeMap<String, String> = BTreeMap::new();
    for n in neuves {
        let ancienne = n
            .avant
            .as_ref()
            .and_then(|a| anciennes.iter().find(|s| s.nom == *a));
        let voulu = match n.nom.trim() {
            "" => ancienne.map_or("Partie", |s| s.nom.as_str()),
            nom => nom,
        };
        let nom = nom_libre(i, voulu)?;
        if let Some(a) = ancienne {
            noms.insert(a.nom.clone(), nom.clone());
        }
        let h = heures(n.h, 200.0)?.max(0.25);
        i.parties.push(Partie {
            nom,
            h,
            lh: n.lh,
            ..ancienne.cloned().unwrap_or_default()
        });
    }
    // Une partie enlevée ne laisse pas ses rappels à celle qui prend son nom.
    let cle = |k: &str| match lire_cle_de_revision(k) {
        Some((z, partie, e)) if z == id => noms.get(partie).map(|n| cle_de_revision(id, n, e)),
        _ => Some(k.to_string()),
    };
    for f in p.faits.values_mut().flatten() {
        if f.id == id {
            for a in &mut f.avances {
                if let Some(n) = noms.get(&a.partie) {
                    a.partie = n.clone();
                }
            }
        }
        if let Some(k) = f.rev.as_deref().and_then(cle) {
            f.rev = Some(k);
        }
    }
    p.rappels = std::mem::take(&mut p.rappels)
        .into_iter()
        .filter_map(|(k, r)| Some((cle(&k)?, r)))
        .collect();
    Ok(noms)
}

/// Les jours propres des chapitres suivent leur nom et leur cours. Un chapitre
/// qui est aussi dans un autre examen y garde les siens.
fn porter_les_jours(p: &mut Plan, ancien: &Travail, noms: &BTreeMap<String, String>) {
    let Plan {
        travaux, retention, ..
    } = p;
    let Some(i) = travaux.iter().find(|i| i.id == ancien.id) else {
        return;
    };
    let cle = Retention::cle_du_chapitre;
    fn chapitres(i: &Travail) -> impl Iterator<Item = &Partie> {
        (i.parties.iter()).filter(|s| i.examen() && s.est_un_chapitre())
    }
    let ailleurs = |k: &str| {
        let mut autres = travaux.iter().filter(|z| z.id != i.id);
        autres.any(|z| chapitres(z).any(|s| cle(z, &s.nom) == k))
    };
    let propres = &mut retention.propres;
    let mut portes: Vec<(bool, String, Vec<i64>)> = chapitres(ancien)
        .filter_map(|s| {
            let (de, vers) = (cle(ancien, &s.nom), cle(i, noms.get(&s.nom)?));
            let l = propres.get(&de)?.clone();
            Some((de != vers, vers, l))
        })
        .collect();
    // Un chapitre qui arrive ne prend pas la place de celui qui est déjà là.
    portes.sort();
    let vieilles = chapitres(ancien).map(|s| cle(ancien, &s.nom));
    let neuves = chapitres(i).map(|s| cle(i, &s.nom));
    for k in vieilles.chain(neuves).filter(|k| !ailleurs(k)) {
        propres.remove(&k);
    }
    for (_, k, l) in portes {
        propres.entry(k).or_insert(l);
    }
}

/// Les jours de révision de chaque chapitre, par « id|partie ».
fn jours_par_chapitre(p: &Plan) -> BTreeMap<String, Vec<i64>> {
    let examens = p.travaux.iter().filter(|i| i.examen());
    examens
        .flat_map(|i| i.parties.iter().map(move |s| (i, &s.nom)))
        .map(|(i, nom)| (format!("{}|{nom}", i.id), p.retention.ecarts_de(i, nom)))
        .map(|(k, l)| (k, l.to_vec()))
        .collect()
}

/// Un intervalle ajouté dont la date est déjà passée ne revient pas comme une
/// révision manquée : il compte pour les prochains chapitres.
fn ne_pas_rattraper(p: &mut Plan, avant: &BTreeMap<String, Vec<i64>>, t: i64) {
    for i in p.travaux.iter().filter(|i| i.examen()) {
        for s in i.parties.iter().filter(|s| s.est_un_chapitre()) {
            let Some(fin) = s.fini else { continue };
            let Some(deja) = avant.get(&format!("{}|{}", i.id, s.nom)) else {
                continue;
            };
            for e in p.retention.ecarts_de(i, &s.nom) {
                if !deja.contains(e) && fin.0 + e < t {
                    let k = cle_de_revision(&i.id, &s.nom, *e);
                    p.rappels.entry(k).or_default().ajoute = Some(Jour(t));
                }
            }
        }
    }
}

/// Un but en % garde son but : ses heures suivent l'avancement.
fn suivre_les_buts(p: &mut Plan, t: i64) {
    let Plan { travaux, blocs, .. } = p;
    for i in travaux.iter() {
        let vise = |b: &Bloc| b.id.as_ref() == Some(&i.id);
        if !blocs
            .range(Jour(t)..)
            .flat_map(|(_, l)| l)
            .any(|b| vise(b) && b.mode == Mode::Pourcent)
        {
            continue;
        }
        let mut fait = i.fait();
        for (_, l) in blocs.range_mut(Jour(t)..) {
            l.retain_mut(|b| {
                if !vise(b) || b.h <= 0.0 {
                    return true;
                }
                if b.mode == Mode::Pourcent {
                    let h = quart((b.vise - fait) / i.par_heure().max(1e-9));
                    if h < 0.25 {
                        return false;
                    }
                    b.h = h;
                }
                fait += b.h * i.par_heure();
                true
            });
        }
    }
    blocs.retain(|_, l| !l.is_empty());
}
