// La page « Session » : elle s'ouvre, se redessine et suit le plan.
import { agir, oublierApercu, recevoir, ui, vue } from "./etat.js";
import { $, fmt, couleur, esc } from "./outils.js";
import { drapeaux, petite, tire, vagues } from "./vague.js";
import { semaine } from "./semaine.js";
import { journee } from "./journee.js";
import { plan } from "./plan.js";
import { alerte } from "./alerte.js";
import { ajouterUnTravail, ficheOuverte, repeindre } from "./fiches.js";
import { chercherClaude } from "./claude.js";

const { invoke } = window.__TAURI__.core;

function entete() {
  $("#titre-page").textContent = "Session";
  $("#cap").textContent = `${String(vue.max).replace(".", ",")} h`;
  const noms = vue.cours
    .map((c, n) => (c.actif || vue.couches[n].some((h) => h > 0) ? [c, n] : null))
    .filter(Boolean)
    .map(([c, n]) => `<span title="${esc(c.sigle)}"><i class="dot" style="background:${couleur(n)}"></i>${esc(c.court)}</span>`);
  if (vue.retard_total >= 0.25) noms.push(`<span><i class="hat"></i>Retard ${fmt(vue.retard_total)}</span>`);
  noms.push('<span><i class="dot remise"></i>Remise</span>');
  $("#leg").innerHTML = noms.join("");
}

function onglets() {
  $("#tj").setAttribute("aria-selected", ui.onglet === "jour");
  $("#tp").setAttribute("aria-selected", ui.onglet === "plan");
  $("#jour").hidden = ui.onglet !== "jour";
  $("#plan").hidden = ui.onglet !== "plan";
}

export function toutDessiner() {
  if (!vue || $("#page-session").hidden) return;
  const vide = !vue.travaux.some((i) => i.actif || i.retire) && vue.total.every((h) => h === 0);
  $("#se-vide").hidden = !vide;
  $("#se-tout").hidden = vide;
  if (vide) {
    $("#se-vide").innerHTML =
      '<p>Pour voir ta session en vagues, dépose un plan de cours dans Organiser, ou ajoute un travail à la main.</p><div class="act centre"><button type="button" class="fill" id="v-org">Organiser</button><button type="button" class="ton" id="v-aj">Ajouter un travail</button></div>';
    $("#v-org").addEventListener("click", () => montrerPage("organiser"));
    $("#v-aj").addEventListener("click", ajouterUnTravail);
    petite();
    return;
  }
  entete();
  vagues();
  semaine();
  alerte();
  journee();
  plan();
  if (!tire) {
    drapeaux();
    if (ficheOuverte()) repeindre();
  }
}

// Pendant un geste : la vague et la semaine seulement, pour ne pas toucher
// au curseur qu'on tient.
export function dessinerApercu() {
  if ($("#se-tout").hidden) return;
  entete();
  vagues(true);
  semaine();
  alerte();
}

async function ouvrir() {
  try {
    const v = await invoke("session", { aujourdhui: dateDuJour() });
    // Un geste ou une fiche en cours : on ne tire pas le tapis.
    if (tire || ficheOuverte()) return;
    oublierApercu();
    recevoir(v);
    toutDessiner();
    chercherClaude().then((change) => change && toutDessiner());
  } catch (erreur) {
    if (!vue) {
      $("#se-vide").hidden = false;
      $("#se-vide").textContent = String(erreur);
    } else avertir(String(erreur));
  }
}

$("#tj").addEventListener("click", () => {
  ui.onglet = "jour";
  onglets();
});
$("#tp").addEventListener("click", () => {
  ui.onglet = "plan";
  onglets();
});
onglets();

const changerLeMax = (h) =>
  agir({ type: "maximum", h: Math.max(4, Math.min(60, Math.round(vue.max) + h)) });
$("#capm").addEventListener("click", () => changerLeMax(-1));
$("#capp").addEventListener("click", () => changerLeMax(1));

document.addEventListener("ouvrir-session", ouvrir);
document.addEventListener("plan-change", (e) => {
  recevoir(e.detail);
  toutDessiner();
});

// Une nouvelle journée pendant que l'app est ouverte, ou un retour sur l'app
// (LearnHarness a pu avancer) : on relit.
let jourVu = dateDuJour();
const relire = () => {
  if (jourVu !== dateDuJour()) {
    jourVu = dateDuJour();
    ui.jour = null;
  }
  if (!$("#page-session").hidden) ouvrir();
};
window.addEventListener("focus", relire);
setInterval(() => jourVu !== dateDuJour() && relire(), 60_000);
