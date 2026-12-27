// V2 : le mouvement (v2/ui/mouvement.js), avec un faux écran minuscule.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

const reglage = { matches: false };
globalThis.matchMedia = () => reglage;
globalThis.getComputedStyle = (el) => ({ visibility: el.voile ? "hidden" : "visible" });
const { bouger } = await import("../v2/ui/mouvement.js");

let joues;
beforeEach(() => {
  joues = [];
  reglage.matches = false;
});

class El {
  constructor(nom, top, data = {}, enfants = []) {
    Object.assign(this, { nom, top, dataset: { ...data }, style: {}, enfants: [], parentElement: null });
    this.append(...enfants);
  }
  append(...liste) {
    for (const e of liste) this.enfants.push(Object.assign(e, { parentElement: this }));
  }
  prepend(e) {
    this.enfants.unshift(Object.assign(e, { parentElement: this }));
  }
  remove() {
    this.parentElement.enfants = this.parentElement.enfants.filter((e) => e !== this);
  }
  // Comme `innerHTML = …` : les anciens enfants n'ont plus de parent.
  refaire(...liste) {
    for (const e of this.enfants) e.parentElement = null;
    this.enfants = [];
    this.append(...liste);
  }
  cloneNode(profond) {
    const copie = new El(`copie de ${this.nom}`, this.top, this.dataset, profond ? this.enfants.map((e) => e.cloneNode(true)) : []);
    return Object.assign(copie, { id: this.id });
  }
  tous() {
    return this.enfants.flatMap((e) => [e, ...e.tous()]);
  }
  querySelectorAll(q) {
    return this.tous().filter((e) => q === "*" || e.dataset.m);
  }
  removeAttribute(nom) {
    delete this[nom];
  }
  getAnimations() {
    return this.enCours ?? [];
  }
  closest() {
    return this.dataset.m ? this : (this.parentElement?.closest() ?? null);
  }
  getClientRects() {
    return this.cache ? [] : [1];
  }
  getBoundingClientRect() {
    return { top: this.top, left: this.left ?? 0, width: 100, height: this.height ?? 40 };
  }
  animate([de, vers], options) {
    const a = { nom: this.nom, de, vers, ...options };
    joues.push(a);
    return a;
  }
}
const m = (cle, top, plus = {}) => new El(cle, top, { m: cle, ...plus });

test("un élément glisse de son ancienne place à la nouvelle", () => {
  const zone = new El("zone", 0, {}, [m("a", 100), m("b", 200)]);
  bouger(zone, () => zone.refaire(m("a", 100), m("b", 150)));
  assert.deepEqual(joues.map((j) => [j.nom, j.de.transform, j.duration]), [["b", "translate(0px, 50px)", 300]]);
});

test("ce qui arrive apparaît, ce qui part s'efface puis disparaît, sans agir", () => {
  const liste = new El("liste", 0, {}, [m("parti", 100)]);
  const zone = new El("zone", 0, {}, [liste]);
  bouger(zone, () => zone.refaire(m("neuf", 100)));
  assert.deepEqual(joues.map((j) => j.nom), ["neuf", "copie de parti"]);
  const boite = zone.enfants[0];
  assert.equal(boite.nom, "copie de liste");
  assert.equal(boite.style.display, "contents");
  assert.equal(boite.enfants[0].inert, true);
  assert.match(boite.enfants[0].style.cssText, /position:fixed;top:100px;left:0px;width:100px;height:40px;.*pointer-events:none/);
  assert.equal(zone.querySelectorAll().length, 1, "la copie n'a plus de clé");
  joues[1].onfinish();
  assert.deepEqual(zone.enfants.map((e) => e.nom), ["neuf"]);
});

test("un nombre roule vers le haut s'il monte, vers le bas s'il baisse, et s'éclaire", () => {
  const vue = (h) => [m("h", 0, { roule: h }), m("t", 50, { eclat: h })];
  const zone = new El("zone", 0, {}, vue("9"));
  bouger(zone, () => zone.refaire(...vue("10")));
  bouger(zone, () => zone.refaire(...vue("9.5")));
  bouger(zone, () => zone.refaire(...vue("9.5")));
  assert.deepEqual(joues.map((j) => j.pseudoElement ?? j.de.transform), ["translateY(10px)", "::after", "translateY(-10px)", "::after"]);
});

test("animations réduites ou page cachée : on dessine, sans rien animer", () => {
  let dessins = 0;
  const zone = new El("zone", 0, {}, [m("a", 100)]);
  const dessiner = () => zone.refaire(m("a", 10 * ++dessins));
  reglage.matches = true;
  bouger(zone, dessiner);
  reglage.matches = false;
  zone.cache = true;
  bouger(zone, dessiner);
  assert.equal(dessins, 2);
  assert.equal(joues.length, 0);
});

const bloc = (cle, famille, left, top = 100, height = 40) => Object.assign(m(cle, top, { famille }), { left, height });
const pas = () => joues.map((j) => [j.nom, j.de.transform]);

test("un élément qui a changé de clé vient du plus proche de sa famille", () => {
  const zone = new El("zone", 0, {}, [bloc("lun", "tp", 0), bloc("jeu", "tp", 300), bloc("autre", "quiz", 390)]);
  bouger(zone, () => zone.refaire(bloc("ven", "tp", 400), bloc("autre", "quiz", 390)));
  assert.deepEqual(pas(), [["ven", "translate(-100px, 0px)"], ["copie de lun", "none"]]);
});

test("un élément qui garde sa clé ne la perd pas pour sa famille", () => {
  const zone = new El("zone", 0, {}, [bloc("jeu", "tp", 300)]);
  bouger(zone, () => zone.refaire(bloc("ven", "tp", 400), bloc("jeu", "tp", 300)));
  assert.deepEqual(pas(), [["ven", undefined]], "ven apparaît, jeu reste");
});

test("posé sur le bas, un élément qui grandit ne bouge pas, et rien ne s'écarte en partant", () => {
  const zone = new El("zone", 0, {}, [bloc("a", "x", 0, 100, 40), bloc("b", "y", 0, 58, 40)]);
  bouger(zone, () => zone.refaire(bloc("a", "x", 0, 80, 60)), { bas: true, cote: 0 });
  assert.deepEqual(joues.map((j) => [j.nom, j.vers.transform]), [["copie de b", "translateX(0px)"]]);
});

test("la copie de ce qui part n'a plus ni donnée ni id, ses parents et ses lignes non plus", () => {
  const carte = bloc("a", "x", 0);
  carte.append(Object.assign(m("ligne", 110), { id: "ja" }));
  const jour = new El("jour", 0, { d: "3" }, [carte]);
  const zone = new El("zone", 0, {}, [jour]);
  bouger(zone, () => zone.refaire());
  assert.deepEqual(zone.tous().map((e) => [e.nom, Object.keys(e.dataset).length]), [["copie de jour", 0], ["copie de a", 0], ["copie de ligne", 0]]);
  assert.ok(zone.tous().every((e) => !e.id));
});

test("une ligne dans une carte ne fait que son propre chemin", () => {
  const carte = (top, ...lignes) => new El("carte", top, { m: "carte" }, lignes);
  const zone = new El("zone", 0, {}, [carte(100, m("a", 120), m("b", 160))]);
  bouger(zone, () => zone.refaire(carte(50, m("b", 70), m("a", 110))));
  assert.deepEqual(pas(), [["carte", "translate(0px, 50px)"], ["b", "translate(0px, 40px)"], ["a", "translate(0px, -40px)"]]);
});

test("une carte qui part emporte ses lignes, sans les copier deux fois", () => {
  const zone = new El("zone", 0, {}, [new El("carte", 100, { m: "carte" }, [m("a", 120)])]);
  bouger(zone, () => zone.refaire());
  assert.deepEqual(joues.map((j) => j.nom), ["copie de carte"]);
});

test("un élément gardé pendant qu'il glisse se mesure à sa vraie place", () => {
  const avis = m("avis", 140);
  const zone = new El("zone", 0, {}, [avis]);
  bouger(zone, () => {
    avis.top = 90;
    // Son mouvement en cours le montre encore plus bas.
    avis.enCours = [{ cancel: () => (avis.top = 50) }];
  });
  assert.deepEqual(pas(), [["avis", "translate(0px, 90px)"]]);
});

test("dans une zone cachée, ce qui part ne laisse pas de copie, et le reste glisse", () => {
  const zone = Object.assign(new El("zone", 0, {}, [m("a", 100), m("b", 200)]), { voile: true });
  bouger(zone, () => zone.refaire(m("b", 100)));
  assert.deepEqual(joues.map((j) => j.nom), ["b"]);
  assert.deepEqual(zone.enfants.map((e) => e.nom), ["b"]);
});
