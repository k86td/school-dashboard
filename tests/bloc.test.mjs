// V2 : glisser un bloc de la semaine (v2/ui/session/semaine.js), chargé pour
// vrai avec un écran vide. Chaque dessin refait les blocs, comme dans l'app.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

const classes = () => ({ add() {}, remove() {}, toggle() {}, contains: () => false });
const copies = new Set();

// Un bloc de la semaine, à sa place : une colonne fait 100 de large.
function faireBloc(d, k, c) {
  const ecoutes = {};
  const style = { setProperty: (n, v) => (style[n] = v), removeProperty: (n) => delete style[n] };
  const bloc = {
    dataset: { k, c },
    style,
    ecoutes,
    offsetWidth: 90,
    offsetHeight: 40,
    closest: () => ({ dataset: { d } }),
    addEventListener: (n, f) => (ecoutes[n] = f),
    removeEventListener: (n) => delete ecoutes[n],
    setPointerCapture: () => (capture = bloc),
    cloneNode() {
      const copie = { style: {}, classList: classes(), remove: () => copies.delete(copie) };
      return copie;
    },
  };
  return bloc;
}

let blocs = [];
let capture = null;
let colonnes = [];
const lireLaSemaine = (html) => {
  colonnes = [];
  blocs = [];
  for (const [, d, contenu] of html.matchAll(/data-d="(\d+)">([^]*?)(?=<div class="cj|$)/g)) {
    const left = 100 * colonnes.length;
    colonnes.push({
      dataset: { d },
      classList: classes(),
      addEventListener() {},
      getBoundingClientRect: () => ({ left, right: left + 100 }),
    });
    for (const [, k, c] of contenu.matchAll(/data-k="([^"]*)" data-c="([^"]*)"/g)) blocs.push(faireBloc(d, k, c));
  }
};
const chercher = (q) => ({ ".bl": blocs, ".cj": colonnes })[q] ?? [];

// Le reste de l'écran accepte tout et ne fait rien.
const elements = new Map();
function element(q) {
  if (!elements.has(q)) {
    const el = { style: {}, dataset: {}, classList: classes(), hidden: q.startsWith("#page-"), open: false };
    Object.assign(el, { getBoundingClientRect: () => ({}), querySelectorAll: chercher, setPointerCapture() {} });
    el.append = (x) => q === "#page-session" && copies.add(x);
    elements.set(q, new Proxy(el, {
      get: (o, k) => (k in o ? o[k] : k === "firstElementChild" ? element(`${q}>`) : () => null),
      set: (o, k, v) => {
        o[k] = v;
        if (q === "#s7" && k === "innerHTML") lireLaSemaine(v);
        return true;
      },
    }));
  }
  return elements.get(q);
}

const fenetre = new EventTarget();
const body = { classList: classes(), dataset: { page: "session" }, matches: () => false };
Object.assign(globalThis, {
  document: { querySelector: element, querySelectorAll: chercher, addEventListener() {}, body },
  matchMedia: () => ({ matches: false }),
  localStorage: { getItem: () => null },
  addEventListener: fenetre.addEventListener.bind(fenetre),
  ResizeObserver: class { observe() {} },
  setInterval() {},
  innerWidth: 1000,
  dateDuJour: () => "2027-01-20",
  avertir: (m) => (message = m),
});
globalThis.window = globalThis;

const LUNDI = 20836;
const MERCREDI = LUNDI + 2;
const jour = (d) => ({ d: LUNDI + d, h: 0, min: 0, blocs: [], rappels: [], faits: [], manques: [], lus: [] });
const travail = {
  id: "tp", c: 0, titre: "TP", actif: true, d: LUNDI + 20, urgence: 1, fait: 0, reste: 5, total: 5, parties: [], poids: 5,
};
function vueAvec(faits, proposes) {
  const journees = [0, 1, 2, 3, 4, 5, 6].map(jour);
  journees[2].faits = faits.map((k) => ({ k, id: "tp", h: 1, avances: [] }));
  journees[4].blocs = proposes.map((k) => ({ k, id: "tp", h: 1, b: 1, quoi: [] }));
  const semaines = { total: [3], minimum: [0], retard: [0], couches: [[3]], tirees: [], w0: 0, max: 10 };
  return {
    ...semaines, debut: LUNDI, aujourdhui: MERCREDI, retard_total: 0, vu: true, retention: { active: true, h: 0.25 },
    cours: [{ sigle: "GEL-9999", court: "GEL", actif: true }], travaux: [travail], journees,
  };
}

let message = null;
let actions = [];
let gardee = vueAvec(["f1"], ["a1"]);
window.__TAURI__ = {
  core: {
    invoke: async (commande, { action } = {}) => {
      if (commande === "session") return { vue: gardee, avis: [], a_relier: [], cours: [] };
      if (commande === "agir") actions.push(action);
      return gardee;
    },
  },
};
// Les pages sont cachées : seule la semaine se dessine, quand le test le veut.
await import("../v2/ui/session/index.js");
const { recevoir } = await import("../v2/ui/session/etat.js");
const { semaine } = await import("../v2/ui/session/semaine.js");

// L'événement va au bloc qui a capturé le pointeur, s'il est encore à l'écran,
// puis à la fenêtre.
const pointeur = (type, clientX, plus) => {
  const e = Object.assign(new Event(type), { pointerId: 1, pointerType: "mouse", buttons: 1, clientX, clientY: 50, ...plus });
  if (blocs.includes(capture)) capture.ecoutes[type]?.(e);
  fenetre.dispatchEvent(e);
};
const prendre = (k, clientX) => {
  const el = blocs.find((b) => b.dataset.k === k);
  el.ecoutes.pointerdown({
    currentTarget: el, button: 0, pointerId: 1, pointerType: "mouse", clientX, clientY: 50, preventDefault() {},
  });
};
const redessiner = (v = gardee) => {
  recevoir(v);
  semaine();
};
const opacite = (k) => blocs.find((b) => b.dataset.k === k).style.opacity;

beforeEach(() => {
  pointeur("pointercancel", 0);
  capture = null;
  copies.clear();
  message = null;
  actions = [];
  redessiner();
});

test("un bloc fait se pose même si la semaine se redessine pendant le geste", () => {
  prendre("f1", 250);
  pointeur("pointermove", 230);
  assert.equal(copies.size, 1);
  redessiner();
  pointeur("pointermove", 150);
  assert.equal(opacite("f1"), 0.3);
  pointeur("pointerup", 150);
  assert.equal(copies.size, 0);
  assert.equal(opacite("f1"), undefined);
  assert.deepEqual(actions, [{ type: "deplacer_seance", d: MERCREDI, k: "f1", vers: MERCREDI - 1 }]);
});

test("un bloc proposé aussi", () => {
  prendre("a1", 450);
  pointeur("pointermove", 470);
  redessiner();
  pointeur("pointermove", 550);
  pointeur("pointerup", 550);
  assert.equal(copies.size, 0);
  assert.deepEqual(actions, [{ type: "deplacer", d: LUNDI + 4, k: "a1", vers: LUNDI + 5 }]);
});

test("un bloc fait lâché dans le futur reste où il est", () => {
  prendre("f1", 250);
  pointeur("pointermove", 350);
  pointeur("pointerup", 350);
  assert.equal(copies.size, 0);
  assert.deepEqual(actions, []);
  assert.equal(message, "Ce qui est fait reste dans le passé.");
});

for (const [nom, arreter] of [
  ["Échap", () => fenetre.dispatchEvent(Object.assign(new Event("keydown"), { key: "Escape" }))],
  ["un geste annulé par le système", () => pointeur("pointercancel", 150)],
  ["un bouton relâché sans qu'on le sache", () => pointeur("pointermove", 150, { buttons: 0 })],
]) {
  test(`${nom} enlève la copie sans rien déplacer`, () => {
    prendre("f1", 250);
    pointeur("pointermove", 150);
    assert.equal(copies.size, 1);
    arreter();
    assert.equal(copies.size, 0);
    pointeur("pointermove", 150);
    pointeur("pointerup", 150);
    assert.equal(copies.size, 0);
    assert.deepEqual(actions, []);
  });
}

test("un bloc disparu pendant le geste ne se déplace pas", () => {
  prendre("f1", 250);
  pointeur("pointermove", 150);
  redessiner(vueAvec([], ["a1"]));
  pointeur("pointermove", 150);
  pointeur("pointerup", 150);
  assert.equal(copies.size, 0);
  assert.deepEqual(actions, []);
});

test("une touche ou un autre doigt ne change pas le geste", () => {
  prendre("f1", 250);
  pointeur("pointermove", 150);
  fenetre.dispatchEvent(Object.assign(new Event("keydown"), { key: "a" }));
  pointeur("pointerup", 550, { pointerId: 2 });
  assert.equal(copies.size, 1);
  pointeur("pointerup", 150);
  assert.equal(actions.length, 1);
});

test("un simple clic ne fait pas de copie", () => {
  prendre("f1", 250);
  pointeur("pointermove", 252);
  pointeur("pointerup", 252);
  assert.equal(copies.size, 0);
  assert.deepEqual(actions, []);
});
