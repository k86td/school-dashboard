//! Une session d'université, comme « Hiver 2027 » ou « H2027 ».
//!
//! Le code dit « trimestre » : « session » y est déjà une séance de
//! LearnHarness, et une page de l'app.

use std::fmt;

use serde::{Deserialize, Deserializer, Serialize, Serializer};

use crate::calendar::api_google::date_civile;
use crate::vagues::modele::Jour;

/// Dans l'ordre de l'année : chacune dure quatre mois.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Saison {
    Hiver,
    Ete,
    Automne,
}

const SAISONS: [(Saison, &str); 3] = [
    (Saison::Hiver, "hiver"),
    (Saison::Ete, "été"),
    (Saison::Automne, "automne"),
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub struct Trimestre {
    pub annee: i64,
    pub saison: Saison,
}

impl Trimestre {
    /// Celui où tombe ce jour : l'hiver finit en avril, l'été en août.
    pub fn du_jour(d: Jour) -> Trimestre {
        let (annee, mois, _) = date_civile(d.0);
        let (saison, _) = SAISONS[(mois as usize - 1) / 4];
        Trimestre { annee, saison }
    }

    /// Son premier jour : le 1er janvier, mai ou septembre.
    pub fn debut(self) -> Jour {
        let mois = self.saison as i64 * 4 + 1;
        Jour::lire(&format!("{}-{mois:02}-01", self.annee)).unwrap_or_default()
    }

    /// `n` trimestres plus tard, ou plus tôt.
    pub fn plus(self, n: i64) -> Trimestre {
        let rang = self.annee * 3 + self.saison as i64 + n;
        let (saison, _) = SAISONS[rang.rem_euclid(3) as usize];
        let annee = rang.div_euclid(3);
        Trimestre { annee, saison }
    }

    /// « H2027 », comme il est gardé dans les réglages.
    pub fn code(self) -> String {
        let lettre = ["H", "E", "A"][self.saison as usize];
        format!("{lettre}{}", self.annee)
    }

    /// Le trouve dans un nom de dossier : « H2027 », « Hiver 2027 »,
    /// « GEL A2026 ».
    pub fn lire(texte: &str) -> Option<Trimestre> {
        let bas = texte.to_lowercase();
        let mots: Vec<&str> = (bas.split(|c: char| !c.is_alphanumeric()))
            .filter(|m| !m.is_empty())
            .collect();
        mots.iter().enumerate().find_map(|(n, mot)| {
            let nom = mot.trim_end_matches(|c: char| c.is_ascii_digit());
            let annee = match &mot[nom.len()..] {
                "" => mots.get(n + 1)?,
                colle => colle,
            };
            let sans_accents = |s: &str| s.replace('é', "e");
            let nom = sans_accents(nom);
            let (saison, _) = *SAISONS.iter().find(|(_, s)| {
                let s = sans_accents(s);
                nom == s || nom == s[..1]
            })?;
            let annee = annee.parse().ok().filter(|a| (2000..2100).contains(a))?;
            Some(Trimestre { annee, saison })
        })
    }
}

impl Serialize for Trimestre {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&self.code())
    }
}

impl<'de> Deserialize<'de> for Trimestre {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Trimestre, D::Error> {
        let texte = String::deserialize(d)?;
        Trimestre::lire(&texte)
            .ok_or_else(|| serde::de::Error::custom(format!("« {texte} » n'est pas une session")))
    }
}

/// « Hiver 2027 ».
impl fmt::Display for Trimestre {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let nom = match self.saison {
            Saison::Hiver => "Hiver",
            Saison::Ete => "Été",
            Saison::Automne => "Automne",
        };
        write!(f, "{nom} {}", self.annee)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lu_dans_un_nom_de_dossier() {
        for (texte, attendu) in [
            ("H2027", "Hiver 2027"),
            ("Hiver 2027", "Hiver 2027"),
            ("hiver2027", "Hiver 2027"),
            ("H-2027", "Hiver 2027"),
            ("Automne 2026", "Automne 2026"),
            ("Génie électrique - A2026", "Automne 2026"),
            ("Été 2027", "Été 2027"),
            ("ete 2027", "Été 2027"),
            ("É2027", "Été 2027"),
        ] {
            let lu = Trimestre::lire(texte).map(|t| t.to_string());
            assert_eq!(lu.as_deref(), Some(attendu), "{texte}");
        }
        for texte in [
            "", "Math2", "GEL-1001", "Hiver", "Hiver 27", "MAT2027", "2027", "H20270",
        ] {
            assert_eq!(Trimestre::lire(texte), None, "{texte}");
        }
    }

    #[test]
    fn du_jour_et_dans_l_ordre() {
        let du = |j: &str| Trimestre::du_jour(Jour::lire(j).unwrap());
        for (jour, attendu) in [
            ("2026-12-31", "Automne 2026"),
            ("2027-01-01", "Hiver 2027"),
            ("2027-04-30", "Hiver 2027"),
            ("2027-05-01", "Été 2027"),
            ("2027-08-31", "Été 2027"),
            ("2027-09-01", "Automne 2027"),
        ] {
            assert_eq!(du(jour).to_string(), attendu);
            let (debut, veille) = (du(jour).debut(), Jour(du(jour).debut().0 - 1));
            assert_eq!(Trimestre::du_jour(debut), du(jour));
            assert_eq!(Trimestre::du_jour(veille), du(jour).plus(-1));
        }
        assert!(du("2026-12-31") < du("2027-01-01"));
        assert!(du("2027-01-01") < du("2027-05-01"));
    }

    #[test]
    fn plus_tard_plus_tot_et_garde_en_code() {
        let hiver = Trimestre::lire("H2027").unwrap();
        let codes: Vec<String> = (-3..=3).map(|n| hiver.plus(n).code()).collect();
        let attendu = [
            "H2026", "E2026", "A2026", "H2027", "E2027", "A2027", "H2028",
        ];
        assert_eq!(codes, attendu);
        for n in -3..=3 {
            let texte = serde_json::to_string(&hiver.plus(n)).unwrap();
            assert_eq!(
                serde_json::from_str::<Trimestre>(&texte).unwrap(),
                hiver.plus(n)
            );
        }
        assert!(serde_json::from_str::<Trimestre>("\"bientôt\"").is_err());
    }
}
