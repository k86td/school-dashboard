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
  semaine: ["rect:3,5,18,16,2", "path:M3 10h18M8 3v4M16 3v4"],
  cours: ["path:M4 5h11a3 3 0 0 1 3 3v12H7a3 3 0 0 1-3-3z", "path:M8 9h6M8 13h6"],
  echeances: ["path:M12 3v4M12 17v4M3 12h4M17 12h4", "circle:12,12,4"],
  projets: ["rect:3,4,18,16,2", "path:M7 9l1.5 1.5L11 8M7 14.5l1.5 1.5L11 13.5M13.5 9.5h4M13.5 15h4"],
  estimations: ["circle:12,13,8", "path:M12 13l3-3M10 2h4M12 2v3"],
  gauche: ["path:M15 6l-6 6 6 6"],
  droite: ["path:M9 6l6 6-6 6"],
  fermer: ["path:M6 6l12 12M18 6L6 18"],
  plus: ["path:M12 5v14M5 12h14"],
  fichier: ["path:M6 3h8l4 4v14H6z", "path:M14 3v4h4"],
  rafraichir: ["path:M20 11a8 8 0 1 0-2.3 5.7", "path:M20 4v7h-7"],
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
