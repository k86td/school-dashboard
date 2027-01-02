// V2 : les cours par session dans « Organiser ».
import assert from "node:assert/strict";
import { test } from "node:test";
import { $, $$, evenement, installer, texte } from "./ecran.mjs";

installer({});
await import("../v2/ui/session/index.js");
await import("../v2/ui/cours.js");

const cours = (nom, plus = {}) => ({ nom, details: "Dossier LearnHarness trouvé", c: null, ...plus });
const trimestre = (nom, plus) => ({ nom, courant: false, passe: false, cours: [], ...plus });
const hiver = (...l) => trimestre("Hiver 2027", { courant: true, cours: l });
const automne = trimestre("Automne 2026", { passe: true, cours: [cours("Math2"), cours("<OSA>")] });

test("la session courante en haut, les passées repliées avec leurs cours à côté", () => {
  montrerLesCours([hiver(cours("GEL-9999", { c: 7 })), automne]);
  const [courante, passee] = $$(".trimestre");
  assert.equal(courante.balise, "section");
  assert.equal(courante.querySelector(".tete").textContent, "Hiver 2027session courante");
  assert.equal(courante.querySelector(".titre-ligne").textContent, "GEL-9999");
  assert.equal(courante.querySelector(".dot").attributs.style, "background:var(--c1)");
  assert.equal(passee.balise, "details");
  assert.equal(passee.attributs.open, undefined);
  assert.equal(passee.querySelector("summary").textContent, "Automne 2026Math2, <OSA>");
  assert.equal(passee.querySelector(".dot").attributs.style, undefined);
});

test("une session dépliée le reste quand la page se refait", async () => {
  const passee = $("details");
  passee.open = true;
  await evenement(passee, "toggle");
  montrerLesCours([hiver(), automne]);
  assert.equal($("details").attributs.open, "");
  assert.match(texte("section.trimestre"), /Aucun cours pour l'instant/);
  $("details").open = false;
  await evenement("details", "toggle");
  montrerLesCours([hiver(), automne]);
  assert.equal($("details").attributs.open, undefined);
});

test("aucun cours : rien à montrer", () => {
  montrerLesCours([hiver()]);
  assert.equal(texte("#trimestres"), "");
});
