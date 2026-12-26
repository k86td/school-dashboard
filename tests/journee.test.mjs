// V2 : la journée de « Session » (v2/ui/session/journee.js), chargée pour vrai
// avec un écran vide. Ses cartes gardent leur clé, pour glisser après un geste.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

// Un élément qui accepte tout ; `enfants` : ce que chaque sélecteur trouve.
let enfants = {};
const elements = new Map();
function element(q) {
  if (!elements.has(q)) {
    const el = { innerHTML: "", style: {}, dataset: {}, classList: { toggle() {} }, value: "1", hidden: q !== "#page-session", open: false, addEventListener: (n, f) => (el[n] = f) };
    Object.assign(el, { getBoundingClientRect: () => ({}), getClientRects: () => (glisse.push(q), []), querySelectorAll: (s) => enfants[s] ?? [], querySelector: (s) => element(`${q} ${s}`) });
    elements.set(q, new Proxy(el, {
      get: (o, k) => (k in o ? o[k] : /ElementChild$|parentElement/.test(k) ? element(`${q}>${k}`) : () => null),
    }));
  }
  return elements.get(q);
}
let glisse = [];
const body = { append() {}, classList: { toggle() {} }, dataset: { page: "session" }, matches: () => false };
Object.assign(globalThis, {
  document: { querySelector: element, querySelectorAll: () => [], addEventListener() {}, body },
  matchMedia: () => ({ matches: false }),
  localStorage: { getItem: () => null },
  addEventListener() {},
  ResizeObserver: class { observe() {} },
  setInterval() {},
  requestAnimationFrame() {},
  cancelAnimationFrame() {},
  innerWidth: 1000,
  innerHeight: 800,
  dateDuJour: () => "2027-01-20",
  avertir() {},
});
globalThis.window = globalThis;

const AUJ = 20838;
const travail = (id) => ({ id, c: 0, titre: id, actif: true, d: AUJ + 9, urgence: 1, fait: 0, reste: 5, total: 5, poids: 5, parties: [] });
const bloc = (k, plus) => ({ k, id: "tp", h: 1, b: 1, de: 0, a: 20, max: 4, mode: "h", quoi: [], ...plus });
const rappel = (k, partie) => ({ k, id: "ex", partie, h: 0.25, due: AUJ, ecart: 2 });
const vueDe = (jour, d = AUJ) => ({
  total: [3], couches: [[3]], retard: [0], minimum: [0], tirees: [], w0: 0, max: 10, retard_total: 0, debut: AUJ - 2, aujourdhui: AUJ,
  vu: true, retention: { active: true, h: 0.25 }, cours: [{ sigle: "GEL-9999", court: "GEL", actif: true }], travaux: [travail("tp"), travail("ex")],
  journees: [0, 1, 2, 3, 4, 5, 6].map((k) => ({
    d: AUJ - 2 + k, h: 0, min: 0, blocs: [], rappels: [], faits: [], manques: [], lus: [], ...(AUJ - 2 + k === d && jour),
  })),
});
let reponse = null;
const actions = [];
window.__TAURI__ = {
  core: { invoke: async (c, { action } = {}) => (c === "agir" ? (actions.push(action), reponse) : c === "essayer_action" ? reponse : c === "session" ? { vue: vueDe({}), avis: [], a_relier: [], cours: [] } : null) },
};
await import("../v2/ui/session/index.js");
const { agir, recevoir, ui } = await import("../v2/ui/session/etat.js");
const { glisserLaJournee, journee } = await import("../v2/ui/session/journee.js");
const { modifierLeBloc } = await import("../v2/ui/session/blocs.js");
await new Promise((ok) => setTimeout(ok, 5));

// Les marques de la journée : clé et famille, dans l'ordre.
const marques = (jour, d = AUJ) => {
  recevoir(vueDe(jour, d));
  ui.jour = d;
  journee();
  return new Map([...element("#jour").innerHTML.matchAll(/data-m="([^"]*)"(?: data-famille="([^"]*)")?/g)].map((m) => [m[1], m[2]]));
};
beforeEach(() => {
  enfants = {};
  actions.length = 0;
});

test("chaque élément de la journée a sa propre clé", () => {
  marques({
    h: 3,
    reglee: true,
    faits: [{ k: "s1", id: "tp", h: 1, avances: [] }, { k: "s2", id: "ex", h: 0.25, rappel: "Voir ch. 1", avances: [] }],
    blocs: [bloc("a1|tp"), bloc("f1|0", { ferme: true })],
    manques: [{ k: "n1", id: "tp", h: 1 }],
    rappels: [rappel("ex|Voir ch. 1|2", "Voir ch. 1"), rappel("ex|Voir ch. 1|7", "Voir ch. 1")],
    lus: [{ id: "tp", partie: "Voir ch. 1", de: 0, a: 50 }],
  });
  const cles = [...element("#jour").innerHTML.matchAll(/data-m="([^"]*)"/g)].map((m) => m[1]);
  assert.equal(cles.length, 16);
  assert.equal(new Set(cles).size, 16, cles.join());
});

test("une carte garde sa clé quand on la règle, et sa famille quand elle est faite ou oubliée", () => {
  assert.equal(marques({ blocs: [bloc("a1|tp")] }).get("tp"), "t|tp");
  assert.equal(marques({ blocs: [bloc("m1|tp", { h: 2, moi: true })] }).get("tp"), "t|tp");
  assert.equal(marques({ faits: [{ k: "s1", id: "tp", h: 1, avances: [] }] }).get("s1"), "t|tp");
  assert.equal(marques({ manques: [{ k: "n1", id: "tp", h: 1 }] }, AUJ - 1).get("n1"), "t|tp");
});

test("une révision garde sa famille quand elle est faite", () => {
  const avant = marques({ rappels: [rappel("ex|Voir ch. 1|2", "Voir ch. 1")] }).get("ex|Voir ch. 1|2");
  assert.equal(avant, "r|ex|Voir ch. 1");
  assert.equal(marques({ faits: [{ k: "s2", id: "ex", h: 0.25, rappel: "Voir ch. 1", avances: [] }] }).get("s2"), avant);
});

test("un geste fait glisser la journée affichée", async () => {
  marques({ blocs: [bloc("a1|tp")] });
  reponse = vueDe({});
  glisse = [];
  assert.equal(await agir({ type: "enlever" }), true);
  assert.ok(glisse.includes("#gauche"));
});

test("un autre jour s'affiche sans mouvement", () => {
  marques({});
  ui.jour = AUJ + 1;
  glisse = [];
  let dessins = 0;
  glisserLaJournee(() => dessins++);
  assert.deepEqual([glisse, dessins], [[], 1]);
});

test("« % » et « Temps » changent encore la façon de viser, dans la journée et dans la fiche", async () => {
  const boutons = ["h", "p"].map((mode) => Object.assign(element(`bouton ${mode}`), { dataset: { mode } }));
  const carte = element("carte");
  carte.dataset.b = "0";
  enfants = { "[data-b]": [carte], "[data-mode]": boutons };
  const b = bloc("a1|tp");
  reponse = vueDe({ blocs: [b] });
  marques({ blocs: [b] });
  boutons[0].click();
  boutons[1].click();
  await new Promise(setImmediate);
  assert.deepEqual(actions, [{ type: "bloc", d: AUJ, k: "a1|tp", mode: "p", v: 20 }]);
  reponse = vueDe({ blocs: [bloc("m1|tp", { moi: true, vise: 20 })] });
  modifierLeBloc(AUJ, b);
  await new Promise(setImmediate);
  boutons[1].click();
  await new Promise(setImmediate);
  assert.match(element("#db").innerHTML, /data-mode="p" aria-pressed="true"/);
});
