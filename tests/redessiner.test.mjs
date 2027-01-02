// V2 : l'écran ne se redessine pas quand rien n'a changé. Les vrais fichiers de
// v2/ui, avec un écran vide qui compte les dessins.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, test } from "node:test";
import { runInThisContext } from "node:vm";

const dessins = {};
const journal = [];
const elements = new Map();
function element(q = "nouveau") {
  if (elements.has(q)) return elements.get(q);
  const el = {
    style: {}, dataset: {}, classList: { toggle() {}, add() {}, remove() {} }, children: [],
    hidden: q === "#fiche", open: false, clientWidth: 1000, clientHeight: 290,
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 0, bottom: q === "#mer" ? bas : 0, width: 100, height: 100 }),
    querySelector: (x) => element(`${q} ${x}`),
    querySelectorAll: () => [],
    getClientRects: () => [],
    append: (...x) => journal.push(...x.map(() => "ajout")),
  };
  const fait = new Proxy(el, {
    get(o, k) {
      if (k === "offsetWidth") journal.push("mesure");
      if (k === "offsetWidth" || k === "offsetHeight") return 80;
      if (/ElementChild$|parentElement/.test(k)) return element(`${q}>${k}`);
      return k in o ? o[k] : () => null;
    },
    set(o, k, v) {
      o[k] = v;
      if (k === "innerHTML") dessins[q] = (dessins[q] ?? 0) + 1;
      return true;
    },
  });
  if (q !== "nouveau") elements.set(q, fait);
  return fait;
}
const parId = (id) => element(`#${id}`);

let bas = 1000;
let images = [];
const fenetre = new EventTarget();
const page = new EventTarget();
Object.assign(globalThis, {
  document: Object.assign(page, {
    querySelector: element, querySelectorAll: () => [], getElementById: parId, createElement: () => element(),
    body: { classList: { toggle() {} }, dataset: { page: "session" }, matches: () => false, append() {} },
  }),
  matchMedia: () => ({ matches: false }),
  localStorage: { getItem: () => null },
  addEventListener: fenetre.addEventListener.bind(fenetre),
  ResizeObserver: class { observe() {} },
  requestAnimationFrame: (f) => images.push(f),
  cancelAnimationFrame: () => (images = []),
  setInterval() {},
  innerWidth: 1000,
  innerHeight: 800,
  dateDuJour: () => "2027-01-20",
  avertir() {},
  Option: class {},
});
globalThis.window = globalThis;

const LUNDI = 20836;
const jour = (d) => ({ d: LUNDI + d, h: 0, min: 0, blocs: [], rappels: [], faits: [], manques: [], lus: [] });
const examen = (id, d) => ({
  id, c: 0, titre: id, etiquette: id, examen: true, actif: true, d: LUNDI + d, parties: [], fait: 0, reste: 5, total: 5,
});
const vueDe = (heures) => ({
  total: heures, couches: [heures], retard: [0, 0], minimum: [0, 0], tirees: [], w0: 0, max: 10, retard_total: 0,
  debut: LUNDI, aujourdhui: LUNDI + 2, vu: true, retention: { active: true, h: 0.25 },
  cours: [{ sigle: "GEL-9999", court: "GEL", actif: true }], travaux: [examen("Intra", 8), examen("Final", 12)],
  journees: Array.from({ length: 14 }, (_, d) => jour(d)),
});

let heures = [3, 5];
let claude = false;
let organiser = { documents: [], cours: [], google_connecte: false };
window.__TAURI__ = {
  core: {
    invoke: async (commande) =>
      ({
        session: { vue: vueDe(heures), avis: [], a_relier: [], cours: [] },
        organiser: structuredClone(organiser),
        aide_disponible: claude,
        agir: vueDe(heures),
      })[commande],
  },
};
await import("../v2/ui/session/index.js");
const { petite, vagues } = await import("../v2/ui/session/vague.js");
const { agir, recevoir, ui } = await import("../v2/ui/session/etat.js");
const { ouvrir: ouvrirUneFiche } = await import("../v2/ui/session/fiches.js");
const fini = () => new Promise((ok) => setTimeout(ok, 5));
const ouvrir = () => {
  document.dispatchEvent(new Event("ouvrir-session"));
  return fini();
};
const VAGUE = "#mer-svg";
const PETITE = "#mini>firstElementChild";

beforeEach(async () => {
  bas = 1000;
  heures = [3, 5];
  await ouvrir();
  for (const f of images.splice(0)) f(performance.now() + 1000);
  for (const q in dessins) dessins[q] = 0;
  journal.length = 0;
});

test("la vague ne s'anime pas quand sa forme n'a pas changé", () => {
  recevoir(vueDe([3, 5]));
  vagues();
  assert.equal(dessins[VAGUE], 1);
  assert.equal(images.length, 0);
});

test("la vague glisse encore vers une nouvelle forme", () => {
  recevoir(vueDe([3, 8]));
  vagues();
  assert.equal(images.length, 1);
});

test("ouvrir Session sans rien de neuf dessine le plan une fois, pas deux", async () => {
  await ouvrir();
  assert.equal(dessins["#plan"], 1);
  assert.equal(dessins["#autour"], 1, "les avis se refont toujours : leur bouton peut être bloqué");
});

test("ouvrir Session avec du neuf le montre", async () => {
  heures = [3, 9];
  await ouvrir();
  assert.equal(dessins["#plan"], 2);
});

test("à minuit, la journée choisie revient à aujourd'hui, à l'écran aussi", async () => {
  // Le plan du nouveau jour est déjà lu ; la page l'apprend en revenant devant.
  ui.jour = null;
  fenetre.dispatchEvent(new Event("focus"));
  await fini();
  assert.equal(ui.jour, LUNDI + 2);
  assert.equal(dessins["#jour"], 1);
});

test("la petite vague n'est copiée que si la grande a changé", () => {
  bas = 0;
  petite();
  const avant = dessins[PETITE];
  const texte = dessins["#mini>lastElementChild"];
  petite();
  petite();
  assert.equal(dessins[PETITE], avant);
  assert.equal(dessins["#mini>lastElementChild"], texte, "rien ne se refait en défilant");
  recevoir(vueDe([3, 7]));
  vagues(true);
  assert.equal(dessins[PETITE], avant + 1);
});

test("les noms des examens se mesurent tous d'un coup", async () => {
  await ouvrir();
  const depuis = journal.indexOf("mesure");
  assert.ok(depuis > 0);
  assert.deepEqual(journal.slice(depuis, depuis + 2), ["mesure", "mesure"]);
});

test("Organiser ne se refait que si un document a changé, et suit une analyse en cours", async () => {
  parId("page-organiser").hidden = false;
  const minuteries = [];
  const vraie = globalThis.setTimeout;
  globalThis.setTimeout = (f, ms) => (ms === 3000 ? minuteries.push(f) : vraie(f, ms));
  let refaits = 0;
  parId("documents").replaceChildren = () => refaits++;
  parId("depot-cours").replaceChildren = () => {};
  globalThis.montrerLesCours = () => {};
  runInThisContext(`const { invoke } = window.__TAURI__.core;${readFileSync(new URL("../v2/ui/organiser.js", import.meta.url), "utf8")}`);
  const afficher = async () => {
    await runInThisContext("afficherOrganiser()");
  };
  await afficher();
  await afficher();
  assert.equal(refaits, 1);
  organiser = { ...organiser, documents: [{ id: "a", nom: "plan.pdf", etat: "en_cours", propositions: [] }] };
  await afficher();
  await afficher();
  globalThis.setTimeout = vraie;
  assert.equal(refaits, 2);
  assert.equal(minuteries.length, 2);
});

test("une fiche ouverte se refait après un geste, jamais en arrière-plan : on y écrit peut-être", async (t) => {
  const vraie = globalThis.setTimeout;
  t.after(() => (globalThis.setTimeout = vraie));
  const minuteries = [];
  globalThis.setTimeout = (f, ms) => (ms === 3200 ? minuteries.push(f) : vraie(f, ms));
  // Claude Code est trouvé alors que la fiche est déjà ouverte.
  claude = new Promise((ok) => vraie(ok, 20, true));
  document.dispatchEvent(new Event("ouvrir-session"));
  await fini();
  let refaite = 0;
  ouvrirUneFiche(() => refaite++);
  await claude;
  await fini();
  assert.equal(dessins["#plan"], 2, "le plan montre l'aide de Claude");
  assert.equal(refaite, 1);
  await agir({ type: "pourcent" });
  assert.equal(refaite, 2);
  // La vague d'avant s'efface, 3,2 s après le geste.
  const vague = dessins[VAGUE];
  for (const f of minuteries) f();
  assert.ok(dessins[VAGUE] > vague);
  assert.equal(refaite, 2);
});
