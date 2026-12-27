//! Ce que l'app garde du plan de la session : les travaux et leurs parties,
//! ce que Tristan a réglé lui-même, et ce qui est fait.
//!
//! Tout est dans le fichier de réglages local (clé `plan`). Les échéances
//! elles-mêmes restent dans SchoolDashboard (ou dans l'app, sans Google) ; le
//! plan en garde une copie pour marcher hors ligne et montrer le passé.

use std::collections::BTreeMap;
use std::fmt;

use serde::{Deserialize, Deserializer, Serialize, Serializer};

use crate::calendar::{api_google::date_civile, Echeance, Genre, Sorte};

/// Un jour (nombre de jours depuis le 1970-01-01), écrit « 2027-02-24 »
/// dans le fichier.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Jour(pub i64);

impl Jour {
    pub fn lire(texte: &str) -> Option<Jour> {
        crate::priorities::jour(texte).map(Jour)
    }

    /// Le lundi de sa semaine (le 1970-01-01 est un jeudi).
    pub fn lundi(self) -> Jour {
        Jour(self.0 - (self.0 + 3).rem_euclid(7))
    }
}

impl fmt::Display for Jour {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let (a, m, j) = date_civile(self.0);
        write!(f, "{a:04}-{m:02}-{j:02}")
    }
}

impl Serialize for Jour {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&self.to_string())
    }
}

impl<'de> Deserialize<'de> for Jour {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Jour, D::Error> {
        let texte = String::deserialize(d)?;
        Jour::lire(&texte)
            .ok_or_else(|| serde::de::Error::custom(format!("« {texte} » n'est pas une date")))
    }
}

/// L'effort choisi pour un travail.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Effort {
    Moins,
    #[default]
    Normal,
    Plus,
}

impl Effort {
    /// Ce que l'effort fait aux heures prévues.
    pub fn facteur(self) -> f64 {
        match self {
            Effort::Moins => 0.7,
            Effort::Normal => 1.0,
            Effort::Plus => 1.4,
        }
    }
}

/// Une partie d'un travail : « Voir ch. 3 : Minuteries », 2 h 30, 50 %.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Partie {
    pub nom: String,
    /// Durée prévue, en heures.
    pub h: f64,
    /// Fait, de 0 à 100.
    pub p: f64,
    /// Se fait dans LearnHarness.
    pub lh: bool,
    /// Le % lu dans LearnHarness, si des sessions couvrent cette partie.
    pub lh_p: Option<f64>,
    /// Le % a été mis à la main : LearnHarness ne le change plus.
    pub main: bool,
    /// Passe avant les autres parties.
    pub premier: bool,
    /// Jour où la partie a atteint 100 %.
    pub fini: Option<Jour>,
}

impl Partie {
    pub fn new(nom: impl Into<String>, h: f64, lh: bool) -> Partie {
        Partie {
            nom: nom.into(),
            h,
            lh,
            ..Partie::default()
        }
    }

    /// Vrai si le % suit LearnHarness.
    pub fn suit_learnharness(&self) -> bool {
        self.lh && !self.main && self.lh_p.is_some()
    }

    /// Une partie « Voir … » : la fin d'un chapitre, qui lance ses rappels.
    pub fn est_un_chapitre(&self) -> bool {
        self.nom.to_lowercase().starts_with("voir ")
    }
}

/// Un travail du plan : une échéance, et ce qu'il faut faire avant.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Travail {
    /// Id de l'échéance, ex. « MAT-1910/partiel-2 ».
    pub id: String,
    /// Id de l'événement Google ; vide si l'échéance est gardée dans l'app.
    #[serde(default)]
    pub evenement: String,
    pub titre: String,
    /// Sigle du cours.
    #[serde(default)]
    pub cours: Option<String>,
    pub sorte: Sorte,
    pub date: Jour,
    #[serde(default)]
    pub heure: Option<String>,
    /// % de la note.
    #[serde(default)]
    pub poids: Option<f32>,
    /// Heures écrites dans l'échéance (clé `effort`), s'il y en a.
    #[serde(default)]
    pub effort_note: Option<f32>,
    /// Chapitres couverts, ex. « c4 ».
    #[serde(default)]
    pub chapitres: Vec<String>,
    #[serde(default)]
    pub effort: Effort,
    /// Heures prévues, passées et pas notées.
    #[serde(default)]
    pub retard: f64,
    pub parties: Vec<Partie>,
    /// Ses parties ont été changées ou avancées à la main : l'app ne les
    /// refait plus d'après le plan de cours.
    #[serde(default)]
    pub touche: bool,
    /// Retiré du plan (l'échéance reste dans « À venir »).
    #[serde(default)]
    pub retire: bool,
    /// L'échéance n'existe plus dans sa source.
    #[serde(default)]
    pub absent: bool,
}

impl Travail {
    /// Un examen ou un quiz se prépare ; le reste se remet.
    pub fn examen(&self) -> bool {
        self.sorte.genre() == Genre::Examen
    }

    /// Premier jour où il est trop tard : le jour même pour un examen, le
    /// lendemain pour une remise.
    pub fn fin(&self) -> i64 {
        self.date.0 + i64::from(!self.examen())
    }

    /// Durée totale prévue, en heures.
    pub fn total(&self) -> f64 {
        self.parties.iter().map(|s| s.h).sum()
    }

    /// % fait, sans arrondi.
    pub fn fait(&self) -> f64 {
        let t = self.total();
        if t > 0.0 {
            self.parties.iter().map(|s| s.h * s.p).sum::<f64>() / t
        } else {
            0.0
        }
    }

    /// Heures qui restent, effort compris.
    pub fn reste(&self) -> f64 {
        self.parties
            .iter()
            .map(|s| s.h * (1.0 - s.p / 100.0))
            .sum::<f64>()
            * self.effort.facteur()
    }

    /// % gagnés par heure prévue.
    pub fn par_heure(&self) -> f64 {
        let t = self.total() * self.effort.facteur();
        if t > 0.0 {
            100.0 / t
        } else {
            0.0
        }
    }

    /// Les parties pas finies, celle qui passe en premier d'abord.
    pub fn suite(&self) -> Vec<&Partie> {
        let mut s: Vec<&Partie> = self.parties.iter().filter(|s| s.p < 100.0).collect();
        s.sort_by_key(|s| !s.premier);
        s
    }

    /// Dans le plan d'aujourd'hui (pas passé, pas retiré, pas disparu).
    pub fn actif(&self, t: i64) -> bool {
        self.date.0 >= t && !self.retire && !self.absent
    }

    /// Ce qui passe en premier dans une journée.
    pub fn urgence(&self, t: i64) -> f64 {
        crate::priorities::urgence(self.poids, self.sorte, self.reste(), self.date.0 - t)
    }

    /// Encore à venir, même retiré du plan.
    pub fn actif_ou_retire(&self, t: i64) -> bool {
        self.date.0 >= t && !self.absent
    }

    /// L'échéance de ce travail, telle que sa source la donnait.
    pub fn en_echeance(&self) -> Echeance {
        Echeance {
            id: self.id.clone(),
            evenement: self.evenement.clone(),
            genre: self.sorte.genre(),
            titre: self.titre.clone(),
            cours: self.cours.clone(),
            date: self.date.to_string(),
            heure: self.heure.clone(),
            poids: self.poids,
            effort: self.effort_note,
            chapitres: self.chapitres.clone(),
            sorte: Some(self.sorte),
        }
    }

    pub fn partie_mut(&mut self, nom: &str) -> Option<&mut Partie> {
        self.parties.iter_mut().find(|s| s.nom == nom)
    }
}

/// Planifier en temps ou en %.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum Mode {
    #[default]
    #[serde(rename = "h")]
    Heures,
    #[serde(rename = "p")]
    Pourcent,
}

/// Un bloc réglé à la main. `b` = ce que l'app proposait à sa place, donc
/// `h - b` est son effet sur la vague. Des heures en plus (`ferme`) ont
/// `b = 0` ; avec un cours, l'app choisit le prochain travail de ce cours.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Bloc {
    pub k: String,
    pub id: Option<String>,
    pub cours: Option<String>,
    pub ferme: bool,
    pub h: f64,
    pub b: f64,
    pub mode: Mode,
    /// % visé, si `mode` est en %.
    pub vise: f64,
    /// La clé de sa règle dans `Plan::series`.
    pub serie: Option<String>,
    /// Rien à avancer ce jour-là (heures en plus d'un cours fini).
    #[serde(skip)]
    pub dort: bool,
}

/// Jusqu'où vont des heures en plus.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Fin {
    /// Une seule fois chaque jour choisi, dans les sept jours.
    #[default]
    Une,
    /// Jusqu'à cette échéance, même si sa date bouge.
    Travail(String),
    Jour(Jour),
}

/// La règle d'heures en plus. Ses blocs (`Bloc::serie`) sont dans le plan ;
/// `id` ou `cours`, comme pour un bloc.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Serie {
    pub id: Option<String>,
    pub cours: Option<String>,
    pub h: f64,
    pub debut: Jour,
    /// 0 = lundi, 6 = dimanche.
    pub jours: Vec<u8>,
    pub fin: Fin,
    /// Dernier jour déjà posé.
    pub pose: Jour,
}

/// Les heures voulues pour une journée, et celles que l'app proposait.
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
pub struct Cible {
    pub h: f64,
    pub b: f64,
}

/// Ce qu'une séance a fait avancer.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Avance {
    pub partie: String,
    /// Points de % gagnés.
    pub v: f64,
    /// La partie suivait LearnHarness avant ce compte rendu.
    #[serde(default)]
    pub lh: bool,
}

/// Une séance notée.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Fait {
    pub k: String,
    pub id: String,
    pub h: f64,
    pub avances: Vec<Avance>,
    pub note: String,
    /// Noté un autre jour que le jour même.
    pub apres: bool,
    /// Clé de la révision courte, si c'en est une.
    pub rev: Option<String>,
    /// Ce qui était resté du chapitre à cette révision, en %.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub retenu: Option<f64>,
    /// Sa copie dans SchoolDashboard.
    pub evenement: Option<String>,
}

/// Un bloc prévu, passé et pas noté.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Manque {
    pub k: String,
    pub id: String,
    pub h: f64,
}

/// Un % qui a monté tout seul dans LearnHarness.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Lu {
    pub id: String,
    pub partie: String,
    pub de: f64,
    pub a: f64,
}

/// Réglage des révisions courtes.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Retention {
    pub active: bool,
    /// Durée de chacune, en heures.
    pub h: f64,
    /// Jours après la fin du chapitre.
    pub ecarts: Vec<i64>,
    /// Les jours propres à un cours (son sigle) ou à un chapitre
    /// (`cle_du_chapitre`), à la place de ceux d'en haut.
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub propres: BTreeMap<String, Vec<i64>>,
}

impl Retention {
    /// « sigle|numéro » : le même chapitre dans tous les examens du cours, même
    /// quand le plan de cours change son titre. Sinon, « id|partie ».
    pub fn cle_du_chapitre(i: &Travail, partie: &str) -> String {
        match (&i.cours, super::suivi::chapitre_du_nom(partie)) {
            (Some(cours), Some((n, _))) => format!("{cours}|{n}"),
            _ => format!("{}|{partie}", i.id),
        }
    }

    /// Les jours d'un chapitre : les siens, sinon ceux de son cours, sinon
    /// ceux de tous les cours.
    pub fn ecarts_de(&self, i: &Travail, partie: &str) -> &[i64] {
        let chapitre = Self::cle_du_chapitre(i, partie);
        (self.propres.get(&chapitre))
            .or_else(|| self.propres.get(i.cours.as_deref().unwrap_or("")))
            .unwrap_or(&self.ecarts)
    }
}

impl Default for Retention {
    fn default() -> Self {
        Retention {
            active: true,
            h: 0.25,
            ecarts: vec![2, 7, 21],
            propres: BTreeMap::new(),
        }
    }
}

/// Ce qui a été changé à une révision courte.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Rappel {
    /// Déplacée à ce jour.
    pub jour: Option<Jour>,
    pub fait: bool,
    pub saute: bool,
    /// Son intervalle a été ajouté ce jour-là : due avant, elle ne revient pas.
    pub ajoute: Option<Jour>,
}

/// Ce que l'app proposait la dernière fois, pour savoir le lendemain ce qui
/// était prévu et n'a pas été noté.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Propose {
    pub jour: Option<Jour>,
    pub blocs: Vec<Manque>,
}

/// Le plan de la session, au complet.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Plan {
    /// Dernier jour vu par l'app.
    pub jour: Option<Jour>,
    /// Heures par semaine au plus. Gardées dans les réglages, pas ici.
    #[serde(skip)]
    pub max: f64,
    pub travaux: Vec<Travail>,
    /// Les cours, dans l'ordre où ils sont apparus : leur couleur ne change pas.
    pub cours: Vec<String>,
    /// Heures voulues d'une semaine (son lundi), quand la vague est tirée.
    pub semaines: BTreeMap<Jour, f64>,
    pub cibles: BTreeMap<Jour, Cible>,
    pub blocs: BTreeMap<Jour, Vec<Bloc>>,
    pub series: BTreeMap<String, Serie>,
    pub faits: BTreeMap<Jour, Vec<Fait>>,
    pub manques: BTreeMap<Jour, Vec<Manque>>,
    pub lus: BTreeMap<Jour, Vec<Lu>>,
    pub retention: Retention,
    pub rappels: BTreeMap<String, Rappel>,
    /// Heures de départ par sorte, si elles ont été changées.
    pub estimations: BTreeMap<String, f64>,
    /// L'aide de Claude est permise.
    pub aide_claude: bool,
    /// Le mode d'emploi en une ligne a été compris (un premier geste est fait).
    pub vu: bool,
    pub propose: Propose,
    /// Copies à enlever de SchoolDashboard.
    pub copies_a_enlever: Vec<String>,
}

impl Default for Plan {
    fn default() -> Self {
        Plan {
            jour: None,
            max: f64::INFINITY,
            travaux: Vec::new(),
            cours: Vec::new(),
            semaines: BTreeMap::new(),
            cibles: BTreeMap::new(),
            blocs: BTreeMap::new(),
            series: BTreeMap::new(),
            faits: BTreeMap::new(),
            manques: BTreeMap::new(),
            lus: BTreeMap::new(),
            retention: Retention::default(),
            rappels: BTreeMap::new(),
            estimations: BTreeMap::new(),
            aide_claude: true,
            vu: false,
            propose: Propose::default(),
            copies_a_enlever: Vec::new(),
        }
    }
}

impl Plan {
    pub fn travail(&self, id: &str) -> Option<&Travail> {
        self.travaux.iter().find(|i| i.id == id)
    }

    pub fn travail_mut(&mut self, id: &str) -> Option<&mut Travail> {
        self.travaux.iter_mut().find(|i| i.id == id)
    }

    /// Le numéro (la couleur) du cours d'un travail.
    pub fn numero(&self, i: &Travail) -> usize {
        let sigle = i.cours.as_deref().unwrap_or("");
        self.cours.iter().position(|c| c == sigle).unwrap_or(0)
    }

    /// Ajoute les cours pas encore connus, à la suite.
    pub fn ranger_les_cours(&mut self) {
        for i in &self.travaux {
            let sigle = i.cours.clone().unwrap_or_default();
            if !self.cours.contains(&sigle) {
                self.cours.push(sigle);
            }
        }
    }

    /// Les clés des révisions disaient la place du rappel dans la liste
    /// (« …|1 »), et changeaient de sens quand la liste changeait. Elles disent
    /// maintenant le nombre de jours (« …|7j »).
    pub fn cles_en_jours(&mut self) {
        let ecarts = &self.retention.ecarts;
        let cle = |k: &str| -> Option<String> {
            let (debut, place) = k.rsplit_once('|')?;
            let jours = ecarts.get(place.parse::<usize>().ok()?).unwrap_or(&0);
            Some(format!("{debut}|{jours}j"))
        };
        let vieilles: Vec<String> = self.rappels.keys().cloned().collect();
        for k in vieilles {
            if let (Some(neuve), Some(r)) = (cle(&k), self.rappels.get(&k).cloned()) {
                self.rappels.remove(&k);
                let deja = self.rappels.entry(neuve).or_default();
                deja.fait |= r.fait;
                deja.saute |= r.saute;
                deja.jour = deja.jour.or(r.jour);
            }
        }
        for f in self.faits.values_mut().flatten() {
            if let Some(neuve) = f.rev.as_deref().and_then(cle) {
                f.rev = Some(neuve);
            }
        }
        self.retention.ecarts.dedup();
    }

    /// Heures notées un jour.
    pub fn heures_faites(&self, d: i64) -> f64 {
        self.faits
            .get(&Jour(d))
            .map_or(0.0, |f| f.iter().map(|f| f.h).sum())
    }

    /// La durée de départ d'une sorte de travail.
    pub fn estimation(&self, s: Sorte) -> f64 {
        self.estimations
            .get(s.cle())
            .copied()
            .filter(|h| h.is_finite() && *h > 0.0)
            .unwrap_or_else(|| estimation_standard(s))
    }
}

/// Les estimations de départ, en heures (conception, page « Organiser »).
pub fn estimation_standard(s: Sorte) -> f64 {
    match s {
        Sorte::Examen => 14.0,
        Sorte::Quiz | Sorte::Devoir => 3.0,
        Sorte::Tp | Sorte::Autre => 5.0,
        Sorte::Labo => 4.5,
        Sorte::Rapport | Sorte::Etape => 6.0,
        Sorte::Projet => 12.0,
        Sorte::Presentation => 4.0,
    }
}

/// Au quart d'heure près.
pub fn quart(h: f64) -> f64 {
    (h * 4.0).round() / 4.0
}

/// Un identifiant court et neuf.
pub fn cle_neuve() -> String {
    let mut o = [0u8; 5];
    let _ = getrandom::getrandom(&mut o);
    let hasard: String = o.iter().map(|b| format!("{b:02x}")).collect();
    format!("k{hasard}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn jours_et_lundis() {
        let mercredi = Jour::lire("2027-02-24").unwrap();
        assert_eq!(mercredi.lundi().to_string(), "2027-02-22");
        assert_eq!(mercredi.lundi().lundi(), mercredi.lundi());
        let dimanche = Jour::lire("2027-02-28").unwrap();
        assert_eq!(dimanche.lundi().to_string(), "2027-02-22");
        assert_eq!(Jour(0).lundi().to_string(), "1969-12-29");
    }

    #[test]
    fn le_plan_se_relit_tel_quel() {
        let mut p = Plan::default();
        let d = Jour::lire("2027-02-24").unwrap();
        p.semaines.insert(d.lundi(), 9.5);
        p.faits.insert(
            d,
            vec![Fait {
                k: "k1".into(),
                h: 1.5,
                ..Fait::default()
            }],
        );
        let texte = serde_json::to_string(&p).unwrap();
        assert!(texte.contains("\"2027-02-22\":9.5"));
        assert_eq!(serde_json::from_str::<Plan>(&texte).unwrap(), p);
        // Un fichier sans plan (version d'avant) : le plan par défaut.
        assert_eq!(serde_json::from_str::<Plan>("{}").unwrap(), Plan::default());
    }
}
