//! OAuth 2.0 de Google pour une app de bureau.
//!
//! Le flux que Google recommande pour une « application de bureau » : le
//! navigateur ouvre la page de connexion de Google, qui renvoie un code à une
//! petite écoute locale (`http://127.0.0.1:<port>`), puis l'app échange ce
//! code contre un jeton. PKCE et un `state` aléatoire protègent l'échange.
//!
//! Tout ce qui se teste sans réseau est ici, en fonctions simples ; les deux
//! appels HTTP ([`echanger_code`], [`rafraichir`]) ne font que passer leur
//! réponse à [`jeton_depuis_reponse`].

use std::io::{BufRead, BufReader, ErrorKind, Write};
use std::net::TcpListener;
use std::time::{Duration, Instant};

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

pub const URL_AUTORISATION: &str = "https://accounts.google.com/o/oauth2/v2/auth";
pub const URL_JETON: &str = "https://oauth2.googleapis.com/token";
pub const URL_REVOCATION: &str = "https://oauth2.googleapis.com/revoke";

/// Les seules portées demandées, pour les tâches qui suivent :
/// - trouver l'agenda « SchoolDashboard » dans la liste des agendas ;
/// - lire ses échéances, y écrire les séances, et lire l'agenda personnel
///   pour le temps libre (lire et écrire des événements, rien d'autre).
pub const PORTEES: &[&str] = &[
    "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
    "https://www.googleapis.com/auth/calendar.events",
];

/// Marge avant l'expiration : un jeton qui expire dans moins de 60 s est
/// rafraîchi tout de suite.
const MARGE_SECONDES: u64 = 60;

/// Le client OAuth que Tristan crée dans sa console Google (type « Application
/// de bureau »). Pour ce type de client, Google dit que le secret n'est pas
/// vraiment secret, mais il le demande quand même à l'échange du code.
#[derive(Debug, Clone, PartialEq)]
pub struct Client {
    pub id: String,
    pub secret: Option<String>,
}

/// Le jeton gardé dans le trousseau du système.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Jeton {
    /// Jeton d'accès, valide environ une heure.
    pub acces: String,
    /// Jeton de rafraîchissement, valide tant que Tristan ne le révoque pas.
    pub rafraichissement: String,
    /// Expiration du jeton d'accès, en secondes Unix.
    pub expire_a: u64,
}

impl Jeton {
    /// Vrai si le jeton d'accès est expiré ou presque.
    pub fn a_rafraichir(&self, maintenant: u64) -> bool {
        self.expire_a <= maintenant + MARGE_SECONDES
    }
}

/// Erreur d'un échange avec Google.
#[derive(Debug, Clone, PartialEq)]
pub enum ErreurOAuth {
    /// Google refuse le jeton de rafraîchissement (révoqué ou expiré) :
    /// il faut se reconnecter.
    Refusee,
    /// Toute autre erreur (réseau, client mal réglé, réponse illisible).
    Autre(String),
}

impl std::fmt::Display for ErreurOAuth {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ErreurOAuth::Refusee => write!(f, "Google a refusé la connexion. Reconnecte-toi."),
            ErreurOAuth::Autre(m) => write!(f, "{m}"),
        }
    }
}

/// `octets` octets aléatoires, en base64 sans remplissage (sûr dans une URL).
pub fn aleatoire(octets: usize) -> Result<String, String> {
    let mut tampon = vec![0u8; octets];
    getrandom::getrandom(&mut tampon).map_err(|e| format!("Hasard indisponible : {e}"))?;
    Ok(URL_SAFE_NO_PAD.encode(tampon))
}

/// La paire PKCE (RFC 7636, méthode S256).
#[derive(Debug, Clone, PartialEq)]
pub struct Pkce {
    pub verificateur: String,
    pub defi: String,
}

impl Pkce {
    /// Une paire neuve : 32 octets aléatoires donnent 43 caractères.
    pub fn nouveau() -> Result<Pkce, String> {
        Ok(Pkce::depuis(aleatoire(32)?))
    }

    /// La paire pour un vérificateur donné.
    pub fn depuis(verificateur: String) -> Pkce {
        let defi = URL_SAFE_NO_PAD.encode(Sha256::digest(verificateur.as_bytes()));
        Pkce { verificateur, defi }
    }
}

/// L'adresse de la page de connexion de Google. `access_type=offline` et
/// `prompt=consent` assurent un jeton de rafraîchissement à chaque connexion.
pub fn url_autorisation(client_id: &str, redirection: &str, defi: &str, etat: &str) -> String {
    let portees = PORTEES.join(" ");
    let mut url = url::Url::parse(URL_AUTORISATION).expect("adresse constante valide");
    url.query_pairs_mut()
        .append_pair("client_id", client_id)
        .append_pair("redirect_uri", redirection)
        .append_pair("response_type", "code")
        .append_pair("scope", &portees)
        .append_pair("code_challenge", defi)
        .append_pair("code_challenge_method", "S256")
        .append_pair("state", etat)
        .append_pair("access_type", "offline")
        .append_pair("prompt", "consent");
    url.into()
}

/// Lit la première ligne d'une requête reçue sur l'écoute locale
/// (`GET /?code=…&state=… HTTP/1.1`). `None` : ce n'est pas le retour de
/// Google (ex. `/favicon.ico`). Sinon, le code ou la raison du refus.
pub fn lire_redirection(ligne: &str, etat_attendu: &str) -> Option<Result<String, String>> {
    let chemin = ligne.split_whitespace().nth(1)?;
    let url = url::Url::parse(&format!("http://127.0.0.1{chemin}")).ok()?;
    let mut code = None;
    let mut erreur = None;
    let mut etat = None;
    for (cle, valeur) in url.query_pairs() {
        match cle.as_ref() {
            "code" => code = Some(valeur.into_owned()),
            "error" => erreur = Some(valeur.into_owned()),
            "state" => etat = Some(valeur.into_owned()),
            _ => {}
        }
    }
    if let Some(erreur) = erreur {
        return Some(Err(if erreur == "access_denied" {
            "Connexion annulée dans le navigateur.".to_string()
        } else {
            format!("Google a refusé la connexion : {erreur}.")
        }));
    }
    let code = code?;
    if etat.as_deref() != Some(etat_attendu) {
        return Some(Err(
            "Réponse de connexion inattendue (state différent), ignorée.".to_string(),
        ));
    }
    Some(Ok(code))
}

fn repondre(flux: &mut impl Write, statut: &str, message: &str) {
    let corps = format!(
        "<!doctype html><meta charset=\"utf-8\"><title>Dashboard d'étude</title>\
         <p style=\"font-family:sans-serif\">{message}</p>"
    );
    let _ = write!(
        flux,
        "HTTP/1.1 {statut}\r\nContent-Type: text/html; charset=utf-8\r\n\
         Content-Length: {}\r\nConnection: close\r\n\r\n{corps}",
        corps.len()
    );
}

/// Attend le retour de Google sur l'écoute locale, au plus `delai`.
/// Les autres requêtes (icône du site, etc.) reçoivent un 404 et sont
/// ignorées.
pub fn attendre_code(
    ecoute: &TcpListener,
    etat_attendu: &str,
    delai: Duration,
) -> Result<String, String> {
    let fin = Instant::now() + delai;
    ecoute
        .set_nonblocking(true)
        .map_err(|e| format!("Écoute locale impossible : {e}"))?;
    loop {
        match ecoute.accept() {
            Ok((mut flux, _)) => {
                let _ = flux.set_nonblocking(false);
                let _ = flux.set_read_timeout(Some(Duration::from_secs(5)));
                let mut ligne = String::new();
                if BufReader::new(&flux).read_line(&mut ligne).is_err() {
                    continue;
                }
                match lire_redirection(&ligne, etat_attendu) {
                    None => repondre(&mut flux, "404 Not Found", "Rien ici."),
                    Some(Ok(code)) => {
                        repondre(
                            &mut flux,
                            "200 OK",
                            "Connexion à Google réussie. Tu peux fermer cet onglet \
                             et revenir au Dashboard d'étude.",
                        );
                        return Ok(code);
                    }
                    Some(Err(message)) => {
                        repondre(&mut flux, "400 Bad Request", &message);
                        return Err(message);
                    }
                }
            }
            Err(e) if e.kind() == ErrorKind::WouldBlock => {
                if Instant::now() >= fin {
                    return Err("Connexion à Google pas terminée à temps. Réessaie.".to_string());
                }
                std::thread::sleep(Duration::from_millis(100));
            }
            Err(e) => return Err(format!("Écoute locale impossible : {e}")),
        }
    }
}

#[derive(Deserialize)]
struct ReponseJeton {
    access_token: String,
    expires_in: u64,
    refresh_token: Option<String>,
}

#[derive(Deserialize)]
struct ReponseErreur {
    error: String,
    error_description: Option<String>,
}

/// Transforme la réponse de Google (statut HTTP et corps JSON) en jeton.
/// `ancien_rafraichissement` sert quand Google n'en renvoie pas un nouveau,
/// comme lors d'un rafraîchissement.
pub fn jeton_depuis_reponse(
    statut: u16,
    corps: &str,
    ancien_rafraichissement: Option<&str>,
    maintenant: u64,
) -> Result<Jeton, ErreurOAuth> {
    if (200..300).contains(&statut) {
        let r: ReponseJeton = serde_json::from_str(corps)
            .map_err(|e| ErreurOAuth::Autre(format!("Réponse de Google illisible : {e}")))?;
        let rafraichissement = r
            .refresh_token
            .or_else(|| ancien_rafraichissement.map(str::to_string))
            .ok_or_else(|| {
                ErreurOAuth::Autre("Google n'a pas donné de jeton de rafraîchissement.".into())
            })?;
        return Ok(Jeton {
            acces: r.access_token,
            rafraichissement,
            expire_a: maintenant + r.expires_in,
        });
    }
    match serde_json::from_str::<ReponseErreur>(corps) {
        Ok(e) if e.error == "invalid_grant" => Err(ErreurOAuth::Refusee),
        Ok(e) => Err(ErreurOAuth::Autre(format!(
            "Google a répondu {statut} : {}{}",
            e.error,
            e.error_description
                .map(|d| format!(" ({d})"))
                .unwrap_or_default()
        ))),
        Err(_) => Err(ErreurOAuth::Autre(format!("Google a répondu {statut}."))),
    }
}

/// Envoie un formulaire à Google et rend le statut et le corps.
fn poster(url: &str, champs: &[(&str, &str)]) -> Result<(u16, String), ErreurOAuth> {
    let reponse = match ureq::post(url)
        .timeout(Duration::from_secs(30))
        .send_form(champs)
    {
        Ok(r) => r,
        Err(ureq::Error::Status(_, r)) => r,
        Err(e) => return Err(ErreurOAuth::Autre(format!("Google injoignable : {e}"))),
    };
    let statut = reponse.status();
    let corps = reponse
        .into_string()
        .map_err(|e| ErreurOAuth::Autre(format!("Réponse de Google illisible : {e}")))?;
    Ok((statut, corps))
}

fn avec_secret<'a>(
    client: &'a Client,
    mut champs: Vec<(&'a str, &'a str)>,
) -> Vec<(&'a str, &'a str)> {
    champs.push(("client_id", &client.id));
    if let Some(secret) = &client.secret {
        champs.push(("client_secret", secret));
    }
    champs
}

/// Échange le code reçu contre un jeton.
pub fn echanger_code(
    client: &Client,
    code: &str,
    verificateur: &str,
    redirection: &str,
    maintenant: u64,
) -> Result<Jeton, ErreurOAuth> {
    let champs = avec_secret(
        client,
        vec![
            ("grant_type", "authorization_code"),
            ("code", code),
            ("code_verifier", verificateur),
            ("redirect_uri", redirection),
        ],
    );
    let (statut, corps) = poster(URL_JETON, &champs)?;
    jeton_depuis_reponse(statut, &corps, None, maintenant)
}

/// Demande un nouveau jeton d'accès avec le jeton de rafraîchissement.
pub fn rafraichir(client: &Client, jeton: &Jeton, maintenant: u64) -> Result<Jeton, ErreurOAuth> {
    let champs = avec_secret(
        client,
        vec![
            ("grant_type", "refresh_token"),
            ("refresh_token", &jeton.rafraichissement),
        ],
    );
    let (statut, corps) = poster(URL_JETON, &champs)?;
    jeton_depuis_reponse(statut, &corps, Some(&jeton.rafraichissement), maintenant)
}

/// Révoque le jeton chez Google (à la déconnexion). Une erreur ici ne
/// change rien pour l'app : le jeton local est effacé de toute façon.
pub fn revoquer(jeton: &Jeton) -> Result<(), ErreurOAuth> {
    let (statut, _) = poster(URL_REVOCATION, &[("token", &jeton.rafraichissement)])?;
    if (200..300).contains(&statut) {
        Ok(())
    } else {
        Err(ErreurOAuth::Autre(format!(
            "Révocation : Google a répondu {statut}."
        )))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpStream;

    #[test]
    fn pkce_comme_la_rfc() {
        // RFC 7636, annexe B.
        let p = Pkce::depuis("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk".into());
        assert_eq!(p.defi, "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
        let neuf = Pkce::nouveau().unwrap();
        assert_eq!(neuf.verificateur.len(), 43);
        assert_ne!(neuf.verificateur, Pkce::nouveau().unwrap().verificateur);
    }

    #[test]
    fn url_de_connexion() {
        let u = url::Url::parse(&url_autorisation(
            "abc.apps.googleusercontent.com",
            "http://127.0.0.1:4321",
            "DEFI",
            "ETAT",
        ))
        .unwrap();
        assert_eq!(u.host_str(), Some("accounts.google.com"));
        let p: std::collections::HashMap<_, _> = u.query_pairs().into_owned().collect();
        assert_eq!(p["client_id"], "abc.apps.googleusercontent.com");
        assert_eq!(p["redirect_uri"], "http://127.0.0.1:4321");
        assert_eq!(p["response_type"], "code");
        assert_eq!(p["scope"], PORTEES.join(" "));
        assert_eq!(p["code_challenge"], "DEFI");
        assert_eq!(p["code_challenge_method"], "S256");
        assert_eq!(p["state"], "ETAT");
        assert_eq!(p["access_type"], "offline");
        assert_eq!(p["prompt"], "consent");
    }

    #[test]
    fn retour_de_google() {
        let l = |s: &str| lire_redirection(s, "bon");
        assert_eq!(
            l("GET /?state=bon&code=4%2Fabc&scope=x HTTP/1.1\r\n"),
            Some(Ok("4/abc".into()))
        );
        assert!(matches!(
            l("GET /?state=mauvais&code=abc HTTP/1.1"),
            Some(Err(_))
        ));
        assert!(matches!(l("GET /?code=abc HTTP/1.1"), Some(Err(_))));
        assert_eq!(
            l("GET /?error=access_denied&state=bon HTTP/1.1"),
            Some(Err("Connexion annulée dans le navigateur.".into()))
        );
        assert_eq!(l("GET /favicon.ico HTTP/1.1"), None);
        assert_eq!(l("n'importe quoi"), None);
    }

    fn envoyer(port: u16, ligne: &str) -> String {
        let mut f = TcpStream::connect(("127.0.0.1", port)).unwrap();
        write!(f, "{ligne}\r\nHost: 127.0.0.1\r\n\r\n").unwrap();
        let mut reponse = String::new();
        std::io::Read::read_to_string(&mut f, &mut reponse).unwrap();
        reponse
    }

    #[test]
    fn ecoute_locale_ignore_le_reste_puis_rend_le_code() {
        let ecoute = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = ecoute.local_addr().unwrap().port();
        let client = std::thread::spawn(move || {
            let icone = envoyer(port, "GET /favicon.ico HTTP/1.1");
            let retour = envoyer(port, "GET /?code=le-code&state=s1 HTTP/1.1");
            (icone, retour)
        });
        let code = attendre_code(&ecoute, "s1", Duration::from_secs(10));
        let (icone, retour) = client.join().unwrap();
        assert_eq!(code, Ok("le-code".into()));
        assert!(icone.starts_with("HTTP/1.1 404"));
        assert!(retour.starts_with("HTTP/1.1 200"));
        assert!(retour.contains("réussie"));
    }

    #[test]
    fn ecoute_locale_abandonne_apres_le_delai() {
        let ecoute = TcpListener::bind("127.0.0.1:0").unwrap();
        assert!(attendre_code(&ecoute, "s", Duration::from_millis(200)).is_err());
    }

    #[test]
    fn reponses_de_google() {
        let j = jeton_depuis_reponse(
            200,
            r#"{"access_token":"A","expires_in":3599,"refresh_token":"R","scope":"x","token_type":"Bearer"}"#,
            None,
            1000,
        );
        assert_eq!(
            j,
            Ok(Jeton {
                acces: "A".into(),
                rafraichissement: "R".into(),
                expire_a: 4599
            })
        );
        // Un rafraîchissement ne renvoie pas toujours de jeton de rafraîchissement.
        let j = jeton_depuis_reponse(200, r#"{"access_token":"B","expires_in":10}"#, Some("R"), 0);
        assert_eq!(j.unwrap().rafraichissement, "R");
        assert!(
            jeton_depuis_reponse(200, r#"{"access_token":"B","expires_in":10}"#, None, 0).is_err()
        );
        assert_eq!(
            jeton_depuis_reponse(400, r#"{"error":"invalid_grant"}"#, Some("R"), 0),
            Err(ErreurOAuth::Refusee)
        );
        assert!(matches!(
            jeton_depuis_reponse(401, r#"{"error":"invalid_client","error_description":"x"}"#, None, 0),
            Err(ErreurOAuth::Autre(m)) if m.contains("invalid_client")
        ));
        assert!(matches!(
            jeton_depuis_reponse(502, "<html>", None, 0),
            Err(ErreurOAuth::Autre(_))
        ));
    }

    #[test]
    fn expiration() {
        let j = Jeton {
            acces: "A".into(),
            rafraichissement: "R".into(),
            expire_a: 1000,
        };
        assert!(!j.a_rafraichir(900));
        assert!(j.a_rafraichir(941));
        assert!(j.a_rafraichir(2000));
    }
}
