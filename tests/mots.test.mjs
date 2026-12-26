// V2 : ce que « Révisions courtes » dit et dessine (v2/ui/session/mots.js, et la
// couche des révisions dans vague.js), dans la vraie page.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { $, calme, installer, texte } from "./ecran.mjs";
import { AUJ, planFictif } from "./plan-fictif.mjs";

const vu = planFictif();
installer({
  session: () => ({ vue: vu, avis: [], a_relier: [], cours: [] }),
  aide_disponible: () => false,
  essayer_action: () => vu,
  agir: () => vu,
});
const { dessinerApercu } = await import("../v2/ui/session/index.js");
const { ui } = await import("../v2/ui/session/etat.js");
const { bilan, phrase } = await import("../v2/ui/session/mots.js");
const { endroit, jourSous } = await import("../v2/ui/session/vague.js");

const lisible = (html) => html.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
const reglage = (jours, plus) => ({ active: true, h: 0.25, ecarts: jours.map((n) => ({ k: `r${n}`, n })), ...plus });
// Le même plan, avec ces révisions (jours comptés d'aujourd'hui) et ces heures en plus.
function plan(jours, heures = {}, retention = { active: true, ecarts: [2] }) {
  const v = structuredClone(vu);
  for (const j of v.journees) j.rappels = [];
  for (const n of jours) {
    const j = v.journees.find((x) => x.d === AUJ + n);
    j.rappels.push({ k: `intra|ch. 1|${n}j`, id: "intra", partie: "ch. 1", ecart: n, h: 0.25 });
  }
  v.total = v.total.map((h, w) => h + (heures[w] ?? 0));
  v.max = 99;
  v.retention = retention;
  return v;
}

beforeEach(async () => {
  ui.ajout = null;
  document.dispatchEvent(new Event("ouvrir-session"));
  await calme();
});

test("la phrase dit la durée et les jours, un, plusieurs ou aucun", () => {
  const dit = (r) => lisible(phrase(r, null));
  assert.equal(dit(reglage([2, 7, 21])), "Une révision de 15 min, 2, 7 et 21 jours après avoir fini un chapitre. + rappel");
  assert.equal(dit(reglage([1], { h: 0.5 })), "Une révision de 30 min, 1 jour après avoir fini un chapitre. + rappel");
  assert.match(dit(reglage([])), /mais aucun jour choisi, après/);
  assert.equal(dit(reglage([2], { active: false })), "Aucune révision courte n'est prévue.");
  assert.doesNotMatch(phrase(reglage([1, 2, 3, 4, 5, 6, 7, 8]), null), /r-plus/, "huit rappels au plus");
  assert.match(phrase(reglage([2, 7]), "r7"), /data-m="r7" aria-expanded="true"/);
});

test("le bilan dit combien, et la semaine qui change le plus", () => {
  const dit = (a, b, ensemble) => lisible(bilan(a, b, ensemble));
  const avant = plan([1, 2]);
  assert.match(dit(avant, avant), /^2 révisions, 30 min d'ici les finals\. Un chapitre est fini à 100 %/);
  assert.match(dit(avant, plan([1, 2, 3], { 1: 0.25 })), /^3 révisions, 45 min d'ici les finals \(\+1, \+15 min\)\. La semaine du \d+ \S+ passe de/);
  assert.match(dit(avant, plan([1, 3])), /Le total de chaque semaine reste pareil\./);
  assert.match(dit(avant, plan([], {}, { active: false, ecarts: [] })), /^Aucune révision à venir\./);
  const trop = plan([1, 2], { 1: 50 });
  trop.max = 40;
  assert.match(dit({ ...avant, max: 40 }, trop), /dépasse ton maximum de 40 h\./);
});

test("le bilan dit pour qui on change", () => {
  const dit = (v, ensemble) => lisible(bilan(v, v, ensemble));
  const v = plan([1]);
  assert.match(dit(v, ["GEL-9999"]), /Coche un autre cours pour les changer ensemble\./);
  assert.match(dit(v, ["GEL-9999", "MAT-9991"]), /GEL et MAT changent ensemble\./);
  assert.match(dit(v, ["GEL-9999", "XYZ"]), /GEL et XYZ changent/);
  const intra = v.travaux.find((i) => i.id === "intra");
  intra.parties = [{ nom: "Voir ch. 1", h: 1, p: 100, chapitre: { cle: "GEL-9999|1", jour: AUJ - 1, prevu: false } }];
  v.retention.propres = { "GEL-9999": [3] };
  assert.match(dit(v), /Chaque cours a ses propres jours/);
  v.retention.propres = {};
  assert.doesNotMatch(dit(v), /Chaque cours/);
});

test("pendant le réglage, les révisions forment une couche et la semaine les compte", () => {
  const couches = () => $("#mer-svg").querySelectorAll("path").filter((p) => p.attributs.fill === "url(#rv)").length;
  assert.equal(couches(), 0);
  vu.journees.find((j) => j.d === AUJ).rappels = [{ k: "intra|x|2j", id: "intra", partie: "ch. 1", ecart: 2, h: 0.5 }];
  ui.ajout = { revisions: true, cours: vu.cours.length };
  dessinerApercu();
  assert.ok(couches() > 0);
  assert.match(texte("#sem"), /Dont 30 min de révisions/);
  vu.journees.find((j) => j.d === AUJ).rappels = [];
});

test("un pixel de la vague retrouve son jour", () => {
  for (const n of [-1, 0, 3, 12]) assert.equal(jourSous(endroit(AUJ + n + 0.5)), AUJ + n);
});
