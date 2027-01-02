//! Les cours rangés par trimestre, pour la page « Organiser ».
//!
//! Un cours va dans le trimestre choisi à la main (gardé dans les réglages).
//! Sinon, dans celui de son dossier LearnHarness ou celui où tombent la plupart
//! de ses échéances, le plus récent des deux.

use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};

use super::{Atelier, Document};
use crate::learnharness::{sigle, DossierDeCours, Lecture};
use crate::settings::Reglages;
use crate::trimestre::Trimestre;
use crate::vagues::modele::{Jour, Plan};

/// Un trimestre et ses cours, par ordre de nom.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct VueTrimestre {
    /// « Hiver 2027 », ou « Session à trouver » pour un cours sans dossier de
    /// trimestre ni échéance.
    pub nom: String,
    pub courant: bool,
    pub passe: bool,
    pub cours: Vec<VueCours>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct VueCours {
    /// Pour le ranger ailleurs : son sigle, sinon l'id de son dossier.
    pub cle: String,
    /// Le sigle, sinon le nom du dossier LearnHarness.
    pub nom: String,
    /// « Math2, plan de cours lu, pas dans LearnHarness ».
    pub details: String,
    /// Son numéro dans le plan (sa couleur), s'il y est.
    pub c: Option<usize>,
    /// La session choisie à la main.
    pub choisie: Option<Trimestre>,
    /// Celle que l'app trouve, « Hiver 2027 ».
    pub trouvee: Option<String>,
    /// Ajouté à la main, et rien d'autre ne le connaît.
    pub ajoute: bool,
}

/// Les sessions choisies à la main, par sigle ou par id de dossier.
pub type Choix = BTreeMap<String, Trimestre>;

/// Ce qu'on sait d'un cours.
#[derive(Default)]
struct Fiche {
    nom: String,
    /// Ses dossiers LearnHarness.
    ids: Vec<String>,
    /// Nom et trimestre du plus récent.
    dossier: Option<(String, Option<Trimestre>)>,
    plan_lu: bool,
    /// Jour de chaque échéance, par id.
    dates: BTreeMap<String, Jour>,
    ajoute: bool,
}

impl Fiche {
    fn trouvee(&self) -> Option<Trimestre> {
        let mut nb: BTreeMap<Trimestre, usize> = BTreeMap::new();
        for d in self.dates.values() {
            *nb.entry(Trimestre::du_jour(*d)).or_default() += 1;
        }
        let des_dates = nb.into_iter().max_by_key(|(t, n)| (*n, *t)).map(|(t, _)| t);
        self.dossier.as_ref().and_then(|d| d.1).max(des_dates)
    }

    fn vue(&self, cle: &str, choix: &Choix, plan: &Plan, learnharness_lu: bool) -> VueCours {
        let trouvee = self.trouvee();
        // Choisie avant que le dossier ait un sigle, elle est sous son id.
        let choisie = (choix.get(cle)).or_else(|| self.ids.iter().find_map(|id| choix.get(id)));
        let mut details = Vec::new();
        if let Some((nom, _)) = self.dossier.as_ref().filter(|d| d.0 != self.nom) {
            details.push(nom.as_str());
        }
        if self.plan_lu {
            details.push("plan de cours lu");
        }
        if learnharness_lu {
            details.push(match &self.dossier {
                Some(_) => "dossier LearnHarness trouvé",
                None => "pas dans LearnHarness",
            });
        }
        if self.ajoute {
            details.push("ajouté par toi");
        } else if choisie.is_some() {
            details.push("session choisie par toi");
        }
        let details = details.join(", ");
        let mut lettres = details.chars();
        let premiere = lettres.next().into_iter().flat_map(char::to_uppercase);
        VueCours {
            cle: cle.to_string(),
            choisie: choisie.copied(),
            trouvee: trouvee.map(|t| t.to_string()),
            ajoute: self.ajoute,
            nom: self.nom.clone(),
            details: premiere.chain(lettres).collect(),
            c: plan.cours.iter().position(|c| *c == self.nom),
        }
    }
}

/// La fiche du cours `cle`, faite au besoin.
fn fiche<'a>(fiches: &'a mut BTreeMap<String, Fiche>, cle: &str, nom: &str) -> &'a mut Fiche {
    let f = fiches.entry(cle.to_string()).or_default();
    f.nom = nom.to_string();
    f
}

/// Le trimestre courant d'abord, puis ceux qui viennent, ceux à trouver, et
/// les passés, le plus récent en premier.
pub fn par_trimestre(
    atelier: &Atelier,
    lecture: Option<&Lecture>,
    plan: &Plan,
    choix: &Choix,
    aujourdhui: Jour,
) -> Vec<VueTrimestre> {
    let mut fiches: BTreeMap<String, Fiche> = BTreeMap::new();
    for d in lecture.iter().flat_map(|l| &l.dossiers_de_cours) {
        let nom = d.sigle.as_ref().unwrap_or(&d.nom);
        let f = fiche(&mut fiches, d.sigle.as_ref().unwrap_or(&d.id), nom);
        f.ids.push(d.id.clone());
        // Le même sigle dans deux dossiers : le plus récent.
        if f.dossier.as_ref().is_none_or(|x| x.1 < d.trimestre) {
            f.dossier = Some((d.nom.clone(), d.trimestre));
        }
    }
    for d in &atelier.documents {
        if let Some(c) = Document::cours(d) {
            fiche(&mut fiches, &c, &c).plan_lu |= d.resultat.is_some();
        }
    }
    // Une échéance changée depuis le plan de cours : la date la plus à jour gagne.
    let proposees = atelier.documents.iter().flat_map(|d| &d.propositions);
    for e in proposees
        .map(|p| &p.echeance)
        .chain(&atelier.echeances_locales)
    {
        if let (Some(c), Some(d)) = (&e.cours, Jour::lire(&e.date)) {
            fiche(&mut fiches, c, c).dates.insert(e.id.clone(), d);
        }
    }
    for i in plan.travaux.iter().filter(|i| !i.absent) {
        if let Some(c) = &i.cours {
            fiche(&mut fiches, c, c).dates.insert(i.id.clone(), i.date);
        }
    }
    for c in choix.keys().filter(|c| sigle(c).as_ref() == Some(c)) {
        let connu = fiches.contains_key(c);
        // LearnHarness illisible : il y est peut-être.
        fiche(&mut fiches, c, c).ajoute = !connu && lecture.is_some();
    }

    let courant = Trimestre::du_jour(aujourdhui);
    let mut groupes: BTreeMap<Option<Trimestre>, Vec<VueCours>> = BTreeMap::new();
    groupes.insert(Some(courant), Vec::new());
    for (cle, f) in &fiches {
        let vue = f.vue(cle, choix, plan, lecture.is_some());
        let trimestre = vue.choisie.or_else(|| f.trouvee());
        groupes.entry(trimestre).or_default().push(vue);
    }
    let mut ordre: Vec<VueTrimestre> = Vec::new();
    let mut ajouter = |t: Option<Trimestre>, mut cours: Vec<VueCours>| {
        cours.sort_by(|a, b| a.nom.cmp(&b.nom));
        ordre.push(VueTrimestre {
            nom: t.map_or("Session à trouver".into(), |t| t.to_string()),
            courant: t == Some(courant),
            passe: t.is_some_and(|t| t < courant),
            cours,
        });
    };
    let a_trouver = groupes.remove(&None);
    let a_venir = groupes.split_off(&Some(courant));
    a_venir.into_iter().for_each(|(t, c)| ajouter(t, c));
    a_trouver.into_iter().for_each(|c| ajouter(None, c));
    groupes.into_iter().rev().for_each(|(t, c)| ajouter(t, c));
    ordre
}

/// Les sigles des cours de ces trimestres, sans doublon et dans l'ordre.
pub fn sigles<'a>(trimestres: impl Iterator<Item = &'a VueTrimestre>) -> Vec<String> {
    let cles = trimestres
        .flat_map(|t| &t.cours)
        .filter_map(|c| sigle(&c.cle));
    cles.collect::<BTreeSet<String>>().into_iter().collect()
}

/// Les sigles des cours du trimestre courant et des suivants.
pub fn sigles_a_venir(
    atelier: &Atelier,
    lecture: Option<&Lecture>,
    reglages: &Reglages,
    jour: Jour,
) -> Vec<String> {
    let choix = &reglages.sessions_des_cours;
    let tous = par_trimestre(atelier, lecture, &reglages.plan, choix, jour);
    sigles(tous.iter().filter(|t| !t.passe))
}

/// Les sessions offertes pour un cours : un an avant, un an après, et celles
/// déjà choisies.
pub fn offertes(choix: &Choix, aujourdhui: Jour) -> Vec<(Trimestre, String)> {
    let courant = Trimestre::du_jour(aujourdhui);
    let autour = (-3..=3).map(|n| courant.plus(n));
    let toutes: BTreeSet<Trimestre> = autour.chain(choix.values().copied()).collect();
    toutes.into_iter().map(|t| (t, t.to_string())).collect()
}

/// Ce que la fiche d'un cours demande.
#[derive(Debug, Clone, Deserialize)]
pub struct Demande {
    /// La clé du cours, ou ce qui est écrit pour en ajouter un (`nouveau`).
    pub cours: String,
    pub nouveau: bool,
    /// `None` : là où l'app le trouve, ou nulle part s'il a été ajouté à la main.
    pub trimestre: Option<Trimestre>,
}

impl Demande {
    /// « gel 2000 » → « GEL-2000 » pour un nouveau cours.
    pub fn cle(&self) -> Result<String, String> {
        if !self.nouveau {
            return Ok(self.cours.clone());
        }
        sigle(&self.cours)
            .ok_or_else(|| format!("« {} » n'est pas un sigle (ex. MAT-1900).", self.cours))
    }

    /// Note la session choisie dans les réglages.
    pub fn garder(&self, reglages: &mut Reglages, cle: String, dossiers: &[DossierDeCours]) {
        let choix = &mut reglages.sessions_des_cours;
        // Choisie avant que le dossier ait un sigle, elle était sous son id.
        for d in dossiers.iter().filter(|d| d.sigle.as_ref() == Some(&cle)) {
            choix.remove(&d.id);
        }
        match self.trimestre {
            Some(t) => choix.insert(cle, t),
            None => choix.remove(&cle),
        };
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::calendar::{Genre, NouvelleEcheance};
    use crate::learnharness::DossierDeCours;
    use crate::organiser::{self, Etat, Proposition};

    fn dossier(nom: &str, sigle: Option<&str>, trimestre: &str) -> DossierDeCours {
        DossierDeCours {
            id: format!("folder_{nom}"),
            nom: nom.into(),
            sigle: sigle.map(String::from),
            trimestre: Trimestre::lire(trimestre),
        }
    }

    fn lecture(dossiers_de_cours: Vec<DossierDeCours>) -> Lecture {
        Lecture {
            dossiers_de_cours,
            ..Lecture::default()
        }
    }

    fn echeance(cours: &str, n: usize, date: &str) -> NouvelleEcheance {
        NouvelleEcheance {
            id: format!("{cours}/{n}"),
            genre: Genre::Remise,
            titre: format!("Devoir {n}"),
            cours: Some(cours.into()),
            date: date.into(),
            heure: None,
            poids: None,
            chapitres: Vec::new(),
            sorte: None,
            effort: None,
        }
    }

    /// Un plan de cours analysé, rien de confirmé.
    fn document(cours: &str, dates: &[&str]) -> Document {
        let propositions = (dates.iter().enumerate())
            .map(|(n, d)| Proposition {
                echeance: echeance(cours, n, d),
                choix: organiser::Choix::AConfirmer,
                avant: None,
            })
            .collect();
        Document {
            id: format!("doc_{cours}"),
            nom: "plan.pdf".into(),
            cours_choisi: Some(cours.into()),
            ajoute: "2027-01-02".into(),
            etat: Etat::Fini,
            erreur: None,
            resultat: Some(Default::default()),
            propositions,
            chapitres_confirmes: false,
        }
    }

    /// « Hiver 2027* : GEL-9999 », l'étoile au trimestre courant, le tiret
    /// aux passés.
    fn resume(v: &[VueTrimestre]) -> Vec<String> {
        v.iter()
            .map(|t| {
                let noms: Vec<&str> = t.cours.iter().map(|c| c.nom.as_str()).collect();
                let marque = match (t.courant, t.passe) {
                    (true, _) => "*",
                    (_, true) => "-",
                    _ => "",
                };
                format!("{}{marque} : {}", t.nom, noms.join(" "))
            })
            .collect()
    }

    fn le_2_janvier(a: &Atelier, l: Option<&Lecture>, p: &Plan) -> Vec<VueTrimestre> {
        par_trimestre(a, l, p, &Choix::new(), Jour::lire("2027-01-02").unwrap())
    }

    #[test]
    fn l_hiver_et_l_automne_de_tristan_sans_rien_entrer() {
        let mut l = lecture(
            ["Math2", "Circuits", "Mesures", "OSA", "Logique"]
                .map(|n| dossier(n, None, "A2026"))
                .into(),
        );
        // Le plan de cours suffit ; le dossier H2027 peut venir après.
        let a = Atelier {
            documents: vec![document("GEL-9999", &["2027-02-12", "2027-03-05"])],
            ..Atelier::default()
        };
        let attendu = [
            "Hiver 2027* : GEL-9999",
            "Automne 2026- : Circuits Logique Math2 Mesures OSA",
        ];
        let v = le_2_janvier(&a, Some(&l), &Plan::default());
        assert_eq!(resume(&v), attendu);
        assert_eq!(
            v[0].cours[0].details,
            "Plan de cours lu, pas dans LearnHarness"
        );
        assert_eq!(v[1].cours[0].details, "Dossier LearnHarness trouvé");
        l.dossiers_de_cours
            .push(dossier("GEL-9999", Some("GEL-9999"), "H2027"));
        let v = le_2_janvier(&a, Some(&l), &Plan::default());
        assert_eq!(resume(&v), attendu);
        assert_eq!(
            v[0].cours[0].details,
            "Plan de cours lu, dossier LearnHarness trouvé"
        );
        // LearnHarness illisible : on ne dit pas qu'un cours n'y est pas.
        let v = le_2_janvier(&a, None, &Plan::default());
        assert_eq!(resume(&v), attendu[..1]);
        assert_eq!(v[0].cours[0].details, "Plan de cours lu");
    }

    #[test]
    fn la_page_donne_les_cours_et_les_trimestres_du_jour() {
        let a = Atelier {
            documents: vec![document("GEL-9999", &["2027-02-12"])],
            ..Atelier::default()
        };
        let l = lecture(vec![dossier("Math2", None, "A2026")]);
        let page = |jour: &str| {
            let jour = Jour::lire(jour).unwrap();
            organiser::composer(a.clone(), Some(l.clone()), &Default::default(), jour, false)
        };
        let p = page("2026-12-31");
        assert_eq!(p.cours, ["GEL-9999"]);
        assert_eq!(
            resume(&p.trimestres),
            ["Automne 2026* : Math2", "Hiver 2027 : GEL-9999"]
        );
        assert!(page("2027-01-01").trimestres[0].nom == "Hiver 2027");
    }

    #[test]
    fn la_plupart_des_dates_gagnent_et_le_plus_recent_ensuite() {
        // Une date au 3 mai ne fait pas passer le cours à l'été.
        let mut a = Atelier {
            documents: vec![document(
                "MAT-1910",
                &["2027-02-12", "2027-04-20", "2027-05-03"],
            )],
            ..Atelier::default()
        };
        let v = le_2_janvier(&a, None, &Plan::default());
        assert_eq!(resume(&v), ["Hiver 2027* : MAT-1910"]);
        // Deux dates repoussées à l'été dans l'app : elles remplacent celles du plan.
        a.echeances_locales = vec![
            echeance("MAT-1910", 0, "2027-06-12"),
            echeance("MAT-1910", 1, "2027-06-20"),
        ];
        let v = le_2_janvier(&a, None, &Plan::default());
        assert_eq!(resume(&v), ["Hiver 2027* : ", "Été 2027 : MAT-1910"]);
        // Un vieux dossier LearnHarness ne ramène pas le cours en arrière.
        let l = lecture(vec![
            dossier("Math2", Some("MAT-1910"), "A2026"),
            dossier("Math", Some("MAT-1910"), "A2025"),
            dossier("Divers", Some("PHI-1000"), ""),
        ]);
        let v = le_2_janvier(&a, Some(&l), &Plan::default());
        let attendu = [
            "Hiver 2027* : ",
            "Été 2027 : MAT-1910",
            "Session à trouver : PHI-1000",
        ];
        assert_eq!(resume(&v), attendu);
        assert!(v[1].cours[0].details.starts_with("Math2, plan de cours lu"));
    }

    #[test]
    fn les_travaux_du_plan_comptent_sauf_ceux_supprimes() {
        let mut p: Plan = serde_json::from_value(serde_json::json!({
            "cours": ["", "GEL-1000"],
            "travaux": [
                { "id": "GEL-1000/tp", "titre": "TP", "cours": "GEL-1000", "sorte": "tp",
                  "date": "2026-10-01", "parties": [] },
                { "id": "x", "titre": "Sans cours", "sorte": "tp", "date": "2026-10-01",
                  "parties": [] }
            ]
        }))
        .unwrap();
        let v = le_2_janvier(&Atelier::default(), None, &p);
        assert_eq!(resume(&v), ["Hiver 2027* : ", "Automne 2026- : GEL-1000"]);
        assert_eq!(v[1].cours[0].c, Some(1));
        p.travaux[0].absent = true;
        let v = le_2_janvier(&Atelier::default(), None, &p);
        assert_eq!(resume(&v), ["Hiver 2027* : "]);
    }

    /// Ce que l'écran envoie, puis ce qui est gardé.
    fn ranger(
        choix: &mut Choix,
        nouveau: bool,
        cours: &str,
        trimestre: Option<&str>,
        dossiers: &[DossierDeCours],
    ) -> Result<(), String> {
        let recu =
            serde_json::json!({ "cours": cours, "nouveau": nouveau, "trimestre": trimestre });
        let d: Demande = serde_json::from_value(recu).unwrap();
        let mut r = Reglages {
            sessions_des_cours: choix.clone(),
            ..Reglages::default()
        };
        d.garder(&mut r, d.cle()?, dossiers);
        *choix = r.sessions_des_cours;
        Ok(())
    }

    #[test]
    fn ce_que_tristan_choisit_gagne_toujours() {
        let mut l = lecture(vec![
            dossier("Math2", None, "A2026"),
            dossier("GEL-9999", Some("GEL-9999"), "H2027"),
        ]);
        let t = |s: &str| Trimestre::lire(s);
        let mut choix = Choix::new();
        let vue = |choix: &Choix, l: &Lecture| {
            let jour = Jour::lire("2027-01-02").unwrap();
            par_trimestre(&Atelier::default(), Some(l), &Plan::default(), choix, jour)
        };
        // Un cours que rien d'autre ne connaît, un dossier sans sigle déplacé.
        ranger(
            &mut choix,
            true,
            " gel 2000",
            Some("H2027"),
            &l.dossiers_de_cours,
        )
        .unwrap();
        ranger(
            &mut choix,
            false,
            "folder_Math2",
            Some("E2027"),
            &l.dossiers_de_cours,
        )
        .unwrap();
        let v = vue(&choix, &l);
        assert_eq!(
            resume(&v),
            ["Hiver 2027* : GEL-2000 GEL-9999", "Été 2027 : Math2"]
        );
        assert_eq!(sigles(v.iter()), ["GEL-2000", "GEL-9999"]);
        let mars = Jour::lire("2028-03-01").unwrap();
        let r = Reglages {
            sessions_des_cours: [("IFT-1004".into(), t("E2028").unwrap())].into(),
            ..Reglages::default()
        };
        let venir = sigles_a_venir(&Atelier::default(), Some(&l), &r, mars);
        assert_eq!(venir, ["IFT-1004"], "GEL-9999 est passé");
        let (ajoute, math) = (&v[0].cours[0], &v[1].cours[0]);
        assert_eq!(ajoute.details, "Pas dans LearnHarness, ajouté par toi");
        assert!(ajoute.ajoute && ajoute.trouvee.is_none() && !v[0].cours[1].ajoute);
        assert_eq!(
            math.details,
            "Dossier LearnHarness trouvé, session choisie par toi"
        );
        assert_eq!(
            (math.choisie, math.trouvee.as_deref()),
            (t("E2027"), Some("Automne 2026"))
        );
        // Le dossier reçoit un sigle : le choix le suit, puis se défait.
        l.dossiers_de_cours[0].sigle = Some("MAT-1910".into());
        assert_eq!(resume(&vue(&choix, &l))[1], "Été 2027 : MAT-1910");
        ranger(&mut choix, false, "MAT-1910", None, &l.dossiers_de_cours).unwrap();
        assert_eq!(resume(&vue(&choix, &l))[1], "Automne 2026- : MAT-1910");
        // Un cours ajouté à la main se retire.
        ranger(&mut choix, false, "GEL-2000", None, &l.dossiers_de_cours).unwrap();
        assert!(choix.is_empty());
        let refus = ranger(&mut choix, true, "Antennes", None, &[]).unwrap_err();
        assert_eq!(refus, "« Antennes » n'est pas un sigle (ex. MAT-1900).");
    }

    #[test]
    fn un_an_avant_un_an_apres_et_celles_deja_choisies() {
        let choix = Choix::from([("GEL-2000".into(), Trimestre::lire("A2029").unwrap())]);
        let o = offertes(&choix, Jour::lire("2027-01-02").unwrap());
        let codes: Vec<String> = o.iter().map(|(t, _)| t.code()).collect();
        let attendu = [
            "H2026", "E2026", "A2026", "H2027", "E2027", "A2027", "H2028", "A2029",
        ];
        assert_eq!(codes, attendu);
        assert_eq!(o[3].1, "Hiver 2027");
    }

    /// Un cours sans sigle de l'agenda se déplace aussi. Sans LearnHarness, un
    /// cours déplacé n'a pas l'air d'avoir été ajouté à la main.
    #[test]
    fn un_cours_sans_sigle_ou_sans_learnharness() {
        let plan: Plan = serde_json::from_value(serde_json::json!({
            "travaux": [{ "id": "x", "titre": "TP", "cours": "Antennes", "sorte": "tp",
                          "date": "2027-02-01", "parties": [] }]
        }))
        .unwrap();
        let mut choix = Choix::new();
        ranger(&mut choix, false, "Antennes", Some("E2027"), &[]).unwrap();
        ranger(&mut choix, false, "GEL-2000", Some("H2027"), &[]).unwrap();
        let jour = Jour::lire("2027-01-02").unwrap();
        let v = par_trimestre(&Atelier::default(), None, &plan, &choix, jour);
        assert_eq!(
            resume(&v),
            ["Hiver 2027* : GEL-2000", "Été 2027 : Antennes"]
        );
        assert!(!v[0].cours[0].ajoute);
        assert_eq!(v[0].cours[0].details, "Session choisie par toi");
    }
}
