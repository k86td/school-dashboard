//! Tenir le maximum d'heures par semaine : la place de chaque semaine, celle
//! des jours avant une échéance, et de combien dépasser quand rien ne rentre.

/// Une journée prend au plus ce nombre de fois la moyenne d'une semaine pleine.
const BLITZ: f64 = 2.0;
/// Une semaine entière, en heures.
const MAXIMUM: f64 = 168.0;

/// Les semaines à venir et le travail à y mettre, tels que le calcul les voit.
pub struct Semaines<'a> {
    pub t: i64,
    pub debut: i64,
    pub w0: usize,
    /// Heures par semaine au plus.
    pub max: f64,
    /// Heures déjà prises, par semaine.
    pub prises: Vec<f64>,
    /// Heures réglées à la main, par semaine.
    pub voulues: Vec<Option<f64>>,
    /// Le jour où chaque travail doit être fini, et ses heures.
    pub fins: &'a [i64],
    pub heures: &'a [f64],
    /// Les heures de chaque travail, par semaine, sans tenir le maximum.
    pub base: &'a [Vec<f64>],
}

/// Ces travaux (`qui`) prennent `h` heures au plus dans la semaine `w`.
pub struct Limite {
    pub w: usize,
    pub qui: Vec<usize>,
    pub h: f64,
}

impl Limite {
    pub fn somme(&self, x: &[Vec<f64>]) -> f64 {
        self.qui.iter().map(|&k| x[k][self.w]).sum()
    }
}

/// Un dépassement : de la semaine `de` à la semaine `a`, `max` heures au lieu
/// du maximum, pour finir avant le jour `fin`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Depassement {
    pub de: usize,
    pub a: usize,
    pub max: f64,
    pub fin: i64,
}

impl Semaines<'_> {
    /// Le premier jour de la semaine qui compte encore, et le lundi d'après.
    fn bornes(&self, w: usize) -> (i64, i64) {
        let lundi = self.debut + 7 * w as i64;
        (self.t.max(lundi), lundi + 7)
    }

    /// Les heures que le début de la semaine `w`, avant le jour `f`, peut
    /// prendre : pas moins que sans maximum.
    fn debut_de(&self, w: usize, f: i64, max: f64) -> f64 {
        let jours = (f - self.bornes(w).0) as f64;
        let dus = self.fins.iter().zip(self.base).filter(|(&fin, _)| fin <= f);
        let sans: f64 = dus.map(|(_, x)| x[w]).sum();
        (max * (BLITZ * jours / 7.0).min(1.0)).max(sans)
    }

    /// Ce qui reste dans la semaine `w` pour un maximum donné. Une semaine
    /// entamée en a moins.
    fn place(&self, w: usize, max: f64) -> f64 {
        let fin = self.bornes(w).1;
        self.voulues[w].unwrap_or_else(|| {
            (max - self.prises[w])
                .min(self.debut_de(w, fin, max))
                .max(0.0)
        })
    }

    /// Les heures dues au plus tard le jour `f`.
    fn dues(&self, f: i64) -> f64 {
        let l = self.fins.iter().zip(self.heures);
        l.filter(|(&fin, _)| fin <= f).map(|(_, h)| h).sum()
    }

    /// Les échéances de la semaine `w` qui laissent trop peu de jours pour y
    /// mettre une semaine pleine.
    fn milieu(&self, w: usize) -> Vec<i64> {
        let (a, b) = self.bornes(w);
        let mut l: Vec<i64> = (self.fins.iter().copied())
            .filter(|&f| f > a && f < b && BLITZ * ((f - a) as f64) < 7.0)
            .collect();
        l.sort_unstable();
        l.dedup();
        l
    }

    /// La place du début de la semaine `s` au jour `f` de la semaine `w`, avec `max`
    /// heures par semaine. Une échéance en début de semaine fait monter les
    /// semaines d'avant, pas la sienne.
    fn place_avant(&self, s: usize, w: usize, f: i64, max: f64) -> f64 {
        let avant: f64 = (s..w).map(|w| self.place(w, max)).sum();
        avant
            + if f == self.bornes(w).1 {
                self.place(w, max)
            } else {
                (self.place(w, self.max)).min(self.debut_de(w, f, self.max))
            }
    }

    /// Le plus petit maximum qui donne `h` heures de place, s'il y en a un.
    fn juste_assez(&self, h: f64, place: impl Fn(f64) -> f64) -> Option<f64> {
        let (mut bas, mut haut) = (self.max, MAXIMUM);
        if place(haut) < h {
            return None;
        }
        for _ in 0..30 {
            let m = (bas + haut) / 2.0;
            *(if place(m) < h { &mut bas } else { &mut haut }) = m;
        }
        Some(haut)
    }

    /// Là où tout ne rentre pas : juste assez d'heures de plus pour finir à
    /// temps, également entre les semaines serrées.
    fn depassements(&self) -> Vec<Depassement> {
        let nb = self.prises.len();
        let mut trouves = Vec::new();
        // `avant` : ce qui est déjà placé, ou perdu, avant la semaine `s`.
        let (mut s, mut avant) = (self.w0, 0.0);
        loop {
            let mut pire: Option<(Depassement, f64)> = None;
            let mut perdues = 0.0;
            for w in s..nb {
                let fin = self.bornes(w).1;
                for f in self.milieu(w).into_iter().chain([fin]) {
                    let h = self.dues(f) - avant - perdues;
                    let place = |max: f64| self.place_avant(s, w, f, max);
                    if place(self.max) >= h - 0.01 {
                        continue;
                    }
                    let Some(max) = self.juste_assez(h, place) else {
                        // Rien à y faire : la journée monte, ou les heures
                        // réglées à la main ne suffisent pas.
                        if f == fin {
                            perdues += h - place(MAXIMUM);
                        }
                        continue;
                    };
                    if pire.is_none_or(|(p, _)| max > p.max) {
                        let (de, a) = (s, if f == fin { w } else { w - 1 });
                        let fin = (self.fins.iter().copied()).filter(|&x| x <= f).max();
                        let fin = fin.unwrap_or(f);
                        pire = Some((Depassement { de, a, max, fin }, perdues));
                    }
                }
            }
            let Some((p, perdues)) = pire else {
                return trouves;
            };
            avant += perdues + (p.de..=p.a).map(|w| self.place(w, p.max)).sum::<f64>();
            s = p.a + 1;
            trouves.push(p);
        }
    }

    /// Une limite par semaine, et une par échéance en milieu de semaine : sans
    /// elle, un examen du mardi mettrait toute la semaine dans son lundi.
    pub fn limites(&self) -> (Vec<Depassement>, Vec<Limite>) {
        let plus = self.depassements();
        let tous: Vec<usize> = (0..self.fins.len()).collect();
        let mut limites = Vec::new();
        let mut avant = 0.0;
        for w in self.w0..self.prises.len() {
            let max = (plus.iter().find(|p| p.de <= w && w <= p.a)).map_or(self.max, |p| p.max);
            let place = self.place(w, max);
            for f in self.milieu(w) {
                let qui = (tous.iter().copied())
                    .filter(|&k| self.fins[k] <= f)
                    .collect();
                let h = self.debut_de(w, f, max).max(self.dues(f) - avant);
                limites.push(Limite { w, qui, h });
            }
            let qui = tous.clone();
            limites.push(Limite { w, qui, h: place });
            avant += place;
        }
        (plus, limites)
    }
}
