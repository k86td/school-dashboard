import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lancer, mediane, resumer, tableau } from "../v2/outils/perf.mjs";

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

// Une fausse app : un script qui répond comme la vraie.
const fausse = (corps) => {
  const chemin = join(mkdtempSync(join(tmpdir(), "fausse-app-")), "app");
  writeFileSync(chemin, `#!/bin/sh\n${corps}\n`, { mode: 0o755 });
  return chemin;
};

test("un lancement lit les données fictives, jamais celles de l'ordi, et compte depuis le départ", () => {
  const ici = "ca.k86td.dashboard-etude/reglages.json";
  const m = lancer(
    fausse(`test "$DASHBOARD_PERF" && test "$XDG_CONFIG_HOME" = "$XDG_DATA_HOME" && test -f "$XDG_CONFIG_HOME/${ici}" || exit 1
echo "du bruit"; printf 'PERF {"Ouvrir l%sapp":{"a_jour":[%s]}}\n' "'" "$(date +%s%3N)"`),
  );
  const [ms] = m["Ouvrir l'app"].a_jour;
  assert.ok(ms >= 0 && ms < 5000, String(ms));
});

test("une app qui se ferme sans chiffres, ou un scénario raté, arrête la mesure", () => {
  assert.throws(() => lancer(fausse("exit 0")), /aucun chiffre reçu/);
  assert.throws(() => lancer(fausse(`echo 'PERF {"erreur":"Toucher + : rien"}'`)), /Toucher \+ : rien/);
});
