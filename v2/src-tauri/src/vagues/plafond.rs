//! Tenir le maximum d'heures par semaine.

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
