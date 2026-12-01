import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeEvent, lanes, proportion, minutesFaites, visibleEnd, preparation, grouperEcheances, aRevoir } from "../src/app/model.js";
import { startOfWeek, depuis, dans, duree, heure, isoLocal } from "../src/app/dates.js";

const ev = (id, debut, fin, desc = "", extra = {}) => normalizeEvent({ id, summary: id, start: { dateTime: debut }, end: { dateTime: fin }, description: desc, ...extra });

test("normalizeEvent lit la balise, le statut et la fin réelle", () => {
  const e = ev("a", "2026-12-01T18:30:00", "2026-12-01T20:00:00", "[sd] type=etude cours=MAT-1900 obj=MAT-1900/c5/o3,o4 echeance=MAT-1900/partiel-2 statut=partiel fin=19:30");
  assert.equal(e.type, "etude");
  assert.deepEqual(e.objIds, ["MAT-1900__c5__o3", "MAT-1900__c5__o4"]);
  assert.equal(e.echeance, "MAT-1900__partiel-2");
  assert.equal(e.fin.getHours(), 19);
  assert.equal(Math.round(proportion(e) * 100), 67);
  assert.equal(minutesFaites(e), 60);
});

test("un bloc d'étude sans statut est planifié ; un événement sans balise est « autre »", () => {
  assert.equal(ev("b", "2026-12-01T10:00:00", "2026-12-01T11:00:00", "[sd] type=etude cours=X").statut, "planifie");
  const autre = ev("c", "2026-12-01T10:00:00", "2026-12-01T11:00:00", "Dentiste");
  assert.equal(autre.type, "autre");
  assert.equal(autre.statut, "");
});

test("événement sur toute la journée", () => {
  const e = normalizeEvent({ id: "r", summary: "TP2", start: { date: "2026-12-06" }, end: { date: "2026-12-07" }, description: "[sd] type=remise cours=IFT-1004" });
  assert.equal(e.allDay, true);
  assert.equal(e.start.getDate(), 6);
});

test("un bloc dépassé s'allonge jusqu'à la fin réelle", () => {
  const e = ev("d", "2026-11-30T09:00:00", "2026-11-30T10:30:00", "[sd] type=etude cours=GEL-2001 statut=depasse fin=11:00");
  assert.equal(visibleEnd(e).getHours(), 11);
  assert.equal(minutesFaites(e), 120);
});

test("lanes répartit les chevauchements", () => {
  const a = ev("a", "2026-12-02T10:00:00", "2026-12-02T12:00:00");
  const b = ev("b", "2026-12-02T11:00:00", "2026-12-02T13:00:00");
  const c = ev("c", "2026-12-02T14:00:00", "2026-12-02T15:00:00");
  const l = lanes([a, b, c]);
  assert.deepEqual([l.get("a").col, l.get("b").col, l.get("a").cols], [0, 1, 2]);
  assert.deepEqual([l.get("c").col, l.get("c").cols], [0, 1]);
});

test("préparation d'un examen et indicateur", () => {
  const now = new Date("2026-12-01T08:00:00");
  const objectifs = [
    { id: "M__c5__o1", cours: "M", chapitre: "c5", statut: "maitrise", poids: 2 },
    { id: "M__c5__o2", cours: "M", chapitre: "c5", statut: "afaire", poids: 2 },
    { id: "M__c6__o1", cours: "M", chapitre: "c6", statut: "encours", poids: 2 },
    { id: "M__c9__o1", cours: "M", chapitre: "c9", statut: "afaire", poids: 4 },
  ];
  const ech = { id: "M__p2", cours: "M", type: "examen", date: "2026-12-04", heure: "09:00", chapitres: ["c5", "c6"] };
  const events = [
    ev("b1", "2026-12-02T10:00:00", "2026-12-02T11:00:00", "[sd] type=etude cours=M echeance=M/p2"),
  ];
  const p = preparation(ech, { objectifs, events, now });
  assert.equal(p.fait, 1);
  assert.equal(p.total, 3);
  assert.equal(p.restantH, 2); // 4 poids non maîtrisés × 30 min
  assert.equal(p.heuresPlanifiees, 1);
  assert.equal(p.indicateur, "risque"); // 50 % couvert, moins de 7 jours
  assert.equal(preparation(ech, { objectifs, events: [], now }).indicateur, "aplanifier");
});

test("préparation d'une remise : heures faites sur l'effort", () => {
  const now = new Date("2026-12-01T08:00:00");
  const ech = { id: "I__tp2", cours: "I", type: "tp", date: "2026-12-06", effortHeures: 6 };
  const events = [
    ev("t1", "2026-11-29T13:00:00", "2026-11-29T15:15:00", "[sd] type=tp cours=I echeance=I/tp2 statut=complet"),
    ev("t2", "2026-12-03T14:00:00", "2026-12-03T16:00:00", "[sd] type=tp cours=I echeance=I/tp2"),
    ev("t3", "2026-12-05T14:00:00", "2026-12-05T16:00:00", "[sd] type=tp cours=I echeance=I/tp2"),
  ];
  const p = preparation(ech, { objectifs: [], events, now });
  assert.equal(p.fait, 2.25);
  assert.equal(p.restantH, 3.75);
  assert.equal(p.indicateur, "ok");
});

test("grouperEcheances", () => {
  const now = new Date("2026-12-01T08:00:00");
  const g = grouperEcheances([
    { id: "a", date: "2026-11-30" }, { id: "b", date: "2026-12-04", heure: "09:00" }, { id: "c", date: "2026-12-11" }, { id: "d", date: "2026-12-18" },
  ], startOfWeek(now), now);
  assert.deepEqual(Object.fromEntries(Object.entries(g).map(([k, v]) => [k, v.map((e) => e.id)])), { semaine: ["b"], prochaine: ["c"], plusTard: ["d"], passees: ["a"] });
});

test("aRevoir : jamais pratiqués puis les plus anciens", () => {
  const now = new Date("2026-12-01T08:00:00");
  const objs = [
    { id: "1", statut: "encours", dernierePratique: "2026-11-30T20:00:00Z" },
    { id: "2", statut: "afaire", dernierePratique: null },
    { id: "3", statut: "maitrise", dernierePratique: "2026-11-10T20:00:00Z" },
    { id: "4", statut: "maitrise", dernierePratique: "2026-11-29T20:00:00Z" },
  ];
  assert.deepEqual(aRevoir(objs, 3, now).map((o) => o.id), ["2", "3", "1"]);
});

test("dates en français", () => {
  const now = new Date("2026-12-01T08:00:00");
  assert.equal(depuis(null, now), "jamais");
  assert.equal(depuis("2026-11-30T20:00:00", now), "hier");
  assert.equal(depuis("2026-11-13T20:00:00", now), "il y a 18 j");
  assert.equal(dans("2026-12-04T09:00:00", now), "dans 3 j");
  assert.equal(dans("2026-12-02T09:00:00", now), "demain");
  assert.equal(duree(90), "1 h 30");
  assert.equal(duree(45), "45 min");
  assert.equal(heure(new Date("2026-12-01T18:05:00")), "18 h 05");
  assert.equal(isoLocal(new Date("2026-12-01T18:05:00")), "2026-12-01T18:05:00");
  assert.equal(startOfWeek(now).getDate(), 30);
});
