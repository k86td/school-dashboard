import test from "node:test";
import assert from "node:assert/strict";
import { mediane, resumer, tableau } from "../v2/outils/perf.mjs";

test("la médiane ne change pas la liste et gère un nombre pair", () => {
  const l = [9, 1, 5];
  assert.equal(mediane(l), 5);
  assert.deepEqual(l, [9, 1, 5]);
  assert.equal(mediane([4, 1, 2, 9]), 3);
});

test("le résumé prend la médiane de chaque lancement, puis la plage des lancements", () => {
  const lance = (v) => ({ "Toucher +": { reaction: v } });
  const r = resumer([lance([10, 12, 90]), lance([20]), lance([14, 16])]);
  assert.deepEqual(r, { "Toucher +": { reaction: { valeur: 15, min: 12, max: 20 } } });
});

test("le tableau montre la plage seulement si elle existe, et une case vide sans mesure", () => {
  const t = tableau({
    "Tirer la vague": {
      reaction: { valeur: 22.4, min: 20, max: 25 },
      elements: { valeur: 194, min: 194, max: 194 },
      ko: { valeur: 5.25, min: 5, max: 5.5 },
    },
  }).split("\n");
  assert.equal(t.length, 3);
  assert.equal(t[2], "| Tirer la vague | 22 (20 à 25) |  |  |  | 194 | 5,3 (5 à 5,5) |");
});
