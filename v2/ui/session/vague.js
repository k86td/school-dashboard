// La vague : une couche par cours, une semaine par colonne. On la tire par
// semaine. Épinglée en petit quand on défile, et dans les fiches.
import { agir, apercu, fantome, garde, poserFantome, ui, vue } from "./etat.js";
import {
  $,
  $$,
  couleur,
  dire,
  ecart,
  esc,
  fmt,
  jourLong,
  lundi,
  maj,
  nbSemaines,
  nom,
  pastille,
  pourcent,
  quand,
  quart,
  semaineChoisie,
  journeeDe,
  travail,
} from "./outils.js";
import { combiner, lisse, noeuds, plus, trace } from "./courbe.js";
import { ouvrirFiche } from "./fiches.js";
import { semaine, choisirJour } from "./semaine.js";

const svg = $("#mer-svg");
const sansMouvement = matchMedia("(prefers-reduced-motion: reduce)");

// Les semaines passées sont plus étroites.
const PASSE = 0.45;

let G = null;
let montre = null;
let anim = 0;
// Le dernier dessin, et celui que la petite vague a copié.
let dernier = "";
let copie = "";
let reglage = "";
let ymax = 26;
export let tire = null;
export const poserTire = (t) => (tire = t);
// Où tombe un jour (ou une fraction de jour), en pixels.
export const endroit = (d) => G.X((d - vue.debut) / 7);
// Le jour sous un pixel.
export const jourSous = (x) => {
  const [s, coupe] = [(x - 2) / G.u, vue.w0 * PASSE];
  return Math.floor(vue.debut + 7 * (s < coupe ? s / PASSE : vue.w0 + s - coupe));
};

// Pendant qu'on règle les révisions courtes, leurs heures forment une couche à
// part, en haut de la vague.
function couchesDe(v) {
  if (!ui.ajout?.revisions) return v.couches;
  const cours = v.couches.map((c) => [...c]);
  const revisions = v.total.map(() => 0);
  v.journees.forEach((j, k) => {
    const w = Math.floor(k / 7);
    for (const r of j.rappels) {
      cours[travail(r.id, v).c][w] -= r.h;
      revisions[w] += r.h;
    }
  });
  return [...cours, revisions];
}
const couches = (v) => ({ couches: couchesDe(v), retard: v.retard, total: v.total });
const enCouleur = (v) => ({ ...couches(v), cours: v.cours });

function geometrie() {
  const w = svg.clientWidth;
  const h = svg.clientHeight;
  const { w0 } = vue;
  const u = (w - 4) / (w0 * PASSE + (nbSemaines() - w0));
  const X = (s) => 2 + u * (s <= w0 ? s * PASSE : w0 * PASSE + s - w0);
  return { w, h, u, X, haut: 66, bas: h - 24, Y: (v) => h - 24 - (v / ymax) * (h - 24 - 66) };
}

export function dessiner() {
  if (svg.clientWidth < 40 || !montre) return;
  const g = (G = geometrie());
  const { X, Y } = g;
  const W = nbSemaines();
  const t = (vue.aujourdhui - vue.debut) / 7;
  const x = noeuds(W, vue.w0).map(X);
  const courbe = (v) => lisse(v, vue.w0);
  const bande = (haut, bas) => `M${trace(haut, x, Y)}L${trace(bas, x, Y, true)}Z`;

  const sel = semaineChoisie();
  const sx = X(sel);
  const sl = X(sel + 1) - sx;
  let o = `<defs>
    <pattern id="ha" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="2.4" height="7" fill="var(--ink)"/></pattern>
    <pattern id="rv" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" fill="var(--bg)"/><circle cx="3" cy="3" r="1.7" fill="var(--pri)"/></pattern>
    <clipPath id="pa"><rect width="${X(t)}" height="${g.h}"/></clipPath>
    <clipPath id="fu"><rect x="${X(t)}" width="${g.w}" height="${g.h}"/></clipPath>
  </defs>`;
  o += `<rect x="${sx}" y="${g.haut - 6}" width="${sl}" height="${g.bas - g.haut + 6}" rx="8" fill="var(--bg)" opacity=".75"/>`;

  // Les couches, une par cours.
  const plat = courbe(montre.total.map(() => 0));
  let pile = plat;
  let dessin = "";
  montre.couches.forEach((c, n) => {
    const haut = plus(pile, courbe(c));
    dessin += `<path d="${bande(haut, pile)}" ${n < vue.cours.length ? `fill="${couleur(n)}" stroke="var(--sky)"` : 'fill="url(#rv)" stroke="var(--pri)"'} stroke-width="1.5"${ui.ajout && ui.ajout.cours !== n ? ' opacity=".5"' : ""}/>`;
    pile = haut;
  });
  // Le retard, hachuré, en haut de la vague.
  const sous = combiner(pile, courbe(montre.retard), (h, r) => Math.max(0, h - r));
  o += `<g clip-path="url(#pa)" opacity=".45">${dessin}</g>`;
  o += `<g clip-path="url(#fu)">${dessin}<path d="${bande(pile, sous)}" fill="url(#ha)" opacity=".6"/></g>`;

  // La vague d'avant, un moment.
  if (fantome && fantome.total.length === W && fantome !== vue) {
    const avant = fantome.couches.map(courbe).reduce(plus, plat);
    // Pendant « Ajouter des heures », le vide laissé par ce qui s'allège.
    if (ui.ajout) o += `<path clip-path="url(#fu)" d="${bande(combiner(avant, pile, Math.max), pile)}" fill="var(--ink)" opacity=".13"/>`;
    o += `<path clip-path="url(#fu)" d="M${trace(avant, x, Y)}" fill="none" stroke="var(--ink)" stroke-width="2" stroke-linecap="round" stroke-dasharray="0 5"/>`;
  }

  // Le maximum, en pointillés discrets.
  if (Y(vue.max) > g.haut - 20) {
    o += `<path d="M0 ${Y(vue.max)}H${g.w}" stroke="var(--ink)" stroke-width="1.5" stroke-dasharray="8 5" opacity=".7"/>`;
    // À droite quand la ligne d'aujourd'hui est à gauche.
    const cote = X(t) < 84 ? `x="${g.w - 4}" text-anchor="end"` : 'x="4"';
    o += `<text ${cote} y="${Y(vue.max) - 6}" style="fill:var(--ink)">Max. ${pourcent(vue.max)} h</text>`;
  }
  o += `<path d="M0 ${g.bas}H${g.w}" stroke="var(--ink2)"/>`;

  // Les mois.
  let mois = -1;
  let libre = 0;
  for (let w = 0; w < W; w++) {
    const m = dire(lundi(w), { month: "short" });
    if (m !== mois) {
      mois = m;
      const x = X(w) + (w ? 0 : 1);
      if (x >= libre) {
        o += `<text x="${x}" y="${g.h - 6}">${m}</text>`;
        libre = x + 38;
      }
    }
  }
  // Aujourd'hui, les examens (points discrets) et les remises.
  o += `<path d="M${X(t)} ${g.haut - 4}V${g.bas}" stroke="var(--pri)" stroke-width="2.5" stroke-linecap="round"/>`;
  for (const i of vue.travaux.filter((i) => i.actif && place(i))) {
    const x = X(place(i)).toFixed(1);
    o += i.etiquette
      ? `<path class="lx" d="M${x} 34V${g.bas}" stroke="var(--ink)" stroke-width="2.2" stroke-linecap="round" stroke-dasharray="0 6" opacity=".8"/>`
      : `<circle cx="${x}" cy="${g.bas}" r="5.5" fill="${couleur(i.c)}" stroke="var(--ink)" stroke-width="1.5"/>`;
  }
  if (ui.ajout) o += ecarts();
  svg.innerHTML = dernier = o;
  petite();

  const poi = $("#poi");
  poi.hidden = sel < vue.w0;
  if (!poi.hidden) {
    const v = montre.total[sel];
    poi.style.left = `${sx + sl / 2}px`;
    poi.style.top = `${Y(v)}px`;
    poi.firstElementChild.textContent = fmt(v);
    poi.setAttribute("aria-valuenow", Math.round(v));
    poi.setAttribute("aria-valuemax", Math.round(ymax));
    poi.setAttribute("aria-valuetext", `Semaine du ${dire(lundi(sel))}, ${fmt(v)}`);
  }
}

// « +2 h », « −1 h 15 » : ce que l'aperçu change, semaine par semaine. Sur un
// petit écran, seulement la plus grosse hausse et la plus grosse baisse.
function ecarts() {
  const e = vue.total.map((h, w) => quart(h - garde.total[w]));
  const large = G.X(vue.w0 + 1) - G.X(vue.w0) >= 62;
  const gros = [e.indexOf(Math.max(...e)), e.lastIndexOf(Math.min(...e))];
  return e
    .map((h, w) => {
      if (!h || !(large || gros.includes(w))) return "";
      const y = Math.max(G.haut + 4, G.Y(Math.max(vue.total[w], garde.total[w])) - 9);
      return `<text class="ecart" text-anchor="middle" x="${(G.X(w) + G.X(w + 1)) / 2}" y="${y}">${ecart(h)}</text>`;
    })
    .join("");
}

// La place d'une échéance sur la vague, en semaines ; null hors de la vague.
const place = (i) => {
  const s = (i.d + 0.5 - vue.debut) / 7;
  return s >= 0 && s <= nbSemaines() ? s : null;
};

// La petite vague : épinglée en haut dès que la grande sort de l'écran, et
// dans les fiches qui montrent un aperçu.
export function petite() {
  const m = $("#mini");
  const fiche = $("#fiche");
  const dans = fiche.open && fiche.dataset.vague === "oui";
  const page = !$("#page-session").hidden && vue && G;
  const cachee = $("#mer").getBoundingClientRect().bottom > (m.hidden ? 150 : 165);
  if (!page || (!dans && (fiche.open || cachee))) {
    m.hidden = true;
    return;
  }
  if (dans) {
    if (m.previousElementSibling !== $("#dh")) $("#dh").after(m);
  } else if (m.parentElement !== document.body) document.body.append(m);
  const w = semaineChoisie();
  const a = (fantome ?? vue).total[w] ?? vue.total[w];
  const b = vue.total[w];
  // On passe ici à chaque pas du défilement : rien à refaire si rien n'a bougé.
  const voulu = [dans, w, a, b, innerWidth, innerHeight].join();
  if (!m.hidden && copie === dernier && reglage === voulu) return;
  reglage = voulu;
  m.hidden = false;
  const s = m.firstElementChild;
  s.setAttribute("viewBox", `0 ${G.haut - 8} ${G.w} ${G.bas - G.haut + 10}`);
  if (copie !== dernier) s.innerHTML = copie = dernier;
  const pm = $("#pm");
  pm.hidden = dans || w < vue.w0;
  if (!pm.hidden) {
    const q = s.getBoundingClientRect();
    const o = m.getBoundingClientRect();
    const k = q.height / (G.bas - G.haut + 10);
    pm.style.left = `${q.left - o.left + ((G.X(w) + G.X(w + 1)) / 2 / G.w) * q.width}px`;
    pm.style.top = `${Math.max(18, q.top - o.top + (G.Y(montre.total[w]) - G.haut + 8) * k)}px`;
    pm.setAttribute("aria-valuenow", Math.round(b));
    pm.setAttribute("aria-valuetext", `Semaine du ${dire(lundi(w))}, ${fmt(b)}`);
  }
  m.lastElementChild.innerHTML = `Semaine du ${dire(lundi(w))} : <b>${quart(a) === quart(b) ? fmt(b) : `${fmt(a)} → ${fmt(b)}`}</b>`;
}

const memeForme = (a, b) => JSON.stringify([a.couches, a.retard]) === JSON.stringify([b.couches, b.retard]);

// Redessine la vague, en glissant de l'ancienne forme à la nouvelle.
export function vagues(directe = false) {
  cancelAnimationFrame(anim);
  const but = enCouleur(vue);
  if (!tire) ymax = Math.max(12, vue.max * 1.2, Math.max(...vue.total, ...(ui.ajout ? garde.total : [])) + 2.5);
  const pareille = montre && montre.total.length === but.total.length && montre.couches.length === but.couches.length;
  if (!pareille || tire || directe || sansMouvement.matches || memeForme(montre, but)) {
    montre = but;
    dessiner();
    return;
  }
  const avant = montre;
  const debut = performance.now();
  const mix = (a, b, t) => a.map((v, k) => v + (b[k] - v) * t);
  const pas = (n) => {
    const u = Math.min(1, Math.max(0, n - debut) / 420);
    const t = 1 - (1 - u) ** 3;
    montre =
      u < 1
        ? {
            couches: avant.couches.map((a, c) => mix(a, but.couches[c], t)),
            retard: mix(avant.retard, but.retard, t),
            total: mix(avant.total, but.total, t),
          }
        : but;
    dessiner();
    if (u < 1) anim = requestAnimationFrame(pas);
  };
  pas(debut);
}

// ---- Les noms des examens, et un bouton par point de remise ----------------

export function drapeaux() {
  if (svg.clientWidth < 40) return;
  const g = geometrie();
  const boite = $("#flags");
  boite.innerHTML = "";
  const fin = [-9, -9];
  const rangs = [[], []];
  const examens = vue.travaux.filter((i) => i.etiquette && i.actif && place(i)).sort((a, b) => a.d - b.d);
  const drapeau = examens.map((i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "flag";
    b.style.borderColor = couleur(i.c);
    b.textContent = vue.cours.length > 1 ? `${i.etiquette} ${vue.cours[i.c].court}` : i.etiquette;
    b.setAttribute("aria-label", `${nom(i)}, ${dire(i.d)}`);
    if (innerWidth >= 900) {
      const q = document.createElement("span");
      q.className = "fd";
      q.textContent = ` ${dire(i.d)}`;
      b.append(q);
    }
    b.addEventListener("click", () => ouvrirFiche(i.id));
    survoler(b, () => bulle([i], g.X(place(i)), 62));
    return b;
  });
  boite.append(...drapeau);
  // Toutes les largeurs d'un coup : la page ne se mesure qu'une fois.
  const largeurs = drapeau.map((b) => b.offsetWidth);
  for (const [n, b] of drapeau.entries()) {
    const l = largeurs[n];
    const xi = g.X(place(examens[n]));
    const x = Math.max(0, Math.min(g.w - l, xi - l / 2));
    const k = x >= fin[0] + 4 ? 0 : x >= fin[1] + 4 ? 1 : fin[0] < fin[1] ? 0 : 1;
    fin[k] = x + l;
    rangs[k].push([b, x, l]);
    b.style.top = `${k * 30 + 2}px`;
  }
  for (const r of rangs) {
    let m = g.w + 3;
    for (const [b, x, l] of r.reverse()) {
      const y = Math.max(0, Math.min(x, m - 3 - l));
      b.style.left = `${y}px`;
      m = y;
    }
  }
  // Les remises : un bouton par point, ceux qui se touchent sont groupés.
  const groupes = [];
  for (const i of vue.travaux.filter((i) => i.actif && !i.etiquette && place(i)).sort((a, b) => a.d - b.d)) {
    const x = g.X(place(i));
    const q = groupes.at(-1);
    if (q && x - q.x1 < 18) {
      q.liste.push(i);
      q.x1 = x;
    } else groupes.push({ x0: x, x1: x, liste: [i] });
  }
  groupes.forEach((q, k) => {
    const b = document.createElement("button");
    const milieu = (q.x0 + q.x1) / 2;
    const gauche = k ? (groupes[k - 1].x1 + q.x0) / 2 : 0;
    const droite = groupes[k + 1] ? (q.x1 + groupes[k + 1].x0) / 2 : g.w;
    const l = Math.max(gauche, q.x0 - 20);
    b.type = "button";
    b.className = "pt0";
    b.style.cssText = `left:${l}px;width:${Math.min(droite, q.x1 + 20) - l}px;top:${g.bas - 30}px`;
    b.setAttribute("aria-label", q.liste.map((i) => `${nom(i)}, ${echeance(i)}`).join(" ; "));
    survoler(b, () => bulle(q.liste, milieu, null));
    b.addEventListener("click", () => {
      bulle(q.liste, milieu, null);
      bul.dataset.fixe = "1";
    });
    boite.append(b);
  });
}

const echeance = (i) => `${i.examen ? "examen le" : "à remettre le"} ${jourLong(i.d)}`;

// La bulle : le nom, la date et le % d'un point ou d'un examen.
const bul = $("#bul");
let fermeture;
const cacher = () => {
  bul.hidden = true;
  delete bul.dataset.fixe;
};
const plusTard = () => {
  clearTimeout(fermeture);
  fermeture = setTimeout(() => {
    if (!bul.dataset.fixe) cacher();
  }, 180);
};
function survoler(b, montrer) {
  b.addEventListener("pointerenter", (v) => {
    if (v.pointerType !== "mouse" || tire) return;
    clearTimeout(fermeture);
    delete bul.dataset.fixe;
    montrer();
  });
  b.addEventListener("pointerleave", (v) => v.pointerType === "mouse" && plusTard());
  b.addEventListener("focus", () => b.matches(":focus-visible") && montrer());
  b.addEventListener("blur", plusTard);
}
bul.addEventListener("pointerenter", () => clearTimeout(fermeture));
bul.addEventListener("pointerleave", (v) => v.pointerType === "mouse" && plusTard());
addEventListener(
  "pointerdown",
  (v) => {
    if (!bul.hidden && !v.target.closest("#bul, .pt0")) cacher();
  },
  true,
);

function bulle(liste, x, y) {
  bul.innerHTML = liste
    .map(
      (i) => `<button type="button" data-o="${esc(i.id)}">
        <span class="nom">${pastille(i)}<span>${esc(nom(i))}</span></span>
        <span class="s">${maj(echeance(i))}<br>${maj(quand(i.d))} · ${i.fait} % fait${i.poids != null ? ` · vaut ${pourcent(i.poids)} %` : ""}</span>
      </button>`,
    )
    .join("");
  bul.hidden = false;
  for (const b of $$("[data-o]", bul)) {
    b.addEventListener("click", () => {
      cacher();
      ouvrirFiche(b.dataset.o);
    });
  }
  const l = bul.offsetWidth;
  const large = $("#mer").clientWidth;
  bul.style.left = `${Math.max(0, Math.min(large - l, x - l / 2))}px`;
  bul.style.top = `${y ?? G.bas - 34 - bul.offsetHeight}px`;
}

// ---- Tirer la vague : les heures d'une semaine ------------------------------

const semaineSous = (x) => {
  for (let w = nbSemaines() - 1; w >= 0; w--) if (x >= G.X(w)) return w;
  return 0;
};

const heuresAujourdhui = (v) => journeeDe(v.aujourdhui, v).h;

function messageSemaine(w) {
  return (avant, apres) => {
    const [a, b] = [heuresAujourdhui(avant), heuresAujourdhui(apres)];
    const effet =
      quart(a) === quart(b) ? "Les autres semaines ont bougé." : `Aujourd'hui : ${fmt(a)} → ${fmt(b)}.`;
    return `Semaine du ${dire(lundi(w))} : ${fmt(apres.total[w])}. ${effet}`;
  };
}

function tirer(ev, w, echelle = 1) {
  const y0 = ev.clientY;
  const v0 = vue.total[w];
  const k = ((G.bas - G.haut) / ymax) * echelle;
  const min = garde.minimum[w];
  let action = null;
  tire = {
    vague: true,
    bouger(q) {
      const dy = q.clientY - y0;
      if (!action && Math.abs(dy) < 4) return;
      if (!action) poserFantome();
      const h = Math.max(min, Math.min(ymax, v0 - dy / k));
      action = { type: "semaine", d: lundi(w), h };
      apercu(action);
    },
    lacher() {
      if (action) agir(action, messageSemaine(w));
    },
  };
}

export function lacher() {
  const t = tire;
  tire = null;
  t?.lacher();
}

// Une poignée : au doigt, à la souris ou aux flèches du clavier.
export function poignee(el, commencer, clavier) {
  el.addEventListener("pointerdown", (v) => {
    v.preventDefault();
    el.focus({ focusVisible: false, preventScroll: true });
    el.setPointerCapture(v.pointerId);
    commencer(v);
  });
  el.addEventListener("pointermove", (v) => tire?.bouger(v));
  el.addEventListener("pointerup", lacher);
  el.addEventListener("pointercancel", lacher);
  el.addEventListener("keydown", (v) => {
    const haut = { ArrowUp: 1, ArrowDown: -1 }[v.key];
    const cote = { ArrowLeft: -1, ArrowRight: 1 }[v.key];
    if (!haut && !cote) return;
    v.preventDefault();
    clavier(haut ?? 0, cote ?? 0);
  });
}

export const bougerLaSemaine = (h) => {
  const w = semaineChoisie();
  agir({ type: "semaine", d: lundi(w), h: Math.max(garde.minimum[w], Math.round(garde.total[w]) + h, 0) });
};

export function choisirSemaine(w) {
  const n = Math.max(0, Math.min(nbSemaines() - 1, w));
  if (n !== semaineChoisie()) choisirJour(n === vue.w0 ? vue.aujourdhui : lundi(n));
}

const auClavier = (haut, cote) => (haut ? bougerLaSemaine(haut) : choisirSemaine(semaineChoisie() + cote));
poignee($("#poi"), (v) => tirer(v, semaineChoisie()), auClavier);

const petiteSvg = $("#mini > svg");
poignee(
  $("#pm"),
  (v) => tirer(v, semaineChoisie(), petiteSvg.clientHeight / (G.bas - G.haut + 10)),
  auClavier,
);
let surLaPetite = false;
const viser = (v) => {
  if ($("#fiche").open) return;
  const q = petiteSvg.getBoundingClientRect();
  choisirSemaine(semaineSous(((v.clientX - q.left) / q.width) * G.w));
};
petiteSvg.addEventListener("pointerdown", (v) => {
  surLaPetite = true;
  viser(v);
});
petiteSvg.addEventListener("pointermove", (v) => surLaPetite && viser(v));
addEventListener("pointerup", () => (surLaPetite = false));

let glisse = false;
svg.addEventListener("pointerdown", (v) => {
  if (v.button) return;
  const w = semaineSous(v.clientX - svg.getBoundingClientRect().left);
  choisirSemaine(w);
  glisse = true;
  if (v.pointerType !== "mouse" || ui.ajout) return;
  v.preventDefault();
  svg.setPointerCapture(v.pointerId);
  if (w >= vue.w0) tirer(v, w);
});
svg.addEventListener("pointermove", (v) => {
  if (tire) tire.bouger(v);
  else if (glisse && v.pointerType !== "mouse") choisirSemaine(semaineSous(v.clientX - svg.getBoundingClientRect().left));
});
const finir = () => {
  glisse = false;
  lacher();
};
svg.addEventListener("pointerup", finir);
svg.addEventListener("pointercancel", finir);

let image = 0;
addEventListener(
  "scroll",
  () => {
    image ||= requestAnimationFrame(() => {
      image = 0;
      petite();
    });
  },
  { passive: true },
);

// La fenêtre change de taille.
new ResizeObserver(() => {
  if (!vue || svg.clientWidth < 40) return;
  dessiner();
  drapeaux();
  semaine();
}).observe(svg);
