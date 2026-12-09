// Petit utilitaire DOM. Les valeurs externes passent toujours par textContent.

export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
      else if (k.startsWith("--")) el.style.setProperty(k, v);
      else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
      else if (k === "dataset") Object.assign(el.dataset, v);
      else if (v === true) el.setAttribute(k, "");
      else el.setAttribute(k, String(v));
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else if (c instanceof Node) el.appendChild(c);
    else el.appendChild(document.createTextNode(String(c)));
  }
}

const SVG_NS = "http://www.w3.org/2000/svg";
const ICONS = {
  // Barre latérale : trait fin, bouts arrondis (comme la barre latérale de claude.ai).
  calendrier: ["rect:3.5,5,17,15.5,3.5", "path:M3.5 10h17M8.5 3v3.5M15.5 3v3.5"],
  cours: ["path:M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5z", "path:M12 6.5v13"],
  echeances: ["path:M5.5 21V4.5", "path:M5.5 5c2.5-1.5 5-1.5 7 0s4.5 1.5 6.5 0v8c-2 1.5-4.5 1.5-6.5 0s-4.5-1.5-7 0"],
  projets: ["path:M3.5 8.5a2.5 2.5 0 0 1 2.5-2.5h3.5l2 2h6.5a2.5 2.5 0 0 1 2.5 2.5v6.5a2.5 2.5 0 0 1-2.5 2.5H6a2.5 2.5 0 0 1-2.5-2.5z"],
  estimations: ["circle:12,13.5,7", "path:M12 10v3.5l2 1.5M10 3.5h4"],
  aujourdhui: ["circle:12,12,8", "path:M12 7.5V12l3 1.8"],
  masemaine: ["path:M5 7h14M5 12h14M5 17h9"],
  chevron: ["path:M7 10l5 5 5-5"],
  poignee: ["path:M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01"],
  gauche: ["path:M15 6l-6 6 6 6"],
  droite: ["path:M9 6l6 6-6 6"],
  fermer: ["path:M6 6l12 12M18 6L6 18"],
  plus: ["path:M12 5v14M5 12h14"],
  fichier: ["path:M6 3h8l4 4v14H6z", "path:M14 3v4h4"],
  rafraichir: ["path:M20 11a8 8 0 1 0-2.3 5.7", "path:M20 4v7h-7"],
  menu: ["path:M4 7h16M4 12h16M4 17h16"],
  panneau: ["rect:3.5,4.5,17,15,3", "path:M14.5 4.5v15"],
  crayon: ["path:M4 20h4L19 9l-4-4L4 16z", "path:M13.5 6.5l4 4"],
};

export function icon(name) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("ic");
  for (const spec of ICONS[name] || []) {
    const [kind, rest] = spec.split(":");
    const el = document.createElementNS(SVG_NS, kind);
    if (kind === "path") el.setAttribute("d", rest);
    else if (kind === "rect") {
      const [x, y, w, hh, r] = rest.split(",");
      Object.entries({ x, y, width: w, height: hh, rx: r }).forEach(([k, v]) => el.setAttribute(k, v));
    } else if (kind === "circle") {
      const [cx, cy, r] = rest.split(",");
      Object.entries({ cx, cy, r }).forEach(([k, v]) => el.setAttribute(k, v));
    }
    svg.appendChild(el);
  }
  return svg;
}

export function bar(frac, color) {
  const p = Math.max(0, Math.min(1, frac || 0));
  return h("div", { class: "bar" }, h("i", { style: { width: `${(p * 100).toFixed(1)}%`, background: color || "" } }));
}

export function box(statut) {
  return h("span", { class: `box ${statut === "maitrise" ? "ok" : statut === "encours" ? "half" : ""}`, "aria-hidden": "true" });
}

export const STATUT_OBJ = { afaire: "À faire", encours: "En cours", maitrise: "Maîtrisé" };

/** Affiche un message éphémère en bas de l'écran. */
export function toast(msg, kind = "") {
  const el = h("div", { class: `toast ${kind}`, role: "status" }, msg);
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}
