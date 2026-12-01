import { test } from "node:test";
import assert from "node:assert/strict";
import { parseTag, formatTag, replaceTag, freeText, expandObj, compactObj, objDocId, objTagId } from "../src/app/tag.js";

const DESC = "[sd] type=etude cours=MAT-1900 obj=MAT-1900/c5/o3,o4 statut=planifie\n----\nSéries de Fourier : coefficients, Parseval.";

test("parseTag lit la balise de la première ligne", () => {
  assert.deepEqual(parseTag(DESC), { type: "etude", cours: "MAT-1900", obj: "MAT-1900/c5/o3,o4", statut: "planifie" });
});

test("parseTag ignore un événement sans balise ou au type inconnu", () => {
  assert.equal(parseTag("Rencontre d'équipe"), null);
  assert.equal(parseTag(""), null);
  assert.equal(parseTag(undefined), null);
  assert.equal(parseTag("[sd] type=fete cours=X"), null);
  assert.equal(parseTag("Note\n[sd] type=etude cours=X"), null);
});

test("parseTag accepte une description réécrite en HTML par Google", () => {
  assert.deepEqual(parseTag("<span>[sd] type=remise cours=IFT-1004 echeance=IFT-1004/tp2</span><br>----<br>Remise"), { type: "remise", cours: "IFT-1004", echeance: "IFT-1004/tp2" });
});

test("formatTag garde un ordre stable et omet les vides", () => {
  assert.equal(formatTag({ statut: "partiel", fin: "19:30", cours: "MAT-1900", type: "etude", obj: "" }), "[sd] type=etude cours=MAT-1900 statut=partiel fin=19:30");
});

test("replaceTag ne touche que la première ligne", () => {
  const out = replaceTag(DESC, { ...parseTag(DESC), statut: "partiel", fin: "19:30" });
  assert.equal(out, "[sd] type=etude cours=MAT-1900 obj=MAT-1900/c5/o3,o4 statut=partiel fin=19:30\n----\nSéries de Fourier : coefficients, Parseval.");
  assert.equal(freeText(out), "Séries de Fourier : coefficients, Parseval.");
});

test("replaceTag ajoute la balise à une description libre", () => {
  assert.equal(replaceTag("Notes", { type: "tp", cours: "IFT-1004" }), "[sd] type=tp cours=IFT-1004\n----\nNotes");
  assert.equal(replaceTag("", { type: "tp", cours: "IFT-1004" }), "[sd] type=tp cours=IFT-1004");
});

test("expandObj et compactObj sont inverses", () => {
  const ids = expandObj("MAT-1900/c5/o3,o4,MAT-1900/c6/o1");
  assert.deepEqual(ids, ["MAT-1900/c5/o3", "MAT-1900/c5/o4", "MAT-1900/c6/o1"]);
  assert.equal(compactObj(ids), "MAT-1900/c5/o3,o4,MAT-1900/c6/o1");
  assert.deepEqual(expandObj(""), []);
  assert.deepEqual(expandObj("o3"), []);
});

test("ids de balise et de document", () => {
  assert.equal(objDocId("MAT-1900/c5/o3"), "MAT-1900__c5__o3");
  assert.equal(objTagId("MAT-1900__c5__o3"), "MAT-1900/c5/o3");
});
