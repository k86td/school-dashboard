// Une barre de % qu'on tire : en plein, ce qui était fait ; en points, ce qui
// s'ajoute. Dessous, un vrai curseur, pour le clavier et le toucher.
import { esc } from "./outils.js";

export const glissiere = (nom, p, avant, teinte) =>
  `<div class="gli" data-avant="${avant}" style="--teinte:${teinte}"><i class="rail"></i><i class="plus"></i><i class="plein"></i><input type="range" min="0" max="100" value="${p}" aria-label="${esc(nom)}, en %"><b></b></div>`;

export function brancherGlissiere(zone, dire) {
  const curseur = zone.querySelector("input");
  const [plus, plein, bouton] = [".plus", ".plein", "b"].map((q) => zone.querySelector(q).style);
  let montre;
  const poser = (p) => {
    montre = p;
    const avant = Math.min(+zone.dataset.avant, p);
    plein.width = plus.left = `${avant}%`;
    plus.width = `${p - avant}%`;
    bouton.left = `${p}%`;
  };
  // Tirée, elle va par bonds de 5 ; le clavier garde le pas de 1.
  let tiree = false;
  curseur.addEventListener("pointerdown", () => (tiree = true));
  for (const fin of ["pointerup", "pointercancel"]) curseur.addEventListener(fin, () => (tiree = false));
  curseur.addEventListener("change", () => (curseur.value = montre));
  curseur.addEventListener("input", () => {
    const p = tiree ? Math.round(curseur.value / 5) * 5 : +curseur.value;
    poser(p);
    dire(p);
  });
  poser(+curseur.value);
  return poser;
}
