import { test } from "node:test";
import assert from "node:assert/strict";
import { aimanter, minutesAuY, deplacerPlage, etirerFin, plageCreation } from "../src/app/glisser.js";

const hm = (d) => `${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;

test("aimantation au quart d'heure", () => {
  assert.equal(aimanter(67), 60);
  assert.equal(aimanter(68), 75);
  assert.equal(minutesAuY(46 * 2.5, 8, 46), 10 * 60 + 30);
});

test("déplacer garde la durée, change de jour et reste dans la journée", () => {
  const s = new Date(2026, 11, 1, 14, 0), e = new Date(2026, 11, 1, 15, 30);
  const r = deplacerPlage(s, e, 37, new Date(2026, 11, 3));
  assert.equal(hm(r.debut), "3 14:30");
  assert.equal(hm(r.fin), "3 16:00");
  const tard = deplacerPlage(s, e, 12 * 60, new Date(2026, 11, 1));
  assert.equal(hm(tard.debut), "1 22:30");
  assert.equal(hm(tard.fin), "2 0:00");
});

test("étirer : au moins 15 min, aimanté", () => {
  const s = new Date(2026, 11, 1, 14, 0);
  assert.equal(hm(etirerFin(s, 15 * 60 + 52)), "1 15:45");
  assert.equal(hm(etirerFin(s, 13 * 60)), "1 14:15");
});

test("créer : dans les deux sens, un clic donne 1 h", () => {
  const j = new Date(2026, 11, 2);
  const r = plageCreation(j, 16 * 60, 14 * 60 + 30);
  assert.equal(`${hm(r.debut)}-${hm(r.fin)}`, "2 14:30-2 16:00");
  const c = plageCreation(j, 9 * 60, 9 * 60);
  assert.equal(`${hm(c.debut)}-${hm(c.fin)}`, "2 9:00-2 10:00");
});
