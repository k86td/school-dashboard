// « Session » et son aperçu « Aujourd'hui » : ils s'ouvrent, se redessinent et
// suivent le même plan.
import { agir, garde, oublierApercu, oublierFantome, recevoir, ui, vue } from "./etat.js";
import { $, couleur, esc, fmt, surAujourdhui } from "./outils.js";
import { drapeaux, petite, tire, vagues } from "./vague.js";
import { glisserLesBlocs, semaine } from "./semaine.js";
import { glisserLaJournee, journee } from "./journee.js";
import { plan } from "./plan.js";
import { alerte } from "./alerte.js";
import { autour, coursLus, aujourdhui } from "./aujourdhui.js";
import { ajouterUnTravail, ficheOuverte, repeindre } from "./fiches.js";
import { chercherClaude } from "./claude.js";
import { bouger } from "../mouvement.js";

const { invoke } = window.__TAURI__.core;

function entete() {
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
  $("#gauche").hidden = ui.onglet !== "jour";
  $("#plan").hidden = ui.onglet !== "plan";
}

const enVue = () => !($("#page-session").hidden && $("#page-aujourdhui").hidden);

// Ce qui a été lu en plus du plan : avis, dossiers à relier, cours.
let lu = { avis: [], a_relier: [], cours: [], sigles: [] };

export function toutDessiner() {
  if (!vue || !enVue()) return;
  const vide = !vue.travaux.some((i) => i.actif || i.retire) && vue.total.every((h) => h === 0);
  document.body.classList.toggle("vide", vide);
  // Les avis passent après la journée, pour qu'elle reste en haut.
  $(vide ? "#page-vide" : "#gauche").append($("#autour"));
  if (vide) {
    $("#se-vide").innerHTML =
      `<div class="card centre"><p>Pour voir ta session en vagues, dépose un plan de cours dans Organiser, ou ajoute un travail à la main.</p><div class="act centre"><button type="button" class="fill" id="v-org">Organiser</button><button type="button" class="ton" id="v-aj">Ajouter un travail</button></div></div>${coursLus(lu.cours)}`;
    $("#v-org").addEventListener("click", () => montrerPage("organiser"));
    $("#v-aj").addEventListener("click", ajouterUnTravail);
    petite();
    return;
  }
  if (surAujourdhui()) {
    aujourdhui();
    petite();
    return;
  }
  entete();
  vagues();
  semaine();
  alerte();
  journee();
  plan();
  if (!tire) drapeaux();
}

// Après un geste, « Aujourd'hui », les blocs de la semaine et les cartes de la
// journée glissent vers leur nouvel état. Une relecture en arrière-plan passe
// par `toutDessiner`, sans mouvement, et sans refaire la fiche ouverte : on y
// écrit peut-être.
export function dessinerLeGeste() {
  if (surAujourdhui()) bouger($("#page-aujourdhui"), toutDessiner);
  else glisserLaJournee(() => glisserLesBlocs(toutDessiner));
  if (!tire && ficheOuverte()) repeindre();
}

// Pendant un geste : la vague et la semaine seulement, pour ne pas toucher
// au curseur qu'on tient. Ce qu'on tire suit le doigt à chaque pas ; le reste,
// long à dessiner, suit quelques fois par seconde.
const RESTE = 150;
let resteVu = 0;
let bientot = 0;
export function dessinerApercu() {
  if (document.body.matches(".vide") || $("#page-session").hidden) return;
  clearTimeout(bientot);
  const attendre = resteVu + RESTE - performance.now();
  if (tire && attendre > 0) {
    if (tire.vague) vagues(true);
    else semaine();
    // Le doigt s'arrête : le reste le rattrape.
    bientot = setTimeout(() => tire && dessinerApercu(), attendre);
    return;
  }
  entete();
  // « Ajouter des heures » : un mot changé fait glisser la vague et les blocs.
  const doux = ui.ajout?.doux;
  vagues(!doux);
  if (doux) glisserLesBlocs(semaine);
  else semaine();
  alerte();
  resteVu = performance.now();
}

async function ouvrir() {
  try {
    const recu = await invoke("session", { aujourdhui: dateDuJour() });
    // Un geste ou une fiche en cours : on ne tire pas le tapis.
    if (tire || ficheOuverte() || ui.ajout) return;
    oublierApercu();
    const neuf = JSON.stringify(recu) !== JSON.stringify({ ...lu, vue: garde });
    const { jour } = ui;
    recevoir(recu.vue);
    lu = recu;
    ui.sigles = lu.sigles ?? [];
    autour(lu);
    // Rien de neuf : l'écran montre déjà ce plan, et cette journée.
    if (neuf || ui.jour !== jour) toutDessiner();
    chercherClaude().then((change) => change && toutDessiner());
  } catch (erreur) {
    if (!vue) {
      $("#se-vide").innerHTML = `<p class="card centre">${esc(String(erreur))}</p>`;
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

// La page change : ce qu'on sait déjà se montre tout de suite, puis on relit.
document.addEventListener("ouvrir-session", () => {
  toutDessiner();
  ouvrir();
});
document.addEventListener("plan-change", (e) => {
  recevoir(e.detail);
  // Sinon la fin du geste annulé redessinerait par-dessus.
  oublierFantome();
  dessinerLeGeste();
});

// Une nouvelle journée pendant que l'app est ouverte, ou un retour sur l'app
// (LearnHarness a pu avancer) : on relit.
let jourVu = dateDuJour();
const relire = () => {
  // Pas sous une fiche ouverte : la minuterie repasse une fois qu'elle est fermée.
  if (ficheOuverte() || ui.ajout) return;
  if (jourVu !== dateDuJour()) {
    jourVu = dateDuJour();
    ui.jour = null;
  }
  if (enVue()) ouvrir();
};
window.addEventListener("focus", relire);
setInterval(() => jourVu !== dateDuJour() && relire(), 60_000);

ouvrir();
