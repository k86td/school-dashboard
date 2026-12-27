// V2 : « Modifier » un bloc à venir (v2/ui/session/blocs.js), dans la vraie page.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { $, calme, demandes, evenement, installer, messages, texte, toucher } from "./ecran.mjs";
import { LUNDI, planFictif, rustFictif } from "./plan-fictif.mjs";

const { etat, commandes } = rustFictif();
installer(commandes);
await import("../v2/ui/session/index.js");
const { ui } = await import("../v2/ui/session/etat.js");
const JOUR = LUNDI + 4;
const derniere = (commande) => demandes.filter(([c]) => c === commande).at(-1)?.[1];

// Rust rend le bloc réglé, dans la journée demandée.
let reste = true;
commandes.essayer_action = commandes.agir = ({ action }) => {
  if (action.d === action.vers) throw "Pas ce jour-là.";
  const v = planFictif();
  const [b] = v.journees[4].blocs.splice(0);
  Object.assign(b, { moi: true, mode: action.mode, ...(action.mode === "p" ? { vise: action.v } : { h: action.v }) });
  if (reste) v.journees[(action.vers ?? action.d) - LUNDI].blocs.push(b);
  return v;
};

beforeEach(async () => {
  reste = true;
  etat.v = planFictif();
  ui.jour = JOUR;
  document.dispatchEvent(new Event("ouvrir-session"));
  await calme();
  await toucher("#jour [data-a=mod]");
});

test("en temps, le même jour", async () => {
  assert.equal(texte("#dt"), "Modifier : Devoir 1 MAT");
  assert.match(texte("#db"), /2 h, de 0 % à 20 %/);
  assert.match(texte("#db"), /Devoir 1 MAT : Exercices\./);
  await evenement("#ec", "input", { value: "3" });
  assert.match(texte("#db .ef"), /^3 h/);
  await toucher("#es");
  assert.deepEqual(derniere("agir"), { type: "bloc", d: JOUR, k: "dev|4", mode: "h", v: 3 });
  assert.equal(messages.at(-1), "Devoir 1 MAT : 3 h, vendredi 22.");
});

test("en %, un autre jour", async () => {
  await toucher("#db [data-mode=h]");
  assert.equal(derniere("essayer_action").mode, "h", "déjà en temps : rien ne change");
  await toucher("#db [data-mode=p]");
  assert.match(texte("#db .ef"), /Viser 20 %/);
  await toucher(`#db [data-j=${JOUR + 1}]`);
  assert.deepEqual(derniere("essayer_action"), { type: "deplacer", d: JOUR, k: "dev|4", vers: JOUR + 1, mode: "p", v: 20 });
  await toucher("#es");
  assert.equal(messages.at(-1), "Devoir 1 MAT : viser 20 %, samedi 23.");
});

test("quand il ne reste rien, on ne peut pas garder", async () => {
  reste = false;
  await evenement("#ec", "input", { value: "1" });
  await toucher(`#db [data-j=${JOUR + 1}]`);
  assert.match(texte("#db .ef"), /Plus rien à avancer/);
  assert.equal($("#es").disabled, true);
});
