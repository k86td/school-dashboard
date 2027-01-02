// V2 : « Aujourd'hui » (v2/ui/session/), chargé pour vrai avec un écran vide.
import assert from "node:assert/strict";
import { test } from "node:test";

// Un élément qui accepte tout et ne fait rien ; seul `innerHTML` est retenu.
const elements = new Map();
function element(q) {
  if (!elements.has(q)) {
    const el = { innerHTML: "", dessins: 0, style: {}, dataset: {}, hidden: false, open: false, getBoundingClientRect: () => ({}) };
    elements.set(q, new Proxy(el, {
      get: (o, k) => (k in o ? o[k] : k === "getClientRects" || k === "querySelectorAll" ? () => [] : k === "firstElementChild" ? element(`${q}>`) : () => null),
      set: (o, k, v) => ((o[k] = v), k === "innerHTML" && o.dessins++, true),
    }));
  }
  return elements.get(q);
}
const ecoutes = {};
const vide = { classList: { toggle() {} }, dataset: { page: "aujourdhui" }, matches: () => false };
Object.assign(globalThis, {
  document: { querySelector: element, querySelectorAll: () => [], addEventListener: (n, f) => (ecoutes[n] = f), body: vide },
  matchMedia: () => ({ matches: false }),
  localStorage: { getItem: () => null },
  addEventListener() {},
  ResizeObserver: class { observe() {} },
  setInterval() {},
  dateDuJour: () => "2027-01-22",
  avertir() {},
});
globalThis.window = globalThis;

const travail = (id, c) => ({ id, c, titre: id, actif: true, d: 20840, urgence: 1, fait: 0, parties: [] });
const vue = (blocs, rappels = []) => ({
  debut: 20838, aujourdhui: 20838, total: [5], max: 10, couches: [], retard: [0], cours: [{ court: "MAT" }, { court: "CIR" }],
  travaux: [travail("dv", 0), travail("ex", 1)],
  journees: [{ blocs, rappels, faits: [], manques: [] }],
});
const bloc = (k, h, ferme = false) => ({ k, id: "dv", h, ferme, quoi: [] });
let reponse = vue([]);
window.__TAURI__ = { core: { invoke: async (c) => (c === "session" ? { vue: reponse, avis: [], a_relier: [], cours: [] } : reponse) } };
await import("../v2/ui/session/index.js");
const { agir } = await import("../v2/ui/session/etat.js");
await new Promise((r) => setTimeout(r, 5));

const page = element("#page-aujourdhui");
const montrer = async (v) => {
  reponse = v;
  assert.equal(await agir({}), true);
  return [...page.innerHTML.matchAll(/data-m="([^"]*)" data-eclat/g)].map((m) => m[1]);
};

test("ce qui reste garde sa clé quand un autre bloc du même travail part", async () => {
  assert.deepEqual(await montrer(vue([bloc("a1|dv", 1), bloc("f1|0", 0.5, true)])), ["dv", "f1|0"]);
  assert.deepEqual(await montrer(vue([bloc("f1|0", 0.5, true)])), ["f1|0"]);
});

test("un bloc proposé garde sa clé quand on le règle", async () => {
  assert.deepEqual(await montrer(vue([bloc("a1|dv", 1)])), await montrer(vue([bloc("m1|dv", 1.5)])));
});

test("deux révisions du même titre ont chacune leur clé", async () => {
  const r = (id) => ({ k: `${id}|ch. 2|0`, id, partie: "ch. 2", h: 0.25 });
  assert.deepEqual(await montrer(vue([], [r("dv"), r("ex")])), ["dv|ch. 2|0", "ex|ch. 2|0"]);
  assert.deepEqual(await montrer(vue([], [r("ex")])), ["ex|ch. 2|0"]);
});

test("après un geste ou un « Annuler », rien ne redessine la page plus tard", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await montrer(vue([bloc("a1|dv", 1)]));
  t.mock.timers.tick(3000);
  const avant = page.dessins;
  ecoutes["plan-change"]({ detail: vue([]) });
  assert.equal(page.dessins, avant + 1);
  t.mock.timers.tick(5000);
  assert.equal(page.dessins, avant + 1);
});
