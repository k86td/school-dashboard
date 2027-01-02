//! Lecture de l'agenda SchoolDashboard par l'API Google Agenda (v3).
//!
//! Deux appels : la liste des agendas pour trouver SchoolDashboard par son
//! nom, puis ses événements à partir d'hier, récurrences dépliées. Les
//! réponses sont découpées en pages ; [`lire_pages`] les suit toutes.

use serde::de::DeserializeOwned;
use serde::Deserialize;

use super::{Agenda, Changement, Evenement, NouvelleEcheance, Seance, NOM_AGENDA};

/// Fuseau pris si l'agenda n'en donne pas (Québec).
const FUSEAU_PAR_DEFAUT: &str = "America/Toronto";

const API: &str = "https://www.googleapis.com/calendar/v3";

/// Garde-fou contre une suite de pages sans fin.
const PAGES_MAX: usize = 50;

/// Une page de réponse de l'API (liste d'agendas ou d'événements).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Page<T> {
    #[serde(default = "Vec::new")]
    pub items: Vec<T>,
    pub next_page_token: Option<String>,
}

/// Un agenda de la liste de l'utilisateur.
#[derive(Debug, Clone, Default, PartialEq, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct EntreeAgenda {
    pub id: String,
    pub summary: Option<String>,
    /// Nom donné par l'utilisateur à un agenda partagé avec lui.
    pub summary_override: Option<String>,
    /// Fuseau de l'agenda, ex. « America/Toronto ».
    pub time_zone: Option<String>,
}

/// L'agenda SchoolDashboard du compte Google connecté.
pub struct AgendaGoogle {
    /// Jeton d'accès valide.
    pub jeton: String,
    /// Premier moment lu, RFC 3339.
    pub depuis: String,
}

impl AgendaGoogle {
    /// Lit à partir de 24 h avant `maintenant` (secondes Unix), pour garder
    /// les échéances d'aujourd'hui quel que soit le fuseau.
    pub fn depuis_hier(jeton: String, maintenant: u64) -> AgendaGoogle {
        AgendaGoogle {
            jeton,
            depuis: rfc3339(maintenant.saturating_sub(24 * 3600)),
        }
    }

    fn obtenir(&self, url: &url::Url) -> Result<String, String> {
        let reponse = ureq::request_url("GET", url)
            .set("Authorization", &format!("Bearer {}", self.jeton))
            .call();
        match reponse {
            Ok(r) => r.into_string().map_err(|e| e.to_string()),
            Err(ureq::Error::Status(code, r)) => {
                Err(message_d_erreur(code, &r.into_string().unwrap_or_default()))
            }
            Err(e) => Err(format!("Google Agenda ne répond pas ({e}).")),
        }
    }
}

impl AgendaGoogle {
    /// L'agenda SchoolDashboard de la liste du compte.
    fn schooldashboard(&self) -> Result<EntreeAgenda, String> {
        let agendas: Vec<EntreeAgenda> = lire_pages(|jeton_page| {
            let mut url = url::Url::parse(&format!("{API}/users/me/calendarList"))
                .expect("adresse constante valide");
            url.query_pairs_mut().append_pair("maxResults", "250");
            if let Some(p) = jeton_page {
                url.query_pairs_mut().append_pair("pageToken", p);
            }
            self.obtenir(&url)
        })?;
        let id = trouver_agenda(&agendas).ok_or(format!(
            "Agenda « {NOM_AGENDA} » introuvable dans ton compte Google."
        ))?;
        Ok(agendas
            .iter()
            .find(|a| a.id == id)
            .cloned()
            .expect("trouvé juste avant"))
    }

    /// Ajoute une échéance confirmée dans SchoolDashboard et rend l'id de
    /// son événement.
    pub fn ajouter(&self, e: &NouvelleEcheance) -> Result<String, String> {
        let agenda = self.schooldashboard()?;
        let fuseau = agenda.time_zone.as_deref().unwrap_or(FUSEAU_PAR_DEFAUT);
        self.creer(&agenda.id, &e.evenement(fuseau))
    }

    /// Ajoute la copie d'une séance notée et rend l'id de son événement.
    pub fn ajouter_seance(&self, s: &Seance) -> Result<String, String> {
        let agenda = self.schooldashboard()?;
        self.creer(&agenda.id, &s.evenement())
    }

    fn creer(&self, agenda: &str, corps: &serde_json::Value) -> Result<String, String> {
        let mut url = url::Url::parse(API).expect("adresse constante valide");
        url.path_segments_mut()
            .expect("adresse de base")
            .extend(["calendars", agenda, "events"]);
        let reponse = ureq::request_url("POST", &url)
            .set("Authorization", &format!("Bearer {}", self.jeton))
            .set("Content-Type", "application/json")
            .send_string(&corps.to_string());
        match reponse {
            Ok(r) => {
                let ev: Evenement =
                    serde_json::from_str(&r.into_string().map_err(|e| e.to_string())?)
                        .map_err(|e| format!("Réponse de Google Agenda illisible ({e})."))?;
                Ok(ev.id)
            }
            Err(ureq::Error::Status(code, r)) => {
                Err(message_d_erreur(code, &r.into_string().unwrap_or_default()))
            }
            Err(e) => Err(format!("Google Agenda ne répond pas ({e}).")),
        }
    }
}

impl AgendaGoogle {
    /// Adresse d'un événement de SchoolDashboard.
    fn url_evenement(agenda: &str, evenement: &str) -> url::Url {
        let mut url = url::Url::parse(API).expect("adresse constante valide");
        url.path_segments_mut().expect("adresse de base").extend([
            "calendars",
            agenda,
            "events",
            evenement,
        ]);
        url
    }

    /// Change le jour, l'heure ou le poids d'une échéance : l'événement est
    /// relu en entier puis renvoyé avec le changement (rien d'autre ne bouge).
    pub fn modifier(&self, evenement: &str, c: &Changement) -> Result<(), String> {
        let agenda = self.schooldashboard()?;
        let fuseau = agenda.time_zone.as_deref().unwrap_or(FUSEAU_PAR_DEFAUT);
        let url = Self::url_evenement(&agenda.id, evenement);
        let mut ev: serde_json::Value =
            serde_json::from_str(&self.obtenir(&url)?).map_err(|e| e.to_string())?;
        super::appliquer(&mut ev, c, fuseau);
        let reponse = ureq::request_url("PUT", &url)
            .set("Authorization", &format!("Bearer {}", self.jeton))
            .set("Content-Type", "application/json")
            .send_string(&ev.to_string());
        match reponse {
            Ok(_) => Ok(()),
            Err(ureq::Error::Status(code, r)) => {
                Err(message_d_erreur(code, &r.into_string().unwrap_or_default()))
            }
            Err(e) => Err(format!("Google Agenda ne répond pas ({e}).")),
        }
    }

    /// Supprime une échéance de SchoolDashboard (elle va dans la corbeille
    /// de Google Agenda). Déjà supprimée : rien à faire.
    pub fn supprimer(&self, evenement: &str) -> Result<(), String> {
        let agenda = self.schooldashboard()?;
        let url = Self::url_evenement(&agenda.id, evenement);
        let reponse = ureq::request_url("DELETE", &url)
            .set("Authorization", &format!("Bearer {}", self.jeton))
            .call();
        match reponse {
            Ok(_) | Err(ureq::Error::Status(404 | 410, _)) => Ok(()),
            Err(ureq::Error::Status(code, r)) => {
                Err(message_d_erreur(code, &r.into_string().unwrap_or_default()))
            }
            Err(e) => Err(format!("Google Agenda ne répond pas ({e}).")),
        }
    }
}

impl Agenda for AgendaGoogle {
    fn evenements(&self) -> Result<Vec<Evenement>, String> {
        let agenda = self.schooldashboard()?;
        let id = agenda.id.as_str();
        lire_pages(|jeton_page| {
            let mut url = url::Url::parse(API).expect("adresse constante valide");
            url.path_segments_mut()
                .expect("adresse de base")
                .extend(["calendars", id, "events"]);
            url.query_pairs_mut()
                .append_pair("singleEvents", "true")
                .append_pair("orderBy", "startTime")
                .append_pair("timeMin", &self.depuis)
                .append_pair("maxResults", "2500");
            if let Some(p) = jeton_page {
                url.query_pairs_mut().append_pair("pageToken", p);
            }
            self.obtenir(&url)
        })
    }
}

/// Trouve SchoolDashboard par son nom (celui que l'utilisateur voit).
pub fn trouver_agenda(agendas: &[EntreeAgenda]) -> Option<&str> {
    agendas
        .iter()
        .find(|a| {
            let nom = a.summary_override.as_deref().or(a.summary.as_deref());
            nom.is_some_and(|n| n.trim().eq_ignore_ascii_case(NOM_AGENDA))
        })
        .map(|a| a.id.as_str())
}

/// Suit les pages : `obtenir` reçoit le jeton de la page suivante (`None`
/// pour la première) et rend le JSON de la page.
pub fn lire_pages<T: DeserializeOwned>(
    mut obtenir: impl FnMut(Option<&str>) -> Result<String, String>,
) -> Result<Vec<T>, String> {
    let mut tout = Vec::new();
    let mut suivante: Option<String> = None;
    for _ in 0..PAGES_MAX {
        let texte = obtenir(suivante.as_deref())?;
        let page: Page<T> = serde_json::from_str(&texte)
            .map_err(|e| format!("Réponse de Google Agenda illisible ({e})."))?;
        tout.extend(page.items);
        match page.next_page_token {
            Some(p) if !p.is_empty() => suivante = Some(p),
            _ => return Ok(tout),
        }
    }
    Err("Google Agenda renvoie trop de pages.".into())
}

/// Un message clair pour une réponse d'erreur de l'API.
pub fn message_d_erreur(code: u16, corps: &str) -> String {
    match code {
        401 => "Google a refusé le jeton. Reconnecte-toi dans Réglages.".into(),
        403 if corps.contains("accessNotConfigured") || corps.contains("SERVICE_DISABLED") => {
            "Active Google Calendar API dans ta console Google (voir le README).".into()
        }
        403 => "Google refuse l'accès à l'agenda. Reconnecte-toi dans Réglages.".into(),
        404 => format!("Agenda « {NOM_AGENDA} » introuvable chez Google."),
        _ => format!("Google Agenda a répondu {code}."),
    }
}

/// Secondes Unix → « AAAA-MM-JJTHH:MM:SSZ ».
pub fn rfc3339(secondes: u64) -> String {
    let jours = (secondes / 86_400) as i64;
    let reste = secondes % 86_400;
    let (a, m, j) = date_civile(jours);
    format!(
        "{a:04}-{m:02}-{j:02}T{:02}:{:02}:{:02}Z",
        reste / 3600,
        reste % 3600 / 60,
        reste % 60
    )
}

/// Jours depuis le 1970-01-01 → (année, mois, jour), calendrier grégorien
/// (algorithme « civil_from_days » de Howard Hinnant).
pub(crate) fn date_civile(jours: i64) -> (i64, u32, u32) {
    let z = jours + 719_468;
    let ere = z.div_euclid(146_097);
    let jde = z.rem_euclid(146_097);
    let ade = (jde - jde / 1460 + jde / 36_524 - jde / 146_096) / 365;
    let jda = jde - (365 * ade + ade / 4 - ade / 100);
    let mp = (5 * jda + 2) / 153;
    let jour = (jda - (153 * mp + 2) / 5 + 1) as u32;
    let mois = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    let annee = ade + ere * 400 + i64::from(mois <= 2);
    (annee, mois, jour)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dates_rfc3339() {
        assert_eq!(rfc3339(0), "1970-01-01T00:00:00Z");
        assert_eq!(rfc3339(951_782_400), "2000-02-29T00:00:00Z");
        assert_eq!(rfc3339(1_797_480_045), "2026-12-17T04:00:45Z");
        let a = AgendaGoogle::depuis_hier("j".into(), 1_797_480_045);
        assert_eq!(a.depuis, "2026-12-16T04:00:45Z");
    }

    #[test]
    fn trouve_schooldashboard() {
        let agendas: Vec<EntreeAgenda> = serde_json::from_str(
            r#"[
                {"id": "perso@gmail.com", "summary": "Tristan"},
                {"id": "abc@group.calendar.google.com", "summary": "schooldashboard "},
                {"id": "autre@group.calendar.google.com", "summary": "SchoolDashboard"}
            ]"#,
        )
        .unwrap();
        assert_eq!(
            trouver_agenda(&agendas),
            Some("abc@group.calendar.google.com")
        );
        let renomme = [EntreeAgenda {
            id: "x".into(),
            summary: Some("Partagé".into()),
            summary_override: Some("SchoolDashboard".into()),
            time_zone: None,
        }];
        assert_eq!(trouver_agenda(&renomme), Some("x"));
        assert_eq!(trouver_agenda(&agendas[..1]), None);
    }

    #[test]
    fn suit_les_pages() {
        let mut demandes = Vec::new();
        let ids: Vec<EntreeAgenda> = lire_pages(|p| {
            demandes.push(p.map(String::from));
            Ok(match p {
                None => r#"{"items":[{"id":"a"}],"nextPageToken":"p2"}"#,
                Some("p2") => r#"{"items":[{"id":"b"},{"id":"c"}]}"#,
                _ => unreachable!(),
            }
            .to_string())
        })
        .unwrap();
        let ids: Vec<&str> = ids.iter().map(|a| a.id.as_str()).collect();
        assert_eq!(ids, ["a", "b", "c"]);
        assert_eq!(demandes, [None, Some("p2".to_string())]);
    }

    #[test]
    fn pages_sans_fin_ou_illisibles() {
        let r: Result<Vec<EntreeAgenda>, _> =
            lire_pages(|_| Ok(r#"{"items":[],"nextPageToken":"encore"}"#.into()));
        assert!(r.is_err());
        let r: Result<Vec<EntreeAgenda>, _> = lire_pages(|_| Ok("<html>".into()));
        assert!(r.unwrap_err().contains("illisible"));
        let r: Result<Vec<EntreeAgenda>, _> = lire_pages(|_| Ok("{}".into()));
        assert_eq!(r.unwrap(), Vec::new());
    }

    #[test]
    fn messages_d_erreur() {
        assert!(message_d_erreur(401, "").contains("Reconnecte"));
        assert!(
            message_d_erreur(403, r#"{"reason":"accessNotConfigured"}"#).contains("Calendar API")
        );
        assert!(message_d_erreur(500, "").contains("500"));
    }
}
