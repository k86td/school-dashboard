//! Agenda Google « SchoolDashboard » : échéances (balise [sd]) et séances.
//! La connexion Google et la lecture viennent dans une tâche suivante.

/// Une échéance lue dans l'agenda (examen, remise, TP, projet d'équipe).
#[derive(Debug, Clone, PartialEq)]
pub struct Echeance {
    pub cours: String,
    pub id: String,
    /// Pondération en % de la note.
    pub poids: Option<f32>,
    /// Effort estimé en heures.
    pub effort: Option<f32>,
}
