// V2 : « Révisions courtes » (v2/ui/session/retention.js, lignes.js, gestes.js),
// dans la vraie page, avec un Rust simulé qui place les révisions.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { $, $$, calme, demandes, evenement, fenetre, installer, messages, texte, toucher } from "./ecran.mjs";
import { AUJ, LUNDI, planFictif } from "./plan-fictif.mjs";

const DEPART = { active: true, h: 0.25, ecarts: [2, 7] };
const partie = (nom, cle, jour, prevu) => ({ nom, h: 2, p: prevu ? 0 : 100, chapitre: { cle, jour, prevu } });

// Deux examens : GEL a trois chapitres, MAT voit toute la matière d'un coup.
function plan() {
  const v = planFictif();
  const de = (id) => v.travaux.find((i) => i.id === id);
  de("intra").parties = [
    partie("Voir ch. 1 : Microcontrôleurs", "GEL-9999|1", AUJ - 1, false),
    partie("Voir ch. 2", "GEL-9999|2", AUJ + 1, true),
    partie("Voir ch. 3", "GEL-9999|3", null, true),
  ];
  de("quiz").parties = [partie("Voir la matière", "quiz|Voir la matière", AUJ + 2, true)];
  return v;
}

// Comme `revisions()` en Rust : chapitre, puis cours, puis tous les cours.
function regler(v, r) {
  v = structuredClone(v);
  v.retention = r;
  for (const j of v.journees) {
    v.couches[0][Math.floor((j.d - LUNDI) / 7)] -= j.rappels.filter((q) => q.id === "intra").length * r.h;
    j.rappels = [];
  }
  for (const i of r.active ? v.travaux.filter((i) => i.examen) : []) {
    for (const { nom, chapitre: { cle, jour, prevu } } of i.parties) {
      for (const n of r.propres?.[cle] ?? r.propres?.[i.cours] ?? r.ecarts) {
        const j = v.journees[jour + n - LUNDI];
        if (jour == null || !j || j.d > i.d || j.d < AUJ) continue;
        j.rappels.push({ k: `${i.id}|${nom}|${n}j`, id: i.id, partie: nom, ecart: n, h: r.h, prevue: prevu, deplacee: false });
      }
    }
  }
  return v;
}

const base = plan();
const heuresDe = (v, w) => v.journees.slice(7 * w, 7 * w + 7).flatMap((j) => j.rappels).reduce((h, q) => h + q.h, 0);
function poser(r) {
  const v = regler(base, r);
  v.total = base.total.map((h, w) => h + heuresDe(v, w));
  v.couches = base.couches.map((c, n) =>
    c.map((h, w) => {
      const siennes = v.journees.slice(7 * w, 7 * w + 7).flatMap((j) => j.rappels);
      return h + siennes.filter((q) => v.travaux.find((i) => i.id === q.id).c === n).reduce((s, q) => s + q.h, 0);
    }),
  );
  return v;
}
const etat = { v: poser(DEPART), refus: null };
const essai = ({ action }) => {
  if (etat.refus) throw etat.refus;
  return action.type === "retention" ? poser(action.retention) : structuredClone(etat.v);
};
installer({
  session: () => ({ vue: etat.v, avis: [], a_relier: [], cours: [] }),
  aide_disponible: () => false,
  essayer_action: async (a) => (await etat.lent, essai(a)),
  agir: (a) => (etat.v = essai(a)),
});
await import("../v2/ui/session/index.js");
const { ui } = await import("../v2/ui/session/etat.js");
const { tire } = await import("../v2/ui/session/vague.js").then((m) => ({ tire: () => m.tire }));
const { reglage, ouvrirRetention } = await import("../v2/ui/session/retention.js");
const { milieu } = await import("../v2/ui/session/lignes.js");

const ligne = (cle) => $$(".lg").find((z) => z.dataset.l === cle);
const piste = (cle) => ligne(cle).querySelector(".piste");
const pointsDe = (cle) => piste(cle).querySelectorAll("i:not(.sort)");
const jours = (cle) => pointsDe(cle).map((o) => [o.q.n, o.q.d - AUJ]);
const point = (cle, n) => pointsDe(cle).find((o) => o.q.n === n);
const bulle = () => ($("#r-bulle").hidden ? null : texte("#r-bulle"));
const garde = () => demandes.filter(([c]) => c === "agir").at(-1)?.[1].retention;
const essaye = () => demandes.filter(([c]) => c === "essayer_action").at(-1)?.[1].retention;
const souris = (cle, nom, d, plus) =>
  evenement(piste(cle), nom, { clientX: milieu(d), clientY: 12, button: 0, pointerId: 1, pointerType: "mouse", ...plus });
const cliquer = async (cle, d, plus) => {
  await souris(cle, "pointerdown", d, plus);
  await souris(cle, "pointerup", d, plus);
};
const touche = (key, cible, plus) => evenement(cible, "keydown", { key, target: cible, ...plus });
const auClavier = (cle, key, plus) => evenement(piste(cle), "keydown", { key, target: document.activeElement, ...plus });
const echap = () => evenement(fenetre, "keydown", { key: "Escape" });
const mot = (rang) => toucher($$("#r-phrase [data-m]")[rang]);
const phrase = () => texte("#r-phrase");

// Les boutons de la phrase et du choix écoutent leur boîte.
const dans = (boite, q) => evenement(boite, "click", { target: $(q) ?? null });
const motDe = async (rang) => evenement("#r-phrase", "click", { target: $$("#r-phrase [data-m]")[rang] });

beforeEach(async () => {
  if (ui.ajout) await toucher("#r-annuler");
  Object.assign(etat, { v: poser(DEPART), refus: null });
  ui.jour = AUJ;
  Object.assign(globalThis, { innerWidth: 1000, innerHeight: 800 });
  document.dispatchEvent(new Event("ouvrir-session"));
  await calme();
  messages.length = demandes.length = 0;
});
const ouvrir = async () => {
  ouvrirRetention();
  await calme();
};
const avec = async (r) => {
  etat.v = poser({ ...DEPART, ...r });
  document.dispatchEvent(new Event("ouvrir-session"));
  await calme();
  await ouvrir();
};

test("la bande dit le réglage, et montre une ligne par cours", async () => {
  await ouvrir();
  assert.equal(phrase(), "Une révision de 15 min, 2 et 7 jours après avoir fini un chapitre. + rappel");
  assert.equal(texte("#r-bilan"), "6 révisions, 1 h 30 d'ici les finals. Un chapitre est fini à 100 %, dans LearnHarness ou à la main.");
  assert.deepEqual($$(".lg").map((z) => z.dataset.l), ["GEL-9999", "MAT-9991"]);
  assert.deepEqual(jours("GEL-9999"), [[2, 1], [2, 3], [7, 6], [7, 8]]);
  assert.ok(point("GEL-9999", 2).className === "" && pointsDe("GEL-9999")[1].className === "creux", "creux : suit le plan");
  assert.match($("#mer-svg").querySelectorAll("path").map((p) => p.attributs.fill).join(), /url\(#rv\)/);
  assert.match(texte("#sem"), /Dont 45 min de révisions/);
});

test("un cours ouvert montre ses chapitres et leur jour 0", async () => {
  innerHeight = 950;
  // Un écran large : la place des noms, à gauche d'aujourd'hui.
  $("#mer-svg").clientWidth = 9000;
  document.dispatchEvent(new Event("ouvrir-session"));
  await calme();
  await ouvrir();
  const eti = (cle) => ligne(cle).querySelector(".eti").textContent;
  assert.match(eti("GEL-9999|1"), /ch\. 1.*fini le 19 janv\./);
  assert.match(eti("GEL-9999|2"), /ch\. 2.*sera fini vers le 21 janv\./);
  assert.ok(!ligne("GEL-9999|3"), "sans jour, rien à montrer");
  assert.ok(ligne("GEL-9999|2").classes.has("prevu"));
  await toucher(ligne("MAT-9991").querySelector(".nm"));
  assert.ok(!ligne("GEL-9999|1"), "un seul cours ouvert à la fois");
  assert.match(eti("quiz|Voir la matière"), /^la matière/);
  await toucher(ligne("MAT-9991").querySelector(".nm"));
  assert.equal($$(".lg").length, 2);
  $("#mer-svg").clientWidth = 1000;
});

test("la durée, un jour de plus ou de moins, un rappel ajouté ou enlevé", async () => {
  await ouvrir();
  await motDe(0);
  await dans("#r-choix", "[data-h=0.5]");
  assert.equal(essaye().h, 0.5);
  assert.equal($("#r-choix").hidden, true);
  await motDe(1);
  await dans("#r-choix", "[data-p=1]");
  assert.deepEqual(essaye().ecarts, [3, 7]);
  await evenement("#r-choix", "input", { target: { value: "9" } });
  assert.deepEqual(essaye().ecarts, [7, 9]);
  await motDe(0);
  await motDe(1);
  assert.match(phrase(), /, 7 et 9 jours/, "la phrase se remet en ordre");
  await dans("#r-choix", "[data-oter]");
  assert.match(phrase(), /, 9 jours après/);
  await dans("#r-phrase", "#r-plus");
  assert.match(phrase(), /9 et 18 jours/);
  await evenement("#r-phrase", "click", { target: $("#r-phrase") });
  await evenement("#r-choix", "click", { target: $("#r-choix") });
  await echap();
  assert.equal($("#r-choix").hidden, true);
  await toucher("#r-garder");
  assert.deepEqual(garde(), { active: true, h: 0.5, ecarts: [9, 18], propres: {} });
  assert.deepEqual(messages, ["Révisions courtes gardées."]);
  assert.equal(ui.ajout, null);
});

test("aucun jour, un seul jour, et huit rappels au plus", async () => {
  etat.v = poser({ ...DEPART, ecarts: [1] });
  document.dispatchEvent(new Event("ouvrir-session"));
  await calme();
  await ouvrir();
  assert.match(phrase(), /, 1 jour après/);
  await motDe(1);
  await dans("#r-choix", "[data-oter]");
  assert.match(phrase(), /mais aucun jour choisi, après/);
  assert.match(texte("#r-bilan"), /^Aucune révision à venir\./);
  for (let n = 0; n < 8; n++) await dans("#r-phrase", "#r-plus");
  assert.ok(!$("#r-plus"));
});

test("couper, planifier, et annuler remet tout comme avant", async () => {
  await ouvrir();
  await toucher("#r-couper");
  assert.equal(phrase(), "Aucune révision courte n'est prévue.");
  assert.equal($("#lignes").hidden, true);
  assert.equal(texte("#r-couper"), "Planifier");
  await toucher("#r-couper");
  assert.equal($("#lignes").hidden, false);
  await toucher("#r-couper");
  await toucher("#r-garder");
  assert.deepEqual(messages, ["Révisions courtes coupées."]);
  assert.match(phrase(), /Aucune/);
  await ouvrir();
  ui.jour = AUJ + 1;
  demandes.length = 0;
  await echap();
  assert.equal(ui.jour, AUJ);
  assert.equal(garde(), undefined);
  await echap();
});

test("refusé, la bande reste ouverte et dit pourquoi", async () => {
  await ouvrir();
  etat.refus = "Non.";
  await toucher("#r-garder");
  assert.equal($("#retention").hidden, false);
  assert.ok(ui.ajout);
  await toucher("#r-couper");
  assert.deepEqual(messages, ["Non.", "Non."]);
  etat.refus = null;
});

test("un geste interrompu remet le point", async () => {
  await ouvrir();
  await souris("GEL-9999", "pointerdown", AUJ + 6);
  await souris("GEL-9999", "pointermove", AUJ + 9);
  await souris("GEL-9999", "pointercancel", AUJ + 9);
  assert.deepEqual(essaye().propres, {});
  await souris("GEL-9999", "pointerup", AUJ + 9);
  await souris("GEL-9999", "pointerdown", AUJ + 6, { button: 2 });
  assert.equal(bulle(), null);
});

test("toucher un point permet de l'enlever, toucher la ligne en ajoute un", async () => {
  await ouvrir();
  await cliquer("GEL-9999", AUJ + 6);
  assert.equal(bulle(), "+7 j, réviser ch. 1 le 26 janv.Vaut pour tous les chapitres de GELEnlever");
  assert.equal(ui.jour, AUJ + 6, "la semaine montre ce jour-là");
  await souris("GEL-9999", "pointermove", AUJ + 1);
  assert.match(bulle(), /^\+7 j/, "la bulle ouverte reste");
  await cliquer("GEL-9999", AUJ + 6);
  assert.equal(bulle(), null, "un deuxième toucher la ferme");
  await cliquer("GEL-9999", AUJ + 6);
  await echap();
  assert.equal(bulle(), null);
  await cliquer("GEL-9999", AUJ + 6);
  await toucher("#r-bulle button");
  assert.deepEqual(essaye().propres, { "GEL-9999": [2] });
  await souris("GEL-9999", "pointermove", AUJ + 11);
  assert.match(bulle(), /^Touche pour ajouter \+10 jPour tous les chapitres de GEL/);
  await cliquer("GEL-9999", AUJ + 11);
  assert.deepEqual(essaye().propres, { "GEL-9999": [2, 10] });
  assert.match(bulle(), /^\+10 j.*Enlever/);
  await souris("GEL-9999", "pointerdown", AUJ + 13);
  await souris("GEL-9999", "pointermove", AUJ + 14);
  await souris("GEL-9999", "pointerup", AUJ + 14);
  assert.deepEqual(essaye().propres, { "GEL-9999": [2, 10] }, "tirer la ligne n'ajoute rien");
  await toucher("#r-annuler");
  assert.equal(bulle(), null);
});

test("des cours cochés changent ensemble ; tous pareils, le réglage simple change", async () => {
  await ouvrir();
  const cocher = (cle) => toucher(ligne(cle).querySelector(".coche"));
  await cocher("GEL-9999");
  assert.match(texte("#r-bilan"), /Coche un autre cours/);
  await cocher("MAT-9991");
  assert.match(texte("#r-bilan"), /GEL et MAT changent ensemble\./);
  await cliquer("GEL-9999", AUJ + 6);
  assert.match(bulle(), /Vaut pour GEL et MAT/);
  await toucher("#r-bulle button");
  const { ecarts, propres } = essaye();
  assert.deepEqual([ecarts, propres], [[2], {}]);
  assert.match(phrase(), /, 2 jours après/);
  await cocher("GEL-9999");
  await cocher("MAT-9991");
  assert.match(texte("#r-bilan"), /^3 révisions, 45 min d'ici les finals \(−3, −45 min\)\. La semaine du/);
});

test("le bilan avertit quand une semaine dépasse le maximum", async () => {
  etat.v.max = base.max = 12.8;
  await ouvrir();
  await motDe(0);
  await dans("#r-choix", "[data-h=1]");
  assert.match(texte("#r-bilan"), /dépasse ton maximum de/);
  base.max = 20;
});

test("un rappel de 61 à 90 jours reste où il est", async () => {
  await avec({ ecarts: [2, 75] });
  await motDe(2);
  await dans("#r-choix", "[data-p=1]");
  assert.deepEqual(essaye().ecarts, [2, 76]);
  await evenement("#r-choix", "input", { target: { value: "99" } });
  assert.deepEqual(essaye().ecarts, [2, 90]);
});

test("« Garder » ne part qu'une fois, et rien ne change pendant qu'il part", async () => {
  await ouvrir();
  const parti = toucher("#r-garder");
  assert.equal($("#retention").inert, true);
  assert.equal($("#r-lignes").inert, true);
  toucher("#r-garder");
  echap();
  await cliquer("GEL-9999", AUJ + 11);
  await parti;
  await calme();
  assert.equal(demandes.filter(([c]) => c === "agir").length, 1);
  assert.equal($("#retention").inert, false);
});

test("le mot réglé garde le clavier", async () => {
  await ouvrir();
  await motDe(0);
  await dans("#r-choix", "[data-h=0.5]");
  assert.ok(document.activeElement === $("#r-phrase [data-m=h]"));
});

test("une bulle ouverte se ferme avant qu'une ligne ajoute ; huit rappels au plus", async () => {
  await ouvrir();
  await cliquer("GEL-9999", AUJ + 6);
  await cliquer("GEL-9999", AUJ + 11);
  assert.equal(bulle(), null);
  assert.equal(pointsDe("GEL-9999").length, 4);
  await toucher("#r-annuler");
  await avec({ ecarts: [1, 2, 3, 4, 5, 6, 7, 8] });
  await cliquer("GEL-9999", AUJ + 11);
  assert.deepEqual(essaye().propres, {});
});

test("« Remettre » sur un cours remet aussi ses chapitres ; chaque cours réglé, la phrase le dit", async () => {
  await avec({ propres: { "GEL-9999": [3], "GEL-9999|2": [5], "MAT-9991": [4] } });
  assert.match(texte("#r-bilan"), /Chaque cours a ses propres jours/);
  await toucher(ligne("GEL-9999").querySelector(".retour"));
  assert.deepEqual(essaye().propres, { "MAT-9991": [4] });
  assert.doesNotMatch(texte("#r-bilan"), /Chaque cours/);
});

test("les cours cochés s'oublient d'une fois à l'autre", async () => {
  await ouvrir();
  await toucher(ligne("GEL-9999").querySelector(".coche"));
  await toucher("#r-annuler");
  assert.equal(reglage.r, null);
  await ouvrir();
  assert.equal(ligne("GEL-9999").querySelector(".coche").attributs["aria-pressed"], "false");
});

test("un cours dont l'examen est passé n'a pas de ligne", async () => {
  const mat = base.travaux.find((i) => i.id === "quiz");
  const { d } = mat;
  mat.d = AUJ - 1;
  await avec({});
  assert.deepEqual($$(".lg").map((z) => z.dataset.l), ["GEL-9999"]);
  mat.d = d;
});

test("en début de session, les noms passent au-dessus des lignes", async () => {
  await ouvrir();
  assert.ok($("#lignes").classes.has("etage"));
  assert.ok(!ligne("GEL-9999|1"), "sans la place, les chapitres restent fermés");
});

test("ouvrir coupé puis planifier refait la place des lignes", async () => {
  await avec({ active: false });
  demandes.length = 0;
  await toucher("#r-couper");
  assert.equal(demandes.length, 2, "un essai, puis un autre une fois la place prise");
});

test("un cours garde ses lignes jusqu'à son dernier examen", async () => {
  const final = { ...base.travaux.find((i) => i.id === "quiz"), id: "final", parties: [] };
  const quiz = base.travaux.find((i) => i.id === "quiz");
  const { d } = quiz;
  base.travaux.push(final);
  quiz.d = AUJ - 1;
  await avec({});
  assert.deepEqual($$(".lg").map((z) => z.dataset.l), ["GEL-9999", "MAT-9991"]);
  base.travaux.pop();
  quiz.d = d;
});

test("un cours coché qui a déjà huit rappels n'en reçoit pas un neuvième", async () => {
  await avec({ propres: { "MAT-9991": [1, 2, 3, 4, 5, 6, 7, 8] } });
  for (const cle of ["GEL-9999", "MAT-9991"]) await toucher(ligne(cle).querySelector(".coche"));
  await cliquer("GEL-9999", AUJ + 11);
  assert.equal(essaye().propres["MAT-9991"].length, 8);
  assert.ok(essaye().propres["GEL-9999"].length === 3);
});

test("le nom d'un cours s'arrête avant aujourd'hui ; celui d'un chapitre évite son losange", async () => {
  $("#mer-svg").clientWidth = 9000;
  document.dispatchEvent(new Event("ouvrir-session"));
  await calme();
  await ouvrir();
  const place = (cle) => [ligne(cle).style["--e"], ligne(cle).style["--m"]].map(parseFloat);
  const ici = milieu(AUJ - 0.5);
  assert.deepEqual(place("GEL-9999"), [0, ici - 8]);
  const [e, m] = place("GEL-9999|1");
  assert.ok(e + m <= milieu(AUJ - 1) - 9, "à gauche du losange, déjà passé");
  assert.equal(place("GEL-9999|2")[0], 28);
  $("#mer-svg").clientWidth = 1000;
});
