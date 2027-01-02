// V2 : la page « Organiser », relue toutes les 3 secondes pendant une analyse,
// n'est refaite que si quelque chose a changé.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createContext, runInContext } from "node:vm";

const parId = {};
const el = (id) =>
  (parId[id] ??= {
    hidden: false, value: "", refaits: 0, classList: { toggle() {} }, addEventListener() {},
    replaceChildren() { this.refaits += 1; },
  });
let recu;
let attente = null;
const erreurs = [];
const page = createContext({
  document: { getElementById: el, addEventListener() {} },
  Option: class {},
  invoke: async () => structuredClone(recu),
  dateDuJour: () => "2027-01-20",
  montrerErreur: (e) => erreurs.push(e),
  montrerLesCours() {},
  setTimeout: (f, ms) => ((attente = { f, ms }), 1),
  clearTimeout: () => (attente = null),
});
const fichier = new URL("../v2/ui/organiser.js", import.meta.url);
runInContext(readFileSync(fichier, "utf8"), page, { filename: fichier.href });
runInContext("documentCarte = () => ({})", page);

const vue = (etat) => ({ cours: ["GEL-9999"], google_connecte: false, documents: [{ etat, propositions: [] }] });
const afficher = () => runInContext("afficherOrganiser()", page);

test("Organiser : pareil, on ne refait rien mais on continue de suivre l'analyse", async () => {
  recu = vue("en_cours");
  await afficher();
  assert.equal(el("documents").refaits, 1);
  assert.equal(attente.ms, 3000);
  attente = null;
  await afficher();
  assert.equal(el("documents").refaits, 1);
  assert.equal(attente.ms, 3000, "la page continue de se relire");
});

test("Organiser : l'analyse finit, la page se refait et arrête de se relire", async () => {
  recu = vue("fini");
  await afficher();
  assert.equal(el("documents").refaits, 2);
  assert.equal(attente, null);
});

test("Organiser : page cachée, on ne la relit plus", async () => {
  recu = vue("en_attente");
  el("page-organiser").hidden = true;
  await afficher();
  assert.equal(attente, null);
  assert.deepEqual(erreurs, []);
});
