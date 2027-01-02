// « Organiser » : les cours par session d'université, la courante en haut, les
// passées repliées. organiser.js appelle `montrerLesCours`.
import { $, $$, couleur, esc } from "./session/outils.js";

// Les sessions passées que Tristan a dépliées.
const depliees = new Set();

// La couleur est celle du cours dans la vague, une fois qu'il y est.
const ligne = (c) => `<li>
  <span class="dot"${c.c == null ? "" : ` style="background:${couleur(c.c)}"`}></span>
  <div class="texte"><div class="titre-ligne">${esc(c.nom)}</div><div class="support petit">${esc(c.details)}</div></div>
</li>`;

function carte(t) {
  const aCote = t.passe ? t.cours.map((c) => c.nom).join(", ") : t.courant ? "session courante" : "";
  const tete = `<h2 class="titre-moyen">${esc(t.nom)}</h2><span class="support petit">${esc(aCote)}</span>`;
  const cours = t.cours.length
    ? `<ul class="liste">${t.cours.map(ligne).join("")}</ul>`
    : '<p class="support">Aucun cours pour l\'instant.</p>';
  return t.passe
    ? `<details class="carte trimestre" data-nom="${esc(t.nom)}"${depliees.has(t.nom) ? " open" : ""}><summary class="tete">${tete}</summary>${cours}</details>`
    : `<section class="carte trimestre"><div class="tete">${tete}</div>${cours}</section>`;
}

window.montrerLesCours = (trimestres) => {
  const zone = $("#trimestres");
  zone.innerHTML = trimestres.some((t) => t.cours.length) ? trimestres.map(carte).join("") : "";
  for (const d of $$("details", zone)) {
    d.addEventListener("toggle", () => depliees[d.open ? "add" : "delete"](d.dataset.nom));
  }
};
