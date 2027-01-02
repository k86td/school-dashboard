// Les révisions courtes sous la vague, à la même échelle : une ligne par cours,
// et une par chapitre pour le cours ouvert. Le losange est le jour 0 d'un
// chapitre, chaque point une révision.
import { garde } from "./etat.js";
import { $, $$, couleur, dire, esc, nomRevision, petitNom, pluriel } from "./outils.js";
import { chapitresDe, dernierExamen, duChapitre } from "./reglage.js";
import { endroit } from "./vague.js";

export const zone = $("#lignes");
const un = (q, r) => r.querySelector(q);
// « ch. 3 », ou « la matière » quand le cours n'a pas de chapitres.
export const nomCourt = (partie) => {
  const n = petitNom(partie);
  return n === "rév." ? partie.replace(/^voir /i, "") : n;
};
// Le milieu d'une journée, en pixels.
export const milieu = (d) => endroit(d + 0.5);
// Un petit écran, ou un début de session : les noms passent au-dessus des
// lignes, pour ne pas couvrir les premiers points.
export const surDeuxEtages = () => innerWidth < 700 || endroit(garde.aujourdhui) < 170;
export const etager = () => zone.classList.toggle("etage", surDeuxEtages());
// Les points d'une ligne, de gauche à droite.
export const points = (piste) =>
  $$("i:not(.sort)", piste).sort((a, b) => a.q.d - b.q.d || a.q.ch.jour - b.q.ch.jour);

const icone = (d) => `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="${d}"/></svg>`;
const CROCHET = icone("M4 10.5l4 4 8-9");
const CHEVRON = icone("M4 7l6 6 6-6");
const RETOUR = icone("M4 4v5h5M4.6 9a6.5 6.5 0 1 1-.4 4");

export const enMots = (jours) => (jours.length ? `${jours.map((n) => `+${n}`).join(", ")} j` : "aucune");

// Les révisions à venir d'une vue, chacune avec son chapitre et le numéro de
// son rappel : le même point glisse quand son nombre de jours change.
export function revisionsDe(vue, r) {
  const parCle = new Map(chapitresDe(vue).map((ch) => [ch.cle, ch]));
  const cles = new Map(vue.travaux.flatMap((i) => i.parties.map((s) => [`${i.id}|${s.nom}`, s.chapitre?.cle])));
  return vue.journees.flatMap((j) =>
    j.rappels.flatMap((q) => {
      // Posée en plus après un retour : aucun réglage ne la donne.
      if (q.ajoutee) return [];
      const ch = parCle.get(cles.get(`${q.id}|${q.partie}`));
      if (!ch) return [];
      const k = duChapitre(r, ch).find((e) => e.n === q.ecart)?.k ?? q.ecart;
      return [{ k: `${q.id}|${ch.cle}|${k}`, d: j.d, h: q.h, n: q.ecart, ch }];
    }),
  );
}

// Une ligne par cours qui a des chapitres, puis celles du cours ouvert.
function voulues(vue, ouvert) {
  const chapitres = chapitresDe(vue);
  return [...new Set(chapitres.map((ch) => ch.c))].flatMap((c) => {
    const { sigle, court } = vue.cours[c];
    const cours = { cle: sigle, c, nom: court, fin: dernierExamen(vue, c), debut: vue.aujourdhui };
    if (ouvert !== sigle) return [cours];
    const siens = chapitres.filter((ch) => ch.c === c);
    return [cours, ...siens.map((ch) => ({ ...cours, cle: ch.cle, nom: nomCourt(ch.nom), debut: ch.jour, ch }))];
  });
}

function neuve(l, brancher) {
  const z = document.createElement("div");
  z.className = `lg${l.ch ? " chap" : ""}`;
  z.dataset.l = l.cle;
  z.style.setProperty("--c", couleur(l.c));
  z.innerHTML = `<div class="piste" role="group" aria-label="Révisions, ${esc(l.nom)}">${l.ch ? "<u></u>" : ""}<span class="ici"></span></div>
    <div class="eti">${
      l.ch
        ? `<span title="${esc(nomRevision(l.ch.nom))}">${esc(l.nom)}</span>`
        : `<button type="button" class="coche" aria-label="Changer ${esc(l.nom)} avec d'autres cours" title="Coche plusieurs cours pour les changer ensemble"><b>${CROCHET}</b></button><button type="button" class="nm">${esc(l.nom)}${CHEVRON}</button>`
    }<span class="s"></span><button type="button" class="retour" aria-label="Remettre le réglage simple, ${esc(l.nom)}" title="Remettre le réglage simple">${RETOUR}</button></div>`;
  brancher(z, l);
  return z;
}

// Dessine les lignes de `vue`. `r` est le réglage qu'elle montre ; `brancher`
// donne ses gestes à une ligne neuve.
export function lignes(vue, { r, choisis, ouvert }, brancher) {
  const liste = voulues(vue, ouvert);
  const chapitres = chapitresDe(vue);
  const revisions = revisionsDe(vue, r);
  for (const z of [...zone.children]) if (!liste.some((l) => l.cle === z.dataset.l)) z.remove();
  liste.forEach((l, rang) => {
    // Une ligne déjà là ne bouge pas : ses points glissent, et le doigt la tient.
    const z = [...zone.children].find((x) => x.dataset.l === l.cle) ?? neuve(l, brancher);
    if (zone.children[rang] !== z) zone.insertBefore(z, zone.children[rang] ?? null);
    const piste = un(".piste", z);
    const propre = r.propres[l.cle];
    z.ligne = l;
    un(".retour", z).hidden = !propre && !chapitres.some((ch) => ch.cours === l.cle && r.propres[ch.cle]);
    z.style.setProperty("--f", `${milieu(l.fin)}px`);
    z.style.setProperty("--a", `${milieu(l.debut)}px`);
    const ici = endroit(vue.aujourdhui);
    un(".ici", z).style.left = `${ici}px`;
    // Le nom tient de `e` à `m`, sans couvrir un point ni le losange.
    let [e, m] = [l.ch ? 28 : 0, ici - 8];
    if (l.ch) {
      z.classList.toggle("prevu", l.ch.prevu);
      const x = milieu(l.ch.jour);
      un("u", z).style.left = `${x}px`;
      if (x < ici) [e, m] = ici - x - 20 > x - 38 ? [x + 12, m] : [e, x - 10];
      un(".eti .s", z).textContent = `${l.ch.prevu ? "sera fini vers le" : "fini le"} ${dire(l.ch.jour)}`;
      passees(piste, l.ch, r);
    } else {
      un(".coche", z).setAttribute("aria-pressed", choisis.has(l.cle));
      un(".nm", z).setAttribute("aria-expanded", ouvert === l.cle);
      un(".eti .s", z).textContent = propre ? enMots(propre.map((e) => e.n)) : "";
    }
    z.style.setProperty("--e", `${e}px`);
    z.style.setProperty("--m", `${m - e}px`);
    placer(piste, revisions.filter((q) => (l.ch ? q.ch.cle === l.cle : q.ch.c === l.c)), !!l.ch);
  });
}

// Les rappels d'avant aujourd'hui : juste pour lire l'écart.
function passees(piste, ch, r) {
  for (const o of $$(".vieux", piste)) o.remove();
  for (const { n } of duChapitre(r, ch)) {
    if (ch.jour + n >= garde.aujourdhui) continue;
    piste.insertAdjacentHTML("beforeend", `<b class="vieux" style="left:${milieu(ch.jour + n)}px"></b>`);
  }
}

// Les points glissent vers leur jour ; ceux qui partent rapetissent.
function placer(piste, revisions, chiffres) {
  const la = new Map(points(piste).map((o) => [o.dataset.q, o]));
  for (const [k, o] of la) {
    if (revisions.some((q) => q.k === k)) continue;
    o.classList.add("sort");
    o.tabIndex = -1;
    setTimeout(() => o.remove(), 200);
  }
  let [bout, jour, pile] = [-99, null, 0];
  for (const q of revisions) {
    const x = milieu(q.d);
    let o = la.get(q.k);
    if (!o) {
      o = document.createElement("i");
      o.dataset.q = q.k;
      o.tabIndex = -1;
      o.setAttribute("role", "button");
      o.setAttribute("aria-keyshortcuts", "Shift+ArrowLeft Shift+ArrowRight Delete");
      o.className = "sort";
      o.style.left = `${x}px`;
      piste.append(o);
      o.offsetWidth; // pour que son arrivée se voie
    }
    o.q = q;
    // Plusieurs révisions le même jour : l'une au-dessus de l'autre.
    pile = q.d === jour ? pile + 1 : 0;
    jour = q.d;
    o.y = [0, -8, 8][pile % 3];
    o.style.left = `${x}px`;
    o.style.setProperty("--y", `${o.y}px`);
    o.classList.toggle("creux", q.ch.prevu);
    o.classList.remove("sort");
    o.setAttribute("aria-label", `Révision, ${pluriel(q.n, "jour", "jours")} après ${nomRevision(q.ch.nom)}, ${dire(q.d)}`);
    if (!chiffres) continue;
    o.dataset.n = `+${q.n}`;
    o.classList.toggle("serre", x - bout < 22);
    if (x - bout >= 22) bout = x;
  }
  const l = points(piste);
  piste.tabIndex = l.length ? -1 : 0;
  if (l.length && !l.some((o) => o.tabIndex === 0)) l[0].tabIndex = 0;
}
