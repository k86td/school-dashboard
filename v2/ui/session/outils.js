// Petits outils de la page « Session » : dates, durées, noms.
import { ui, vue } from "./etat.js";

export const $ = (q) => document.querySelector(q);
export const $$ = (q, r = document) => [...r.querySelectorAll(q)];

export const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export const somme = (a) => a.reduce((x, y) => x + y, 0);
export const quart = (h) => Math.round(h * 4) / 4;
export const maj = (s) => s[0].toUpperCase() + s.slice(1);
// Une date abrégée en fin de phrase : « févr. » a déjà son point.
export const sansPoint = (s) => s.replace(/\.$/, "");
export const pluriel = (n, un, plusieurs) => `${n} ${n > 1 ? plusieurs : un}`;

// ---- Jours : des numéros (jours depuis le 1970-01-01), comme côté Rust.
export const dateDe = (d) => new Date(1970, 0, 1 + d, 12);
export const versJour = (iso) => {
  const [a, m, j] = iso.split("-").map(Number);
  return Math.round(Date.UTC(a, m - 1, j) / 864e5);
};
export const iso = (d) => new Date(d * 864e5).toISOString().slice(0, 10);

export const semaineDe = (d) => Math.floor((d - vue.debut) / 7);
export const lundi = (w) => vue.debut + 7 * w;
export const nbSemaines = () => vue.total.length;
export const finDuPlan = () => vue.debut + 7 * nbSemaines() - 1;
export const semaineChoisie = () => semaineDe(ui.jour);

export const dire = (d, options = { day: "numeric", month: "short" }) =>
  dateDe(d)
    .toLocaleDateString("fr-CA", options)
    .replace(/(^| )1 (?=\p{L})/u, "$11er ");
export const jourLong = (d) => dire(d, { weekday: "long", day: "numeric", month: "long" });
export const jourCourtSemaine = (d) => dire(d, { weekday: "long", day: "numeric" });
export const quand = (d) => {
  const n = d - vue.aujourdhui;
  return n < 0 ? `le ${dire(d)}` : n === 0 ? "aujourd'hui" : n === 1 ? "demain" : `dans ${n} jours`;
};

// « 1 h 30 », au quart d'heure.
export const fmt = (h) => {
  let m = Math.round(h * 4) * 15;
  if (m <= 0) return "0 h";
  const heures = Math.floor(m / 60);
  m %= 60;
  return heures ? `${heures} h${m ? ` ${String(m).padStart(2, "0")}` : ""}` : `${m} min`;
};
// « +1 h », « −30 min ».
export const ecart = (h, ecrire = fmt) => (h > 0 ? "+" : "−") + ecrire(Math.abs(h));
// « 1:30 » quand la place manque.
export const fmtCourt = (h) =>
  innerWidth >= 900
    ? fmt(h)
    : `${Math.floor(quart(h))}:${String(Math.round((quart(h) % 1) * 60)).padStart(2, "0")}`;
export const pourcent = (n) => String(n).replace(".", ",");

export const surAujourdhui = () => document.body.dataset.page === "aujourdhui";

// ---- Travaux et journées de la vue affichée.
export const travail = (id, v = vue) => v.travaux.find((i) => i.id === id);
export const journeeDe = (d, v = vue) => v.journees[d - v.debut];
export const nom = (i) => `${i.titre}${vue.cours.length > 1 ? ` ${vue.cours[i.c].court}` : ""}`;
export const couleur = (c) => `var(--c${c % 6})`;
export const pastille = (i) => `<span class="dot" style="background:${couleur(i.c)}"></span>`;
export const barre = (i) =>
  `<div class="bar" role="img" aria-label="${i.fait} % complété"><i style="width:${i.fait}%;background:${couleur(i.c)}"></i></div>`;
export const trop_tard = (i) => (i.examen ? i.d : i.d + 1);

// ---- Révisions courtes.
export const nomRevision = (partie) => maj(partie.replace(/^voir /i, ""));
export const petitNom = (partie) => partie.match(/\bch\.? ?\d+/i)?.[0].toLowerCase() ?? "rév.";
export const titreRevision = (partie) => {
  const n = nomRevision(partie);
  return `Réviser ${/^Ch\. /.test(n) ? n.replace(/^C/, "c") : n}`;
};
