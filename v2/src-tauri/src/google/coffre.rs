//! Où le jeton Google est gardé : le trousseau du système (Trousseau macOS,
//! Gestionnaire d'identification Windows, Secret Service sous Linux, comme
//! GNOME Keyring ou KWallet). Jamais dans le fichier de réglages.
//!
//! Le trait [`Coffre`] permet de tester sans trousseau ([`Memoire`]) et de
//! brancher plus tard le stockage sûr du mobile.

use std::sync::Mutex;

/// Un endroit qui garde un seul texte secret.
pub trait Coffre {
    /// Le texte gardé, ou `None` s'il n'y en a pas.
    fn lire(&self) -> Result<Option<String>, String>;
    fn ecrire(&self, texte: &str) -> Result<(), String>;
    /// Efface le texte ; ne rien avoir à effacer n'est pas une erreur.
    fn effacer(&self) -> Result<(), String>;
}

/// Le trousseau du système, pour un service et un compte.
pub struct Trousseau {
    pub service: &'static str,
    pub compte: &'static str,
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
impl Trousseau {
    fn entree(&self) -> Result<keyring::Entry, String> {
        keyring::Entry::new(self.service, self.compte).map_err(erreur)
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn erreur(e: keyring::Error) -> String {
    format!("Trousseau du système indisponible : {e}")
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
impl Coffre for Trousseau {
    fn lire(&self) -> Result<Option<String>, String> {
        match self.entree()?.get_password() {
            Ok(t) => Ok(Some(t)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(erreur(e)),
        }
    }

    fn ecrire(&self, texte: &str) -> Result<(), String> {
        self.entree()?.set_password(texte).map_err(erreur)
    }

    fn effacer(&self) -> Result<(), String> {
        match self.entree()?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(erreur(e)),
        }
    }
}

/// Sur mobile, le stockage sûr viendra avec le port mobile.
#[cfg(any(target_os = "android", target_os = "ios"))]
impl Coffre for Trousseau {
    fn lire(&self) -> Result<Option<String>, String> {
        Ok(None)
    }
    fn ecrire(&self, _: &str) -> Result<(), String> {
        Err("La connexion Google n'est pas encore prête sur mobile.".into())
    }
    fn effacer(&self) -> Result<(), String> {
        Ok(())
    }
}

/// Un coffre en mémoire, pour les tests.
#[derive(Default)]
pub struct Memoire(pub Mutex<Option<String>>);

impl Coffre for Memoire {
    fn lire(&self) -> Result<Option<String>, String> {
        Ok(self.0.lock().unwrap().clone())
    }
    fn ecrire(&self, texte: &str) -> Result<(), String> {
        *self.0.lock().unwrap() = Some(texte.to_string());
        Ok(())
    }
    fn effacer(&self) -> Result<(), String> {
        *self.0.lock().unwrap() = None;
        Ok(())
    }
}
