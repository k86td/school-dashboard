//! Rejouer des analyses enregistrées, pour tester sans compte Claude Code.
//!
//! Une « cassette » garde la sortie brute de `claude -p` (le JSON qu'il écrit
//! sur stdout) pour un document donné, reconnu par l'empreinte SHA-256 de ses
//! octets. [`Rejeu`] la relit et la fait passer par le même code que le vrai
//! [`ClaudeCode`](super::claude::ClaudeCode) : seule l'exécution du programme
//! est remplacée, la lecture et la vérification du résultat sont les mêmes.
//!
//! Choix de l'analyseur, par variable d'environnement (rien dans l'écran) :
//! - `DASHBOARD_ANALYSEUR=rejeu:<dossier>` : rejoue les cassettes du dossier ;
//! - `DASHBOARD_ENREGISTRER=<dossier>` : le vrai Claude Code, et chaque
//!   réponse est gardée en cassette dans ce dossier.
//!
//! On enregistre une cassette sans compiler l'app avec
//! `v2/outils/enregistrer-cassette.sh <pdf>`, qui lance `claude -p` avec la
//! consigne de référence (`tests/donnees-organiser/consigne-plan.txt`).

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use super::claude::{lire_resultat, resultat_de_claude, Analyseur, Contexte, Resultat};

/// Une analyse enregistrée.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Cassette {
    pub version: u32,
    /// Empreinte SHA-256 (hex) des octets du document.
    pub document_sha256: String,
    /// Nom du document au moment de l'enregistrement (pour s'y retrouver).
    pub document: String,
    /// Empreinte SHA-256 (hex) de la consigne envoyée à Claude Code.
    pub consigne_sha256: String,
    /// D'où vient la sortie, ex. « claude -p 2.1.0 ».
    pub source: String,
    /// Jour de l'enregistrement, AAAA-MM-JJ.
    pub enregistree: String,
    /// La sortie brute de `claude -p --output-format json`.
    pub sortie: String,
}

impl Cassette {
    /// Lit et vérifie la sortie, par le même chemin que le vrai analyseur.
    pub fn resultat(&self) -> Result<Resultat, String> {
        lire_resultat(&resultat_de_claude(&self.sortie)?)
    }
}

/// SHA-256 en hexadécimal.
pub fn empreinte(octets: &[u8]) -> String {
    Sha256::digest(octets)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// Rejoue les cassettes d'un dossier : `<sha256 du document>.json`.
pub struct Rejeu {
    pub dossier: PathBuf,
}

impl Rejeu {
    pub fn cassette(&self, document: &Path) -> Result<Cassette, String> {
        let octets = fs::read(document)
            .map_err(|e| format!("Lecture de {} impossible : {e}", document.display()))?;
        let sha = empreinte(&octets);
        let chemin = self.dossier.join(format!("{sha}.json"));
        let texte = fs::read_to_string(&chemin).map_err(|_| {
            format!(
                "Pas de cassette pour ce document ({sha}) dans {}. Enregistre-la avec \
                 outils/enregistrer-cassette.sh.",
                self.dossier.display()
            )
        })?;
        serde_json::from_str(&texte)
            .map_err(|e| format!("Cassette {} illisible : {e}", chemin.display()))
    }
}

impl Analyseur for Rejeu {
    /// La consigne réelle (contexte LearnHarness du jour) peut différer de
    /// celle de l'enregistrement : le rejeu ne la compare pas. Les tests, eux,
    /// vérifient que la cassette de référence suit la consigne actuelle.
    fn analyser(&self, document: &Path, _contexte: &Contexte) -> Result<Resultat, String> {
        self.cassette(document)?.resultat()
    }
}

/// Garde une réponse du vrai Claude Code en cassette.
pub fn enregistrer(
    dossier: &Path,
    document: &Path,
    consigne: &str,
    sortie: &str,
    aujourdhui: &str,
) -> Result<PathBuf, String> {
    let octets = fs::read(document)
        .map_err(|e| format!("Lecture de {} impossible : {e}", document.display()))?;
    let cassette = Cassette {
        version: 1,
        document_sha256: empreinte(&octets),
        document: document
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("document")
            .to_string(),
        consigne_sha256: empreinte(consigne.as_bytes()),
        source: "claude -p (app)".into(),
        enregistree: aujourdhui.to_string(),
        sortie: sortie.to_string(),
    };
    fs::create_dir_all(dossier).map_err(|e| e.to_string())?;
    let chemin = dossier.join(format!("{}.json", cassette.document_sha256));
    let mut texte = serde_json::to_string_pretty(&cassette).map_err(|e| e.to_string())?;
    texte.push('\n');
    fs::write(&chemin, texte).map_err(|e| e.to_string())?;
    Ok(chemin)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::calendar::{Genre, Sorte};
    use crate::organiser::claude::consigne;

    const DONNEES: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/donnees-organiser");

    /// Le contexte fixe de la consigne de référence : les données LearnHarness
    /// « réelles » des tests, Math2 = MAT-1910 et Circuits = GEL-1000.
    fn contexte_de_reference() -> Contexte {
        use std::collections::HashMap;
        let mut sigles = HashMap::new();
        sigles.insert(
            "folder_4ba739c2-6722-4a75-ae39-607b12d6bb25".to_string(),
            "MAT-1910".to_string(),
        );
        sigles.insert(
            "folder_339925e3-535b-4d83-b7de-2d34d6a5e121".to_string(),
            "GEL-1000".to_string(),
        );
        let lecture = crate::learnharness::fichiers::FichiersLocaux::new(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/tests/donnees-learnharness-reelles"
        ))
        .avec_sigles(sigles)
        .lire()
        .unwrap();
        crate::organiser::contexte("2026-12-22", Some(lecture), None)
    }

    /// La consigne de référence, celle que lance outils/enregistrer-cassette.sh.
    /// Si la consigne change, ce test échoue : refais le fichier avec
    /// `REGENERER=1 cargo test consigne_de_reference`, puis réenregistre.
    #[test]
    fn consigne_de_reference() {
        let attendue = consigne("plan.pdf", &contexte_de_reference());
        let fichier = Path::new(DONNEES).join("consigne-plan.txt");
        if std::env::var_os("REGENERER").is_some() {
            fs::write(&fichier, &attendue).unwrap();
        }
        let gardee = fs::read_to_string(&fichier).unwrap();
        assert_eq!(
            gardee, attendue,
            "consigne changée : REGENERER=1 cargo test consigne_de_reference"
        );
    }

    fn cassettes() -> Vec<Cassette> {
        cassettes_de("cassettes")
    }

    fn cassettes_de(dossier: &str) -> Vec<Cassette> {
        let mut v: Vec<Cassette> = fs::read_dir(Path::new(DONNEES).join(dossier))
            .unwrap()
            .filter_map(|e| e.ok())
            .filter(|e| e.path().extension().is_some_and(|x| x == "json"))
            .map(|e| serde_json::from_str(&fs::read_to_string(e.path()).unwrap()).unwrap())
            .collect();
        v.sort_by(|a, b| a.document.cmp(&b.document));
        v
    }

    fn verifier_mat_1910(r: &Resultat) {
        assert_eq!(r.cours.as_deref(), Some("MAT-1910"));
        let examens: Vec<(&str, Option<f32>)> = r
            .echeances
            .iter()
            .filter(|e| e.genre == Genre::Examen)
            .map(|e| (e.date.as_str(), e.poids))
            .collect();
        assert_eq!(
            examens,
            [
                ("2026-10-02", Some(33.33)),
                ("2026-11-13", Some(33.33)),
                ("2026-12-14", Some(33.34)),
            ]
        );
        assert!(r.chapitres.len() >= 10, "{} chapitres", r.chapitres.len());
    }

    /// Chaque cassette suit la consigne de référence actuelle, et celle du
    /// plan de cours MAT-1910 donne ses trois examens.
    #[test]
    fn cassettes_a_jour() {
        let consigne = fs::read_to_string(Path::new(DONNEES).join("consigne-plan.txt")).unwrap();
        let cassettes = cassettes();
        assert!(!cassettes.is_empty());
        for c in &cassettes {
            assert_eq!(
                c.consigne_sha256,
                empreinte(consigne.as_bytes()),
                "cassette {} faite avec une autre consigne : réenregistre-la",
                c.document
            );
        }
        let mat = cassettes
            .iter()
            .find(|c| c.document.contains("MAT-1910"))
            .expect("cassette MAT-1910");
        verifier_mat_1910(&mat.resultat().unwrap());
        let gel = cassettes
            .iter()
            .find(|c| c.document.contains("GEL-9999"))
            .expect("cassette GEL-9999");
        verifier_gel_9999(&gel.resultat().unwrap());
    }

    /// Les cassettes faites avec une consigne précédente (vraies réponses
    /// de claude -p) se lisent toujours : le code de lecture reste compatible.
    #[test]
    fn anciennes_cassettes_lisibles() {
        let anciennes = cassettes_de("cassettes/anciennes");
        assert!(!anciennes.is_empty());
        for c in &anciennes {
            let r = c.resultat().unwrap();
            assert!(!r.echeances.is_empty(), "{}", c.document);
        }
    }

    /// Plan de cours fictif GEL-9999 (tests/donnees-organiser/pdf/) : toutes
    /// les formes d'échéances (étapes d'un projet d'équipe, quiz, TP, labo,
    /// examen, présentation), et le devoir sans date laissé de côté.
    fn verifier_gel_9999(r: &Resultat) {
        assert_eq!(r.cours.as_deref(), Some("GEL-9999"));
        let vues: Vec<(&str, Option<Sorte>, Genre, Option<f32>)> = r
            .echeances
            .iter()
            .map(|e| (e.date.as_str(), e.sorte, e.genre, e.poids))
            .collect();
        assert_eq!(
            vues,
            [
                ("2027-01-22", Some(Sorte::Etape), Genre::Remise, Some(5.0)),
                ("2027-01-29", Some(Sorte::Quiz), Genre::Examen, Some(5.0)),
                ("2027-02-05", Some(Sorte::Tp), Genre::Remise, Some(7.5)),
                ("2027-02-12", Some(Sorte::Labo), Genre::Remise, Some(10.0)),
                ("2027-02-26", Some(Sorte::Tp), Genre::Remise, Some(7.5)),
                ("2027-03-05", Some(Sorte::Examen), Genre::Examen, Some(25.0)),
                ("2027-03-19", Some(Sorte::Etape), Genre::Remise, Some(10.0)),
                ("2027-04-02", Some(Sorte::Quiz), Genre::Examen, Some(8.0)),
                (
                    "2027-04-09",
                    Some(Sorte::Presentation),
                    Genre::Remise,
                    Some(5.0)
                ),
                ("2027-04-16", Some(Sorte::Projet), Genre::Remise, Some(15.0)),
            ]
        );
        assert!(r.echeances.iter().all(|e| !e.titre.contains("Devoir 3")));
        assert_eq!(r.chapitres.len(), 7);
    }

    #[test]
    fn rejeu_du_plan_fictif() {
        let rejeu = Rejeu {
            dossier: Path::new(DONNEES).join("cassettes"),
        };
        let pdf = Path::new(DONNEES).join("pdf").join("GEL-9999-fictif.pdf");
        verifier_gel_9999(&rejeu.analyser(&pdf, &Contexte::default()).unwrap());
    }

    /// De bout en bout avec le vrai PDF, s'il est là (dans pdf/ pendant le
    /// test sur lenoovo-pad, sinon dans prive/, ignoré par git).
    #[test]
    fn rejeu_du_vrai_pdf() {
        let Some(pdf) = ["pdf/MAT-1910_85859.pdf", "prive/MAT-1910.pdf"]
            .iter()
            .map(|f| Path::new(DONNEES).join(f))
            .find(|p| p.exists())
        else {
            eprintln!("PDF MAT-1910 absent : test sauté");
            return;
        };
        let rejeu = Rejeu {
            dossier: Path::new(DONNEES).join("cassettes"),
        };
        verifier_mat_1910(&rejeu.analyser(&pdf, &Contexte::default()).unwrap());
    }

    #[test]
    fn enregistre_puis_rejoue() {
        let d = std::env::temp_dir().join(format!("cassettes-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        let doc = d.join("plan.pdf");
        fs::write(&doc, b"%PDF-1.4 test").unwrap();
        let sortie = r#"{"type":"result","subtype":"success","is_error":false,"result":"{\"cours\":\"GEL-1001\",\"echeances\":[{\"titre\":\"TP 1\",\"type\":\"remise\",\"date\":\"2027-01-29\"}]}"}"#;
        enregistrer(&d.join("k7"), &doc, "consigne", sortie, "2026-12-22").unwrap();
        let rejeu = Rejeu {
            dossier: d.join("k7"),
        };
        let r = rejeu.analyser(&doc, &Contexte::default()).unwrap();
        assert_eq!(r.cours.as_deref(), Some("GEL-1001"));
        // Un autre document n'a pas de cassette.
        fs::write(&doc, b"%PDF-1.4 autre").unwrap();
        let e = rejeu.analyser(&doc, &Contexte::default()).unwrap_err();
        assert!(e.contains("Pas de cassette"), "{e}");
        let _ = fs::remove_dir_all(&d);
    }
}
