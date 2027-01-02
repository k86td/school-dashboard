// V2 : le dessin de la vague et des blocs (v2/ui/session), avec un écran vide.
import assert from "node:assert/strict";
import { test } from "node:test";

const elements = new Map();
function element(q) {
  if (!elements.has(q)) {
    const el = { style: {}, dataset: {}, classList: { toggle() {} }, hidden: q.startsWith("#page-"), clientWidth: 1000, clientHeight: 290 };
    Object.assign(el, { getBoundingClientRect: () => ({ left: 0, bottom: 999, width: 100 }), querySelectorAll: () => [] });
    elements.set(q, new Proxy(el, {
      get: (o, k) => (k in o ? o[k] : /ElementChild$/.test(String(k)) ? element(`${q}>`) : () => null),
    }));
  }
  return elements.get(q);
}
Object.assign(globalThis, {
  document: {
    querySelector: element, querySelectorAll: () => [], addEventListener() {},
    body: { classList: { toggle() {} }, dataset: { page: "session" }, matches: () => false },
  },
  matchMedia: () => ({ matches: false }),
  localStorage: { getItem: () => null },
  addEventListener() {},
  ResizeObserver: class { observe() {} },
  cancelAnimationFrame() {},
  setInterval() {},
  innerWidth: 1000,
  dateDuJour: () => "2027-01-27",
  avertir() {},
});
globalThis.window = { ...globalThis, __TAURI__: { core: { invoke: async () => null } }, addEventListener() {} };

const LUNDI = 20836;
const jour = (d) => ({ d: LUNDI + d, h: 1, min: 0, blocs: [], rappels: [], faits: [], manques: [], lus: [] });
const travail = { id: "tp", c: 0, titre: "TP", actif: true, d: LUNDI + 20, parties: [], fait: 0, reste: 5, total: 5 };
function vueDe(couches, retard) {
  const total = couches[0].map((_, w) => couches.reduce((s, c) => s + c[w], 0));
  const journees = total.flatMap((_, w) => [0, 1, 2, 3, 4, 5, 6].map((d) => jour(7 * w + d)));
  journees[9].blocs = [{ k: "a", id: "tp", h: 1 }, { k: "b", id: "tp", h: 1, moi: true }];
  journees[8].manques = [{ k: "m", id: "tp", h: 1 }];
  return {
    total, couches, retard, journees, minimum: total, tirees: [], w0: 1, max: 10, retard_total: 0, debut: LUNDI,
    aujourdhui: LUNDI + 9, vu: true, retention: { active: true, h: 0.25 }, travaux: [travail],
    cours: couches.map((_, n) => ({ sigle: `GEL-999${n}`, court: "GEL", actif: true })),
  };
}

await import("../v2/ui/session/index.js");
const { poserFantome, recevoir } = await import("../v2/ui/session/etat.js");
const { vagues } = await import("../v2/ui/session/vague.js");
const { semaine } = await import("../v2/ui/session/semaine.js");

test("la vague a une bande par cours, son retard et la vague d'avant, en peu de points", () => {
  recevoir(vueDe([[3, 5, 2, 8], [1, 0, 4, 0]], [0, 2, 0, 0]));
  poserFantome();
  recevoir(vueDe([[3, 9, 2, 8], [1, 0, 4, 0]], [0, 2, 0, 0]));
  vagues(true);
  const svg = element("#mer-svg").innerHTML;
  const traces = [...svg.matchAll(/ d="(M[^"]*C[^"]*)"/g)].map((m) => m[1]);
  // Deux cours, dessinés avant et après aujourd'hui, le retard, puis la vague d'avant.
  assert.equal(traces.length, 6);
  assert.ok(!/NaN|undefined/.test(svg));
  // Quatre semaines : six morceaux par bord, au lieu de quarante droites.
  assert.deepEqual(traces.map((t) => t.match(/C/g).length), [12, 12, 12, 12, 12, 6]);
});

test("un bloc proposé ou pas noté a son contour en tirets, un bloc réglé par toi non", () => {
  semaine();
  const bloc = (k) => new RegExp(`data-k="${k}"[^]*?</button>`).exec(element("#s7").innerHTML)[0];
  assert.match(bloc("a"), /class="tirets"/);
  assert.match(bloc("m"), /class="tirets"/);
  assert.doesNotMatch(bloc("b"), /class="tirets"/);
});
