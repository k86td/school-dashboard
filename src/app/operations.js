// Opérations sur l'agenda proposées par Claude depuis la vue semaine. Validation pure, sans réseau.
import { TYPES, compactObj } from "./tag.js";

const DATE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;

function parseLocal(s) {
  if (typeof s !== "string" || !DATE_RE.test(s)) return null;
  const d = new Date(s.length === 16 ? `${s}:00` : s);
  return isNaN(d) ? null : d;
}

/**
 * Garde seulement les opérations applicables :
 * - ajouter : type connu, cours connu, début < fin ;
 * - deplacer / renommer / retirer : un événement de la semaine qui porte une balise [sd].
 * Renvoie { ok: [...], rejets: [{op, raison}] }.
 */
export function validerOperations(ops, { events, cours }) {
  const ok = [];
  const rejets = [];
  const sigles = new Set(cours.map((c) => c.id));
  const parId = new Map(events.map((e) => [e.id, e]));
  for (const op of Array.isArray(ops) ? ops : []) {
    const rejet = (raison) => rejets.push({ op, raison });
    if (!op || typeof op !== "object") continue;
    if (op.op === "ajouter") {
      const debut = parseLocal(op.debut), fin = parseLocal(op.fin);
      if (!TYPES.includes(op.type)) { rejet("type inconnu"); continue; }
      if (!sigles.has(op.cours)) { rejet(`cours inconnu : ${op.cours}`); continue; }
      if (!debut || !fin || fin <= debut) { rejet("heures invalides"); continue; }
      const titre = String(op.titre || "").trim().slice(0, 120);
      if (!titre) { rejet("titre manquant"); continue; }
      const obj = (Array.isArray(op.obj) ? op.obj : []).map(String).filter((id) => id.startsWith(`${op.cours}/`));
      const echeance = typeof op.echeance === "string" && op.echeance.startsWith(`${op.cours}/`) ? op.echeance : "";
      ok.push({ op: "ajouter", titre, type: op.type, cours: op.cours, debut, fin, obj, echeance });
      continue;
    }
    const ev = parId.get(op.id);
    if (!ev) { rejet("événement introuvable dans la semaine"); continue; }
    if (!ev.tag) { rejet("événement sans balise [sd] : jamais modifié"); continue; }
    if (op.op === "deplacer") {
      const debut = parseLocal(op.debut), fin = parseLocal(op.fin);
      if (!debut || !fin || fin <= debut) { rejet("heures invalides"); continue; }
      ok.push({ op: "deplacer", ev, debut, fin });
    } else if (op.op === "renommer") {
      const titre = String(op.titre || "").trim().slice(0, 120);
      if (!titre) { rejet("titre manquant"); continue; }
      ok.push({ op: "renommer", ev, titre });
    } else if (op.op === "retirer") {
      ok.push({ op: "retirer", ev });
    } else {
      rejet(`opération inconnue : ${op.op}`);
    }
  }
  return { ok, rejets };
}

/** Balise d'un nouvel événement. */
export function tagAjout(op) {
  const tag = { type: op.type, cours: op.cours };
  if (op.obj.length) tag.obj = compactObj(op.obj);
  if (op.echeance) tag.echeance = op.echeance;
  if (op.type === "etude" || op.type === "tp") tag.statut = "planifie";
  return tag;
}
