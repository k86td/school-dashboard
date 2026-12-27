// V2 : glisser un bloc de la semaine (v2/ui/session/semaine.js), chargé pour
// vrai avec un écran vide. Chaque dessin refait les blocs, comme dans l'app.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

const classes = () => ({ add() {}, remove() {}, toggle() {}, contains: () => false });
const copies = new Set();
let joues = [];
let dessins = 0;

// Un bloc de la semaine, à sa place : une colonne fait 100 de large.
function faireBloc(d, k, c, m, famille) {
  const ecoutes = {};
  // Le bloc posé par toi est plus haut, pour voir que son bas compte.
  const haut = k === "m1" ? 60 : 40;
  const style = { setProperty: (n, v) => (style[n] = v), removeProperty: (n) => delete style[n] };
  const bloc = {
    dataset: { k, c, m, famille },
    style,
    ecoutes,
    offsetWidth: 90,
    offsetHeight: 40,
    getBoundingClientRect: () => {
      const [x, y] = style.transform?.match(/-?[\d.]+/g)?.map(Number) ?? [0, 0];
      return { left: 100 * (d - LUNDI) + 5 + x, top: 200 - haut + y, bottom: 200 + y, width: 90, height: haut };
    },
    getAnimations: () => [],
    animate: ([de]) => joues.push([k, de.transform]) && {},
    closest: () => ({ dataset: { d } }),
    addEventListener: (n, f) => (ecoutes[n] = f),
    removeEventListener: (n) => delete ecoutes[n],
    setPointerCapture: () => (capture = bloc),
    cloneNode() {
      const copie = { dataset: {}, removeAttribute() {}, querySelectorAll: () => [], style: { ...style }, animate: () => ({}), classList: classes(), remove: () => copies.delete(copie) };
      copie.getBoundingClientRect = () => ({ left: parseFloat(copie.style.left), bottom: parseFloat(copie.style.top) + 40 });
      return copie;
    },
  };
  return bloc;
}

let blocs = [];
let capture = null;
let colonnes = [];
const lireLaSemaine = (html) => {
  dessins++;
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
    for (const [, ...b] of contenu.matchAll(/data-k="([^"]*)" data-c="([^"]*)" data-m="([^"]*)" data-famille="([^"]*)"/g)) {
      blocs.push(faireBloc(d, ...b));
    }
  }
};
const chercher = (q) => ({ ".bl": blocs, ".cj": colonnes, "[data-m]": blocs.filter((b) => b.dataset.m != null) })[q] ?? [];

// Le reste de l'écran accepte tout et ne fait rien.
const elements = new Map();
function element(q) {
  if (q === ".cj") return colonnes[0];
  if (!elements.has(q)) {
    const el = { style: {}, dataset: {}, classList: classes(), hidden: q.startsWith("#page-"), open: false };
    Object.assign(el, { getBoundingClientRect: () => ({}), querySelectorAll: q === "#gauche" ? () => [] : chercher, setPointerCapture() {}, getClientRects: () => [1] });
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
const body = { append() {}, classList: classes(), dataset: { page: "session" }, matches: () => false };
Object.assign(globalThis, {
  document: Object.assign(new EventTarget(), { querySelector: element, querySelectorAll: chercher, body }),
  matchMedia: () => ({ matches: false }),
  getComputedStyle: () => ({ visibility: "visible" }),
  localStorage: { getItem: () => null },
  addEventListener: fenetre.addEventListener.bind(fenetre),
  ResizeObserver: class { observe() {} },
  setInterval() {},
  requestAnimationFrame() {},
  cancelAnimationFrame() {},
  innerWidth: 1000,
  innerHeight: 800,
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
let reponse = null;
let gardee = vueAvec(["f1"], ["a1"]);
window.__TAURI__ = {
  core: {
    invoke: async (commande, { action } = {}) => {
      if (commande === "session") return { vue: gardee, avis: [], a_relier: [], cours: [] };
      if (commande !== "agir") return gardee;
      actions.push(action);
      if (reponse instanceof Error) throw reponse;
      return reponse ?? gardee;
    },
  },
};
// Les pages sont cachées : seule la semaine se dessine, quand le test le veut.
await import("../v2/ui/session/index.js");
const { recevoir, ui } = await import("../v2/ui/session/etat.js");
const { glisserLesBlocs, semaine } = await import("../v2/ui/session/semaine.js");
const { ouvrirRetention } = await import("../v2/ui/session/revisions.js");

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
  reponse = null;
  ui.jour = MERCREDI;
  element("#page-session").hidden = true;
  redessiner();
  joues = [];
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

test("un bloc lâché attend sa place là où on l'a lâché", () => {
  prendre("f1", 250);
  pointeur("pointermove", 150);
  pointeur("pointerup", 150);
  // Lâché à 150 : l'image va de 105 à 195, son bas est à 70. Le bloc est à 205, son bas à 200.
  assert.equal(blocs.find((b) => b.dataset.k === "f1").style.transform, "translate(-100px, -130px)");
});

test("un bloc qui n'est pas déplacé retourne à sa place", () => {
  prendre("f1", 250);
  pointeur("pointermove", 350);
  pointeur("pointerup", 350);
  assert.equal(blocs.find((b) => b.dataset.k === "f1").style.transform, undefined);
});

test("lâché sur un jour qui a déjà ce travail, c'est le bloc lâché qu'on suit", () => {
  const v = vueAvec([], ["a1"]);
  v.journees[5].blocs = [{ k: "a2", id: "tp", h: 1, b: 1, quoi: [] }];
  redessiner(v);
  prendre("a1", 450);
  pointeur("pointermove", 550);
  pointeur("pointerup", 550);
  assert.deepEqual(blocs.map((b) => [b.dataset.k, b.dataset.m]), [["a1", `${LUNDI + 5}|tp`], ["a2", undefined]]);
});

// Glisse un bloc avec la page à l'écran, et attend la réponse.
async function deposer(k, de, a) {
  element("#page-session").hidden = false;
  prendre(k, de);
  pointeur("pointermove", a);
  pointeur("pointerup", a);
  await new Promise(setImmediate);
}
const auJour = (d, k) => {
  const v = vueAvec(["f1"], []);
  v.journees[d].blocs = [{ k, id: "tp", h: 1, b: 1, moi: true, quoi: [] }];
  return v;
};

test("un bloc déplacé glisse de là où on l'a lâché à son nouveau jour, et les autres restent", async () => {
  reponse = auJour(5, "m1");
  await deposer("a1", 450, 550);
  // Lâché à 550 : à 5 de sa place en largeur, 130 trop haut.
  assert.deepEqual(joues, [["m1", "translate(0px, -130px)"]]);
});

test("un dépôt que l'app refuse retourne à sa place en glissant, sans redessiner", async () => {
  dessins = 0;
  await deposer("f1", 250, 350);
  assert.deepEqual([joues, dessins], [[["f1", "translate(100px, -130px)"]], 0]);
});

test("un dépôt qui échoue aussi", async () => {
  reponse = Error("pas de place");
  await deposer("a1", 450, 550);
  assert.deepEqual([joues, message], [[["a1", "translate(100px, -130px)"]], "Error: pas de place"]);
});

test("une autre semaine s'affiche sans mouvement", () => {
  ui.jour = LUNDI + 7;
  glisserLesBlocs(() => redessiner(auJour(1, "a1")));
  assert.deepEqual(joues, []);
});

test("après « Annuler », rien ne se redessine tout seul", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await deposer("a1", 450, 550);
  document.dispatchEvent(Object.assign(new Event("plan-change"), { detail: gardee }));
  dessins = 0;
  t.mock.timers.tick(4000);
  assert.equal(dessins, 0);
});

test("un bloc repris avant la réponse suit encore le doigt", () => {
  prendre("a1", 450);
  pointeur("pointermove", 550);
  pointeur("pointerup", 550);
  prendre("a1", 550);
  pointeur("pointermove", 350);
  assert.equal([...copies][0].style.transform, "");
  delete blocs.find((b) => b.dataset.k === "a1").dataset.m;
  pointeur("pointerup", 550);
  assert.equal(actions.length, 2);
});

test("un bloc proposé garde sa clé de mouvement quand on le règle, et sa famille quand il change de jour", () => {
  const html = (k, d) => {
    const v = vueAvec([], []);
    v.journees[d].blocs = [{ k, id: "tp", h: 1, b: 1, moi: k.startsWith("m"), quoi: [] }];
    redessiner(v);
    return element("#s7").innerHTML.match(/data-m="[^"]*" data-famille="[^"]*"/)[0];
  };
  assert.equal(html("a1|tp", 4), html("m1|tp", 4));
  assert.notEqual(html("a1|tp", 4), html("m2|tp", 5));
  assert.equal(html("a1|tp", 4).split(" ")[1], html("m2|tp", 5).split(" ")[1]);
});

test("la fiche des révisions courtes n'ajoute pas un jour que tu n'as pas réglé", () => {
  const v = vueAvec([], []);
  v.retention = { active: true, h: 0.25, ecarts: [7, 21] };
  recevoir(v);
  ouvrirRetention();
  assert.deepEqual([...element("#db").innerHTML.matchAll(/data-n="\d" value="(\d*)"/g)].map((m) => m[1]), ["7", "21", ""]);
});
