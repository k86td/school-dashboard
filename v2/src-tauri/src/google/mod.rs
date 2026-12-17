//! Connexion à Google (agendas), et rien d'autre : la lecture des échéances
//! et du temps libre viendra par-dessus, avec [`jeton_d_acces_app`].
//!
//! - [`oauth`] : le flux OAuth de Google pour une app de bureau (PKCE +
//!   écoute locale), en fonctions simples et testées.
//! - [`coffre`] : le jeton est gardé dans le trousseau du système.
//!
//! Le client OAuth (ID et secret) vient des réglages : Tristan crée le sien
//! dans sa console Google (marche à suivre dans le README).

pub mod coffre;
pub mod oauth;

use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Serialize;

use crate::settings::{self, Reglages};
use coffre::{Coffre, Trousseau};
use oauth::{Client, ErreurOAuth, Jeton};

/// Où le jeton est rangé dans le trousseau du système.
pub const TROUSSEAU: Trousseau = Trousseau {
    service: "ca.k86td.dashboard-etude",
    compte: "google",
};

/// Temps laissé pour finir la connexion dans le navigateur.
pub const DELAI_CONNEXION: Duration = Duration::from_secs(180);

/// Ce que le panneau « Réglages » montre de la connexion Google.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Etat {
    /// Un ID client est dans les réglages.
    pub configure: bool,
    /// Un jeton est dans le trousseau.
    pub connecte: bool,
}

/// Secondes Unix actuelles.
pub fn maintenant() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Le client OAuth des réglages.
pub fn client(reglages: &Reglages) -> Result<Client, String> {
    let id = reglages
        .google_client_id
        .clone()
        .ok_or("Ajoute d'abord l'ID client Google dans Réglages.")?;
    Ok(Client {
        id,
        secret: reglages.google_client_secret.clone(),
    })
}

/// L'état de la connexion. Sans ID client, le trousseau n'est pas ouvert :
/// il peut manquer (Linux sans service de secrets) et rien ne s'en sert.
pub fn etat(reglages: &Reglages, coffre: &dyn Coffre) -> Result<Etat, String> {
    let configure = reglages.google_client_id.is_some();
    Ok(Etat {
        configure,
        connecte: configure && coffre.lire()?.is_some(),
    })
}

fn lire_jeton(coffre: &dyn Coffre) -> Result<Option<Jeton>, String> {
    match coffre.lire()? {
        None => Ok(None),
        // Un jeton illisible ne sert à rien : comme s'il n'y en avait pas.
        Some(texte) => Ok(serde_json::from_str(&texte).ok()),
    }
}

fn garder_jeton(coffre: &dyn Coffre, jeton: &Jeton) -> Result<(), String> {
    coffre.ecrire(&serde_json::to_string(jeton).map_err(|e| e.to_string())?)
}

/// Un jeton d'accès valide pour l'API Google Agenda, rafraîchi au besoin.
/// Si Google refuse le rafraîchissement, le jeton est effacé et il faut se
/// reconnecter. `rafraichir` est [`oauth::rafraichir`] hors des tests.
pub fn jeton_d_acces(
    client: &Client,
    coffre: &dyn Coffre,
    maintenant: u64,
    rafraichir: impl Fn(&Client, &Jeton, u64) -> Result<Jeton, ErreurOAuth>,
) -> Result<String, String> {
    let jeton = lire_jeton(coffre)?.ok_or("Pas connecté à Google. Connecte-toi dans Réglages.")?;
    if !jeton.a_rafraichir(maintenant) {
        return Ok(jeton.acces);
    }
    match rafraichir(client, &jeton, maintenant) {
        Ok(neuf) => {
            garder_jeton(coffre, &neuf)?;
            Ok(neuf.acces)
        }
        Err(ErreurOAuth::Refusee) => {
            coffre.effacer()?;
            Err(ErreurOAuth::Refusee.to_string())
        }
        Err(e) => Err(e.to_string()),
    }
}

/// [`jeton_d_acces`] avec les réglages de l'app et le trousseau du système.
/// Bloque le temps d'un appel réseau : à appeler hors du fil principal.
pub fn jeton_d_acces_app(app: &tauri::AppHandle) -> Result<String, String> {
    let client = client(&settings::de_l_app(app)?)?;
    jeton_d_acces(&client, &TROUSSEAU, maintenant(), oauth::rafraichir)
}

/// Le flux complet : écoute locale, navigateur, échange du code, trousseau.
#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn connecter(client: &Client, coffre: &dyn Coffre) -> Result<(), String> {
    let ecoute = std::net::TcpListener::bind("127.0.0.1:0")
        .map_err(|e| format!("Écoute locale impossible : {e}"))?;
    let port = ecoute.local_addr().map_err(|e| e.to_string())?.port();
    let redirection = format!("http://127.0.0.1:{port}");
    let pkce = oauth::Pkce::nouveau()?;
    let etat = oauth::aleatoire(16)?;
    let url = oauth::url_autorisation(&client.id, &redirection, &pkce.defi, &etat);
    open::that(&url).map_err(|e| format!("Navigateur introuvable ({e}). Ouvre ce lien : {url}"))?;
    let code = oauth::attendre_code(&ecoute, &etat, DELAI_CONNEXION)?;
    let jeton = oauth::echanger_code(
        client,
        &code,
        &pkce.verificateur,
        &redirection,
        maintenant(),
    )
    .map_err(|e| e.to_string())?;
    garder_jeton(coffre, &jeton)
}

#[cfg(any(target_os = "android", target_os = "ios"))]
fn connecter(_: &Client, _: &dyn Coffre) -> Result<(), String> {
    Err("La connexion Google n'est pas encore prête sur mobile.".into())
}

/// Lance un travail bloquant (réseau, attente du navigateur) hors du fil
/// principal, pour que l'écran reste réactif.
pub(crate) async fn hors_du_fil<T: Send + 'static>(
    travail: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(travail)
        .await
        .map_err(|e| e.to_string())?
}

/// Commande appelée par l'écran : l'état de la connexion.
#[tauri::command]
pub fn etat_google(app: tauri::AppHandle) -> Result<Etat, String> {
    etat(&settings::de_l_app(&app)?, &TROUSSEAU)
}

/// Commande appelée par l'écran : ouvre la connexion Google dans le
/// navigateur et attend son retour.
#[tauri::command]
pub async fn connecter_google(app: tauri::AppHandle) -> Result<Etat, String> {
    let reglages = settings::de_l_app(&app)?;
    let client = client(&reglages)?;
    hors_du_fil(move || {
        connecter(&client, &TROUSSEAU)?;
        etat(&reglages, &TROUSSEAU)
    })
    .await
}

/// Commande appelée par l'écran : efface le jeton du trousseau et le révoque
/// chez Google (au mieux).
#[tauri::command]
pub async fn deconnecter_google(app: tauri::AppHandle) -> Result<Etat, String> {
    let reglages = settings::de_l_app(&app)?;
    hors_du_fil(move || {
        let jeton = lire_jeton(&TROUSSEAU)?;
        TROUSSEAU.effacer()?;
        if let Some(jeton) = jeton {
            let _ = oauth::revoquer(&jeton);
        }
        etat(&reglages, &TROUSSEAU)
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use coffre::Memoire;
    use std::cell::Cell;

    fn le_client() -> Client {
        Client {
            id: "x.apps.googleusercontent.com".into(),
            secret: None,
        }
    }

    fn jeton(acces: &str, expire_a: u64) -> Jeton {
        Jeton {
            acces: acces.into(),
            rafraichissement: "R".into(),
            expire_a,
        }
    }

    fn jamais(_: &Client, _: &Jeton, _: u64) -> Result<Jeton, ErreurOAuth> {
        panic!("ne devrait pas rafraîchir")
    }

    #[test]
    fn etat_selon_reglages_et_coffre() {
        let coffre = Memoire::default();
        let mut r = Reglages::default();
        assert_eq!(
            etat(&r, &coffre),
            Ok(Etat {
                configure: false,
                connecte: false
            })
        );
        assert!(client(&r).is_err());
        r.google_client_id = Some("x.apps.googleusercontent.com".into());
        garder_jeton(&coffre, &jeton("A", 10)).unwrap();
        assert_eq!(
            etat(&r, &coffre),
            Ok(Etat {
                configure: true,
                connecte: true
            })
        );
        assert_eq!(client(&r), Ok(le_client()));
    }

    #[test]
    fn sans_jeton() {
        let coffre = Memoire::default();
        assert!(jeton_d_acces(&le_client(), &coffre, 0, jamais).is_err());
        coffre.ecrire("pas du json").unwrap();
        assert!(jeton_d_acces(&le_client(), &coffre, 0, jamais).is_err());
    }

    #[test]
    fn jeton_encore_bon() {
        let coffre = Memoire::default();
        garder_jeton(&coffre, &jeton("A", 5000)).unwrap();
        assert_eq!(
            jeton_d_acces(&le_client(), &coffre, 1000, jamais),
            Ok("A".into())
        );
    }

    #[test]
    fn jeton_rafraichi_et_garde() {
        let coffre = Memoire::default();
        garder_jeton(&coffre, &jeton("A", 1000)).unwrap();
        let appels = Cell::new(0);
        let r = jeton_d_acces(&le_client(), &coffre, 990, |_, ancien, t| {
            appels.set(appels.get() + 1);
            assert_eq!(ancien.rafraichissement, "R");
            Ok(jeton("B", t + 3600))
        });
        assert_eq!(r, Ok("B".into()));
        assert_eq!(appels.get(), 1);
        assert_eq!(lire_jeton(&coffre), Ok(Some(jeton("B", 4590))));
    }

    #[test]
    fn jeton_refuse_efface() {
        let coffre = Memoire::default();
        garder_jeton(&coffre, &jeton("A", 0)).unwrap();
        let r = jeton_d_acces(&le_client(), &coffre, 100, |_, _, _| {
            Err(ErreurOAuth::Refusee)
        });
        assert!(r.unwrap_err().contains("Reconnecte"));
        assert_eq!(coffre.lire(), Ok(None));
    }

    #[test]
    fn erreur_reseau_garde_le_jeton() {
        let coffre = Memoire::default();
        garder_jeton(&coffre, &jeton("A", 0)).unwrap();
        let r = jeton_d_acces(&le_client(), &coffre, 100, |_, _, _| {
            Err(ErreurOAuth::Autre("hors ligne".into()))
        });
        assert_eq!(r, Err("hors ligne".into()));
        assert!(coffre.lire().unwrap().is_some());
    }
}
