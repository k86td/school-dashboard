// V2 : les courbes de la vague en Bézier (v2/ui/session/courbe.js) sont les
// mêmes que l'ancien calcul point par point.
import assert from "node:assert/strict";
import { test } from "node:test";
import { combiner, lisse, noeuds, plus, trace } from "../v2/ui/session/courbe.js";

// L'ancien calcul : la hauteur à la semaine `s`.
function ancienne(v) {
  const n = v.length;
  const d = v.slice(1).map((h, i) => h - v[i]);
  const m = v.map((_, i) => (!i || i === n - 1 || d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i])));
  return (s) => {
    const p = s - 0.5;
    if (p <= 0) return v[0] * (1 + p * 0.6);
    if (p >= n - 1) return v[n - 1] * (1 - (p - n + 1) * 0.6);
    const i = Math.floor(p);
    const t = p - i;
    return (
      (1 + 2 * t) * (1 - t) ** 2 * v[i] + t * (1 - t) ** 2 * m[i] + t * t * (3 - 2 * t) * v[i + 1] + t * t * (t - 1) * m[i + 1]
    );
  };
}
const bezier = ([a, b, c, d], t) =>
  (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * d;
const hauteur = (courbe, x, s) => {
  const i = Math.max(0, x.findIndex((q) => q >= s) - 1);
  return bezier(courbe[i], (s - x[i]) / (x[i + 1] - x[i]));
};

for (const coupe of [0, 1, 3, 5]) {
  test(`la courbe passe aux mêmes hauteurs qu'avant (aujourd'hui à la semaine ${coupe})`, () => {
    const heures = [4, 12, 12, 30, 2.5, 0, 9];
    const autres = [1, 0, 6, 6, 3, 8, 2];
    const x = noeuds(heures.length, coupe);
    const somme = plus(lisse(heures, coupe), lisse(autres, coupe));
    assert.equal(somme.length, x.length - 1);
    for (let s = 0; s <= heures.length; s += 0.05) {
      const attendu = ancienne(heures)(s) + ancienne(autres)(s);
      assert.ok(Math.abs(hauteur(somme, x, s) - attendu) < 1e-9, `semaine ${s.toFixed(2)}`);
    }
  });
}

test("le retard ne descend jamais sous zéro", () => {
  const sous = combiner(lisse([2, 2], 0), lisse([3, 1], 0), (h, r) => Math.max(0, h - r));
  assert.ok(sous.flat().every((h) => h >= 0));
});

test("le tracé va d'un bout à l'autre, et revient à l'envers", () => {
  const x = noeuds(1, 0).map((s) => 90 * s);
  const plate = lisse([0], 0);
  const Y = (h) => 10 - h;
  assert.equal(trace(plate, x, Y), "0.0 10.0C15.0 10.0 30.0 10.0 45.0 10.0C60.0 10.0 75.0 10.0 90.0 10.0");
  assert.equal(trace(plate, x, Y, true), "90.0 10.0C75.0 10.0 60.0 10.0 45.0 10.0C30.0 10.0 15.0 10.0 0.0 10.0");
});
