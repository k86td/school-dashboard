// V2 : « Ajouter des heures » (v2/ui/session/ajout.js), dans la vraie page.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { $, $$, calme, demandes, evenement, fenetre, installer, messages, texte, toucher } from "./ecran.mjs";
import { AUJ, LUNDI, iso, planFictif, poser, rustFictif } from "./plan-fictif.mjs";

const { etat, commandes } = rustFictif();
installer(commandes);
await import("../v2/ui/session/index.js");
const etatVu = await import("../v2/ui/session/etat.js");
const { ui } = etatVu;
const { ajouterDesHeures } = await import("../v2/ui/session/ajout.js");

const phrase = () => texte("#a-phrase");
const ouvrir = async (d = AUJ) => {
  ajouterDesHeures(d);
  await calme();
};
const mot = (m) => toucher(`[data-mot=${m}]`);
const choisir = (v) => toucher($$("[data-v]").find((b) => b.dataset.v === v));
const derniere = (commande) => demandes.filter(([c]) => c === commande).at(-1)?.[1];
const echap = () => evenement(fenetre, "keydown", { key: "Escape" });

beforeEach(async () => {
  if (ui.ajout) await toucher("#a-annuler");
  Object.assign(etat, { v: planFictif(), refus: null });
  ui.jour = AUJ;
  innerWidth = 1000;
  document.dispatchEvent(new Event("ouvrir-session"));
  await calme();
  messages.length = demandes.length = 0;
});

test("la bande s'ouvre sur une phrase déjà bonne, et Garder la garde", async () => {
  await toucher("#plu");
  assert.equal($("#ajout").hidden, false);
  // GEL est déjà prévu ce jour-là : l'app propose l'autre cours.
  assert.equal(phrase(), "Ajouter 1 h à MAT aujourd'hui, une seule fois.");
  assert.equal($("#a-garder").disabled, false);
  await toucher("#a-garder");
  const { type, regle } = derniere("agir");
  assert.deepEqual([type, regle], ["serie", { cours: "MAT-9991", h: 1, debut: iso(AUJ), jours: [2], fin: "une" }]);
  assert.equal($("#ajout").hidden, true);
  assert.equal(ui.ajout, null);
  assert.deepEqual(messages, ["MAT : 1 h de plus, mer. 20 janv."]);
});

test("Annuler et Échap referment sans rien garder", async () => {
  await ouvrir();
  assert.notEqual(etatVu.vue.total[0], 10);
  ui.jour = AUJ + 1;
  await toucher("#a-annuler");
  assert.equal(etatVu.vue.total[0], 10);
  assert.equal(ui.jour, AUJ, "la journée qu'on regardait");
  await ouvrir();
  await mot("h");
  await echap();
  assert.equal($("#a-choix").hidden, true, "Échap ferme d'abord le choix");
  assert.equal($("#ajout").hidden, false);
  await echap();
  assert.equal($("#ajout").hidden, true);
  await echap();
  await evenement(fenetre, "keydown", { key: "a" });
  assert.equal(derniere("agir"), undefined);
});

test("la durée : au curseur ou par 15 minutes", async () => {
  await ouvrir();
  await mot("h");
  await evenement("#a-choix input", "input", { value: "2" });
  assert.equal(texte("[data-mot=h]"), "2 h");
  await toucher("[data-p=0.25]");
  assert.equal(texte("[data-mot=h]"), "2 h 15");
  assert.equal(derniere("essayer_action").regle.h, 2.25);
  await mot("h");
  assert.equal($("#a-choix").hidden, true);
});

test("à quoi : un cours montre ses travaux, un travail ferme la liste", async () => {
  await ouvrir();
  await mot("quoi");
  assert.match(texte("#a-choix"), /Devoir 1/);
  assert.doesNotMatch(texte("#a-choix"), /TP 1|Devoir 0/);
  await choisir("c:GEL-9999");
  assert.match(texte("#a-choix"), /TP 1.*Intra/);
  await choisir("i:intra");
  assert.equal($("#a-choix").hidden, true);
  assert.equal(phrase(), "Ajouter 1 h à Intra GEL aujourd'hui, une seule fois.");
  assert.equal(derniere("essayer_action").regle.id, "intra");
});

test("les jours et la fin", async () => {
  await ouvrir();
  await mot("quoi");
  await choisir("c:GEL-9999");
  await mot("jours");
  await toucher("[data-j=2]");
  assert.equal(texte("[data-mot=jours]"), "aujourd'hui", "il en reste toujours un");
  await toucher("[data-j=4]");
  assert.equal(phrase(), "Ajouter 1 h à GEL, mercredi et vendredi, une seule semaine.");
  await mot("fin");
  assert.match(texte("#a-choix"), /jusqu'à l'intra/);
  assert.doesNotMatch(texte("#a-choix"), /remise/, "pour un cours : seulement ses examens");
  await choisir("intra");
  assert.equal(phrase(), "Ajouter 1 h à GEL, les mercredis et vendredis, jusqu'à l'intra.");
  await mot("jours");
  await toucher("[data-j=2]");
  assert.equal(phrase(), "Ajouter 1 h à GEL, tous les vendredis, jusqu'à l'intra.");
  await mot("fin");
  await evenement("#a-choix input", "change", { value: iso(AUJ + 9) });
  assert.equal(phrase(), "Ajouter 1 h à GEL, tous les vendredis, jusqu'au 29 janv.");
  await toucher("#a-garder");
  assert.deepEqual(derniere("agir").regle.fin, { jour: iso(AUJ + 9) });
  assert.equal(ui.jour, AUJ + 2, "on voit le premier jour ajouté");
});

test("à partir d'un autre jour ; une date impossible est refusée", async () => {
  await ouvrir();
  await mot("jours");
  const champ = () => $("#a-choix input");
  await evenement(champ(), "change", { value: iso(AUJ - 1) });
  await evenement(champ(), "change", { value: "" });
  assert.equal(champ().value, iso(AUJ));
  assert.deepEqual(messages, ["Cette date ne convient pas.", "Cette date ne convient pas."]);
  await evenement(champ(), "change", { value: iso(AUJ + 3) });
  assert.match(phrase(), /samedi 23 janv/);
  await mot("fin");
  await evenement(champ(), "change", { value: iso(AUJ + 10) });
  await mot("jours");
  await evenement(champ(), "change", { value: iso(AUJ + 12) });
  assert.match(phrase(), /une seule fois/, "la fin ne peut pas venir avant le début");
});

test("la ligne du bas dit combien, ou pourquoi pas", async () => {
  await ouvrir();
  assert.equal(texte("#a-bilan"), "1 h de plus.");
  await mot("jours");
  await toucher("[data-j=4]");
  assert.equal(texte("#a-bilan"), "2 h de plus en 2 jours.");
  etat.refus = "Pas ce jour-là.";
  await mot("h");
  await evenement("#a-choix input", "input", { value: "2" });
  assert.equal(texte("#a-bilan"), "Pas ce jour-là.");
  assert.equal($("#a-garder").disabled, true);
  // Refusé en gardant : la bande reste ouverte.
  await toucher("#a-garder");
  assert.equal($("#ajout").hidden, false);
  assert.ok(ui.ajout);
  etat.refus = null;
  const essayer = commandes.essayer_action;
  commandes.essayer_action = () => etat.v;
  await evenement("#a-choix input", "input", { value: "1" });
  assert.equal(texte("#a-bilan"), "Rien à ajouter ces jours-là.");
  commandes.essayer_action = essayer;
});

test("revenir devant l'app pendant qu'on règle ne change rien", async () => {
  await ouvrir();
  const avant = etatVu.vue;
  document.dispatchEvent(new Event("ouvrir-session"));
  await calme();
  assert.equal(etatVu.vue, avant);
  assert.ok(ui.ajout);
});

test("minuit passe pendant qu'on règle : la nouvelle journée attend la fermeture", async (t) => {
  const vrai = globalThis.dateDuJour;
  t.after(() => (globalThis.dateDuJour = vrai));
  await ouvrir();
  globalThis.dateDuJour = () => "2027-01-21";
  etat.v.aujourdhui = AUJ + 1;
  await evenement(fenetre, "focus");
  await toucher("#a-annuler");
  assert.equal(ui.jour, AUJ);
  await evenement(fenetre, "focus");
  assert.equal(ui.jour, AUJ + 1);
  globalThis.dateDuJour = vrai;
  await evenement(fenetre, "focus");
});

test("toucher Garder trop tôt, deux fois, ou Échap pendant un refus", async () => {
  ajouterDesHeures(AUJ);
  assert.equal($("#a-garder").disabled, true, "avant le premier aperçu");
  await calme();
  etat.refus = "Non.";
  $("#a-garder").ecoutes.click[0]();
  assert.equal($("#a-garder").disabled, true);
  $("#a-annuler").ecoutes.click[0]();
  await calme();
  assert.equal(ui.ajout, null);
  assert.equal($("#ajout").hidden, true);
});

test("rien à planifier ce jour-là : un mot, pas de bande", async () => {
  await ouvrir(LUNDI + 27);
  assert.deepEqual(messages, ["Rien à planifier ce jour-là."]);
  assert.equal($("#ajout").hidden, true);
});
