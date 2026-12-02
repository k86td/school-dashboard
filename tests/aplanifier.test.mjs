import test from "node:test";
import assert from "node:assert/strict";
import { tachesAPlanifier, etudeAPlanifier, deplacerChapitre, echeancesAVenir } from "../src/app/aplanifier.js";

const now = new Date("2026-12-01T16:00:00-05:00");
const ev = (o) => ({ id: o.id, type: "tp", statut: "planifie", objIds: [], cours: "", echeance: "", tache: "", ...o, start: new Date(o.start), end: new Date(o.end) });

const projets = [{ id: "tp2", titre: "TP2", cours: "IFT-1004", echeance: "2026-12-06", statut: "actif" }];
const T = (id, o = {}) => ({ id: `tp2__${id}`, projet: "tp2", titre: id, responsable: "moi", estimeMin: 120, statut: "afaire", sousTaches: [], dependances: [], ...o });

test("tâche : à planifier = budget − réel − blocs à venir", () => {
  const taches = [T("lexer")];
  const seances = [{ id: "s1", tache: "tp2__lexer", minutes: 30 }];
  const events = [ev({ id: "b1", tache: "tp2__lexer", start: "2026-12-03T19:00:00-05:00", end: "2026-12-03T19:45:00-05:00" })];
  const [x] = tachesAPlanifier({ taches, projets, seances, events, now });
  assert.equal(x.aPlanifierMin, 45);
  assert.equal(x.planifieMin, 45);
});

test("tâche : terminée, en attente, à quelqu'un d'autre ou entièrement planifiée → absente", () => {
  const taches = [
    T("fini", { statut: "terminee" }),
    T("julie", { responsable: "Julie" }),
    T("base"),
    T("attend", { dependances: ["tp2__base"] }),
    T("couverte", { estimeMin: 60 }),
  ];
  const events = [ev({ id: "b", tache: "tp2__couverte", start: "2026-12-02T10:00:00-05:00", end: "2026-12-02T11:00:00-05:00" })];
  const ids = tachesAPlanifier({ taches, projets, events, now }).map((x) => x.tache.id);
  assert.deepEqual(ids, ["tp2__base"]);
});

test("tâche : l'écart de la catégorie allonge le budget", () => {
  const ecarts = [{ id: "IFT-1004", manuel: 25 }];
  const [x] = tachesAPlanifier({ taches: [T("lexer")], projets, ecarts, now });
  assert.equal(x.aPlanifierMin, 150);
});

const ech = { id: "MAT-1900__partiel-2", cours: "MAT-1900", type: "examen", date: "2026-12-04", heure: "09:00", chapitres: ["c4", "c5"] };
const chapitres = [
  { id: "MAT-1900__c4", num: 4, titre: "Laplace", ordre: 4 },
  { id: "MAT-1900__c5", num: 5, titre: "Fourier", ordre: 5 },
];
const objectifs = [
  { id: "MAT-1900__c4__o1", cours: "MAT-1900", chapitre: "c4", poids: 2, statut: "maitrise", dernierePratique: "2026-11-28T12:00:00Z" },
  { id: "MAT-1900__c5__o1", cours: "MAT-1900", chapitre: "c5", poids: 2, statut: "afaire", dernierePratique: null },
  { id: "MAT-1900__c5__o2", cours: "MAT-1900", chapitre: "c5", poids: 2, statut: "afaire", dernierePratique: null },
];

test("étude : jamais pratiqué d'abord, temps planifié déduit", () => {
  const events = [ev({ id: "e", type: "etude", cours: "MAT-1900", objIds: ["MAT-1900__c5__o1"], start: "2026-12-02T10:00:00-05:00", end: "2026-12-02T10:30:00-05:00" })];
  const r = etudeAPlanifier(ech, { objectifs, chapitres, events, now });
  assert.deepEqual(r.chapitres.map((c) => c.chapitre), ["c5", "c4"]);
  const c5 = r.chapitres[0];
  assert.equal(c5.besoinMin, 120);
  assert.equal(c5.planifieMin, 30);
  assert.equal(c5.aPlanifierMin, 90);
  assert.equal(c5.titre, "Ch. 5 Fourier");
  assert.equal(r.chapitres[1].aPlanifierMin, 30); // maîtrisé : moitié du temps
  assert.equal(r.aPlanifierMin, 120);
});

test("étude : l'ordre manuel l'emporte", () => {
  const r = etudeAPlanifier({ ...ech, ordreManuel: ["c4", "c5"] }, { objectifs, chapitres, now });
  assert.deepEqual(r.chapitres.map((c) => c.chapitre), ["c4", "c5"]);
  assert.equal(r.manuel, true);
});

test("déplacer un chapitre dans l'ordre manuel", () => {
  assert.deepEqual(deplacerChapitre(["c4", "c5", "c6"], "c6", "c4"), ["c6", "c4", "c5"]);
  assert.deepEqual(deplacerChapitre(["c4", "c5", "c6"], "c4", null), ["c5", "c6", "c4"]);
});

test("échéances à venir : examen détaillé, remise en heures", () => {
  const echeances = [ech, { id: "IFT-1004__tp2", cours: "IFT-1004", type: "tp", date: "2026-12-06", effortHeures: 6 }, { id: "x", cours: "IFT-1004", type: "tp", date: "2026-12-20" }];
  const events = [ev({ id: "r", echeance: "IFT-1004__tp2", start: "2026-12-02T13:00:00-05:00", end: "2026-12-02T15:00:00-05:00" })];
  const r = echeancesAVenir({ echeances, objectifs, chapitres, events }, { now });
  assert.deepEqual(r.map((x) => x.ech.id), ["MAT-1900__partiel-2", "IFT-1004__tp2"]);
  assert.equal(r[0].etude.chapitres.length, 2);
  assert.equal(r[1].aPlanifierMin, 240);
});
