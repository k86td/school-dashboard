import { test } from "node:test";
import assert from "node:assert/strict";
import { estimation, risque, planRevision, repartir, libelleMaitrise } from "../src/app/revision.js";
import { normalizeEvent } from "../src/app/model.js";
import { seanceDoc } from "../src/app/views/semaine.js";

const now = new Date("2026-12-01T08:00:00");
const jours = (n) => new Date(now.getTime() - n * 86400000).toISOString();
const ev = (id, debut, fin, desc) => normalizeEvent({ id, summary: id, start: { dateTime: debut }, end: { dateTime: fin }, description: desc });

test("une séance ciblée pèse plus qu'une séance large", () => {
  const o2 = { id: "M__c1__o2", statut: "encours" };
  const seances = [
    { obj: ["M__c1__o1", "M__c1__o2", "M__c1__o3"], note: "difficile", date: jours(3) },
    { obj: ["M__c1__o2"], note: "facile", date: jours(1) },
  ];
  const e2 = estimation(o2, seances, now);
  const e1 = estimation({ id: "M__c1__o1", statut: "encours" }, seances, now);
  assert.ok(e2.maitrise > 0.7, `o2 ${e2.maitrise}`);
  assert.ok(e1.maitrise < 0.4, `o1 ${e1.maitrise}`);
  assert.equal(e2.notees, 2);
  assert.equal(libelleMaitrise(e2.maitrise, 2), "solide");
});

test("une note récente l'emporte sur une ancienne", () => {
  const o = { id: "X", statut: "encours" };
  const recent = estimation(o, [{ obj: ["X"], note: "rate", date: jours(30) }, { obj: ["X"], note: "facile", date: jours(1) }], now);
  const ancien = estimation(o, [{ obj: ["X"], note: "facile", date: jours(30) }, { obj: ["X"], note: "rate", date: jours(1) }], now);
  assert.ok(recent.maitrise > ancien.maitrise);
});

test("risque d'oubli : jamais pratiqué 1, su hier faible, su il y a longtemps plus élevé", () => {
  assert.equal(risque(estimation({ id: "A", statut: "afaire" }, [], now), now), 1);
  const s = (d) => [{ obj: ["B"], note: "facile", date: jours(d) }];
  const hier = risque(estimation({ id: "B" }, s(1), now), now);
  const mois = risque(estimation({ id: "B" }, s(40), now), now);
  assert.ok(hier < 0.2, `hier ${hier}`);
  assert.ok(mois > hier + 0.3, `mois ${mois}`);
  // Raté hier : le risque reste élevé même si c'est récent.
  assert.ok(risque(estimation({ id: "B" }, [{ obj: ["B"], note: "rate", date: jours(1) }], now), now) > 0.8);
});

test("plan : coupe d'abord les maîtrisés, puis les chapitres les plus anciens", () => {
  const objectifs = [
    { id: "M__c1__o1", cours: "M", chapitre: "c1", statut: "afaire", poids: 2 },
    { id: "M__c2__o1", cours: "M", chapitre: "c2", statut: "maitrise", poids: 2, dernierePratique: jours(5) },
    { id: "M__c3__o1", cours: "M", chapitre: "c3", statut: "afaire", poids: 2 },
    { id: "M__c4__o1", cours: "M", chapitre: "c4", statut: "encours", poids: 2, dernierePratique: jours(10) },
    { id: "M__c9__o1", cours: "M", chapitre: "c9", statut: "afaire", poids: 2 },
  ];
  const chapitres = ["c1", "c2", "c3", "c4", "c9"].map((c, i) => ({ id: `M__${c}`, ordre: i }));
  const ech = { id: "M__final", cours: "M", type: "examen", date: "2026-12-10", chapitres: ["c1", "c2", "c3", "c4"] };
  // Besoin : 1 + 0,5 (maîtrisé) + 1 + 1 = 3,5 h ; disponible 2 h.
  const p = planRevision(ech, { objectifs, chapitres, now, dispoH: 2 });
  assert.equal(p.besoinH, 3.5);
  assert.deepEqual(p.coupes.map((x) => [x.o.id, x.raison]), [["M__c2__o1", "maitrise"], ["M__c1__o1", "ancien"]]);
  assert.deepEqual(p.retenus.map((x) => x.o.id).sort(), ["M__c3__o1", "M__c4__o1"]);
  // Jamais pratiqué avant un objectif déjà vu.
  assert.equal(p.retenus[0].o.id, "M__c3__o1");
  // Assez de temps : rien n'est coupé.
  assert.equal(planRevision(ech, { objectifs, chapitres, now, dispoH: 10 }).coupes.length, 0);
});

test("plan : le temps disponible vient des blocs d'étude planifiés avant l'examen, et repartir les remplit", () => {
  const objectifs = [
    { id: "M__c1__o1", cours: "M", chapitre: "c1", statut: "afaire", poids: 2 },
    { id: "M__c1__o2", cours: "M", chapitre: "c1", statut: "afaire", poids: 1 },
    { id: "M__c1__o3", cours: "M", chapitre: "c1", statut: "afaire", poids: 2 },
  ];
  const events = [
    ev("b1", "2026-12-02T10:00:00", "2026-12-02T11:00:00", "[sd] type=etude cours=M echeance=M/final"),
    ev("b2", "2026-12-03T10:00:00", "2026-12-03T11:30:00", "[sd] type=etude cours=M"),
    ev("b3", "2026-12-03T12:00:00", "2026-12-03T13:00:00", "[sd] type=etude cours=M echeance=M/autre"),
    ev("b4", "2026-12-12T10:00:00", "2026-12-12T11:00:00", "[sd] type=etude cours=M"),
    ev("b5", "2026-12-02T14:00:00", "2026-12-02T15:00:00", "[sd] type=etude cours=Z"),
  ];
  const ech = { id: "M__final", cours: "M", type: "examen", date: "2026-12-10" };
  const p = planRevision(ech, { objectifs, events, now });
  assert.deepEqual(p.blocs.map((b) => b.id), ["b1", "b2"]);
  assert.equal(p.dispoH, 2.5);
  assert.equal(p.coupes.length, 0);
  const r = repartir(p);
  assert.deepEqual(r.map((x) => [x.ev.id, x.obj]), [["b1", ["M__c1__o1"]], ["b2", ["M__c1__o3", "M__c1__o2"]]]);
});

test("seanceDoc : une seule note pour toute la séance", () => {
  const b = ev("b1", "2026-12-01T18:30:00", "2026-12-01T20:00:00", "[sd] type=etude cours=M obj=M/c1/o1,o2 echeance=M/final statut=partiel fin=19:30 note=difficile");
  const d = seanceDoc(b, b.tag, { statut: "partiel", note: "difficile", commentaire: "  séries pas claires " });
  assert.deepEqual(d.obj, ["M__c1__o1", "M__c1__o2"]);
  assert.equal(d.minutes, 60);
  assert.equal(d.note, "difficile");
  assert.equal(d.commentaire, "séries pas claires");
  assert.equal(d.echeance, "M__final");
});
