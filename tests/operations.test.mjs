import { test } from "node:test";
import assert from "node:assert/strict";
import { validerOperations, tagAjout } from "../src/app/operations.js";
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
  assert.deepEqual(ok.map((o) => o.op), ["deplacer", "ajouter"]);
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
