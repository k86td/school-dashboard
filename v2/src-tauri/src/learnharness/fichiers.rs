//! Source LearnHarness qui lit les fichiers du dossier de données sur le disque.
//!
//! Format lu (dépôt amosblomqvist/learnharness, `config.ts` et `src/store/`) :
//! - `chats/<id>.json` : une session (id, title, kind, updatedAt, version…).
//!   LearnHarness écrit chaque fichier à côté puis le renomme, donc un fichier
//!   en cours d'écriture s'appelle `<id>.json.tmp-…` et n'est pas lu.
//! - `graph/source-organization.json` : dossiers (`folders`, avec `parentId`)
//!   et rangement des sessions (`placements[id].folderId`).
//!
//! Rien n'est gardé en mémoire : chaque appel relit les fichiers, donc l'app
//! voit toujours l'état actuel de LearnHarness.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

use serde::Deserialize;

use super::{sigle, Genre, Session, Source};

/// Version la plus récente du format des sessions que l'app comprend.
/// Une session plus récente est ignorée plutôt que mal lue (comme LearnHarness).
const VERSION_SESSION_MAX: u64 = 2;

/// Lit le dossier de données de LearnHarness (celui de LH_DATA_DIR).
pub struct FichiersLocaux {
    pub dossier: PathBuf,
}

impl FichiersLocaux {
    pub fn new(dossier: impl Into<PathBuf>) -> Self {
        Self {
            dossier: dossier.into(),
        }
    }
}

/// Le dossier de données à lire : celui des réglages s'il y en a un, sinon
/// LH_DATA_DIR, sinon celui de l'app de bureau LearnHarness
/// (`<dossier de config>/LearnHarness/data`, ex. `~/.config/LearnHarness/data`
/// sous Linux, `~/Library/Application Support/LearnHarness/data` sous macOS).
pub fn dossier_de_donnees(reglage: Option<&Path>) -> Option<PathBuf> {
    choisir_dossier(
        reglage,
        std::env::var_os("LH_DATA_DIR").map(PathBuf::from),
        dirs::config_dir(),
    )
}

fn choisir_dossier(
    reglage: Option<&Path>,
    variable: Option<PathBuf>,
    config: Option<PathBuf>,
) -> Option<PathBuf> {
    let non_vide = |p: &PathBuf| !p.as_os_str().is_empty();
    reglage
        .map(Path::to_path_buf)
        .filter(non_vide)
        .or(variable.filter(non_vide))
        .or_else(|| config.map(|c| c.join("LearnHarness").join("data")))
}

impl Source for FichiersLocaux {
    fn sessions(&self) -> Result<Vec<Session>, String> {
        if !self.dossier.is_dir() {
            return Err(format!(
                "Dossier LearnHarness introuvable : {}",
                self.dossier.display()
            ));
        }
        let cours = cours_par_session(&self.dossier)?;
        let mut sessions = lire_sessions(&self.dossier.join("chats"))?;
        for s in &mut sessions {
            s.cours = cours.get(&s.id).cloned();
        }
        sessions.sort_by(|a, b| b.modifiee.cmp(&a.modifiee).then_with(|| a.id.cmp(&b.id)));
        Ok(sessions)
    }
}

/// Les champs d'une session dont l'app a besoin ; le reste est ignoré.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FicheSession {
    id: String,
    title: String,
    updated_at: String,
    kind: Option<String>,
    version: Option<u64>,
}

/// Lit `chats/*.json`. Un fichier illisible ou d'un format plus récent est
/// sauté : une seule session abîmée ne doit pas vider toute la liste.
fn lire_sessions(dossier: &Path) -> Result<Vec<Session>, String> {
    let entrees = match fs::read_dir(dossier) {
        Ok(e) => e,
        // Pas encore de session : LearnHarness crée ce dossier à la première.
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(format!("Lecture de {} impossible : {e}", dossier.display())),
    };
    let mut sessions = Vec::new();
    for entree in entrees.flatten() {
        let chemin = entree.path();
        let Some(id) = chemin
            .file_name()
            .and_then(|n| n.to_str())
            .and_then(|n| n.strip_suffix(".json"))
        else {
            continue;
        };
        if !entree.file_type().is_ok_and(|t| t.is_file()) {
            continue;
        }
        if let Some(s) = lire_session(&chemin, id) {
            sessions.push(s);
        }
    }
    Ok(sessions)
}

fn lire_session(chemin: &Path, id: &str) -> Option<Session> {
    let texte = fs::read_to_string(chemin).ok()?;
    let fiche: FicheSession = serde_json::from_str(&texte).ok()?;
    if fiche.id != id || fiche.version.is_some_and(|v| v > VERSION_SESSION_MAX) {
        return None;
    }
    let genre = match fiche.kind.as_deref() {
        Some("practice") => Genre::Pratique,
        // Un kind absent se lit « teach » dans LearnHarness.
        _ => Genre::Theorie,
    };
    Some(Session {
        id: fiche.id,
        titre: fiche.title,
        genre,
        cours: None,
        modifiee: fiche.updated_at,
    })
}

#[derive(Deserialize)]
struct Organisation {
    version: u32,
    folders: Vec<Dossier>,
    placements: HashMap<String, Placement>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Dossier {
    id: String,
    name: String,
    parent_id: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Placement {
    folder_id: Option<String>,
}

/// Sigle du cours de chaque session rangée. Le cours est le dossier le plus
/// proche (le dossier de la session, puis ses parents) dont le nom contient
/// un sigle ; une session hors de tout dossier de cours n'a pas de cours.
fn cours_par_session(donnees: &Path) -> Result<HashMap<String, String>, String> {
    let chemin = donnees.join("graph").join("source-organization.json");
    let texte = match fs::read_to_string(&chemin) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(HashMap::new()),
        Err(e) => return Err(format!("Lecture de {} impossible : {e}", chemin.display())),
    };
    let org: Organisation = serde_json::from_str(&texte).map_err(|e| {
        format!(
            "Dossiers LearnHarness illisibles ({}) : {e}",
            chemin.display()
        )
    })?;
    if org.version != 1 {
        return Err(format!(
            "Dossiers LearnHarness d'une version plus récente ({}) que celle que l'app comprend (1).",
            org.version
        ));
    }
    let dossiers: HashMap<&str, &Dossier> =
        org.folders.iter().map(|d| (d.id.as_str(), d)).collect();
    let mut cours = HashMap::new();
    for (session, placement) in &org.placements {
        let mut suivant = placement.folder_id.as_deref();
        // Borné par le nombre de dossiers, au cas où les parents feraient une boucle.
        for _ in 0..dossiers.len() {
            let Some(d) = suivant.and_then(|id| dossiers.get(id)) else {
                break;
            };
            if let Some(s) = sigle(&d.name) {
                cours.insert(session.clone(), s);
                break;
            }
            suivant = d.parent_id.as_deref();
        }
    }
    Ok(cours)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Les fichiers d'exemple, écrits à la main dans le format de LearnHarness.
    fn exemple() -> FichiersLocaux {
        FichiersLocaux::new(
            Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/donnees-learnharness"),
        )
    }

    fn par_id(sessions: &[Session], id: &str) -> Session {
        sessions.iter().find(|s| s.id == id).cloned().expect(id)
    }

    #[test]
    fn lit_les_sessions_et_leur_cours() {
        let sessions = exemple().sessions().unwrap();
        let ids: Vec<&str> = sessions.iter().map(|s| s.id.as_str()).collect();
        // La plus récente d'abord ; les fichiers abîmés, temporaires ou trop récents sont sautés.
        assert_eq!(
            ids,
            [
                "chat_mat_ch5",
                "chat_gel_exos",
                "chat_mat_ch4",
                "chat_sans_dossier",
                "chat_hors_cours"
            ]
        );

        let ch5 = par_id(&sessions, "chat_mat_ch5");
        assert_eq!(ch5.titre, "Chapitre 5 : séries de Fourier");
        assert_eq!(ch5.genre, Genre::Theorie);
        assert_eq!(ch5.cours.as_deref(), Some("MAT-1900"));
        assert_eq!(ch5.modifiee, "2026-12-15T20:10:00.000Z");

        // Dans un sous-dossier « Exercices » du dossier « GEL-1001 Circuits ».
        let exos = par_id(&sessions, "chat_gel_exos");
        assert_eq!(exos.genre, Genre::Pratique);
        assert_eq!(exos.cours.as_deref(), Some("GEL-1001"));

        assert_eq!(par_id(&sessions, "chat_sans_dossier").cours, None);
        assert_eq!(par_id(&sessions, "chat_hors_cours").cours, None);
    }

    #[test]
    fn filtre_par_cours() {
        let mat = exemple().sessions_du_cours("mat-1900").unwrap();
        let ids: Vec<&str> = mat.iter().map(|s| s.id.as_str()).collect();
        assert_eq!(ids, ["chat_mat_ch5", "chat_mat_ch4"]);
        assert!(exemple().sessions_du_cours("Révisions").unwrap().is_empty());
    }

    #[test]
    fn dossier_absent() {
        let err = FichiersLocaux::new("/nexiste/pas").sessions().unwrap_err();
        assert!(err.contains("introuvable"), "{err}");
    }

    #[test]
    fn dossier_vide_sans_session() {
        let dossier = std::env::temp_dir().join(format!("lh-vide-{}", std::process::id()));
        fs::create_dir_all(&dossier).unwrap();
        assert_eq!(FichiersLocaux::new(&dossier).sessions(), Ok(Vec::new()));
        fs::remove_dir(&dossier).unwrap();
    }

    #[test]
    fn choix_du_dossier() {
        let config = Some(PathBuf::from("/home/t/.config"));
        let var = Some(PathBuf::from("/var/lh"));
        assert_eq!(
            choisir_dossier(Some(Path::new("/reglage")), var.clone(), config.clone()),
            Some(PathBuf::from("/reglage"))
        );
        assert_eq!(
            choisir_dossier(None, var, config.clone()),
            Some(PathBuf::from("/var/lh"))
        );
        assert_eq!(
            choisir_dossier(None, Some(PathBuf::new()), config),
            Some(PathBuf::from("/home/t/.config/LearnHarness/data"))
        );
        assert_eq!(choisir_dossier(None, None, None), None);
    }
}
