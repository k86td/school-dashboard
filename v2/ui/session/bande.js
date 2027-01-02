// La bande du bas : une phrase dont on touche les mots. La vague et la semaine
// restent visibles au-dessus et montrent l'effet ; rien n'est gardé avant
// « Garder ». « Ajouter des heures » et « Révisions courtes » s'y règlent.
import { agir, oublierApercu, poserFantome, ui } from "./etat.js";
import { $, $$ } from "./outils.js";

// La bande ouverte : { nom, retour, jour, suivre }.
let ouverte = null;

// Montre ou cache ce qui va avec une bande, et fige le reste de la page.
function basculer(nom, oui) {
  for (const el of $$(`[data-bande=${nom}]`)) el.hidden = !oui;
  document.body.classList.toggle("regle", oui);
  for (const el of $$(".barre-haut, #flags, #onglets, .tabs, .cols")) el.inert = oui;
}

// `etat` va dans `ui.ajout` ; `suivre` redessine quand la fenêtre change.
export function ouvrirBande(nom, etat, suivre) {
  ouverte = { nom, retour: scrollY, jour: ui.jour, suivre };
  ui.ajout = etat;
  $("#snk").hidden = true;
  basculer(nom, true);
  poserFantome();
}

export function fermerBande() {
  if (!ouverte) return;
  const { nom, retour } = ouverte;
  ouverte = ui.ajout = null;
  basculer(nom, false);
  document.body.style.removeProperty("--mer");
  oublierApercu();
  scrollTo(0, retour);
}

// Annuler : on revoit la journée qu'on regardait.
export function annulerBande() {
  if (ouverte) ui.jour = ouverte.jour;
  fermerBande();
}

// Garde le geste et ferme. Refusé, la bande reste ouverte et ça rend faux.
export async function finirBande(geste, message) {
  const etat = ui.ajout;
  ui.ajout = null;
  if (await agir(geste, message)) {
    fermerBande();
    return true;
  }
  if (ouverte) ui.ajout = etat;
  return false;
}

// La vague prend la hauteur qui reste au-dessus de la bande.
export function placerBande() {
  const bande = $(`#${ouverte.nom}`);
  const etroit = innerWidth < 700;
  const libre = innerHeight - bande.offsetHeight + bande.querySelector(".bande-choix").offsetHeight - (etroit ? 56 : 58);
  // Les lignes des révisions courtes prennent leur place à la semaine, pas à la vague.
  const lignes = $("#r-lignes").offsetHeight;
  const semaine = libre - lignes;
  ui.ajout.pile = semaine < 430 ? 80 : semaine < 540 ? 110 : semaine < 640 ? 140 : 180;
  const bas = $("#sj").getBoundingClientRect().bottom - $(".sem").getBoundingClientRect().top;
  // 26 : le haut de la pile, 18 : la ligne « +1 h » des jours.
  const autre = $(".mer").offsetHeight - $("#mer").offsetHeight + bas - $(".pile").offsetHeight + ui.ajout.pile + 26 + 18;
  document.body.style.setProperty("--mer", `${Math.max(lignes ? 210 : 150, Math.min(360, libre - autre))}px`);
  scrollTo(0, $(".mer").offsetTop);
}
addEventListener("resize", () => {
  if (!ouverte) return;
  placerBande();
  ouverte.suivre();
});
