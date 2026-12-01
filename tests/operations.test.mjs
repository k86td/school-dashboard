import { test } from "node:test";
import assert from "node:assert/strict";
import { validerOperations, tagAjout, tagModifie } from "../src/app/operations.js";
import { replaceTag, formatTag } from "../src/app/tag.js";
import { tagFormulaire } from "../src/app/views/evenement.js";
import { normalizeEvent } from "../src/app/model.js";

const events = [
  normalizeEvent({ id: "a", summary: "Ch. 6", start: { dateTime: "2026-12-02T10:00:00" }, end: { dateTime: "2026-12-02T12:00:00" }, description: "[sd] type=etude cours=MAT-1900" }),
  normalizeEvent({ id: "b", summary: "Dentiste", start: { dateTime: "2026-12-05T15:00:00" }, end: { dateTime: "2026-12-05T16:00:00" }, description: "" }),
];
const cours = [{ id: "MAT-1900" }];

test("validerOperations garde les opérations sûres et explique les rejets", () => {
  const { ok, rejets } = validerOperations([
    { op: "deplacer", id: "a", debut: "2026-12-03T17:00", fin: "2026-12-03T19:00" },
    { op: "retirer", id: "b" },
    { op: "retirer", id: "zzz" },
    { op: "ajouter", titre: "Parseval", type: "etude", cours: "MAT-1900", debut: "2026-12-04T19:00", fin: "2026-12-04T20:30", obj: ["MAT-1900/c5/o4", "GEL-2001/c1/o1"], echeance: "MAT-1900/final" },
    { op: "ajouter", titre: "X", type: "etude", cours: "INC-0000", debut: "2026-12-04T19:00", fin: "2026-12-04T20:00" },
    { op: "ajouter", titre: "Y", type: "etude", cours: "MAT-1900", debut: "2026-12-04T20:00", fin: "2026-12-04T19:00" },
    { op: "renommer", id: "a", titre: "" },
  ], { events, cours });
  assert.deepEqual(ok.map((o) => o.op), ["modifier", "ajouter"]);
  assert.equal(ok[0].debut.getHours(), 17);
  assert.deepEqual(ok[1].obj, ["MAT-1900/c5/o4"]);
  assert.deepEqual(rejets.map((r) => r.raison), [
    "événement sans balise [sd] : jamais modifié", "événement introuvable dans la semaine", "cours inconnu : INC-0000", "heures invalides", "titre manquant",
  ]);
  assert.deepEqual(tagAjout(ok[1]), { type: "etude", cours: "MAT-1900", obj: "MAT-1900/c5/o4", echeance: "MAT-1900/final", statut: "planifie" });
});

test("validerOperations tolère une réponse sans opérations", () => {
  assert.deepEqual(validerOperations(undefined, { events, cours }), { ok: [], rejets: [] });
});

test("modifier ajoute un objectif au bloc existant sans créer d'événement", () => {
  const ev = normalizeEvent({ id: "c", summary: "Étude Partiel 3", start: { dateTime: "2026-12-01T14:00:00" }, end: { dateTime: "2026-12-01T16:00:00" }, description: "[sd] type=etude cours=MAT-1900 obj=MAT-1900/c5/o3 statut=planifie\n----\nnote" });
  const objectifs = ["MAT-1900/c5/o3", "MAT-1900/c5/o4"];
  const { ok, rejets } = validerOperations([
    { op: "modifier", id: "c", ajouterObj: ["MAT-1900/c5/o4", "MAT-1900/c9/o99"] },
    { op: "modifier", id: "c", titre: "Étude Partiel 3" },
    { op: "renommer", id: "c", titre: "Nouveau" },
  ], { events: [ev], cours, objectifs });
  assert.deepEqual(ok.map((o) => o.op), ["modifier", "modifier"]);
  assert.deepEqual(ok[0].obj, ["MAT-1900/c5/o3", "MAT-1900/c5/o4"]);
  assert.equal(ok[0].titre, undefined);
  assert.equal(ok[1].titre, "Nouveau");
  assert.deepEqual(rejets.map((r) => r.raison), ["aucun changement pour « Étude Partiel 3 »"]);
  assert.equal(replaceTag(ev.description, tagModifie(ev, ok[0])), "[sd] type=etude cours=MAT-1900 obj=MAT-1900/c5/o3,o4 statut=planifie\n----\nnote");
});

test("tagFormulaire garde le statut et réécrit objectifs et échéance", () => {
  const ev = normalizeEvent({ id: "d", summary: "Bloc", start: { dateTime: "2026-12-01T14:00:00" }, end: { dateTime: "2026-12-01T16:00:00" }, description: "[sd] type=etude cours=MAT-1900 obj=MAT-1900/c5/o3 statut=partiel fin=15:00" });
  const tag = tagFormulaire(ev, { type: "etude", cours: "MAT-1900", obj: new Set(["MAT-1900__c6__o1", "MAT-1900__c5__o4"]), echeance: "MAT-1900__final" });
  assert.equal(formatTag(tag), "[sd] type=etude cours=MAT-1900 obj=MAT-1900/c5/o4,MAT-1900/c6/o1 echeance=MAT-1900/final statut=partiel fin=15:00");
  assert.equal(formatTag(tagFormulaire(ev, { type: "labo", cours: "MAT-1900", obj: new Set(), echeance: "" })), "[sd] type=labo cours=MAT-1900");
});
