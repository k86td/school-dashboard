// La règle d'heures en plus, en mots et en jours : combien, à quoi, quels
// jours, jusqu'à quand. Ici, `quoi` est « c:SIGLE » ou « i:ID » ; `fin` est
// « une », un numéro de jour, ou l'id d'un travail.
import { vue } from "./etat.js";
import { dire, finDuPlan, iso, maj, nom, travail, trop_tard, versJour } from "./outils.js";

const JOURS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];
export const court = (j) => JOURS[j].slice(0, 3);
export const nomDuJour = (j) => JOURS[j];
// 0 = lundi, comme côté Rust (le 1970-01-01 est un jeudi).
export const jourDe = (d) => (d + 3) % 7;

export const pourUnCours = (r) => r.quoi.startsWith("c:");
const ref = (r) => r.quoi.slice(2);

// Les travaux qui peuvent recevoir ces heures, le prochain d'abord.
export const cibles = (r) =>
  vue.travaux
    .filter((i) => i.actif && (pourUnCours(r) ? (i.cours ?? "") === ref(r) : i.id === ref(r)))
    .sort((a, b) => a.d - b.d);
export const numeroDuCours = (r) =>
  pourUnCours(r) ? vue.cours.findIndex((c) => c.sigle === ref(r)) : (travail(ref(r))?.c ?? 0);
export const nomDe = (r) => (pourUnCours(r) ? vue.cours[numeroDuCours(r)].court : nom(travail(ref(r))));

export const dernierJour = (i) => trop_tard(i) - 1;
export const limite = (r) => Math.min(finDuPlan(), Math.max(r.d0, ...cibles(r).map(dernierJour)));
export const bout = (r) => {
  const fin = r.fin === "une" ? r.d0 + 6 : typeof r.fin === "number" ? r.fin : dernierJour(travail(r.fin));
  return Math.min(limite(r), fin);
};
export const dates = (r) => {
  const l = [];
  for (let d = r.d0; d <= bout(r); d++) if (r.jours.includes(jourDe(d))) l.push(d);
  return l;
};

// Une fin qui ne va plus avec le travail choisi revient à sa limite.
export function ajuster(r) {
  const possibles = cibles(r);
  const derniere = possibles.at(-1)?.id ?? "une";
  const va = (i) => i.id === r.fin && dernierJour(i) >= r.d0;
  if (typeof r.fin === "string" && r.fin !== "une" && !possibles.some(va)) r.fin = derniere;
  if (typeof r.fin === "number" && r.fin >= limite(r)) r.fin = derniere;
}

// ---- En mots ------------------------------------------------------------------

export const liste = (l, et = " et ") => (l.length < 2 ? l.join("") : l.slice(0, -1).join(", ") + et + l.at(-1));

export function direLesJours(r) {
  const j = [...r.jours].sort();
  const cle = j.join("");
  if (cle === "0123456") return "chaque jour";
  if (cle === "01234") return "du lundi au vendredi";
  // Trois jours et plus : « lun., mer. et ven. »
  const noms = (l, pluriel) => liste(l.map((n) => (l.length > 2 ? `${court(n)}.` : JOURS[n] + pluriel)));
  if (r.fin === "une") {
    const quand = Array.from({ length: 7 }, (_, k) => r.d0 + k).filter((d) => j.includes(jourDe(d)));
    if (quand.length > 1) return noms(quand.map(jourDe), "");
    const n = quand[0] - vue.aujourdhui;
    return n === 0 ? "aujourd'hui" : n === 1 ? "demain" : dire(quand[0], { weekday: "long", day: "numeric", month: "short" });
  }
  if (cle === "56") return "la fin de semaine";
  return j.length === 1 ? `tous les ${JOURS[j[0]]}s` : `les ${noms(j, "s")}`;
}

export function jusqua(i) {
  if (!i.examen) return i.sorte === "presentation" ? "jusqu'à la présentation" : "jusqu'à la remise";
  if (i.sorte === "quiz") return "jusqu'au quiz";
  const e = i.etiquette ?? "";
  if (e === "Intra") return "jusqu'à l'intra";
  if (/^(Partiel|Final)/.test(e)) return `jusqu'au ${e.toLowerCase()}`;
  return `jusqu'à l'examen${e.replace(/\D+/, " ").trimEnd()}`;
}

export function direLaFin(r) {
  if (r.fin === "une") return r.jours.length > 1 ? "une seule semaine" : "une seule fois";
  return typeof r.fin === "number" ? `jusqu'au ${dire(r.fin)}` : jusqua(travail(r.fin));
}

// ---- Comme côté Rust (`Serie`) ----------------------------------------------------

export const versRust = (r) => ({
  [pourUnCours(r) ? "cours" : "id"]: ref(r),
  h: r.h,
  debut: iso(r.d0),
  jours: r.jours,
  fin: r.fin === "une" ? "une" : typeof r.fin === "number" ? { jour: iso(r.fin) } : { travail: r.fin },
});

export function deRust(s) {
  const debut = versJour(s.debut);
  const d0 = Math.max(debut, vue.aujourdhui);
  const fin = s.fin === "une" ? "une" : s.fin.jour ? versJour(s.fin.jour) : s.fin.travail;
  // « Une seule fois » : un jour passé ne revient pas la semaine d'après.
  const reste = (j) => fin !== "une" || ((j - jourDe(debut) + 7) % 7) + debut >= d0;
  const r = { h: s.h, quoi: s.id ? `i:${s.id}` : `c:${s.cours}`, d0, jours: s.jours.filter(reste), fin };
  if (typeof fin === "string" && fin !== "une" && !travail(fin)?.actif) r.fin = versJour(s.pose);
  return r;
}

// Les mots d'une règle gardée, pour la carte d'un bloc.
export function direLaSerie(k) {
  const s = vue.series[k];
  if (!s) return "";
  const regle = deRust(s);
  return regle.jours.length ? `${maj(direLesJours(regle))}, ${direLaFin(regle)}` : "";
}
