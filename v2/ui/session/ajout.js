// « Ajouter des heures » : une phrase dont on touche les mots, dans une bande
// au bas de la page ; rien n'est gardé avant « Garder ».
import { agir, apercu, garde, oublierApercu, poserFantome, ui, vue } from "./etat.js";
import {
  $,
  $$,
  dire,
  esc,
  fmt,
  journeeDe,
  nom,
  somme,
  travail,
  trop_tard,
} from "./outils.js";
import {
  ajuster,
  direLaFin,
  direLesJours,
  jourDe,
  nomDe,
  versRust,
} from "./regle.js";

const bande = $("#ajout");
const zone = $("#a-choix");
const cle = () => `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// La règle qu'on écrit, et le mot ouvert.
let r = null;
let mot = null;
let jourVu = null;

const faisables = (d) =>
  garde.travaux.filter((i) => i.actif && d < trop_tard(i) && i.reste > 0.2).sort((a, b) => a.d - b.d);
const jourCourt = (d) => dire(d, { weekday: "short", day: "numeric", month: "short" });
const sansPoint = (s) => s.replace(/\.$/, "");

// ---- Ouvrir, garder, annuler ----------------------------------------------------

export function ajouterDesHeures(d) {
  const possibles = faisables(d);
  if (!possibles.length) return avertir("Rien à planifier ce jour-là.");
  // Un cours pas encore prévu ce jour-là, si possible.
  const deja = journeeDe(d).blocs.map((b) => travail(b.id).c);
  const i = possibles.find((i) => !deja.includes(i.c)) ?? possibles[0];
  ouvrir({ cle: cle(), neuve: true, h: 1, quoi: `c:${i.cours ?? ""}`, d0: d, jours: [jourDe(d)], fin: "une" });
}

function ouvrir(regle) {
  r = regle;
  mot = null;
  zone.innerHTML = "";
  jourVu = ui.jour;
  ui.ajout = {};
  $("#snk").hidden = true;
  $("#a-garder").disabled = true;
  for (const el of $$("[data-ajout]")) el.hidden = false;
  figer(true);
  poserFantome();
  montrer();
  bande.focus({ preventScroll: true });
}

function figer(oui) {
  for (const el of $$(".barre-haut, #flags, #onglets, .tabs, .cols")) el.inert = oui;
}

function fermerLAjout() {
  if (!r) return;
  r = ui.ajout = null;
  for (const el of $$("[data-ajout]")) el.hidden = true;
  figer(false);
  oublierApercu();
  $("#plu")?.focus({ preventScroll: true });
}

const action = () => ({ type: "serie", cle: r.cle, regle: versRust(r) });

async function garder() {
  const poses = lesPoses(vue);
  const quoi = nomDe(r);
  const quand = sansPoint(poses.length > 1 ? `jusqu'au ${dire(poses.at(-1).d)}` : jourCourt(poses[0].d));
  if (!poses.some((p) => p.d === ui.jour)) ui.jour = poses[0].d;
  await finir(action(), `${quoi} : ${fmt(somme(poses.map((p) => p.h)))} de plus, ${quand}.`);
}

async function finir(geste, message) {
  const { ajout } = ui;
  ui.ajout = null;
  $("#a-garder").disabled = true;
  if (await agir(geste, message)) return fermerLAjout();
  if (!r) return;
  ui.ajout = ajout;
  montrer();
}

const annuler = () => {
  ui.jour = jourVu;
  fermerLAjout();
};
$("#a-annuler").addEventListener("click", annuler);
$("#a-garder").addEventListener("click", garder);
addEventListener("keydown", (v) => {
  if (v.key !== "Escape" || !r) return;
  if (mot) choisir(null);
  else annuler();
});

// ---- L'effet, à chaque changement --------------------------------------------------

const lesPoses = (v) =>
  v.journees.flatMap((j) => j.blocs.filter((b) => b.serie === r.cle).map((b) => ({ d: j.d, h: b.h, id: b.id })));

function montrer() {
  ajuster(r);
  const dit = { h: fmt(r.h), quoi: nomDe(r), jours: direLesJours(r), fin: sansPoint(direLaFin(r)) };
  for (const b of $$("[data-mot]")) {
    b.textContent = dit[b.dataset.mot];
    b.setAttribute("aria-expanded", mot === b.dataset.mot);
  }
  $("#a-virgule").textContent = r.fin === "une" && r.jours.length === 1 ? "" : ",";
  apercu(action(), (v, erreur) => {
    if (!r) return;
    const poses = v ? lesPoses(v) : [];
    $("#a-garder").disabled = !poses.length;
    bilan(poses, erreur);
  });
}

function bilan(poses, erreur) {
  const n = poses.length;
  const total = `${fmt(somme(poses.map((p) => p.h)))} de plus${n > 1 ? ` en ${n} jours` : ""}.`;
  $("#a-bilan").textContent = erreur ?? (n ? total : "Rien à ajouter ces jours-là.");
}

// ---- Changer un mot ------------------------------------------------------------------

for (const b of $$("[data-mot]")) {
  b.addEventListener("click", () => choisir(mot === b.dataset.mot ? null : b.dataset.mot));
}

function choisir(m) {
  const avant = mot;
  mot = m;
  peindreLeChoix();
  for (const b of $$("[data-mot]")) b.setAttribute("aria-expanded", mot === b.dataset.mot);
  const vers = m ? (zone.querySelector("[aria-pressed=true]") ?? zone.querySelector("input")) : $(`[data-mot=${avant}]`);
  vers?.focus({ focusVisible: false, preventScroll: true });
}

const CHOIX = {
  h() {
    zone.innerHTML = `<button type="button" class="ico" data-p="-0.25" aria-label="15 minutes de moins">−</button>
      <input type="range" min="0.25" max="${Math.max(5, r.h)}" step="0.25" value="${r.h}" aria-label="Durée chaque fois" aria-valuetext="${fmt(r.h)}">
      <button type="button" class="ico" data-p="0.25" aria-label="15 minutes de plus">+</button>`;
    const g = zone.querySelector("input");
    const mettre = (h) => {
      r.h = Math.max(0.25, Math.min(+g.max, h));
      g.value = r.h;
      g.setAttribute("aria-valuetext", fmt(r.h));
      montrer();
    };
    g.addEventListener("input", () => mettre(+g.value));
    for (const b of $$("[data-p]", zone)) b.addEventListener("click", () => mettre(r.h + +b.dataset.p));
  },
};

function peindreLeChoix() {
  zone.hidden = !mot;
  if (mot) CHOIX[mot]?.();
  else zone.innerHTML = "";
}
