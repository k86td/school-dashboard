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
const { estimer, etiquettes, raconter, verifier } = await import("../v2/ui/session/claude.js");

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

test("un labo fini et 30 minutes sur un projet : une question, puis le bilan", async () => {
  await demander("J'ai fini le labo, et 30 min sur le projet.", { parties: [FINI], questions: [LEQUEL] });
  assert.equal(titre(), "Quelle partie du projet ?");
  assert.match(texte(), /Proposition ?22 janv.*Présentation orale ?9 avr/);
  assert.match(texte(), /Laboratoire 1 : rapport à 100 %/);
  await toucher('[data-r="0"]');
  assert.equal(titre(), "Voici ce qui change");
  assert.match(texte(), /Laboratoire 1 : rapport ?0 → 100 %/);
  assert.match(texte(), /proposition ?0 → 8 %.*30 min notées · % estimé/);
  assert.deepEqual(mouvements.map((m) => Math.sign(parseFloat(m.slice(11)))), [1, 1, 1], "tout avance");
  await toucher("#ro");
  assert.deepEqual(rendu(), {
    type: "rendre", d: 20838, note: "J'ai fini le labo, et 30 min sur le projet.",
    rendus: [
      { id: "labo", parties: { "Faire le labo": 100 }, h: 0 },
      { id: "prop", parties: { "Avancer le projet": 8 }, h: 0.5 },
    ],
  });
  assert.equal(fiche.open, false);
  assert.deepEqual(garde, {}, "le texte est oublié une fois gardé");
  assert.match(messages.at(-1), /Laboratoire 1/);
});

test("« Retour » revient d'un pas, puis au texte, sans repasser par l'attente", async () => {
  await demander("Le projet a avancé.", { questions: [LEQUEL] });
  await toucher('[data-r="1"]');
  await toucher("#rr");
  assert.equal(titre(), LEQUEL.texte);
  assert.equal(mouvements.at(-1), "translateX(-24px)");
  await toucher("#rr");
  assert.equal(db.querySelector("#rt").value, "Le projet a avancé.");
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

test("un % qui manque se tire, et « Retour » le retrouve", async () => {
  await demander("Le chapitre 4 avance.", { questions: [q("Où en est le chapitre 4 ?", [CH4]), q("Autre chose ?", [])] });
  assert.match(texte(), /Voir ch. 4 · avant : 30 %/);
  taper(".gli input", "45");
  assert.equal(db.querySelector("output").textContent, "45 %");
  await toucher("#es");
  assert.equal(titre(), "Autre chose ?");
  await toucher("#rr");
  assert.equal(db.querySelector("output").textContent, "45 %");
  await toucher("#rp");
  await toucher("#rp");
  assert.equal(titre(), "Rien ne change");
  assert.match(texte(), /Voir ch. 4 reste à 30 %/);
  assert.equal(db.querySelector("#ro"), null);
});

test("sans temps ni %, toucher un choix demande où il en est", async () => {
  await demander("J'ai avancé.", { questions: [q("Laquelle ?", [CH3, CH4])] });
  assert.match(texte(), /Voir ch. 3 ?60 %.*Voir ch. 4 ?30 %/);
  await toucher('[data-r="1"]');
  assert.equal(titre(), "À combien es-tu rendu ?");
  assert.match(texte(), /Voir ch. 4 · avant : 30 %/);
  taper(".gli input", "50");
  await toucher("#es");
  assert.match(texte(), /Voir ch. 4 ?30 → 50 %/);
});

test("passer une question dit le temps qui n'est pas compté", async () => {
  await demander("Fini le labo, 30 min de projet.", { parties: [FINI], questions: [LEQUEL] });
  await toucher("#rp");
  assert.match(texte(), /30 min pas comptées/);
});

test("répondre en mots relit tout, avec les réponses déjà données", async () => {
  await demander("Du projet.", { questions: [LEQUEL, LEQUEL] }, { parties: [FINI] });
  await toucher('[data-r="0"]');
  await toucher("#rl");
  await toucher("#es");
  assert.equal(document.activeElement, db.querySelector("#rq"), "une réponse vide n'est pas envoyée");
  taper("#rq", "La présentation");
  db.querySelector("#rq").jouer("keydown", { key: "a" });
  db.querySelector("#rq").jouer("keydown", { key: "Enter" });
  assert.match(texte(), /Claude lit ton texte….*La présentation/);
  await fini();
  assert.equal(
    appels.findLast(([c]) => c === "raconter")[1].texte,
    `Du projet.\nTa question : ${LEQUEL.texte}\nMa réponse : Projet d'équipe : proposition, Avancer le projet : 8 %\nTa question : ${LEQUEL.texte}\nMa réponse : La présentation`,
  );
  assert.match(texte(), /Laboratoire 1/);
});

test("une seule partie avec son temps ou son % : rien à demander", async () => {
  await demander("Deux choses.", { temps: [["prop", 1]], questions: [q("?", [PROP], { h: 0.5 }), q("?", [CH4], { p: 90 }), q("?", [{ id: "x", partie: "y" }])] });
  assert.equal(titre(), "?", "un choix inconnu se répond en mots");
  assert.ok(db.querySelector("#rq"));
  await toucher("#rp");
  assert.match(texte(), /0 → 8 %.*1 h 30 notées.*30 → 90 %/);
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
  assert.equal(titre(), "Claude n'a reconnu aucune partie");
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

test("estimer : le % dit, sinon le temps sur la durée de la partie", () => {
  assert.equal(estimer(q("", [], { h: 0.5 }), PROP), 8);
  assert.equal(estimer(q("", [], { h: 9 }), PROP), 100);
  assert.equal(estimer(q("", [], { h: 1, p: 0 }), PROP), 0);
  assert.equal(estimer(q("", []), PROP), null);
});

test("les étiquettes laissent tomber ce que tous les titres répètent", () => {
  assert.deepEqual(etiquettes([PROP, ORAL]), ["Proposition", "Présentation orale"]);
  assert.deepEqual(etiquettes([CH3, CH4]), ["Voir ch. 3", "Voir ch. 4"]);
  assert.deepEqual(etiquettes([PROP, CH4]), ["Projet d'équipe : proposition", "Examen <intra>, Voir ch. 4"]);
});

// ---- Trouvés à la relecture ----
test("une erreur ne reste pas affichée plus loin, ni au retour", async () => {
  await demander("Du projet.", { questions: [LEQUEL, q("Autre ?", [CH3, CH4])] }, "Raté.");
  await toucher("#rl");
  taper("#rq", "Bof");
  await toucher("#es");
  assert.match(texte(), /Raté/);
  await toucher("#rp");
  assert.equal(titre(), "Autre ?");
  assert.doesNotMatch(texte(), /Raté/);
  await toucher("#rr");
  assert.doesNotMatch(texte(), /Raté/);
});

test("une réponse part du % que Claude vient de comprendre", async () => {
  const deux = q("Laquelle ?", [CH3, CH4], { h: 0.5 });
  await demander("Ch. 3.", { parties: [{ ...CH3, p: 63, note: "Alex" }], questions: [deux, deux, q("Où en est ch. 3 ?", [CH3])] });
  assert.match(texte(), /Voir ch. 3 ?63 %/);
  await toucher('[data-r="0"]');
  assert.match(texte(), /Voir ch. 3 ?80 %/);
  await toucher('[data-r="0"]');
  assert.match(texte(), /Voir ch. 3 · avant : 97 %/);
  await toucher("#rp");
  assert.match(texte(), /60 → 97 %.*Alex · 1 h notées.*Voir ch. 3 reste à 97 %/);
});

test("une partie enlevée ne laisse pas un crochet tout seul", async () => {
  await demander("Fini.", { parties: [FINI], questions: [LEQUEL] });
  await toucher("#rp");
  await toucher('[data-o="0"]');
  await toucher("#rr");
  assert.equal(db.querySelector(".deja"), null);
});

test("relire tout remet à zéro ce qui était passé, et dit un temps perdu", async () => {
  await demander("Du projet.", { questions: [LEQUEL, q("Autre ?", [])] }, { temps: [["exam", 2]], questions: [LEQUEL] });
  await toucher("#rp");
  taper("#rq", "Non");
  await toucher("#es");
  await toucher('[data-r="0"]');
  assert.doesNotMatch(texte(), /30 min pas comptées/);
  assert.match(texte(), /Examen <intra> : 2 h pas comptées/);
});

test("« Mettre à jour » ne compte qu'une fois", async () => {
  await demander("Fini.", { parties: [FINI] });
  await toucher("#ro");
  assert.equal(fiche.open, false);
  await demander("Fini.", { parties: [FINI] });
  const b = db.querySelector("#ro");
  b.jouer("click");
  assert.equal(b.disabled, true);
  await fini();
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

test("le deuxième clic d'un double-clic ne touche pas ce qui vient d'apparaître", () => {
  raconter(20838);
  const [bouton, nouveau] = [{}, {}];
  const joue = (nom, detail, target) => {
    let arrete = 0;
    db.jouer(nom, { detail, target, stopPropagation: () => arrete++ });
    return arrete;
  };
  assert.equal(joue("mousedown", 1, bouton) + joue("click", 1, bouton), 0);
  assert.deepEqual([joue("mousedown", 2, nouveau), joue("click", 2, nouveau)], [1, 1]);
  assert.equal(joue("mousedown", 2, bouton), 0, "une barre se reprend, un mot se choisit");
});

test("deux cours : chaque choix dit le sien", () => {
  const v = vueDe();
  v.cours.push({ sigle: "MAT-1", court: "MAT" });
  v.travaux[1].c = 1;
  recevoir(v);
  assert.deepEqual(etiquettes([PROP, ORAL]), ["Proposition GEL", "Présentation orale MAT"]);
  recevoir(vueDe());
});
