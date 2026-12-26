// Les gestes sur les lignes des révisions courtes : tirer un point change ses
// jours, toucher un point permet de l'enlever, toucher la ligne en ajoute un.
// Une bulle dit toujours ce que le geste fait, et pour qui.
import { ui, vue } from "./etat.js";
import { enListe, nomDuCours } from "./mots.js";
import { $, $$, dire, esc } from "./outils.js";
import { appliquer, chapitresDe, dernierExamen, duChapitre, JOURS_MAX, nettoyer, prochain, RAPPELS_MAX, rappel } from "./reglage.js";
import { milieu, nomCourt, points, zone } from "./lignes.js";
import { essayer, reglage } from "./retention.js";
import { jourSous, poserTire } from "./vague.js";

const bulle = $("#r-bulle");
// La ligne dont la bulle reste ouverte, et le geste en cours.
let fixe = null;
let pris = null;

export const bulleOuverte = () => fixe !== null;

const ligneDe = (piste) => piste.parentElement.ligne;
const memeJour = (q) => (e) => e.n === q.n;
const plus = (n) => `+${n} j`;

// Les lignes cochées changent ensemble ; une ligne pas cochée change seule.
const portee = (l) => (reglage.choisis.has(l.cle) ? [...reglage.choisis] : [l.cle]);
function pourQui(l) {
  if (l.ch) return `seulement ${l.nom}`;
  const cles = portee(l);
  return cles.length > 1 ? enListe(cles.map(nomDuCours)) : `tous les chapitres de ${l.nom}`;
}

const changer = (r, l, f) => appliquer(r, portee(l), chapitresDe(vue), f);
const propre = (r) => {
  const chapitres = chapitresDe(vue);
  return nettoyer(r, [...new Set(chapitres.map((ch) => ch.cours))], chapitres);
};

// ---- La bulle --------------------------------------------------------------

function montrer(piste, d, html, reste = false) {
  const [boite, p] = [bulle.parentElement, piste].map((x) => x.getBoundingClientRect());
  bulle.hidden = false;
  bulle.classList.toggle("fixe", reste);
  bulle.innerHTML = html;
  const x = p.left - boite.left + milieu(d) - bulle.offsetWidth / 2;
  bulle.style.left = `${Math.max(0, Math.min(boite.width - bulle.offsetWidth, x))}px`;
  bulle.style.top = `${p.top - boite.top + 2 - bulle.offsetHeight}px`;
}

const dit = (titre, detail) => `<span>${titre}<br><span class="fait">${esc(detail)}</span></span>`;
const texte = (q, l, quoi) =>
  dit(
    `<b>${plus(q.n)}</b>, réviser ${esc(nomCourt(q.ch.nom))} ${q.ch.prevu ? "vers le" : "le"} ${dire(q.d)}`,
    `${quoi} ${pourQui(l)}`,
  );

export function cacher() {
  bulle.hidden = true;
  fixe = null;
  for (const o of $$(".lie, .pris", zone)) o.classList.remove("lie", "pris");
  for (const o of $$(".piste s", zone)) o.remove();
}

// Les points que le même geste ferait bouger.
function eclairer(q, l) {
  const cles = portee(l);
  for (const o of $$("i", zone)) {
    const concerne = cles.includes(o.q.ch.cours) || cles.includes(o.q.ch.cle);
    o.classList.toggle("lie", concerne && o.q.n === q.n && !o.classList.contains("sort"));
  }
}

const ombre = (piste, d) =>
  piste.insertAdjacentHTML("afterbegin", `<s style="left:${milieu(d)}px"></s>`);

function fixer(piste, o) {
  const [l, { q }] = [ligneDe(piste), o];
  cacher();
  fixe = piste;
  if (ui.jour !== q.d) {
    ui.jour = q.d;
    essayer();
  }
  eclairer(q, l);
  o.classList.add("pris");
  montrer(piste, q.d, `${texte(q, l, "Vaut pour")}<button type="button">Enlever</button>`, true);
  bulle.querySelector("button").addEventListener("click", () => {
    piste.focus({ focusVisible: false, preventScroll: true });
    enlever(l, q);
  });
}

// ---- Enlever, ajouter --------------------------------------------------------

function enlever(l, q) {
  cacher();
  return essayer(propre(changer(reglage.r, l, (liste) => liste.filter((e) => !memeJour(q)(e)))));
}

// Toucher une ligne de cours compte depuis son dernier chapitre fini ce jour-là.
function aAjouter(l, d) {
  const avant = chapitresDe(vue).filter((ch) => ch.cours === (l.ch?.cours ?? l.cle) && ch.jour < d);
  const ch = l.ch ?? avant.at(-1);
  const n = ch ? d - ch.jour : 0;
  if (n < 1 || n > JOURS_MAX || duChapitre(reglage.r, ch).length >= RAPPELS_MAX) return null;
  return d >= vue.aujourdhui && d <= l.fin ? { ch, n, d } : null;
}

async function ajouter(piste, q) {
  const l = ligneDe(piste);
  ui.jour = q.d;
  const plein = (liste) => liste.length >= RAPPELS_MAX || liste.some(memeJour(q));
  const fait = await essayer(propre(changer(reglage.r, l, (e) => (plein(e) ? e : [...e, rappel(q.n)]))));
  if (!fait) return;
  const o = points(piste).find((x) => x.q.ch.cle === q.ch.cle && x.q.n === q.n);
  if (o) fixer(piste, o);
  return o;
}

// ---- Au doigt et à la souris -------------------------------------------------

const jourDe = (piste, v) => jourSous(v.clientX - piste.getBoundingClientRect().left);

function proche(piste, v) {
  const { left, top } = piste.getBoundingClientRect();
  const marge = v.pointerType === "touch" ? 20 : 12;
  let [trouve, mieux] = [null, Infinity];
  for (const o of points(piste)) {
    const dx = Math.abs(left + milieu(o.q.d) - v.clientX);
    const loin = dx + Math.abs(top + 12 + o.y - v.clientY) / 4;
    if (dx < marge && loin < mieux) [trouve, mieux] = [o, loin];
  }
  return trouve;
}

function survoler(piste, v) {
  if (fixe || !reglage.r || v.pointerType === "touch") return;
  cacher();
  const l = ligneDe(piste);
  const o = proche(piste, v);
  piste.style.cursor = o ? "grab" : "";
  if (o) {
    eclairer(o.q, l);
    return montrer(piste, o.q.d, texte(o.q, l, "Tire pour changer"));
  }
  if (l.ch && Math.abs(piste.getBoundingClientRect().left + milieu(l.ch.jour) - v.clientX) < 9) {
    const [quand, pourquoi] = l.ch.prevu
      ? ["fini vers le", "Selon ton plan. Ce sera le jour où il atteint 100 %"]
      : ["fini le", "Il a atteint 100 % ce jour-là"];
    return montrer(piste, l.ch.jour, dit(`<b>Jour 0 : ${esc(l.nom)} ${quand} ${dire(l.ch.jour)}</b>`, pourquoi));
  }
  const q = aAjouter(l, jourDe(piste, v));
  if (!q) return;
  ombre(piste, q.d);
  montrer(piste, q.d, dit(`Touche pour ajouter <b>${plus(q.n)}</b>`, `Pour ${pourQui(l)}`));
}

function prendre(piste, v) {
  if (v.button) return;
  const o = proche(piste, v);
  // Une bulle ouverte se ferme d'abord : toucher à côté n'ajoute rien.
  pris = { o, q: o?.q, x: v.clientX, base: reglage.r, jour: ui.jour, bouge: false, ferme: fixe !== null };
  piste.setPointerCapture(v.pointerId);
  v.preventDefault();
}

function tirer(piste, v) {
  const { o, q, base } = pris;
  if (!o) return;
  const l = ligneDe(piste);
  if (!pris.bouge) {
    if (Math.abs(v.clientX - pris.x) < 4) return;
    pris.bouge = true;
    cacher();
    fixe = piste;
    zone.classList.add("tire");
    // La vague suit le doigt ; la semaine, longue à dessiner, suit de plus loin.
    poserTire({ vague: true, bouger() {} });
    eclairer(q, l);
    o.classList.add("pris");
    for (const x of $$(".lie", zone)) ombre(x.parentElement, x.q.d);
  }
  const debut = Math.max(q.ch.jour + 1, vue.aujourdhui);
  const d = Math.max(debut, Math.min(dernierExamen(vue, q.ch.c), q.ch.jour + JOURS_MAX, jourDe(piste, v)));
  const n = d - q.ch.jour;
  ui.jour = d;
  essayer(changer(base, l, (liste) => liste.map((e) => (memeJour(q)(e) ? { ...e, n } : e))), false);
  montrer(piste, d, texte({ ...q, d, n }, l, "Change"));
}

function detendre() {
  if (!zone.classList.contains("tire")) return;
  zone.classList.remove("tire");
  poserTire(null);
}

function lacher(piste, v) {
  const geste = pris;
  pris = null;
  detendre();
  if (!geste) return;
  if (geste.bouge) {
    cacher();
    essayer(propre(reglage.r));
  } else if (geste.o) {
    if (geste.o.classList.contains("pris")) cacher();
    else fixer(piste, geste.o);
  } else if (geste.ferme) {
    cacher();
  } else if (Math.abs(v.clientX - geste.x) <= 6) {
    const q = aAjouter(ligneDe(piste), jourDe(piste, v));
    cacher();
    if (q) ajouter(piste, q);
  }
}

// Échap, ou un geste interrompu : tout revient où c'était.
export function abandonner() {
  if (pris?.bouge) {
    ui.jour = pris.jour;
    essayer(pris.base);
  }
  pris = null;
  detendre();
  cacher();
}

export function brancherPiste(piste) {
  const ecouter = (nom, f) => piste.addEventListener(nom, (v) => f(piste, v));
  ecouter("pointerdown", prendre);
  ecouter("pointermove", (p, v) => (pris ? tirer(p, v) : survoler(p, v)));
  ecouter("pointerup", lacher);
  ecouter("pointercancel", abandonner);
  ecouter("pointerleave", () => !pris && !fixe && cacher());
  ecouter("keydown", auClavier);
  // Au clavier, la bulle suit le point choisi.
  ecouter("focusin", (p, v) => {
    const o = v.target.closest("i");
    if (o?.matches(":focus-visible") && !pris) fixer(p, o);
  });
  ecouter("focusout", (p, v) => {
    if (fixe === p && !pris && v.relatedTarget && !bulle.contains(v.relatedTarget)) cacher();
  });
}

// ---- Au clavier --------------------------------------------------------------
// ← → choisir, Maj + ← → déplacer, Suppr enlever, + ajouter.

let occupe = false;
async function auClavier(piste, v) {
  if (!["ArrowLeft", "ArrowRight", "Delete", "Backspace", "+"].includes(v.key)) return;
  v.preventDefault();
  // Une touche tenue attend que le point soit arrivé.
  if (occupe) return;
  occupe = true;
  await jouer(piste, v).finally(() => (occupe = false));
}

async function jouer(piste, v) {
  const o = v.target.closest("i");
  const liste = points(piste);
  const rang = liste.indexOf(o);
  const l = ligneDe(piste);
  const pas = { ArrowLeft: -1, ArrowRight: 1 }[v.key];
  const viser = (x) => {
    if (!x) return;
    for (const z of points(piste)) z.tabIndex = z === x ? 0 : -1;
    x.focus();
    fixer(piste, x);
  };
  if (v.key === "+") {
    const ch = l.ch ?? o?.q.ch ?? chapitresDe(vue).find((x) => x.cours === l.cle);
    const n = prochain(duChapitre(reglage.r, ch), Math.min(JOURS_MAX, l.fin - ch.jour));
    const ajout = aAjouter({ ...l, ch }, ch.jour + n);
    if (ajout) viser(await ajouter(piste, ajout));
    return;
  }
  if (!o) return pas && viser(liste[0]);
  const { q } = o;
  if (pas && v.shiftKey) {
    // On saute par-dessus un autre rappel, sans l'effacer.
    const pris = duChapitre(reglage.r, q.ch).map((e) => e.n);
    let n = q.d + pas - q.ch.jour;
    while (pris.includes(n)) n += pas;
    const d = q.ch.jour + n;
    if (n < 1 || n > JOURS_MAX || d < vue.aujourdhui || d > l.fin) return;
    ui.jour = d;
    const fait = await essayer(
      propre(changer(reglage.r, l, (e) => e.map((x) => (memeJour(q)(x) ? { ...x, n } : x)))),
    );
    if (fait) viser(points(piste).find((x) => x.q.ch.cle === q.ch.cle && x.q.n === n));
  } else if (pas) {
    viser(liste[rang + pas]);
  } else {
    if (!(await enlever(l, q))) return;
    const reste = points(piste);
    if (reste.length) viser(reste[Math.min(rang, reste.length - 1)]);
    else piste.focus();
  }
}
