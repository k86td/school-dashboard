// V2 : « Révisions courtes » (v2/ui/session/retention.js, lignes.js, gestes.js),
// dans la vraie page, avec un Rust simulé qui place les révisions.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { $, $$, calme, demandes, evenement, fenetre, installer, messages, texte, toucher } from "./ecran.mjs";
import { AUJ, LUNDI, planFictif } from "./plan-fictif.mjs";

const DEPART = { active: true, h: 0.25, ecarts: [2, 7] };
const partie = (nom, cle, jour, prevu) => ({ nom, h: 2, p: prevu ? 0 : 100, chapitre: { cle, jour, prevu } });

// Deux examens : GEL a trois chapitres, MAT voit toute la matière d'un coup.
function plan() {
  const v = planFictif();
  const de = (id) => v.travaux.find((i) => i.id === id);
  de("intra").parties = [
    partie("Voir ch. 1 : Microcontrôleurs", "GEL-9999|1", AUJ - 1, false),
    partie("Voir ch. 2", "GEL-9999|2", AUJ + 1, true),
    partie("Voir ch. 3", "GEL-9999|3", null, true),
  ];
  de("quiz").parties = [partie("Voir la matière", "quiz|Voir la matière", AUJ + 2, true)];
  return v;
}

// Comme `revisions()` en Rust : chapitre, puis cours, puis tous les cours.
function regler(v, r) {
  v = structuredClone(v);
  v.retention = r;
  for (const j of v.journees) {
    v.couches[0][Math.floor((j.d - LUNDI) / 7)] -= j.rappels.filter((q) => q.id === "intra").length * r.h;
    j.rappels = [];
  }
  for (const i of r.active ? v.travaux.filter((i) => i.examen) : []) {
    for (const { nom, chapitre: { cle, jour, prevu } } of i.parties) {
      for (const n of r.propres?.[cle] ?? r.propres?.[i.cours] ?? r.ecarts) {
        const j = v.journees[jour + n - LUNDI];
        if (jour == null || !j || j.d > i.d || j.d < AUJ) continue;
        j.rappels.push({ k: `${i.id}|${nom}|${n}j`, id: i.id, partie: nom, ecart: n, h: r.h, prevue: prevu, deplacee: false });
      }
    }
  }
  return v;
}

const base = plan();
const heuresDe = (v, w) => v.journees.slice(7 * w, 7 * w + 7).flatMap((j) => j.rappels).reduce((h, q) => h + q.h, 0);
function poser(r) {
  const v = regler(base, r);
  v.total = base.total.map((h, w) => h + heuresDe(v, w));
  v.couches = base.couches.map((c, n) =>
    c.map((h, w) => {
      const siennes = v.journees.slice(7 * w, 7 * w + 7).flatMap((j) => j.rappels);
      return h + siennes.filter((q) => v.travaux.find((i) => i.id === q.id).c === n).reduce((s, q) => s + q.h, 0);
    }),
  );
  return v;
}
const etat = { v: poser(DEPART), refus: null };
const essai = ({ action }) => {
  if (etat.refus) throw etat.refus;
  return action.type === "retention" ? poser(action.retention) : structuredClone(etat.v);
};
installer({
  session: () => ({ vue: etat.v, avis: [], a_relier: [], cours: [] }),
  aide_disponible: () => false,
  essayer_action: async (a) => (await etat.lent, essai(a)),
  agir: (a) => (etat.v = essai(a)),
});
await import("../v2/ui/session/index.js");
const { ui } = await import("../v2/ui/session/etat.js");
const { tire } = await import("../v2/ui/session/vague.js").then((m) => ({ tire: () => m.tire }));
const { reglage, ouvrirRetention } = await import("../v2/ui/session/retention.js");

const ligne = (cle) => $$(".lg").find((z) => z.dataset.l === cle);
const piste = (cle) => ligne(cle).querySelector(".piste");
const pointsDe = (cle) => piste(cle).querySelectorAll("i:not(.sort)");
const jours = (cle) => pointsDe(cle).map((o) => [o.q.n, o.q.d - AUJ]);
const point = (cle, n) => pointsDe(cle).find((o) => o.q.n === n);
const bulle = () => ($("#r-bulle").hidden ? null : texte("#r-bulle"));
const garde = () => demandes.filter(([c]) => c === "agir").at(-1)?.[1].retention;
const essaye = () => demandes.filter(([c]) => c === "essayer_action").at(-1)?.[1].retention;
const souris = (cle, nom, d, plus) =>
  evenement(piste(cle), nom, { clientX: milieu(d), clientY: 12, button: 0, pointerId: 1, pointerType: "mouse", ...plus });
const cliquer = async (cle, d, plus) => {
  await souris(cle, "pointerdown", d, plus);
  await souris(cle, "pointerup", d, plus);
};
const touche = (key, cible, plus) => evenement(cible, "keydown", { key, target: cible, ...plus });
const auClavier = (cle, key, plus) => evenement(piste(cle), "keydown", { key, target: document.activeElement, ...plus });
const echap = () => evenement(fenetre, "keydown", { key: "Escape" });
const mot = (rang) => toucher($$("#r-phrase [data-m]")[rang]);
const phrase = () => texte("#r-phrase");

// Les boutons de la phrase et du choix écoutent leur boîte.
const dans = (boite, q) => evenement(boite, "click", { target: $(q) ?? null });
const motDe = async (rang) => evenement("#r-phrase", "click", { target: $$("#r-phrase [data-m]")[rang] });

beforeEach(async () => {
  if (ui.ajout) await toucher("#r-annuler");
  Object.assign(etat, { v: poser(DEPART), refus: null });
  ui.jour = AUJ;
  Object.assign(globalThis, { innerWidth: 1000, innerHeight: 800 });
  document.dispatchEvent(new Event("ouvrir-session"));
  await calme();
  messages.length = demandes.length = 0;
});
const ouvrir = async () => {
  ouvrirRetention();
  await calme();
};
const avec = async (r) => {
  etat.v = poser({ ...DEPART, ...r });
  document.dispatchEvent(new Event("ouvrir-session"));
  await calme();
  await ouvrir();
};

test("la durée, un jour de plus ou de moins, un rappel ajouté ou enlevé", async () => {
  await ouvrir();
  await motDe(0);
  await dans("#r-choix", "[data-h=0.5]");
  assert.equal(essaye().h, 0.5);
  assert.equal($("#r-choix").hidden, true);
  await motDe(1);
  await dans("#r-choix", "[data-p=1]");
  assert.deepEqual(essaye().ecarts, [3, 7]);
  await evenement("#r-choix", "input", { target: { value: "9" } });
  assert.deepEqual(essaye().ecarts, [7, 9]);
  await motDe(0);
  await motDe(1);
  assert.match(phrase(), /, 7 et 9 jours/, "la phrase se remet en ordre");
  await dans("#r-choix", "[data-oter]");
  assert.match(phrase(), /, 9 jours après/);
  await dans("#r-phrase", "#r-plus");
  assert.match(phrase(), /9 et 18 jours/);
  await evenement("#r-phrase", "click", { target: $("#r-phrase") });
  await evenement("#r-choix", "click", { target: $("#r-choix") });
  await echap();
  assert.equal($("#r-choix").hidden, true);
  await toucher("#r-garder");
  assert.deepEqual(garde(), { active: true, h: 0.5, ecarts: [9, 18], propres: {} });
  assert.deepEqual(messages, ["Révisions courtes gardées."]);
  assert.equal(ui.ajout, null);
});

test("aucun jour, un seul jour, et huit rappels au plus", async () => {
  etat.v = poser({ ...DEPART, ecarts: [1] });
  document.dispatchEvent(new Event("ouvrir-session"));
  await calme();
  await ouvrir();
  assert.match(phrase(), /, 1 jour après/);
  await motDe(1);
  await dans("#r-choix", "[data-oter]");
  assert.match(phrase(), /mais aucun jour choisi, après/);
  assert.match(texte("#r-bilan"), /^Aucune révision à venir\./);
  for (let n = 0; n < 8; n++) await dans("#r-phrase", "#r-plus");
  assert.ok(!$("#r-plus"));
});

test("refusé, la bande reste ouverte et dit pourquoi", async () => {
  await ouvrir();
  etat.refus = "Non.";
  await toucher("#r-garder");
  assert.equal($("#retention").hidden, false);
  assert.ok(ui.ajout);
  await toucher("#r-couper");
  assert.deepEqual(messages, ["Non.", "Non."]);
  etat.refus = null;
});

test("le bilan avertit quand une semaine dépasse le maximum", async () => {
  etat.v.max = base.max = 12.8;
  await ouvrir();
  await motDe(0);
  await dans("#r-choix", "[data-h=1]");
  assert.match(texte("#r-bilan"), /dépasse ton maximum de/);
  base.max = 20;
});

test("un rappel de 61 à 90 jours reste où il est", async () => {
  await avec({ ecarts: [2, 75] });
  await motDe(2);
  await dans("#r-choix", "[data-p=1]");
  assert.deepEqual(essaye().ecarts, [2, 76]);
  await evenement("#r-choix", "input", { target: { value: "99" } });
  assert.deepEqual(essaye().ecarts, [2, 90]);
});

test("le mot réglé garde le clavier", async () => {
  await ouvrir();
  await motDe(0);
  await dans("#r-choix", "[data-h=0.5]");
  assert.ok(document.activeElement === $("#r-phrase [data-m=h]"));
});
