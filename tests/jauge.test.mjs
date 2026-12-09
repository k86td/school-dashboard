import { test } from "node:test";
import assert from "node:assert/strict";
import { phasesParDefaut, phasesDe, cibleAu, debutsPhases, jauge, etatJauge, gainElement, projection, capaciteDe, chargeDuJour, aPlacer, estEtude, seanceDepuisElement } from "../src/app/jauge.js";

const ech = {
  id: "MAT-1900__partiel-2", cours: "MAT-1900", type: "examen", titre: "Partiel 2", date: "2026-12-04", chapitres: ["c4"], debut: "2026-11-28",
  phases: [
    { id: "comprendre", nom: "Comprendre", part: 50, limite: "2026-12-02", mode: "objectifs" },
    { id: "pratiquer", nom: "Pratiquer", part: 40, limite: "2026-12-03", mode: "temps" },
    { id: "reviser", nom: "Réviser", part: 10, limite: "2026-12-04", mode: "temps" },
  ],
};
const objectifs = ["o1", "o2", "o3", "o4"].map((o, i) => ({ id: `MAT-1900__c4__${o}`, cours: "MAT-1900", chapitre: "c4", statut: i < 2 ? "encours" : "afaire", poids: 1 }));

test("phasesParDefaut : parts = 100, limites croissantes, la dernière le jour de l'échéance", () => {
  const ph = phasesParDefaut({ type: "examen", date: "2026-12-14" }, new Date("2026-12-01T10:00:00"));
  assert.equal(ph.reduce((s, p) => s + p.part, 0), 100);
  assert.equal(ph.at(-1).limite, "2026-12-14");
  assert.ok(ph[0].limite < ph[1].limite && ph[1].limite <= ph[2].limite);
  assert.equal(new Set(ph.map((p) => p.id)).size, ph.length);
  const rem = phasesParDefaut({ type: "tp", date: "2026-12-06" }, new Date("2026-12-01T10:00:00"));
  assert.deepEqual(rem.map((p) => p.nom), ["Concevoir", "Réaliser", "Vérifier et rendre"]);
});

test("phasesDe écarte les phases invalides et garde des ids uniques", () => {
  const ph = phasesDe({ phases: [{ nom: "A", part: 50, limite: "2026-12-01" }, { nom: "A", part: "x", limite: "2026-12-02" }, { nom: "", limite: "2026-12-03" }, { nom: "B", limite: "pas une date" }] });
  assert.equal(ph.length, 2);
  assert.notEqual(ph[0].id, ph[1].id);
  assert.equal(ph[1].part, 0);
});

test("cibleAu : phases échues + part linéaire de la phase en cours", () => {
  const ph = phasesDe(ech), d = debutsPhases(ech, ph);
  assert.equal(cibleAu(ph, d, new Date("2026-11-28T00:00:00")), 0);
  assert.equal(Math.round(cibleAu(ph, d, new Date("2026-12-03T00:00:00"))), 50); // fin du 2 déc.
  assert.equal(cibleAu(ph, d, new Date("2026-12-05T00:00:00")), 100);
  const milieu = cibleAu(ph, d, new Date("2026-11-30T12:00:00")); // 2,5 jours sur 5
  assert.ok(Math.abs(milieu - 25) < 0.5, String(milieu));
});

test("jauge : progression pondérée, écart et état", () => {
  const plan = [
    { id: "p1", echeance: ech.id, phase: "pratiquer", dureeMin: 60, fait: true },
    { id: "p2", echeance: ech.id, phase: "pratiquer", dureeMin: 60, fait: false, jour: "2026-12-03" },
  ];
  const data = { objectifs, seances: [], plan, projets: [], taches: [] };
  const j = jauge(ech, data, new Date("2026-12-02T12:00:00"));
  // Comprendre 2/4 = 50 % × 50 % = 25 ; Pratiquer 50 % × 40 % = 20 ; Réviser 0
  assert.equal(Math.round(j.progression), 45);
  assert.equal(j.mode, "phases");
  assert.ok(j.cible > 40 && j.cible < 70);
  assert.equal(j.ecartMin, Math.round((j.ecart / 100) * 120)); // 4 objectifs × 30 min
  const g = gainElement(plan[1], j, data);
  assert.equal(Math.round(g), 20); // la moitié de la phase Pratiquer (40 %)
  assert.equal(Math.round(projection(j, data, "2026-12-03")), 65);
  assert.equal(projection(j, data, "2026-12-01"), j.progression);
});

test("gain d'un élément de la phase Comprendre : objectifs nouveaux visés", () => {
  const data = { objectifs, seances: [], plan: [] };
  const j = jauge(ech, data, new Date("2026-12-01T12:00:00"));
  const item = { echeance: ech.id, phase: "comprendre", obj: [objectifs[2].id, objectifs[3].id, objectifs[0].id], fait: false };
  assert.equal(Math.round(gainElement(item, j, data)), 25); // 2 nouveaux sur 4 × 50 %
  assert.equal(gainElement({ ...item, fait: true }, j, data), 0);
});

test("états : avance, dans les temps, retard, risque, fini", () => {
  assert.equal(etatJauge({ progression: 80, cible: 60, ecart: -20, jours: 5 }), "avance");
  assert.equal(etatJauge({ progression: 58, cible: 60, ecart: 2, jours: 5 }), "ok");
  assert.equal(etatJauge({ progression: 48, cible: 60, ecart: 12, jours: 5 }), "retard");
  assert.equal(etatJauge({ progression: 30, cible: 60, ecart: 30, jours: 5 }), "risque");
  assert.equal(etatJauge({ progression: 50, cible: 60, ecart: 10, jours: 1 }), "risque");
  assert.equal(etatJauge({ progression: 100, cible: 100, ecart: 0, jours: 0 }), "fini");
});

test("jauge d'un projet lié : progression selon les tâches ; sans phases ni projet : « sans »", () => {
  const rem = { id: "IFT-1004__tp2", cours: "IFT-1004", type: "tp", titre: "TP2", date: "2026-12-06", effortHeures: 6 };
  const projets = [{ id: "tp2", cours: "IFT-1004", echeance: "2026-12-06", statut: "actif" }];
  const taches = [{ id: "tp2__a", projet: "tp2", estimeMin: 60, statut: "terminee" }, { id: "tp2__b", projet: "tp2", estimeMin: 180, statut: "afaire" }];
  const j = jauge(rem, { objectifs: [], seances: [{ tache: "tp2__b", minutes: 60 }], plan: [], projets, taches }, new Date("2026-12-01T12:00:00"));
  assert.equal(j.mode, "projet");
  assert.equal(Math.round(j.progression), 50); // (60 + 60) / 240
  assert.equal(jauge(rem, { objectifs: [], seances: [], plan: [], projets: [], taches: [] }, new Date("2026-12-01T12:00:00")).mode, "sans");
});

test("capacité, charge et à placer", () => {
  assert.equal(capaciteDe("2026-12-01", []), 240);
  assert.equal(capaciteDe("2026-12-05", []), 300);
  assert.equal(capaciteDe("2026-12-03", [{ id: "2026-12-03", minutes: 180 }]), 180);
  const plan = [{ id: "a", jour: "2026-12-01", dureeMin: 60 }, { id: "b", jour: "2026-12-01", dureeMin: 90, fait: true }, { id: "c", jour: null, dureeMin: 30 }];
  assert.equal(chargeDuJour(plan, "2026-12-01"), 150);
  assert.deepEqual(aPlacer(plan).map((p) => p.id), ["c"]);
});

test("élément d'étude et séance dérivée", () => {
  const echs = [ech, { id: "x", type: "tp" }];
  assert.equal(estEtude({ echeance: ech.id }, echs), true);
  assert.equal(estEtude({ echeance: "x" }, echs), false);
  assert.equal(estEtude({ echeance: "x", obj: ["o"] }, echs), true);
  assert.equal(estEtude({ echeance: ech.id, tache: "p__t" }, echs), false);
  const s = seanceDepuisElement({ titre: "Ch. 6", dureeMin: 90, obj: ["a"], echeance: ech.id }, { cours: "MAT-1900", note: "correct", minutes: 80, quand: new Date("2026-12-01T20:00:00Z") });
  assert.deepEqual([s.cours, s.note, s.minutes, s.prevuMin, s.statut], ["MAT-1900", "correct", 80, 90, "complet"]);
});
