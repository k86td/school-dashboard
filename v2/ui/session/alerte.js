// Le bandeau sous la semaine : une semaine trop chargée, ou du travail qui ne
// rentre plus avant son échéance. Avec un bouton pour arranger ça.
import { agir, vue } from "./etat.js";
import { $, dire, esc, fmt, lundi, nom, travail } from "./outils.js";

export function alerte() {
  let texte = "";
  let bouton = "";
  let faire;
  if (vue.manque) {
    const [id, h] = vue.manque;
    const i = travail(id);
    texte = `Il manque ${fmt(h)} pour ${esc(nom(i))} avant le ${dire(i.d)}.`;
    bouton = "Remettre en auto";
    faire = () => agir({ type: "tout_auto" }, "Les heures sont remises en automatique.");
  } else if (vue.depasse) {
    const [w, h] = vue.depasse;
    texte = `La semaine du ${dire(lundi(w))} dépasse ton maximum de ${fmt(h)}.`;
    bouton = "Étaler";
    faire = () =>
      agir({ type: "semaine", d: lundi(w), h: vue.max }, "Le surplus est réparti dans les autres semaines.");
  }
  const el = $("#al");
  el.innerHTML = texte ? `<div class="al"><p>${texte}</p><button type="button">${bouton}</button></div>` : "";
  if (texte) el.querySelector("button").addEventListener("click", faire);
}
