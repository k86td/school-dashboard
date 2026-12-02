// Balise machine des événements de l'agenda SchoolDashboard.
// Première ligne de la description : [sd] type=etude cours=MAT-1900 obj=MAT-1900/c5/o3,o4 statut=planifie
// puis "----" et le texte libre.

export const TYPES = ["examen", "remise", "labo", "etude", "tp"];
export const STATUTS = ["planifie", "complet", "partiel", "depasse", "manque"];
const ORDRE = ["type", "cours", "tag", "projet", "tache", "obj", "echeance", "statut", "fin", "note"];

// Google peut renvoyer une description éditée dans son interface en HTML (<br>).
function lignes(desc) {
  return String(desc || "").split(/\r?\n|<br\s*\/?>/i);
}

function decode(s) {
  return s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

/** Lit la balise ; renvoie null si la première ligne n'est pas une balise [sd]. */
export function parseTag(desc) {
  const premiere = decode(lignes(desc)[0].replace(/<[^>]*>/g, "")).trim();
  if (!premiere.startsWith("[sd]")) return null;
  const tag = {};
  for (const part of premiere.slice(4).trim().split(/\s+/)) {
    const i = part.indexOf("=");
    if (i <= 0) continue;
    tag[part.slice(0, i)] = part.slice(i + 1);
  }
  if (!TYPES.includes(tag.type)) return null;
  return tag;
}

/** Écrit la balise, clés dans un ordre stable, valeurs vides omises. */
export function formatTag(tag) {
  const keys = [...ORDRE, ...Object.keys(tag).filter((k) => !ORDRE.includes(k))];
  const parts = ["[sd]"];
  for (const k of keys) {
    const v = tag[k];
    if (v === undefined || v === null || v === "") continue;
    parts.push(`${k}=${String(v).replace(/\s+/g, "")}`);
  }
  return parts.join(" ");
}

/** Remplace (ou ajoute) la ligne [sd] en gardant le reste de la description. */
export function replaceTag(desc, tag) {
  const src = String(desc || "");
  const ligne = formatTag(tag);
  if (parseTag(src)) {
    const m = src.match(/\r?\n|<br\s*\/?>/i);
    return m ? ligne + src.slice(m.index) : ligne;
  }
  return src ? `${ligne}\n----\n${src}` : ligne;
}

/** Texte libre de la description (après « ---- »), sans la balise. */
export function freeText(desc) {
  const ls = lignes(desc);
  if (!parseTag(desc)) return ls.join("\n").replace(/<[^>]*>/g, "").trim();
  let i = 1;
  if ((ls[1] || "").trim() === "----") i = 2;
  return decode(ls.slice(i).join("\n").replace(/<[^>]*>/g, "")).trim();
}

/**
 * "MAT-1900/c5/o3,o4" → ["MAT-1900/c5/o3", "MAT-1900/c5/o4"].
 * Un élément sans « / » reprend le cours et le chapitre du précédent.
 */
export function expandObj(value) {
  if (!value) return [];
  const out = [];
  let prefix = "";
  for (const raw of String(value).split(",")) {
    const v = raw.trim();
    if (!v) continue;
    if (v.includes("/")) {
      out.push(v);
      prefix = v.slice(0, v.lastIndexOf("/"));
    } else if (prefix) {
      out.push(`${prefix}/${v}`);
    }
  }
  return out;
}

/** Forme courte inverse de expandObj. */
export function compactObj(ids) {
  const out = [];
  let prefix = "";
  for (const id of ids) {
    const p = id.slice(0, id.lastIndexOf("/"));
    out.push(p === prefix ? id.slice(p.length + 1) : id);
    prefix = p;
  }
  return out.join(",");
}

/** Identifiant de balise "MAT-1900/c5/o3" ↔ id de document "MAT-1900__c5__o3". */
export const objDocId = (id) => id.split("/").join("__");
export const objTagId = (docId) => docId.split("__").join("/");
