//! Le fichier de réglages local (pas de base de données).
//!
//! Un petit fichier JSON, `reglages.json`, dans le dossier de config de l'app
//! (ex. `~/.config/ca.k86td.dashboard-etude/reglages.json` sous Linux). Tauri
//! donne ce dossier sur chaque plateforme, mobile compris. Un fichier absent
//! veut dire « réglages par défaut » : rien à configurer pour commencer.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::Manager;

use crate::learnharness::{fichiers, sigle};
use crate::trimestre::Trimestre;

/// Nom du fichier dans le dossier de config de l'app.
pub const NOM_DU_FICHIER: &str = "reglages.json";

/// Réglages de l'app. Chaque champ est facultatif ; un champ absent du
/// fichier prend sa valeur par défaut, un champ inconnu est ignoré.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Reglages {
    /// Heures d'école par semaine : le plafond du temps disponible.
    /// `None` : pas de plafond.
    pub heures_par_semaine: Option<f64>,
    /// Dossier de données de LearnHarness. `None` : LH_DATA_DIR, sinon le
    /// dossier de l'app de bureau LearnHarness.
    pub dossier_learnharness: Option<PathBuf>,
    /// ID du client OAuth Google (type « Application de bureau »), créé par
    /// Tristan dans sa console Google. `None` : pas de connexion Google.
    pub google_client_id: Option<String>,
    /// Secret de ce client. Google le demande pour un client de bureau, tout
    /// en disant qu'il n'est pas vraiment secret ; le jeton, lui, est dans
    /// le trousseau du système.
    pub google_client_secret: Option<String>,
    /// Sigle donné dans l'app aux dossiers LearnHarness qui n'en ont pas dans
    /// leur nom, par id de dossier (ex. « Math2 » → MAT-1900).
    pub sigles_dossiers: BTreeMap<String, SigleDossier>,
    /// Commande qui lance Claude Code pour la page « Organiser ». `None` :
    /// `claude`, cherché dans le PATH.
    pub commande_claude: Option<String>,
    /// Sigles de cours qui ont des échéances mais pas de dossier dans
    /// LearnHarness : l'app ne demande plus leur dossier.
    pub cours_hors_learnharness: Vec<String>,
    /// La session choisie à la main d'un cours, par sigle (ou par id de
    /// dossier LearnHarness sans sigle), ex. « GEL-9999 » → « H2027 ». Un cours
    /// ajouté à la main n'existe qu'ici.
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub sessions_des_cours: BTreeMap<String, Trimestre>,
    /// Le plan de la session (page « Session ») : parties et % de chaque
    /// travail, semaines et journées réglées à la main, séances notées.
    pub plan: crate::vagues::modele::Plan,
}

/// Le sigle d'un dossier LearnHarness, donné une seule fois dans l'app.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SigleDossier {
    /// Nom du dossier au moment où le sigle a été donné, pour l'afficher.
    pub nom: String,
    /// Sigle, ex. « MAT-1900 ». Vide : ce dossier n'est pas un cours.
    pub sigle: String,
}

impl Reglages {
    /// Vérifie et nettoie les réglages avant de les garder : heures entre 0
    /// et 168 (une semaine), dossier vide = pas de dossier, `~/` développé.
    pub fn valider(mut self) -> Result<Reglages, String> {
        if let Some(h) = self.heures_par_semaine {
            if !h.is_finite() || h <= 0.0 || h > 168.0 {
                return Err(format!(
                    "Heures par semaine : {h} n'est pas entre 0 et 168."
                ));
            }
        }
        self.dossier_learnharness = self
            .dossier_learnharness
            .and_then(|d| developper_tilde(&d, dirs::home_dir()));
        self.google_client_id = nettoyer(self.google_client_id);
        self.google_client_secret = nettoyer(self.google_client_secret);
        self.commande_claude = nettoyer(self.commande_claude).map(|c| {
            developper_tilde(Path::new(&c), dirs::home_dir())
                .map(|p| p.to_string_lossy().into_owned())
                .unwrap_or(c)
        });
        for d in self.sigles_dossiers.values_mut() {
            d.sigle = normaliser_sigle(&d.sigle)?;
        }
        if let Some(id) = &self.google_client_id {
            if !id.ends_with(".apps.googleusercontent.com") {
                return Err(
                    "ID client Google : il se termine par .apps.googleusercontent.com.".into(),
                );
            }
        }
        Ok(self)
    }
}

/// « mat 1900 » → « MAT-1900 » ; vide reste vide (pas un cours).
fn normaliser_sigle(texte: &str) -> Result<String, String> {
    let texte = texte.trim();
    if texte.is_empty() {
        return Ok(String::new());
    }
    sigle(texte).ok_or_else(|| format!("« {texte} » n'est pas un sigle (ex. MAT-1900)."))
}

/// Enlève les espaces autour ; un texte vide devient `None`.
fn nettoyer(texte: Option<String>) -> Option<String> {
    texte
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty())
}

/// Rend un chemin vide en `None` et remplace un `~` de tête par le dossier
/// personnel.
fn developper_tilde(chemin: &Path, maison: Option<PathBuf>) -> Option<PathBuf> {
    let texte = chemin.to_string_lossy();
    let texte = texte.trim();
    if texte.is_empty() {
        return None;
    }
    let reste = if texte == "~" {
        Some("")
    } else {
        texte.strip_prefix("~/")
    };
    match (reste, maison) {
        (Some(""), Some(maison)) => Some(maison),
        (Some(reste), Some(maison)) => Some(maison.join(reste)),
        _ => Some(PathBuf::from(texte)),
    }
}

/// Lit les réglages. Un fichier absent donne les réglages par défaut ; un
/// fichier illisible est une erreur, pour ne pas l'écraser sans prévenir.
pub fn charger(chemin: &Path) -> Result<Reglages, String> {
    let texte = match fs::read_to_string(chemin) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Reglages::default()),
        Err(e) => return Err(format!("Lecture de {} impossible : {e}", chemin.display())),
    };
    serde_json::from_str(&texte)
        .map_err(|e| format!("Réglages illisibles dans {} : {e}", chemin.display()))
}

/// Écrit les réglages d'un coup : dans un fichier temporaire, puis renommé,
/// pour qu'un arrêt brutal ne laisse jamais un fichier à moitié écrit.
pub fn sauver(chemin: &Path, reglages: &Reglages) -> Result<(), String> {
    let erreur = |e: std::io::Error| format!("Écriture de {} impossible : {e}", chemin.display());
    if let Some(parent) = chemin.parent() {
        fs::create_dir_all(parent).map_err(erreur)?;
    }
    let mut texte = serde_json::to_string_pretty(reglages).map_err(|e| e.to_string())?;
    texte.push('\n');
    let temporaire = chemin.with_extension("json.tmp");
    fs::write(&temporaire, texte).map_err(erreur)?;
    fs::rename(&temporaire, chemin).map_err(erreur)
}

/// Chemin du fichier de réglages de l'app.
pub fn chemin(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dossier = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("Dossier de config introuvable : {e}"))?;
    Ok(dossier.join(NOM_DU_FICHIER))
}

/// Une seule écriture à la fois.
static VERROU: Mutex<()> = Mutex::new(());

/// Lit, change et réécrit les réglages d'un coup.
pub fn modifier(app: &tauri::AppHandle, changer: impl FnOnce(&mut Reglages)) -> Result<(), String> {
    let _v = VERROU.lock().unwrap_or_else(|e| e.into_inner());
    let chemin = chemin(app)?;
    let mut reglages = charger(&chemin)?;
    changer(&mut reglages);
    sauver(&chemin, &reglages)
}

/// Les réglages de l'app, lus sur le disque.
pub fn de_l_app(app: &tauri::AppHandle) -> Result<Reglages, String> {
    charger(&chemin(app)?)
}

/// Ce que le panneau « Réglages » affiche.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Panneau {
    pub reglages: Reglages,
    /// Dossier LearnHarness lu quand le réglage est vide (LH_DATA_DIR ou le
    /// dossier de l'app de bureau), montré en indice.
    pub dossier_par_defaut: Option<PathBuf>,
}

fn panneau(reglages: Reglages) -> Panneau {
    Panneau {
        // Le plan a sa propre page.
        reglages: Reglages {
            plan: Default::default(),
            ..reglages
        },
        dossier_par_defaut: fichiers::dossier_de_donnees(None),
    }
}

/// Commande appelée par l'écran : les réglages actuels.
#[tauri::command]
pub fn reglages(app: tauri::AppHandle) -> Result<Panneau, String> {
    Ok(panneau(de_l_app(&app)?))
}

/// Les réglages du formulaire, avec ce qu'il ne montre pas : les sigles des
/// dossiers et le plan de la session restent ceux du fichier.
fn du_formulaire(formulaire: Reglages, fichier: &Reglages) -> Reglages {
    Reglages {
        sigles_dossiers: fichier.sigles_dossiers.clone(),
        cours_hors_learnharness: fichier.cours_hors_learnharness.clone(),
        sessions_des_cours: fichier.sessions_des_cours.clone(),
        plan: fichier.plan.clone(),
        ..formulaire
    }
}

/// Commande appelée par l'écran : vérifie, enregistre et rend les réglages.
#[tauri::command]
pub fn enregistrer_reglages(app: tauri::AppHandle, reglages: Reglages) -> Result<Panneau, String> {
    let reglages = reglages.valider()?;
    modifier(&app, |fichier| *fichier = du_formulaire(reglages, fichier))?;
    Ok(panneau(de_l_app(&app)?))
}

/// Donne un sigle à un dossier LearnHarness (`None` : pas un cours).
pub fn nommer(
    mut reglages: Reglages,
    id: String,
    nom: String,
    sigle: Option<String>,
) -> Result<Reglages, String> {
    let sigle = match sigle {
        Some(s) if !s.trim().is_empty() => normaliser_sigle(&s)?,
        Some(_) => return Err("Écris le sigle du cours (ex. MAT-1900).".into()),
        None => String::new(),
    };
    reglages
        .sigles_dossiers
        .insert(id, SigleDossier { nom, sigle });
    Ok(reglages)
}

/// Commande appelée par l'écran : le sigle d'un dossier, demandé une fois.
#[tauri::command]
pub fn nommer_dossier(
    app: tauri::AppHandle,
    id: String,
    nom: String,
    sigle: Option<String>,
) -> Result<Panneau, String> {
    let neufs = nommer(de_l_app(&app)?, id, nom, sigle)?;
    modifier(&app, |r| r.sigles_dossiers = neufs.sigles_dossiers)?;
    Ok(panneau(de_l_app(&app)?))
}

/// Note qu'un cours n'a pas de dossier dans LearnHarness (bouton « Pas dans
/// LearnHarness ») : l'app ne le demande plus.
pub fn hors_learnharness(mut reglages: Reglages, sigle: &str) -> Result<Reglages, String> {
    let sigle = normaliser_sigle(sigle)?;
    if !reglages.cours_hors_learnharness.contains(&sigle) {
        reglages.cours_hors_learnharness.push(sigle);
    }
    Ok(reglages)
}

/// Commande appelée par l'écran : un cours sans dossier LearnHarness.
#[tauri::command]
pub fn cours_hors_learnharness(app: tauri::AppHandle, sigle: String) -> Result<Panneau, String> {
    let neufs = hors_learnharness(de_l_app(&app)?, &sigle)?;
    modifier(&app, |r| {
        r.cours_hors_learnharness = neufs.cours_hors_learnharness
    })?;
    Ok(panneau(de_l_app(&app)?))
}

/// Commande appelée par l'écran : oublie le sigle d'un dossier, pour que
/// l'app le redemande.
#[tauri::command]
pub fn oublier_dossier(app: tauri::AppHandle, id: String) -> Result<Panneau, String> {
    modifier(&app, |r| oublier(r, id))?;
    Ok(panneau(de_l_app(&app)?))
}

/// Oublie le sigle d'un dossier. La session choisie à la main pour ce cours
/// suit le dossier.
fn oublier(reglages: &mut Reglages, id: String) {
    if let Some(d) = reglages.sigles_dossiers.remove(&id) {
        if let Some(t) = reglages.sessions_des_cours.remove(&d.sigle) {
            reglages.sessions_des_cours.insert(id, t);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Un dossier temporaire neuf, propre à chaque test.
    fn dossier_de_test(nom: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!(
            "dashboard-etude-reglages-{nom}-{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&d);
        d
    }

    #[test]
    fn fichier_absent_donne_le_defaut() {
        let d = dossier_de_test("absent");
        assert_eq!(charger(&d.join(NOM_DU_FICHIER)), Ok(Reglages::default()));
    }

    #[test]
    fn aller_retour() {
        let d = dossier_de_test("aller-retour");
        let f = d.join("sous-dossier").join(NOM_DU_FICHIER);
        let r = Reglages {
            heures_par_semaine: Some(20.5),
            dossier_learnharness: Some(PathBuf::from("/donnees/lh")),
            google_client_id: Some("123-abc.apps.googleusercontent.com".into()),
            google_client_secret: Some("GOCSPX-test".into()),
            sigles_dossiers: BTreeMap::from([(
                "folder_1".into(),
                SigleDossier {
                    nom: "Math2".into(),
                    sigle: "MAT-1900".into(),
                },
            )]),
            commande_claude: Some("/run/current-system/sw/bin/claude".into()),
            cours_hors_learnharness: vec!["GEL-9999".into()],
            sessions_des_cours: BTreeMap::from([(
                "GEL-2000".into(),
                Trimestre::lire("H2027").unwrap(),
            )]),
            ..Reglages::default()
        };
        sauver(&f, &r).unwrap();
        assert_eq!(charger(&f), Ok(r));
        assert!(!f.with_extension("json.tmp").exists());
        let _ = fs::remove_dir_all(&d);
    }

    /// Un fichier écrit par la version d'avant la page « Session ».
    #[test]
    fn reglages_d_avant_les_vagues() {
        let d = dossier_de_test("avant-vagues");
        fs::create_dir_all(&d).unwrap();
        let f = d.join(NOM_DU_FICHIER);
        let texte = r#"{
  "heures_par_semaine": 15.0,
  "dossier_learnharness": "/donnees/lh",
  "google_client_id": null,
  "google_client_secret": null,
  "sigles_dossiers": { "f1": { "nom": "Math2", "sigle": "MAT-1910" } },
  "commande_claude": "claude",
  "cours_hors_learnharness": ["GEL-9999"]
}"#;
        fs::write(&f, texte).unwrap();
        let r = charger(&f).unwrap();
        assert_eq!(r.sigles_dossiers["f1"].sigle, "MAT-1910");
        assert_eq!(r.cours_hors_learnharness, ["GEL-9999"]);
        assert_eq!(r.plan, Default::default());
        // Le formulaire de Réglages n'efface ni les sigles ni le plan.
        let mut avec_plan = r.clone();
        avec_plan.plan.vu = true;
        let hiver = Trimestre::lire("H2027").unwrap();
        avec_plan
            .sessions_des_cours
            .insert("GEL-2000".into(), hiver);
        let garde = du_formulaire(Reglages::default(), &avec_plan);
        assert_eq!(garde.sigles_dossiers, r.sigles_dossiers);
        assert!(garde.plan.vu);
        assert_eq!(garde.sessions_des_cours["GEL-2000"], hiver);
        // « Changer » le sigle d'un dossier : la session choisie reste au dossier.
        let mut change = avec_plan.clone();
        change.sessions_des_cours.insert("MAT-1910".into(), hiver);
        oublier(&mut change, "f1".into());
        assert!(change.sigles_dossiers.is_empty());
        let cles: Vec<&String> = change.sessions_des_cours.keys().collect();
        assert_eq!(cles, ["GEL-2000", "f1"]);
        // Sans session choisie, ou un dossier inconnu : rien d'autre ne bouge.
        let mut sans = r.clone();
        oublier(&mut sans, "f1".into());
        oublier(&mut sans, "f1".into());
        assert!(sans.sigles_dossiers.is_empty() && sans.sessions_des_cours.is_empty());
        assert_eq!(garde.heures_par_semaine, None);
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn champs_absents_ou_inconnus() {
        let d = dossier_de_test("partiel");
        fs::create_dir_all(&d).unwrap();
        let f = d.join(NOM_DU_FICHIER);
        fs::write(&f, r#"{ "heures_par_semaine": 15, "plus_tard": true }"#).unwrap();
        assert_eq!(
            charger(&f),
            Ok(Reglages {
                heures_par_semaine: Some(15.0),
                ..Default::default()
            })
        );
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn fichier_abime_est_une_erreur() {
        let d = dossier_de_test("abime");
        fs::create_dir_all(&d).unwrap();
        let f = d.join(NOM_DU_FICHIER);
        fs::write(&f, "{ pas du json").unwrap();
        assert!(charger(&f).is_err());
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn heures_validees() {
        let avec = |h: f64| Reglages {
            heures_par_semaine: Some(h),
            ..Default::default()
        };
        assert!(avec(20.0).valider().is_ok());
        assert!(avec(168.0).valider().is_ok());
        assert!(avec(0.0).valider().is_err());
        assert!(avec(-3.0).valider().is_err());
        assert!(avec(200.0).valider().is_err());
        assert!(avec(f64::NAN).valider().is_err());
        assert!(Reglages::default().valider().is_ok());
    }

    #[test]
    fn client_google_nettoye() {
        let avec = |id: &str, secret: &str| Reglages {
            google_client_id: Some(id.into()),
            google_client_secret: Some(secret.into()),
            ..Default::default()
        };
        let r = avec(" 1-a.apps.googleusercontent.com ", "  ")
            .valider()
            .unwrap();
        assert_eq!(
            r.google_client_id.as_deref(),
            Some("1-a.apps.googleusercontent.com")
        );
        assert_eq!(r.google_client_secret, None);
        assert_eq!(avec("", "s").valider().unwrap().google_client_id, None);
        assert!(avec("mon-projet", "s").valider().is_err());
    }

    #[test]
    fn dossier_nettoye() {
        let maison = Some(PathBuf::from("/home/t"));
        let d = |s: &str| developper_tilde(Path::new(s), maison.clone());
        assert_eq!(d(""), None);
        assert_eq!(d("   "), None);
        assert_eq!(d("~"), Some(PathBuf::from("/home/t")));
        assert_eq!(d("~/lh/data"), Some(PathBuf::from("/home/t/lh/data")));
        assert_eq!(d(" /donnees/lh "), Some(PathBuf::from("/donnees/lh")));
        assert_eq!(d("~autre/lh"), Some(PathBuf::from("~autre/lh")));
    }

    #[test]
    fn sigle_d_un_dossier() {
        let r = nommer(
            Reglages::default(),
            "f1".into(),
            "Math2".into(),
            Some(" mat 1900 ".into()),
        )
        .unwrap();
        assert_eq!(r.sigles_dossiers["f1"].sigle, "MAT-1900");
        assert_eq!(r.sigles_dossiers["f1"].nom, "Math2");
        let r = nommer(r, "f2".into(), "Automne 2026".into(), None).unwrap();
        assert_eq!(r.sigles_dossiers["f2"].sigle, "");
        assert!(nommer(
            Reglages::default(),
            "f".into(),
            "x".into(),
            Some("Maths".into())
        )
        .is_err());
        assert!(nommer(
            Reglages::default(),
            "f".into(),
            "x".into(),
            Some(" ".into())
        )
        .is_err());
    }
}
