// Un petit écran pour essayer « Session » dans Node : la vraie page
// (v2/ui/index.html) et ses vrais modules, avec un Rust simulé.
import { readFileSync } from "node:fs";

const decoder = (t) => t.replace(/&(amp|lt|gt|quot|#39);/g, (_, c) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" })[c]);
const SEULES = /^(input|br|path|circle|line|stop|rect|use|meta|link|img)$/;

class Element {
  constructor(balise = "div", attributs = {}, parent = null) {
    Object.assign(this, { balise, attributs, parentElement: parent, enfants: [], ecoutes: {}, clientWidth: 1000, clientHeight: 290 });
    this.dataset = Object.fromEntries(
      Object.entries(attributs).filter(([k]) => k.startsWith("data-")).map(([k, v]) => [k.slice(5), v]),
    );
    this.style = { setProperty: (k, v) => (this.style[k] = v), removeProperty: (k) => delete this.style[k] };
    this.value = attributs.value ?? "";
    this.defaultValue = this.value;
    this.max = attributs.max;
    this.hidden = "hidden" in attributs;
    this.disabled = "disabled" in attributs;
    this.offsetWidth = this.offsetHeight = 80;
    this.offsetTop = 0;
    this.classes = new Set((attributs.class ?? "").split(" ").filter(Boolean));
    this.classList = {
      add: (...l) => l.forEach((c) => this.classes.add(c)),
      remove: (...l) => l.forEach((c) => this.classes.delete(c)),
      contains: (c) => this.classes.has(c),
      toggle: (c, oui = !this.classes.has(c)) => this.classes[oui ? "add" : "delete"](c),
    };
  }
  set innerHTML(html) {
    this.enfants = [];
    this.insertAdjacentHTML("beforeend", html);
  }
  insertAdjacentHTML(_, html) {
    let ici = this;
    for (const [, fin, balise, reste, texte] of html.matchAll(/<(\/?)([a-zA-Z0-9]+)((?:[^>"]|"[^"]*")*)>|([^<]+)/g)) {
      if (texte) ici.enfants.push(decoder(texte));
      else if (fin) ici = ici.parentElement;
      else {
        const attributs = {};
        for (const [, k, v] of reste.matchAll(/([a-zA-Z-]+)(?:="([^"]*)")?/g)) attributs[k] = decoder(v ?? "");
        const e = new Element(balise, attributs, ici);
        ici.enfants.push(e);
        if (!SEULES.test(balise) && !reste.endsWith("/")) ici = e;
      }
    }
  }
  get children() {
    return this.enfants.filter((e) => e.tous);
  }
  get firstElementChild() {
    return this.children[0] ?? null;
  }
  get lastElementChild() {
    return this.children.at(-1) ?? null;
  }
  get textContent() {
    return this.enfants.map((e) => e.textContent ?? e).join("").replace(/\s+/g, " ").trim();
  }
  set textContent(t) {
    this.enfants = [String(t)];
  }
  get className() {
    return [...this.classes].join(" ");
  }
  set className(c) {
    this.classes = new Set(c.split(" ").filter(Boolean));
  }
  est(q) {
    const sans = /:not\(\.([\w-]+)\)/.exec(q)?.[1];
    if (sans) return !this.classes.has(sans) && this.est(q.replace(/:not\([^)]*\)/, ""));
    if (q === ":focus-visible") return document.activeElement === this;
    return [...q.matchAll(/([.#]?)([\w-]+)|\[([\w-]+)(?:="?([^"\]]*)"?)?\]/g)].every(([, genre, nom, attribut, valeur]) =>
      attribut
        ? attribut in this.attributs && (valeur === undefined || this.attributs[attribut] === valeur)
        : genre === "."
          ? this.classes.has(nom)
          : genre === "#"
            ? this.attributs.id === nom
            : this.balise === nom,
    );
  }
  tous() {
    return this.children.flatMap((e) => [e, ...e.tous()]);
  }
  matches(q) {
    return q.split(",").some((seul) => {
      const suite = seul.replace(/>/g, " ").trim().split(/\s+/);
      if (!this.est(suite.at(-1))) return false;
      let p = this.parentElement;
      return suite.slice(0, -1).reverse().every((x) => {
        while (p && !p.est(x)) p = p.parentElement;
        const trouve = p;
        p = p?.parentElement;
        return trouve;
      });
    });
  }
  closest(q) {
    return this.matches(q) ? this : (this.parentElement?.closest(q) ?? null);
  }
  querySelectorAll(q) {
    return this.tous().filter((e) => e.matches(q));
  }
  querySelector(q) {
    return this.querySelectorAll(q)[0] ?? null;
  }
  contains(e) {
    return this === e || this.tous().includes(e);
  }
  addEventListener(nom, f) {
    (this.ecoutes[nom] ??= []).push(f);
  }
  removeEventListener(nom, f) {
    this.ecoutes[nom] = this.ecoutes[nom]?.filter((x) => x !== f);
  }
  setAttribute(k, v) {
    this.attributs[k] = String(v);
  }
  removeAttribute(k) {
    delete this.attributs[k];
  }
  getAttribute(k) {
    return this.attributs[k] ?? null;
  }
  remove() {
    this.parentElement.enfants = this.parentElement.enfants.filter((e) => e !== this);
  }
  replaceChildren(...e) {
    this.enfants = e;
  }
  after() {}
  append(...e) {
    for (const x of e) this.insertBefore(x, null);
  }
  insertBefore(e, suivant) {
    this.enfants = this.enfants.filter((x) => x !== e);
    this.enfants.splice(suivant ? this.enfants.indexOf(suivant) : this.enfants.length, 0, e);
    e.parentElement = this;
  }
  focus() {
    document.activeElement = this;
  }
  blur() {
    document.activeElement = null;
    jouer(this, "blur");
  }
  animate() {
    return {};
  }
  showModal() {
    this.open = true;
  }
  close() {
    this.open = false;
    jouer(this, "close");
  }
  getBoundingClientRect() {
    return { left: 0, top: 0, right: 1000, bottom: 500, width: 1000, height: 500 };
  }
  getClientRects() {
    return [];
  }
  cloneNode() {
    return new Element(this.balise, this.attributs);
  }
  setPointerCapture() {}
  scrollIntoView() {}
}

const jouer = (e, nom, v = {}) => {
  for (const f of e.ecoutes[nom] ?? []) f({ target: e, currentTarget: e, preventDefault() {}, stopPropagation() {}, ...v });
};
// Laisse finir les aperçus et les gestes.
export const calme = () => new Promise((ok) => setImmediate(() => setImmediate(ok)));

const racine = new Element("html");
export const messages = [];
export const demandes = [];
export const fenetre = new Element("window");

// `rust` : ce que répond chaque commande.
export function installer(rust) {
  const html = readFileSync(new URL("../v2/ui/index.html", import.meta.url), "utf8");
  racine.innerHTML = html.slice(html.indexOf("<body"), html.indexOf("</body>")).replace(/<!--[^]*?-->|<script[^]*?<\/script>/g, "") + "</body>";
  const corps = racine.querySelector("body");
  corps.dataset.page = "session";
  racine.querySelector("#page-session").hidden = false;
  Object.assign(globalThis, {
    document: Object.assign(new EventTarget(), {
      querySelector: (q) => racine.querySelector(q),
      querySelectorAll: (q) => racine.querySelectorAll(q),
      getElementById: (id) => racine.querySelector(`#${id}`),
      createElement: (b) => new Element(b),
      body: corps,
      activeElement: null,
    }),
    matchMedia: () => ({ matches: true }),
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    addEventListener: (n, f) => fenetre.addEventListener(n, f),
    ResizeObserver: class { observe() {} },
    requestAnimationFrame: () => 0,
    cancelAnimationFrame() {},
    setInterval() {},
    setTimeout: () => 0,
    clearTimeout() {},
    innerWidth: 1000,
    innerHeight: 800,
    scrollY: 0,
    scrollTo: (_, y) => (globalThis.scrollY = y),
    dateDuJour: () => "2027-01-20",
    avertir: (m) => messages.push(m),
  });
  globalThis.window = globalThis;
  window.__TAURI__ = {
    core: {
      invoke: async (commande, arg) => {
        demandes.push([commande, arg?.action]);
        return rust[commande]?.(arg);
      },
    },
  };
}

export const $ = (q) => racine.querySelector(q);
export const $$ = (q) => racine.querySelectorAll(q);
export async function evenement(q, nom, v) {
  const e = typeof q === "string" ? $(q) : q;
  if (!e) throw new Error(`absent : ${q}`);
  if (v?.value !== undefined) e.value = v.value;
  jouer(e, nom, v);
  await calme();
}
export const toucher = (q) => evenement(q, "click");
export const texte = (q) => $(q)?.textContent;
