// V2 : pendant un geste, ce qu'on tire se dessine à chaque pas, et le reste
// quelques fois par seconde (v2/ui/session/index.js), avec un écran vide.
import assert from "node:assert/strict";
import { test } from "node:test";

const dessins = [];
const elements = new Map();
function element(q) {
  if (!elements.has(q)) {
    const el = { style: {}, dataset: {}, classList: { toggle() {} }, hidden: false, clientWidth: 1000, clientHeight: 290 };
    Object.assign(el, { getBoundingClientRect: () => ({ left: 0, bottom: 999, width: 100 }), querySelectorAll: () => [] });
    elements.set(q, new Proxy(el, {
      set: (o, k, v) => {
        if (k === "innerHTML") dessins.push(q);
        o[k] = v;
        return true;
      },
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
globalThis.window = { ...globalThis, __TAURI__: { core: { invoke: () => new Promise(() => {}) } }, addEventListener() {} };

const LUNDI = 20836;
const jour = (d) => ({ d: LUNDI + d, h: 1, min: 0, blocs: [], rappels: [], faits: [], manques: [], lus: [] });
const travail = { id: "tp", c: 0, titre: "TP", actif: true, d: LUNDI + 20, parties: [], fait: 0, reste: 5, total: 5 };
function vueDe(couches, retard) {
  const total = couches[0].map((_, w) => couches.reduce((s, c) => s + c[w], 0));
  const journees = total.flatMap((_, w) => [0, 1, 2, 3, 4, 5, 6].map((d) => jour(7 * w + d)));
  return {
    total, couches, retard, journees, minimum: total, tirees: [], w0: 1, max: 10, retard_total: 0, debut: LUNDI,
    aujourdhui: LUNDI + 9, vu: true, retention: { active: true, h: 0.25 }, travaux: [travail],
    cours: couches.map((_, n) => ({ sigle: `GEL-999${n}`, court: "GEL", actif: true })),
  };
}

const { dessinerApercu } = await import("../v2/ui/session/index.js");
const { recevoir } = await import("../v2/ui/session/etat.js");
const { poserTire } = await import("../v2/ui/session/vague.js");
recevoir(vueDe([[3, 5, 2, 8]], [0, 0, 0, 0]));

// Les dessins de la vague et de la semaine pendant `faire`.
const VAGUE = "#mer-svg";
const SEMAINE = "#s7";
const pendant = (faire) => {
  dessins.length = 0;
  faire();
  return [VAGUE, SEMAINE].map((q) => dessins.filter((d) => d === q).length);
};
const pas = (n) => () => {
  for (let i = 0; i < n; i++) dessinerApercu();
};
const attendre = (ms) => new Promise((ok) => setTimeout(ok, ms));

for (const [quoi, vague, attendu] of [
  ["la vague", true, [5, 1]],
  ["une journée", false, [1, 5]],
]) {
  test(`tirer ${quoi} la dessine à chaque pas, et le reste une fois sur ce moment`, async () => {
    await attendre(160);
    poserTire({ vague });
    assert.deepEqual(pendant(pas(5)), attendu);
    poserTire(null);
  });
}

test("le reste rattrape quand le doigt s'arrête, mais plus rien après avoir lâché", async () => {
  await attendre(160);
  poserTire({ vague: true });
  pas(3)();
  dessins.length = 0;
  await attendre(200);
  assert.ok(dessins.includes(SEMAINE));
  await attendre(160);
  pas(3)();
  poserTire(null);
  dessins.length = 0;
  await attendre(200);
  assert.deepEqual(dessins, []);
});

test("un aperçu sans rien tirer (un curseur, une fiche) dessine toujours tout", () => {
  poserTire(null);
  assert.deepEqual(pendant(pas(3)), [3, 3]);
});
