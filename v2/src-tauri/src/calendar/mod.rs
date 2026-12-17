//! Agenda Google « SchoolDashboard » : les échéances.
//!
//! On garde la balise de la V1 sur la première ligne de la description :
//!
//! ```text
//! [sd] type=examen cours=MAT-1900 echeance=MAT-1900/partiel2 poids=25 effort=10 chapitres=c4,c5
//! ----
//! Texte libre.
//! ```
//!
//! Les événements `type=examen` et `type=remise` sont les échéances (une
//! remise couvre les TP, labos et projets d'équipe, comme en V1). La V2
//! ajoute trois clés facultatives : `poids` (% de la note), `effort`
//! (heures estimées) et `chapitres` (chapitres couverts par un examen).
//! Les autres événements (blocs d'étude, labos à l'horaire) ne sont pas
//! des échéances ; un événement sans balise `[sd]` est ignoré.
//!
//! Tout passe par le trait [`Agenda`] : [`api_google::AgendaGoogle`] lit le
//! vrai agenda, les tests passent des événements écrits à la main.

pub mod api_google;

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::{google, learnharness};

/// Nom de l'agenda Google lu par l'app (le même qu'en V1).
pub const NOM_AGENDA: &str = "SchoolDashboard";

/// Types de la balise V1. Une balise d'un autre type est ignorée.
const TYPES: &[&str] = &["examen", "remise", "labo", "etude", "tp"];

/// Un événement de l'agenda, avec seulement les champs utiles (format de
/// l'API Google Agenda).
#[derive(Debug, Clone, Default, PartialEq, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Evenement {
    pub id: String,
    pub status: Option<String>,
    pub summary: Option<String>,
    pub description: Option<String>,
    pub start: Moment,
}

/// Début d'un événement : une date (toute la journée) ou une date et une
/// heure (RFC 3339, avec le décalage de l'événement).
#[derive(Debug, Clone, Default, PartialEq, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Moment {
    pub date: Option<String>,
    pub date_time: Option<String>,
}

/// Accès à l'agenda SchoolDashboard.
pub trait Agenda {
    /// Les événements à venir (et ceux d'aujourd'hui).
    fn evenements(&self) -> Result<Vec<Evenement>, String>;
}

/// Le genre d'une échéance.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Genre {
    Examen,
    /// Remise de TP, de labo ou de projet (d'équipe ou non).
    Remise,
}

/// Une échéance lue dans l'agenda.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Echeance {
    /// Id de l'échéance : la clé `echeance` de la balise (ex.
    /// « MAT-1900/partiel2 »), sinon l'id de l'événement Google.
    pub id: String,
    /// Id de l'événement Google.
    pub evenement: String,
    pub genre: Genre,
    /// Titre de l'événement (ex. « Partiel 2 »).
    pub titre: String,
    /// Sigle du cours (ex. « MAT-1900 »), écrit comme les dossiers
    /// LearnHarness. `None` si la balise n'a pas de cours.
    pub cours: Option<String>,
    /// Jour de l'échéance, AAAA-MM-JJ, à l'heure de l'événement.
    pub date: String,
    /// Heure, HH:MM. `None` : toute la journée (remise à 23 h 59).
    pub heure: Option<String>,
    /// Pondération en % de la note.
    pub poids: Option<f32>,
    /// Effort estimé en heures.
    pub effort: Option<f32>,
    /// Chapitres couverts (ex. « c4 », « c5 »). Vide : tout le cours.
    pub chapitres: Vec<String>,
}

/// Lit la balise `[sd]` de la première ligne d'une description, comme la
/// V1 (`src/app/tag.js`). `None` si ce n'est pas une balise ou si son type
/// est inconnu.
pub fn balise(description: &str) -> Option<BTreeMap<String, String>> {
    let premiere = premiere_ligne(description);
    let premiere = decoder(&sans_html(&premiere));
    let reste = premiere.trim().strip_prefix("[sd]")?;
    let mut cles = BTreeMap::new();
    for partie in reste.split_whitespace() {
        if let Some((cle, valeur)) = partie.split_once('=') {
            if !cle.is_empty() {
                cles.insert(cle.to_string(), valeur.to_string());
            }
        }
    }
    let connu = cles
        .get("type")
        .is_some_and(|t| TYPES.contains(&t.as_str()));
    connu.then_some(cles)
}

/// Première ligne. Google rend parfois une description éditée dans son
/// interface en HTML, avec `<br>` comme saut de ligne.
fn premiere_ligne(texte: &str) -> String {
    let fin_texte = texte.find(['\n', '\r']).unwrap_or(texte.len());
    let texte = &texte[..fin_texte];
    let bas = texte.to_ascii_lowercase();
    match bas.find("<br") {
        Some(i) => texte[..i].to_string(),
        None => texte.to_string(),
    }
}

/// Enlève les balises HTML (`<b>`, `</span>`…).
fn sans_html(texte: &str) -> String {
    let mut sortie = String::new();
    let mut dans_balise = false;
    for c in texte.chars() {
        match c {
            '<' => dans_balise = true,
            '>' if dans_balise => dans_balise = false,
            _ if !dans_balise => sortie.push(c),
            _ => {}
        }
    }
    sortie
}

fn decoder(texte: &str) -> String {
    texte
        .replace("&nbsp;", " ")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&amp;", "&")
}

/// Lit un nombre de la balise : « 25 », « 25% », « 2,5 », « 10h ».
fn nombre(valeur: &str, unite: char) -> Option<f32> {
    let v = valeur.trim();
    let v = v
        .strip_suffix(unite)
        .or_else(|| v.strip_suffix(unite.to_ascii_uppercase()))
        .unwrap_or(v);
    let n: f32 = v.replace(',', ".").parse().ok()?;
    (n.is_finite() && n >= 0.0).then_some(n)
}

/// Jour et heure du début d'un événement.
fn quand(debut: &Moment) -> Option<(String, Option<String>)> {
    if let Some(dt) = &debut.date_time {
        // « 2027-02-12T09:00:00-05:00 » : jour et heure à l'heure de
        // l'événement, sans conversion.
        let jour = dt.get(..10)?;
        let heure = dt.get(11..16)?;
        return Some((jour.to_string(), Some(heure.to_string())));
    }
    let jour = debut.date.as_deref()?.get(..10)?;
    Some((jour.to_string(), None))
}

/// Une échéance à partir d'un événement, ou `None` s'il n'en est pas une.
pub fn echeance(ev: &Evenement) -> Option<Echeance> {
    if ev.status.as_deref() == Some("cancelled") {
        return None;
    }
    let cles = balise(ev.description.as_deref().unwrap_or(""))?;
    let genre = match cles.get("type").map(String::as_str) {
        Some("examen") => Genre::Examen,
        Some("remise") => Genre::Remise,
        _ => return None,
    };
    let (date, heure) = quand(&ev.start)?;
    let cours = cles
        .get("cours")
        .filter(|c| !c.is_empty())
        .map(|c| learnharness::sigle(c).unwrap_or_else(|| c.clone()));
    let id = cles
        .get("echeance")
        .filter(|e| !e.is_empty())
        .cloned()
        .unwrap_or_else(|| ev.id.clone());
    let poids = cles
        .get("poids")
        .and_then(|p| nombre(p, '%'))
        .filter(|p| *p <= 100.0);
    let effort = cles.get("effort").and_then(|e| nombre(e, 'h'));
    let chapitres = cles
        .get("chapitres")
        .map(|c| {
            c.split(',')
                .map(str::trim)
                .filter(|c| !c.is_empty())
                .map(String::from)
                .collect()
        })
        .unwrap_or_default();
    let titre = ev
        .summary
        .as_deref()
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .unwrap_or("(sans titre)")
        .to_string();
    Some(Echeance {
        id,
        evenement: ev.id.clone(),
        genre,
        titre,
        cours,
        date,
        heure,
        poids,
        effort,
        chapitres,
    })
}

/// Les échéances parmi des événements, par date (une échéance « toute la
/// journée » passe après celles du même jour qui ont une heure).
pub fn echeances(evenements: &[Evenement]) -> Vec<Echeance> {
    let mut liste: Vec<Echeance> = evenements.iter().filter_map(echeance).collect();
    liste.sort_by(|a, b| {
        let fin = |e: &Echeance| e.heure.clone().unwrap_or_else(|| "24:00".into());
        (&a.date, fin(a), &a.cours, &a.titre).cmp(&(&b.date, fin(b), &b.cours, &b.titre))
    });
    liste
}

/// Les échéances d'un agenda.
pub fn lire(agenda: &dyn Agenda) -> Result<Vec<Echeance>, String> {
    Ok(echeances(&agenda.evenements()?))
}

/// Commande appelée par l'écran : les échéances à venir de SchoolDashboard.
#[tauri::command]
pub async fn echeances_schooldashboard(app: tauri::AppHandle) -> Result<Vec<Echeance>, String> {
    google::hors_du_fil(move || {
        let jeton = google::jeton_d_acces_app(&app)?;
        lire(&api_google::AgendaGoogle::depuis_hier(
            jeton,
            google::maintenant(),
        ))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Faux agenda : des événements écrits à la main, au format de Google.
    struct Fixture(&'static str);

    impl Agenda for Fixture {
        fn evenements(&self) -> Result<Vec<Evenement>, String> {
            let page: api_google::Page<Evenement> =
                serde_json::from_str(self.0).map_err(|e| e.to_string())?;
            Ok(page.items)
        }
    }

    const EVENEMENTS: &str = include_str!("../../tests/donnees-agenda/evenements.json");

    #[test]
    fn balise_comme_en_v1() {
        let b =
            balise("[sd] type=etude cours=MAT-1900 obj=MAT-1900/c5/o3,o4\n----\nNotes").unwrap();
        assert_eq!(b["type"], "etude");
        assert_eq!(b["obj"], "MAT-1900/c5/o3,o4");
        // Éditée dans Google : HTML et entités.
        let b = balise("<b>[sd]</b> type=remise&nbsp;cours=GEL-1001<br>texte").unwrap();
        assert_eq!(b["cours"], "GEL-1001");
        assert!(balise("Pas de balise").is_none());
        assert!(balise("[sd] type=fete cours=MAT-1900").is_none());
        assert!(balise("").is_none());
        assert!(balise("texte\n[sd] type=examen").is_none());
    }

    #[test]
    fn nombres() {
        assert_eq!(nombre("25", '%'), Some(25.0));
        assert_eq!(nombre("25%", '%'), Some(25.0));
        assert_eq!(nombre("2,5", 'h'), Some(2.5));
        assert_eq!(nombre("10H", 'h'), Some(10.0));
        assert_eq!(nombre("-3", 'h'), None);
        assert_eq!(nombre("beaucoup", 'h'), None);
    }

    #[test]
    fn echeances_de_la_fixture() {
        let liste = lire(&Fixture(EVENEMENTS)).unwrap();
        let ids: Vec<&str> = liste.iter().map(|e| e.id.as_str()).collect();
        assert_eq!(
            ids,
            [
                "GEL-1001/tp3",
                "MAT-1900/partiel2",
                "IFT-1004/projet",
                "ev_sans_id"
            ]
        );

        let tp = &liste[0];
        assert_eq!(tp.genre, Genre::Remise);
        assert_eq!(tp.titre, "TP 3 : filtres");
        assert_eq!(tp.cours.as_deref(), Some("GEL-1001"));
        assert_eq!(
            (tp.date.as_str(), tp.heure.as_deref()),
            ("2027-01-29", None)
        );
        assert_eq!((tp.poids, tp.effort), (Some(10.0), Some(6.0)));

        let partiel = &liste[1];
        assert_eq!(partiel.genre, Genre::Examen);
        assert_eq!(partiel.evenement, "ev_partiel2");
        assert_eq!(partiel.date, "2027-02-12");
        assert_eq!(partiel.heure.as_deref(), Some("09:00"));
        assert_eq!((partiel.poids, partiel.effort), (Some(25.0), Some(10.0)));
        assert_eq!(partiel.chapitres, ["c4", "c5"]);

        // Projet d'équipe : sigle sans tiret, écrit comme LearnHarness.
        let projet = &liste[2];
        assert_eq!(projet.cours.as_deref(), Some("IFT-1004"));
        assert_eq!(projet.poids, Some(30.0));
        assert_eq!(projet.effort, Some(2.5));

        // Échéance V1 sans les clés de la V2 : gardée, sans poids ni effort.
        let v1 = &liste[3];
        assert_eq!(v1.genre, Genre::Examen);
        assert_eq!((v1.poids, v1.effort), (None, None));
        assert!(v1.chapitres.is_empty());
        assert_eq!(v1.cours.as_deref(), Some("MAT-1900"));
    }

    #[test]
    fn meme_jour_heure_avant_toute_la_journee() {
        let ev = |id: &str, start: Moment| Evenement {
            id: id.into(),
            description: Some("[sd] type=remise cours=MAT-1900".into()),
            start,
            ..Default::default()
        };
        let liste = echeances(&[
            ev(
                "journee",
                Moment {
                    date: Some("2027-03-01".into()),
                    date_time: None,
                },
            ),
            ev(
                "matin",
                Moment {
                    date: None,
                    date_time: Some("2027-03-01T08:30:00-05:00".into()),
                },
            ),
        ]);
        let ids: Vec<&str> = liste.iter().map(|e| e.id.as_str()).collect();
        assert_eq!(ids, ["matin", "journee"]);
    }

    #[test]
    fn erreur_de_l_agenda_remontee() {
        struct EnPanne;
        impl Agenda for EnPanne {
            fn evenements(&self) -> Result<Vec<Evenement>, String> {
                Err("hors ligne".into())
            }
        }
        assert_eq!(lire(&EnPanne), Err("hors ligne".into()));
    }
}
