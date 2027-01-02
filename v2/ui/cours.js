// « Organiser » : les cours par session d'université, la courante en haut, les
// passées repliées. On en ajoute un, ou on change sa session, dans une fiche.
// organiser.js appelle `montrerLesCours`.
import { $, $$, couleur, esc } from "./session/outils.js";
import { clic, db, fermer, ouvrir, titrer } from "./session/fiches.js";

const { invoke } = window.__TAURI__.core;

// Les sessions passées que Tristan a dépliées.
const depliees = new Set();
// Ce que Rust a envoyé : les cours par session, et les sessions à choisir.
let trimestres = [];
let offertes = [];

// La couleur est celle du cours dans la vague, une fois qu'il y est.
const ligne = (c) => `<li><button type="button" data-cle="${esc(c.cle)}">
  <span class="dot"${c.c == null ? "" : ` style="background:${couleur(c.c)}"`}></span>
  <span class="texte"><span class="titre-ligne">${esc(c.nom)}</span><span class="support petit">${esc(c.details)}</span></span>
</button></li>`;

function carte(t) {
  const aCote = t.passe ? t.cours.map((c) => c.nom).join(", ") : t.courant ? "session courante" : "";
  const noms = `<h2 class="titre-moyen">${esc(t.nom)}</h2><span class="support petit">${esc(aCote)}</span>`;
  const cours = t.cours.length
    ? `<ul class="liste">${t.cours.map(ligne).join("")}</ul>`
    : '<p class="support">Aucun cours pour l\'instant.</p>';
  if (t.passe) {
    const ouverte = depliees.has(t.nom) ? " open" : "";
    return `<details class="carte trimestre" data-nom="${esc(t.nom)}"${ouverte}><summary class="tete">${noms}</summary>${cours}</details>`;
  }
  const ajouter = t.courant ? '<button type="button" class="bouton tonal" id="cours-plus">Ajouter un cours</button>' : "";
  return `<section class="carte trimestre"><div class="tete"><div class="tete">${noms}</div>${ajouter}</div>${cours}</section>`;
}

window.montrerLesCours = (v) => {
  trimestres = v.trimestres;
  offertes = v.sessions_offertes;
  const zone = $("#trimestres");
  zone.innerHTML = trimestres.map(carte).join("");
  for (const d of $$("details", zone)) {
    d.addEventListener("toggle", () => depliees[d.open ? "add" : "delete"](d.dataset.nom));
  }
  for (const b of $$("[data-cle]", zone)) {
    const c = trimestres.flatMap((t) => t.cours).find((x) => x.cle === b.dataset.cle);
    b.addEventListener("click", () => ouvrirUnCours(c));
  }
  clic("#cours-plus", () => ouvrirUnCours());
};

// Sans `c`, la fiche ajoute un cours.
function ouvrirUnCours(c) {
  const option = (code, nom, choisi) =>
    `<option value="${esc(code)}"${choisi ? " selected" : ""}>${esc(nom)}</option>`;
  // Un cours ajouté à la main n'est nulle part ailleurs : rien à trouver.
  const seul = !c || c.ajoute;
  const trouvee = c?.trouvee ? `Trouvée par l'app : ${c.trouvee}` : "Pas encore trouvée par l'app";
  const courante = trimestres.find((t) => t.courant).nom;
  const choisie = ([code, nom]) => (c ? code === c.choisie : nom === courante);
  ouvrir(() => {
    if ($("#cf")) return;
    titrer(c ? c.nom : "Ajouter un cours");
    db.innerHTML = `<form id="cf" class="pilef espace">
      ${c ? "" : '<label class="f">Sigle<input type="text" id="cg" required placeholder="Ex. : GEL-1000" spellcheck="false"></label>'}
      <label class="f">Session<select id="ct">${seul ? "" : option("", trouvee, !c.choisie)}${offertes.map((o) => option(...o, choisie(o))).join("")}</select></label>
      <div class="rang">${c?.ajoute ? '<button type="button" class="txt rouge" id="cr">Retirer</button>' : ""}<span class="sp"></span><button class="fill">${c ? "Garder" : "Ajouter"}</button></div>
    </form>`;
    $("#cf").addEventListener("submit", (e) => {
      e.preventDefault();
      ranger(c, $("#ct").value || null);
    });
    clic("#cr", () => ranger(c, null));
  });
}

async function ranger(c, trimestre) {
  const nom = offertes.find(([code]) => code === trimestre)?.[1];
  try {
    const demande = { cours: c?.cle ?? $("#cg").value, nouveau: !c, trimestre };
    const v = await invoke("ranger_cours", { demande });
    montrerOrganiser(v);
    fermer();
    if (!c) return avertir(`Ajouté sous « ${nom} ».`);
    const sous = v.trimestres.find((t) => t.cours.some((x) => x.cle === c.cle))?.nom;
    avertir(sous ? `${c.nom} est sous « ${sous} ».` : `${c.nom} est retiré.`);
  } catch (erreur) {
    // La fiche reste ouverte : le sigle se corrige.
    avertir(String(erreur));
  }
}
