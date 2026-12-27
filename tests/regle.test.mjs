// V2 : la règle d'heures en plus, en mots et en jours (v2/ui/session/regle.js).
import assert from "node:assert/strict";
import { test } from "node:test";
import { $$, calme, installer, messages, toucher } from "./ecran.mjs";
import { AUJ, LUNDI, iso, planFictif, poser, rustFictif } from "./plan-fictif.mjs";

const { etat, commandes } = rustFictif();
installer(commandes);
await import("../v2/ui/session/index.js");
document.dispatchEvent(new Event("ouvrir-session"));
await calme();
const { recevoir, vue } = await import("../v2/ui/session/etat.js");
const { ajuster, bout, dates, deRust, direLaFin, direLaSerie, direLesJours, jourDe, jusqua, liste, nomDe, numeroDuCours, versRust } =
  await import("../v2/ui/session/regle.js");

const regle = (plus) => ({ h: 1, quoi: "c:GEL-9999", d0: AUJ, jours: [jourDe(AUJ)], fin: "une", ...plus });
const serie = (plus) => ({ id: null, cours: "GEL-9999", h: 1, debut: iso(LUNDI), jours: [0, 2], fin: "une", pose: iso(LUNDI + 6), ...plus });

test("lundi porte le numéro 0, comme côté Rust", () => {
  assert.equal(jourDe(LUNDI), 0);
  assert.equal(jourDe(LUNDI + 6), 6);
});

test("les jours en mots, une seule fois", () => {
  assert.equal(direLesJours(regle()), "aujourd'hui");
  assert.equal(direLesJours(regle({ d0: AUJ + 1, jours: [3] })), "demain");
  assert.match(direLesJours(regle({ d0: AUJ + 2, jours: [4] })), /^vendredi 22 janv/);
  // Dans l'ordre où ils viennent.
  assert.equal(direLesJours(regle({ jours: [0, 2] })), "mercredi et lundi");
});

test("les jours en mots, chaque semaine", () => {
  const dire = (...jours) => direLesJours(regle({ jours, fin: "intra" }));
  assert.equal(dire(6, 0, 1, 2, 3, 4, 5), "chaque jour");
  assert.equal(dire(0, 1, 2, 3, 4), "du lundi au vendredi");
  assert.equal(dire(5, 6), "la fin de semaine");
  assert.equal(dire(1), "tous les mardis");
  assert.equal(dire(3, 1), "les mardis et jeudis");
  assert.equal(dire(0, 2, 4), "les lun., mer. et ven.");
  assert.equal(liste(["a"]), "a");
});

test("la fin en mots", () => {
  assert.equal(direLaFin(regle()), "une seule fois");
  assert.equal(direLaFin(regle({ jours: [1, 2] })), "une seule semaine");
  assert.match(direLaFin(regle({ fin: LUNDI + 10 })), /^jusqu'au 28 janv/);
  assert.equal(direLaFin(regle({ fin: "tp1" })), "jusqu'à la remise");
  const examen = (sorte, etiquette) => jusqua({ examen: true, sorte, etiquette });
  assert.equal(examen("examen", "Intra"), "jusqu'à l'intra");
  assert.equal(examen("examen", "Final"), "jusqu'au final");
  assert.equal(examen("examen", "Partiel 2"), "jusqu'au partiel 2");
  assert.equal(examen("examen", "Examen 2"), "jusqu'à l'examen 2");
  assert.equal(examen("examen"), "jusqu'à l'examen");
  assert.equal(examen("quiz", "Quiz"), "jusqu'au quiz");
  assert.equal(jusqua({ sorte: "presentation" }), "jusqu'à la présentation");
});

test("un cours ou un travail", () => {
  assert.equal(nomDe(regle({ quoi: "c:MAT-9991" })), "MAT");
  assert.equal(nomDe(regle({ quoi: "i:dev" })), "Devoir 1 MAT");
  assert.equal(numeroDuCours(regle({ quoi: "i:dev" })), 1);
  assert.equal(numeroDuCours(regle({ quoi: "i:parti" })), 0);
});

test("ses jours s'arrêtent à la fin voulue, et avant la dernière échéance", () => {
  const l = (plus) => dates(regle({ jours: [2], ...plus })).map((d) => d - AUJ);
  assert.deepEqual(l(), [0]);
  assert.deepEqual(l({ fin: AUJ + 8 }), [0, 7]);
  // L'intra est un mercredi : la veille est le dernier jour utile.
  assert.deepEqual(l({ fin: "intra" }), [0, 7]);
  assert.equal(bout(regle({ quoi: "i:tp1", fin: AUJ + 20 })), LUNDI + 11);
});

test("une fin qui ne va plus revient à la limite du travail", () => {
  const apres = (plus) => {
    const r = regle(plus);
    ajuster(r);
    return r.fin;
  };
  assert.equal(apres({ quoi: "c:MAT-9991", fin: "intra" }), "quiz");
  assert.equal(apres({ quoi: "i:tp1", fin: AUJ + 20 }), "tp1");
  assert.equal(apres({ quoi: "i:parti", fin: "intra" }), "une");
  assert.equal(apres({ fin: "intra" }), "intra");
  assert.equal(apres({ d0: LUNDI + 17, fin: "tp1" }), "intra", "la fin ne vient pas avant le début");
  assert.equal(apres({}), "une");
});

test("l'aller-retour avec Rust", () => {
  for (const fin of ["une", LUNDI + 9, "intra"]) {
    const r = regle({ fin, jours: [2, 4] });
    assert.deepEqual(deRust(versRust(r)), r);
  }
  assert.deepEqual(versRust(regle({ quoi: "i:tp1" })), { id: "tp1", h: 1, debut: iso(AUJ), jours: [2], fin: "une" });
  assert.deepEqual(versRust(regle({ fin: "tp1" })).fin, { travail: "tp1" });
});

test("une règle commencée : les jours passés d'une seule semaine ne reviennent pas", () => {
  assert.deepEqual(deRust(serie()).jours, [2]);
  assert.deepEqual(deRust(serie({ fin: { travail: "intra" } })).jours, [0, 2]);
  assert.equal(deRust(serie({ fin: { travail: "enleve" }, pose: iso(LUNDI + 9) })).fin, LUNDI + 9);
});

test("la carte d'un bloc dit sa règle", () => {
  recevoir({ ...vue, series: { a: serie({ fin: { travail: "intra" } }), b: serie({ jours: [0] }) } });
  assert.equal(direLaSerie("a"), "Les lundis et mercredis, jusqu'à l'intra");
  assert.equal(direLaSerie("b"), "", "plus aucun jour à venir");
  assert.equal(direLaSerie("rien"), "");
});

test("arrêter toutes les heures d'une règle, ou en enlever un jour", async () => {
  const carte = () => $$("#jour .card").find((c) => /en plus/.test(c.textContent));
  const avec = async (jours) => {
    etat.v = poser(planFictif(), "s", { cours: "GEL-9999", h: 1, debut: iso(AUJ), jours, fin: { travail: "intra" } });
    document.dispatchEvent(new Event("ouvrir-session"));
    await calme();
  };
  await avec([2, 4]);
  assert.match(carte().textContent, /Les mercredis et vendredis, jusqu'à l'intra.*Plus tard/);
  await toucher(carte().querySelector("[data-a=non]"));
  assert.equal(messages.at(-1), "TP 1 GEL : pas aujourd'hui.");
  await toucher(carte().querySelector("[data-a=stop]"));
  assert.deepEqual(etat.v.series, {});
});
