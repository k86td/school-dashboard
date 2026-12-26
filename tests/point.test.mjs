// V2 : « Faire le point » et « Vérifier LearnHarness » (v2/ui/session/claude.js),
// chargés pour vrai. Un petit écran relit le HTML de la fiche ; Claude est simulé.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

// ---- Un petit écran : assez pour chercher un élément et le toucher ----
class Element {
  constructor(balise = "div", attributs = {}, parent = null) {
    Object.assign(this, { balise, parentElement: parent, enfants: [], ecoutes: {}, style: {}, texte: "", disabled: false });
    this.attributs = attributs;
    this.dataset = Object.fromEntries(
      Object.entries(attributs).filter(([k]) => k.startsWith("data-")).map(([k, v]) => [k.slice(5), v]),
    );
    this.value = attributs.value ?? "";
    this.classList = { toggle() {}, add() {}, remove() {} };
  }
  set innerHTML(html) {
    this.enfants = [];
    this.texte = "";
    let ici = this;
    for (const [, fin, balise, reste, texte] of html.matchAll(/<(\/?)([a-z0-9]+)((?:[^>"]|"[^"]*")*)>|([^<]+)/g)) {
      if (texte) ici.enfants.push(decoder(texte));
      else if (fin) ici = ici.parentElement;
      else {
        const attributs = {};
        for (const [, k, v] of reste.matchAll(/([a-z-]+)(?:="([^"]*)")?/g)) attributs[k] = decoder(v ?? "");
        const e = new Element(balise, attributs, ici);
        ici.enfants.push(e);
        if (!/^(input|br|path)$/.test(balise)) ici = e;
        else if (balise === "br") ici.enfants.push("\n");
      }
    }
    for (const c of this.querySelectorAll("textarea")) c.value = c.textContent;
  }
  get textContent() {
    return this.enfants.map((e) => e.textContent ?? e).join("");
  }
  set textContent(t) {
    this.enfants = [String(t)];
  }
  est(q) {
    return [...q.matchAll(/([.#]?)([\w-]+)|\[([\w-]+)(?:="([^"]*)")?\]/g)].every(([, genre, nom, attribut, valeur]) =>
      attribut
        ? attribut in this.attributs && (valeur === undefined || this.attributs[attribut] === valeur)
        : genre === "."
          ? this.attributs.class?.split(" ").includes(nom)
          : genre === "#"
            ? this.attributs.id === nom
            : this.balise === nom,
    );
  }
  tous() {
    return this.enfants.flatMap((e) => (e.tous ? [e, ...e.tous()] : []));
  }
  querySelectorAll(q) {
    const suite = q.split(" ");
    return this.tous().filter((e) => {
      if (!e.est(suite.at(-1))) return false;
      let p = e.parentElement;
      return suite.slice(0, -1).reverse().every((x) => {
        while (p && !p.est(x)) p = p.parentElement;
        return p;
      });
    });
  }
  querySelector(q) {
    return this.querySelectorAll(q)[0] ?? null;
  }
  addEventListener(nom, f) {
    (this.ecoutes[nom] ??= []).push(f);
  }
  jouer(nom, v = {}) {
    return Promise.all((this.ecoutes[nom] ?? []).map((f) => f({ target: this, preventDefault() {}, ...v })));
  }
  remove() {
    this.parentElement.enfants = this.parentElement.enfants.filter((e) => e !== this);
  }
  contains(e) {
    return this.tous().includes(e);
  }
  focus() {
    document.activeElement = this;
  }
  animate([de]) {
    mouvements.push(de.transform);
    return {};
  }
  append() {}
  showModal() {
    this.open = true;
  }
  close() {
    this.open = false;
    this.jouer("close");
  }
  getBoundingClientRect() {
    return {};
  }
  getClientRects() {
    return [];
  }
  setAttribute() {}
}
const decoder = (t) => t.replace(/&(amp|lt|gt|quot|#39);/g, (_, c) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" })[c]);

let mouvements = [];
const page = new Element("body");
page.innerHTML = '<div id="fiche"><h2 id="dt"></h2><button id="dx"></button><div id="db"></div></div>';
// Le reste de la page : n'importe quoi, vide.
const autres = new Map();
const chercher = (q) => {
  const e = page.querySelector(q);
  if (e || /^#(db |r[a-z]$|e[as]$|dq$)/.test(q)) return e;
  if (!autres.has(q)) {
    const x = new Element("div", { id: q });
    for (const k of ["firstElementChild", "lastElementChild", "nextElementSibling"]) x[k] = new Element();
    autres.set(q, x);
  }
  return autres.get(q);
};
const garde = {};
const messages = [];
Object.assign(globalThis, {
  document: Object.assign(new EventTarget(), {
    querySelector: chercher,
    querySelectorAll: (q) => page.querySelectorAll(q),
    getElementById: (id) => chercher(`#${id}`),
    createElement: () => new Element(),
    body: Object.assign(page, { dataset: { page: "aujourdhui" }, matches: () => false }),
    activeElement: null,
  }),
  matchMedia: () => ({ matches: false }),
  localStorage: { getItem: (k) => garde[k] ?? null, setItem: (k, v) => (garde[k] = v), removeItem: (k) => delete garde[k] },
  addEventListener() {},
  ResizeObserver: class { observe() {} },
  requestAnimationFrame() {},
  cancelAnimationFrame() {},
  setInterval() {},
  setTimeout: () => 0,
  innerWidth: 1000,
  innerHeight: 800,
  dateDuJour: () => "2027-01-20",
  avertir: (m) => messages.push(m),
});
globalThis.window = globalThis;

// ---- Le plan fictif ----
const partie = (nom, h, p = 0) => ({ nom, h, p });
const travail = (id, titre, d, parties) => ({ id, titre, d, c: 0, parties, total: 1, fait: parties[0].p, examen: false, actif: true });
const vueDe = () => ({
  aujourdhui: 20838, debut: 20836, aide_claude: true, cours: [{ sigle: "GEL-9999", court: "GEL" }], total: [3, 3],
  journees: Array.from({ length: 14 }, (_, k) => ({ d: 20836 + k, h: 0, min: 0, blocs: [], rappels: [], faits: [], manques: [], lus: [] })),
  travaux: [
    travail("prop", "Projet d'équipe : proposition", 20840, [partie("Avancer le projet", 6)]),
    travail("oral", "Projet d'équipe : présentation orale", 20917, [partie("Préparer la présentation", 4)]),
    travail("labo", "Laboratoire 1 : rapport", 20861, [partie("Faire le labo", 4.5)]),
    travail("exam", "Examen <intra>", 20880, [partie("Voir ch. 3", 3, 60), partie("Voir ch. 4", 5, 30)]),
  ],
});
let reponses = [];
let appels = [];
window.__TAURI__ = {
  core: {
    invoke: async (commande, args) => {
      appels.push([commande, args]);
      if (commande === "aide_disponible") return true;
      if (commande === "agir") return vueDe();
      if (!["raconter", "verifier_learnharness"].includes(commande)) return {};
      const r = await reponses.shift();
      if (typeof r === "string") throw r;
      return { parties: [], temps: [], questions: [], ...structuredClone(r) };
    },
  },
};
await import("../v2/ui/session/index.js");
const { recevoir } = await import("../v2/ui/session/etat.js");
recevoir(vueDe());
const { raconter, verifier } = await import("../v2/ui/session/claude.js");

const db = page.querySelector("#db");
const fiche = page.querySelector("#fiche");
const texte = () => db.textContent.replace(/\s+/g, " ").trim();
const titre = () => db.querySelector("#dq").textContent;
const fini = () => new Promise((ok) => setImmediate(ok));
const toucher = async (q) => {
  const b = db.querySelector(q);
  assert.ok(b, `${q} absent : ${texte()}`);
  b.jouer("click");
  await fini();
};
const taper = (q, valeur) => {
  db.querySelector(q).value = valeur;
  db.querySelector(q).jouer("input");
};
const demander = async (dit, ...r) => {
  reponses = r;
  raconter(20838);
  taper("#rt", dit);
  await toucher("#es");
};
const rendu = () => appels.findLast(([c]) => c === "agir")?.[1].action;

const FINI = { id: "labo", partie: "Faire le labo", p: 100, note: null };
const PROP = { id: "prop", partie: "Avancer le projet" };
const ORAL = { id: "oral", partie: "Préparer la présentation" };
const CH3 = { id: "exam", partie: "Voir ch. 3" };
const CH4 = { id: "exam", partie: "Voir ch. 4" };
const q = (texte, choix, plus) => ({ texte, choix, h: null, p: null, ...plus });
const LEQUEL = q("Quelle partie du projet ?", [PROP, ORAL], { h: 0.5 });

beforeEach(() => {
  appels = [];
  mouvements = [];
  if (fiche.open) fiche.close();
  for (const k in garde) delete garde[k];
});

test("écrire, attendre, puis voir ce que Claude a compris", async () => {
  await demander("Fini, et du projet.", { parties: [FINI], questions: [LEQUEL] }, { parties: [FINI] });
  assert.match(texte(), /Claude demande.*Quelle partie du projet/);
  taper("#rq", "La présentation");
  db.querySelector("#rp").jouer("click");
  assert.match(texte(), /Claude lit ton texte….*Fini, et du projet/);
  await fini();
  assert.match(appels.at(-1)[1].texte, /Ma réponse : La présentation$/);
  await toucher("#ro");
  assert.deepEqual(rendu().rendus, [{ id: "labo", parties: { "Faire le labo": 100 }, h: 0 }]);
  assert.deepEqual(garde, {}, "le texte est oublié une fois gardé");
});

test("une barre se tire par bonds de 5, au clavier par 1 ; enlever se défait", async () => {
  await demander("Fini.", { parties: [FINI, { ...CH3, p: 80, note: "Alex" }], temps: [["exam", 1]] });
  assert.match(texte(), /Voir ch. 3 ?60 → 80 %.*Examen <intra> · Alex · 1 h notées/);
  const curseur = db.querySelectorAll(".gli")[1].querySelector("input");
  curseur.jouer("pointerdown");
  curseur.value = "72";
  curseur.jouer("input");
  assert.equal(db.querySelector('[data-e="1"]').textContent, "60 → 70 %");
  curseur.jouer("pointerup");
  curseur.value = "60";
  curseur.jouer("input");
  assert.equal(db.querySelector('[data-e="1"]').textContent, "60 %, inchangé");
  curseur.value = "71";
  curseur.jouer("input");
  const plein = db.querySelectorAll(".plein")[1].style.width;
  assert.deepEqual([plein, db.querySelectorAll(".plus")[1].style.width], ["60%", "11%"]);
  await toucher('[data-o="0"]');
  assert.equal(document.activeElement.textContent, "Remettre");
  assert.equal(db.querySelectorAll(".gli").length, 1);
  await toucher('[data-o="1"]');
  assert.equal(db.querySelector("#ro").disabled, true, "rien à garder");
  await toucher('[data-o="1"]');
  await toucher("#ro");
  assert.deepEqual(rendu().rendus, [{ id: "exam", parties: { "Voir ch. 3": 71 }, h: 1 }]);
});

test("une barre lâchée garde le % montré, pour le clavier", async () => {
  await demander("Fini.", { parties: [{ ...CH3, p: 97 }] });
  const curseur = db.querySelector(".gli input");
  curseur.jouer("pointerdown");
  curseur.jouer("pointerup");
  assert.equal(+curseur.value, 97, "touchée sans la tirer, elle ne bouge pas");
  curseur.jouer("pointerdown");
  curseur.value = "72";
  curseur.jouer("input");
  curseur.jouer("pointerup");
  curseur.jouer("change");
  assert.equal(+curseur.value, 70);
});

test("Claude qui échoue ramène au texte, avec la raison", async () => {
  await demander("Bonjour.", "Claude Code n'a pas pu répondre.");
  assert.equal(db.querySelector("#rt").value, "Bonjour.");
  assert.match(texte(), /n'a pas pu répondre/);
  taper("#rt", " ");
  await toucher("#es");
  assert.equal(appels.length, 1, "un texte vide n'est pas envoyé");
  taper("#rt", "Bof.");
  reponses = [{}];
  await toucher("#es");
  assert.match(texte(), /n'a reconnu aucune partie/);
  await toucher("#rr");
  assert.equal(db.querySelector("#rt").value, "Bof.");
});

test("fermer pendant l'attente ne rouvre rien et garde le texte", async () => {
  for (const issue of [{ parties: [FINI] }, "Trop long."]) {
    let repondre;
    await demander("Je ferme.", new Promise((ok) => (repondre = ok)));
    fiche.close();
    const avant = texte();
    repondre(issue);
    await fini();
    assert.equal(texte(), avant);
  }
  raconter(20837);
  assert.equal(titre(), "Qu'est-ce qui a avancé mardi 19 janvier ?");
  assert.equal(db.querySelector("#rt").value, "Je ferme.");
});

test("vérifier LearnHarness : même bilan, ou rien à changer, ou réessayer", async () => {
  reponses = ["Rien à vérifier.", { parties: [{ ...CH4, p: 80, note: "PWM ratée" }] }, {}];
  verifier();
  assert.match(texte(), /Claude regarde tes questions/);
  await fini();
  assert.match(texte(), /Rien à vérifier/);
  await toucher("#es");
  assert.match(texte(), /Ce que tu maîtrises.*30 → 80 %.*PWM ratée/);
  assert.equal(db.querySelector("#rr"), null);
  await toucher("#ro");
  assert.equal(rendu().note, "Vérifié avec Claude.");
  verifier();
  await fini();
  assert.equal(titre(), "Rien à changer");
  await toucher("#ea");
  assert.equal(fiche.open, false);
});
