// La phrase sous la semaine, quand tout ne rentre pas : l'app dépasse ton
// maximum pour finir à temps, ou tes réglages laissent trop peu d'heures.
import { vue } from "./etat.js";
import { $, dire, esc, fmt, lundi, nom, sansPoint, travail } from "./outils.js";

// « Cette semaine dépasse », « Les semaines du 1er mars au 18 avr. dépassent chacune ».
function semaines(de, a) {
  const debut = `du ${dire(lundi(de))}`;
  if (de === vue.w0 && a === de + 1) return "Cette semaine et la prochaine dépassent chacune";
  if (de < a) return `Les semaines ${debut} au ${dire(lundi(a) + 6)} dépassent chacune`;
  return `${["Cette semaine", "La semaine prochaine"][de - vue.w0] ?? `La semaine ${debut}`} dépasse`;
}

// Une durée ne se coupe pas en bout de ligne.
const duree = (h) => fmt(h).replaceAll(" ", "\u00a0");

export function alerte() {
  let texte = "";
  if (vue.manque) {
    const [id, h] = vue.manque;
    const i = travail(id);
    texte = `Avec tes réglages, il manque ${duree(h)} pour ${esc(nom(i))} avant le ${sansPoint(dire(i.d))}.`;
  } else if (vue.depasse) {
    const { de, a, h, date } = vue.depasse;
    texte = `${semaines(de, a)} ton maximum de ${duree(h)}, pour finir avant le ${sansPoint(dire(date))}.`;
  }
  $("#al").innerHTML = texte ? `<div class="al${vue.manque ? "" : " info"}"><p>${texte}</p></div>` : "";
}
