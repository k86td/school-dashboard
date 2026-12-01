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
 * - modifier / retirer : un événement de la semaine qui porte une balise [sd].
 *   « deplacer » et « renommer » (anciennes réponses) deviennent des « modifier ».
 * objectifs (facultatif) : ids de balise connus ("SIGLE/c5/o3"), pour écarter les ids inventés.
 * Renvoie { ok: [...], rejets: [{op, raison}] }.
 */
export function validerOperations(ops, { events, cours, objectifs }) {
  const ok = [];
  const rejets = [];
  const sigles = new Set(cours.map((c) => c.id));
  const connus = objectifs ? new Set(objectifs) : null;
  const objValides = (liste, sigle) => (Array.isArray(liste) ? liste : []).map(String)
    .filter((id) => id.startsWith(`${sigle}/`) && (!connus || connus.has(id)));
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
      const obj = objValides(op.obj, op.cours);
      const echeance = typeof op.echeance === "string" && op.echeance.startsWith(`${op.cours}/`) ? op.echeance : "";
      ok.push({ op: "ajouter", titre, type: op.type, cours: op.cours, debut, fin, obj, echeance });
      continue;
    }
    const ev = parId.get(op.id);
    if (!ev) { rejet("événement introuvable dans la semaine"); continue; }
    if (!ev.tag) { rejet("événement sans balise [sd] : jamais modifié"); continue; }
    if (op.op === "retirer") { ok.push({ op: "retirer", ev }); continue; }
    if (!["modifier", "deplacer", "renommer"].includes(op.op)) { rejet(`opération inconnue : ${op.op}`); continue; }

    const m = { op: "modifier", ev };
    if (op.debut !== undefined || op.fin !== undefined) {
      const debut = parseLocal(op.debut), fin = parseLocal(op.fin);
      if (!debut || !fin || fin <= debut) { rejet("heures invalides"); continue; }
      if (+debut !== +ev.start || +fin !== +ev.end) { m.debut = debut; m.fin = fin; }
    }
    if (op.titre !== undefined) {
      const titre = String(op.titre || "").trim().slice(0, 120);
      if (!titre) { rejet("titre manquant"); continue; }
      if (titre !== ev.titre) m.titre = titre;
    }
    // Objectifs : liste complète (obj) ou changements (ajouterObj / retirerObj).
    const actuels = ev.objIds.map((id) => id.split("__").join("/"));
    let obj = null;
    if (Array.isArray(op.obj)) obj = objValides(op.obj, ev.cours);
    if (Array.isArray(op.ajouterObj) || Array.isArray(op.retirerObj)) {
      const retirer = new Set((op.retirerObj || []).map(String));
      obj = [...(obj || actuels).filter((id) => !retirer.has(id)), ...objValides(op.ajouterObj, ev.cours)];
    }
    if (obj) {
      obj = [...new Set(obj)];
      if (obj.join() !== actuels.join()) m.obj = obj;
    }
    if (op.echeance !== undefined) {
      const ech = typeof op.echeance === "string" && op.echeance.startsWith(`${ev.cours}/`) ? op.echeance : "";
      if (op.echeance && !ech) { rejet(`échéance d'un autre cours : ${op.echeance}`); continue; }
      if (ech !== (ev.tag.echeance || "")) m.echeance = ech;
    }
    if (Object.keys(m).length === 2) { rejet(`aucun changement pour « ${ev.titre} »`); continue; }
    ok.push(m);
  }
  return { ok, rejets };
}

/** Balise d'un événement existant après une opération « modifier ». */
export function tagModifie(ev, m) {
  const tag = { ...ev.tag };
  if (m.obj) { if (m.obj.length) tag.obj = compactObj(m.obj); else delete tag.obj; }
  if (m.echeance !== undefined) { if (m.echeance) tag.echeance = m.echeance; else delete tag.echeance; }
  return tag;
}

/** Balise d'un nouvel événement. */
export function tagAjout(op) {
  const tag = { type: op.type, cours: op.cours };
  if (op.obj.length) tag.obj = compactObj(op.obj);
  if (op.echeance) tag.echeance = op.echeance;
  if (op.type === "etude" || op.type === "tp") tag.statut = "planifie";
  return tag;
}
