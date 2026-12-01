// Glisser dans la grille de la semaine : créer un événement, déplacer un bloc, étirer sa fin.
// Les calculs sont purs (testés) ; la partie DOM manipule directement les éléments pendant le geste,
// puis rend la main au rendu normal une fois le geste fini.

export const PAS_MIN = 15; // aimantation au quart d'heure
export const DUREE_MIN = 15;
const SEUIL_PX = 4; // en dessous, c'est un clic

export const aimanter = (min, pas = PAS_MIN) => Math.round(min / pas) * pas;

/** Minutes depuis minuit pour une position verticale dans une colonne (y en px depuis le haut de la grille). */
export function minutesAuY(y, hMin, heurePx) {
  return aimanter(hMin * 60 + (y / heurePx) * 60);
}

/** Date du jour `jour` (minuit local) + `min` minutes. */
export function aMinutes(jour, min) {
  const d = new Date(jour);
  d.setHours(0, 0, 0, 0);
  d.setMinutes(min);
  return d;
}

/** Nouvelle plage d'un bloc déplacé : décalage en minutes (aimanté) et changement de jour. */
export function deplacerPlage(start, end, deltaMin, jourCible) {
  const duree = end - start;
  const debutMin = aimanter(start.getHours() * 60 + start.getMinutes() + deltaMin);
  const borne = Math.max(0, Math.min(debutMin, 24 * 60 - duree / 60000));
  const debut = aMinutes(jourCible, borne);
  return { debut, fin: new Date(debut.getTime() + duree) };
}

/** Nouvelle fin d'un bloc étiré (au moins DUREE_MIN après le début, au plus minuit). */
export function etirerFin(start, finMin) {
  const debutMin = start.getHours() * 60 + start.getMinutes();
  const m = Math.min(24 * 60, Math.max(debutMin + DUREE_MIN, aimanter(finMin)));
  return aMinutes(start, m);
}

/** Plage créée en glissant de minA à minB (dans n'importe quel ordre) ; un simple clic donne 1 h. */
export function plageCreation(jour, minA, minB) {
  let a = Math.min(minA, minB), b = Math.max(minA, minB);
  if (b - a < DUREE_MIN) b = a + 60;
  b = Math.min(b, 24 * 60);
  return { debut: aMinutes(jour, a), fin: aMinutes(jour, b) };
}

/* ------------------------------------------------------------ DOM */

const heureTxt = (d) => `${d.getHours()} h${d.getMinutes() ? " " + String(d.getMinutes()).padStart(2, "0") : ""}`;

function colonneSous(x) {
  for (const col of document.querySelectorAll(".day[data-jour]")) {
    const r = col.getBoundingClientRect();
    if (x >= r.left && x < r.right) return col;
  }
  return null;
}

const jourDe = (col) => { const [y, m, d] = col.dataset.jour.split("-").map(Number); return new Date(y, m - 1, d); };

/**
 * Démarre un geste. mode : "creer" (sur une colonne vide), "deplacer" ou "etirer" (sur un bloc).
 * opts : { ctx, ev?, hMin, heurePx, col, el? , fini(resultat) }
 */
export function demarrer(e, mode, opts) {
  if (e.button !== 0 || e.pointerType === "touch") return;
  const { ctx, ev, hMin, heurePx } = opts;
  const x0 = e.clientX, y0 = e.clientY;
  const col0 = typeof opts.col === "function" ? opts.col() : opts.col;
  const yDans = (col, y) => y - col.getBoundingClientRect().top;
  const minDepart = minutesAuY(yDans(col0, y0), hMin, heurePx);
  let actif = false, ghost = null, resultat = null;
  if (mode !== "creer") e.stopPropagation();

  const topDe = (d) => ((d.getHours() - hMin) * 60 + d.getMinutes()) / 60 * heurePx;
  const poser = (el, debut, fin) => {
    el.style.top = `${topDe(debut)}px`;
    el.style.height = `${Math.max(18, ((fin - debut) / 3600000) * heurePx - 2)}px`;
    const lbl = el.querySelector(".drag-h") || el.appendChild(Object.assign(document.createElement("span"), { className: "drag-h" }));
    lbl.textContent = `${heureTxt(debut)} – ${heureTxt(fin)}`;
  };

  const move = (m) => {
    if (!actif) {
      if (Math.hypot(m.clientX - x0, m.clientY - y0) < SEUIL_PX) return;
      actif = true;
      ctx.dragging = true;
      document.body.classList.add("dragging", `geste-${mode}`);
      if (mode === "creer") { ghost = document.createElement("div"); ghost.className = "ev ghost"; col0.appendChild(ghost); }
      else { ghost = opts.el; ghost.classList.add("moving"); ghost.style.left = "3px"; ghost.style.width = "calc(100% - 6px)"; }
    }
    m.preventDefault();
    if (mode === "creer") {
      resultat = plageCreation(jourDe(col0), minDepart, minutesAuY(yDans(col0, m.clientY), hMin, heurePx));
      poser(ghost, resultat.debut, resultat.fin);
    } else if (mode === "deplacer") {
      const col = colonneSous(m.clientX) || ghost.parentElement;
      if (col !== ghost.parentElement) col.appendChild(ghost);
      resultat = deplacerPlage(ev.start, ev.end, ((m.clientY - y0) / heurePx) * 60, jourDe(col));
      poser(ghost, resultat.debut, resultat.fin);
    } else {
      const finMin = (ev.end - new Date(ev.start).setHours(0, 0, 0, 0)) / 60000;
      resultat = { debut: ev.start, fin: etirerFin(ev.start, finMin + ((m.clientY - y0) / heurePx) * 60) };
      poser(ghost, resultat.debut, resultat.fin);
    }
  };

  const up = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
    document.body.classList.remove("dragging", `geste-${mode}`);
    if (mode === "creer" && !actif) resultat = plageCreation(jourDe(col0), minDepart, minDepart);
    if (actif && mode !== "creer") {
      // Le clic qui suit un glissement ne doit pas ouvrir le popover.
      ctx.ignorerClic = true;
      setTimeout(() => { ctx.ignorerClic = false; }, 0);
    }
    ghost?.classList.contains("ghost") && ghost.remove();
    ctx.dragging = false;
    if (actif || mode === "creer") opts.fini(resultat);
    else ctx.rerender();
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
}
