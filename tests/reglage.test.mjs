// V2 : quels jours de révision valent pour un cours ou un chapitre
// (v2/ui/session/reglage.js), et ce qu'un geste y change.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as R from "../v2/ui/session/reglage.js";

const COURS = ["GEL-9999", "MAT-9998"];
const partie = (nom, cle, jour) => ({ nom, chapitre: cle && { cle, jour, prevu: jour > 100 } });
const vue = {
  cours: COURS.map((sigle) => ({ sigle })),
  travaux: [
    { c: 1, parties: [partie("Voir ch. 1", "MAT-9998|1", 90)] },
    { c: 0, parties: [partie("Voir ch. 2", "GEL-9999|2", 110), partie("Voir ch. 1", "GEL-9999|1", 95), partie("Exercices")] },
    { c: 0, parties: [partie("Voir ch. 1", "GEL-9999|1", 95), partie("Voir ch. 9", "GEL-9999|9", null)] },
    { c: 0, retire: true, parties: [partie("Voir ch. 7", "GEL-9999|7", 95)] },
  ],
};
const CH = R.chapitresDe(vue);
const de = (propres = {}, ecarts = [2, 7, 21]) => R.deRust({ active: true, h: 0.25, ecarts, propres });
const jours = (l) => l.map((e) => e.n);
const change = (r, cles, f) => R.versRust(R.nettoyer(R.appliquer(r, cles, CH, f), COURS, CH));
const sans7 = (l) => l.filter((e) => e.n !== 7);

test("les chapitres de chaque cours, une fois chacun, dans l'ordre", () => {
  assert.deepEqual(CH.map((x) => x.cle), ["GEL-9999|1", "GEL-9999|2", "MAT-9998|1"]);
  assert.deepEqual(CH[1], { cle: "GEL-9999|2", jour: 110, prevu: true, nom: "Voir ch. 2", c: 0, cours: "GEL-9999" });
});

test("un chapitre passe avant son cours, un cours avant le réglage simple", () => {
  const r = de({ "GEL-9999": [5], "GEL-9999|2": [] });
  assert.deepEqual(CH.map((x) => jours(R.duChapitre(r, x))), [[5], [], [2, 7, 21]]);
});

test("ce qui part vers Rust est en ordre et sans doublon, et garde le reste", () => {
  const r = de({ "GEL-9999": [9, 3, 9] }, [7, 2]);
  assert.deepEqual(R.versRust(r), { active: true, h: 0.25, ecarts: [2, 7], propres: { "GEL-9999": [3, 9] } });
  assert.deepEqual(R.versRust(R.deRust({ active: true, h: 1, ecarts: [2] })).propres, {});
});

test("changer un cours emporte ses chapitres déjà réglés, sans toucher aux autres", () => {
  const { ecarts, propres } = change(de({ "GEL-9999|2": [7, 30] }), ["GEL-9999"], sans7);
  assert.deepEqual([ecarts, propres], [[2, 7, 21], { "GEL-9999": [2, 21], "GEL-9999|2": [30] }]);
});

test("changer un chapitre laisse son cours, et cochés ensemble il suit une seule fois", () => {
  assert.deepEqual(change(de(), ["GEL-9999|1"], sans7).propres, { "GEL-9999|1": [2, 21] });
  assert.deepEqual(change(de(), ["GEL-9999", "GEL-9999|1"], sans7).propres, { "GEL-9999": [2, 21] });
});

test("tous les cours pareils : c'est le réglage simple qui change", () => {
  const r = change(de({ "GEL-9999|1": [2, 7, 21, 40] }), COURS, sans7);
  assert.deepEqual([r.ecarts, r.propres], [[2, 21], { "GEL-9999|1": [2, 21, 40] }]);
});

test("un réglage revenu comme avant disparaît", () => {
  const plus7 = (l) => [...l, R.rappel(7)];
  assert.deepEqual(change(de({ "GEL-9999": [2, 21] }), ["GEL-9999"], plus7).propres, {});
  assert.deepEqual(change(de({ "GEL-9999|1": [2, 21] }), ["GEL-9999|1"], plus7).propres, {});
});

test("un rappel garde son numéro quand son jour change", () => {
  const r = de();
  const { k } = r.ecarts[1];
  const apres = R.appliquer(r, ["GEL-9999"], CH, (l) => l.map((e) => (e.n === 7 ? { ...e, n: 9 } : e)));
  assert.deepEqual(apres.propres["GEL-9999"][1], { k, n: 9 });
});

test("le prochain rappel double le dernier, puis remplit le plus grand trou", () => {
  const suite = (...n) => R.prochain(n.map(R.rappel));
  assert.deepEqual([suite(), suite(2), suite(2, 7, 21), suite(2, 7, 21, 42), suite(1, 2, 60)], [2, 4, 42, 32, 31]);
  assert.equal(R.prochain([], 1), 1);
  assert.equal(R.prochain([R.rappel(1)], 1), 1);
});
