// V2 : le mouvement (v2/ui/mouvement.js), avec un faux écran minuscule.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

const reglage = { matches: false };
globalThis.matchMedia = () => reglage;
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
    return new El(`copie de ${this.nom}`, this.top, this.dataset, profond ? this.enfants.map((e) => e.cloneNode(true)) : []);
  }
  tous() {
    return this.enfants.flatMap((e) => [e, ...e.tous()]);
  }
  querySelectorAll() {
    return this.tous().filter((e) => e.dataset.m);
  }
  getClientRects() {
    return this.cache ? [] : [1];
  }
  getBoundingClientRect() {
    return { top: this.top, left: 0, width: 100, height: 40 };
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
  assert.deepEqual(joues.map((j) => [j.nom, j.de.transform, j.duration]), [["b", "translateY(50px)", 300]]);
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
