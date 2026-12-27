// Le retour après une révision : ce qui en est resté, en mots.
import { vue } from "./etat.js";
import { dire, esc } from "./outils.js";

// Ce qui touche un chapitre dans une vue : les révisions faites et à venir.
export function duChapitre({ id, partie }, v = vue) {
  const toutes = (liste, nom) =>
    v.journees.flatMap((j) => j[liste].filter((r) => r.id === id && r[nom] === partie).map((r) => ({ ...r, d: j.d })));
  return { faites: toutes("faits", "rappel"), avenir: toutes("rappels", "partie") };
}

// Sous le nom d'une révision faite : ce qui en est resté, et quand vient la
// prochaine.
export function resume(f) {
  const { faites, avenir } = duChapitre({ id: f.id, partie: f.rappel });
  const fait = f.retenu == null ? "fait" : `fait, ${f.retenu} %`;
  return avenir[0] && faites.at(-1).k === f.k ? `${fait}, prochaine le ${dire(avenir[0].d)}` : fait;
}

// À la révision suivante du chapitre : ce qu'il en avait dit.
export function laDerniereFois(r) {
  const f = duChapitre(r).faites.at(-1);
  if (!f || (f.retenu == null && !f.note)) return "";
  const note = f.note && ` : <q>${esc(f.note)}</q>`;
  return `<br><span class="s fois">La dernière fois${f.retenu == null ? "" : `, ${f.retenu} %`}${note}</span>`;
}
