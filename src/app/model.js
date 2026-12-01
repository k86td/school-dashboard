// Calculs purs à partir de l'agenda et de la base. Aucun accès réseau ici.
import { parseTag, expandObj, objDocId, freeText } from "./tag.js";
import { parseYmd, DAY, joursEntre } from "./dates.js";

export const HEURES_PAR_POIDS = 0.5; // 1 poids ≈ 30 min
export const SEUIL_OUBLI_JOURS = 14;

/** Événement Google → objet du dashboard. */
export function normalizeEvent(raw) {
  const allDay = !!raw.start?.date && !raw.start?.dateTime;
  const start = allDay ? parseYmd(raw.start.date) : new Date(raw.start?.dateTime);
  const end = allDay ? parseYmd(raw.end?.date || raw.start.date) : new Date(raw.end?.dateTime || raw.start?.dateTime);
  const tag = parseTag(raw.description);
  let fin = null;
  if (tag?.fin && /^\d{1,2}:\d{2}$/.test(tag.fin)) {
    const [h, m] = tag.fin.split(":").map(Number);
    fin = new Date(start);
    fin.setHours(h, m, 0, 0);
    if (fin < start) fin = new Date(fin.getTime() + DAY);
  }
  return {
    id: raw.id,
    titre: raw.summary || "(sans titre)",
    lieu: raw.location || "",
    start,
    end,
    allDay,
    description: raw.description || "",
    note: freeText(raw.description),
    tag,
    type: tag ? tag.type : "autre",
    cours: tag?.cours || "",
    statut: tag ? tag.statut || (["etude", "tp"].includes(tag.type) ? "planifie" : "") : "",
    fin,
    objIds: tag ? expandObj(tag.obj).map(objDocId) : [],
    echeance: tag?.echeance ? objDocId(tag.echeance) : "",
    // Bloc de tâche : [sd] type=tp projet=tp2 tache=lexer (cours=… ou tag=…)
    projet: tag?.projet || "",
    tache: tag?.projet && tag?.tache ? `${tag.projet}__${tag.tache}` : "",
    tagCat: tag?.tag || "",
  };
}

export const estBloc = (ev) => ev.type === "etude" || ev.type === "tp";
export const marque = (ev) => ["complet", "partiel", "depasse"].includes(ev.statut);

/** Minutes réellement faites pour un bloc marqué. */
export function minutesFaites(ev) {
  if (!marque(ev)) return 0;
  const fin = ev.fin || ev.end;
  return Math.max(0, (fin - ev.start) / 60000);
}

export const minutesPrevues = (ev) => Math.max(0, (ev.end - ev.start) / 60000);

/** Proportion faite d'un bloc partiel, entre 0 et 1. */
export function proportion(ev) {
  if (ev.statut !== "partiel") return ev.statut === "planifie" ? 0 : 1;
  const p = minutesFaites(ev) / (minutesPrevues(ev) || 1);
  return Math.min(1, Math.max(0, p));
}

/** Répartit les événements qui se chevauchent dans une journée en colonnes. */
export function lanes(evs) {
  const sorted = [...evs].sort((a, b) => a.start - b.start || b.end - a.end);
  const out = new Map();
  let groupe = [];
  let groupeFin = 0;
  const flush = () => {
    const cols = [];
    for (const ev of groupe) {
      let c = cols.findIndex((fin) => fin <= ev.start);
      if (c < 0) c = cols.length;
      cols[c] = visibleEnd(ev);
      out.set(ev.id, { col: c, cols: 0 });
    }
    for (const ev of groupe) out.get(ev.id).cols = cols.length;
    groupe = [];
  };
  for (const ev of sorted) {
    if (groupe.length && ev.start >= groupeFin) flush();
    groupe.push(ev);
    groupeFin = Math.max(groupeFin, visibleEnd(ev));
  }
  if (groupe.length) flush();
  return out;
}

/** Fin affichée : un bloc dépassé s'allonge jusqu'à la fin réelle. */
export const visibleEnd = (ev) => (ev.statut === "depasse" && ev.fin && ev.fin > ev.end ? ev.fin : ev.end);

/* ------------------------------------------------------------ objectifs */

export function objectifsDuCours(objectifs, sigle) {
  return objectifs.filter((o) => o.cours === sigle);
}

export function objectifsDuChapitre(objectifs, sigle, chap) {
  return objectifs.filter((o) => o.cours === sigle && o.chapitre === chap);
}

export const maitrises = (objs) => objs.filter((o) => o.statut === "maitrise").length;

/** Date la plus récente de pratique parmi des objectifs (ou null). */
export function dernierePratique(objs) {
  let best = null;
  for (const o of objs) if (o.dernierePratique && (!best || o.dernierePratique > best)) best = o.dernierePratique;
  return best;
}

export function oublie(date, now = new Date()) {
  return !!date && joursEntre(new Date(date), now) > SEUIL_OUBLI_JOURS;
}

/** « À revoir » : objectifs non maîtrisés ou maîtrisés depuis longtemps, jamais pratiqués d'abord puis les plus anciens. */
export function aRevoir(objs, n = 3, now = new Date()) {
  return [...objs]
    .filter((o) => o.statut !== "maitrise" || !o.dernierePratique || oublie(o.dernierePratique, now))
    .sort((a, b) => (a.dernierePratique || "").localeCompare(b.dernierePratique || ""))
    .slice(0, n);
}

/** Prochain bloc d'étude planifié qui vise l'objectif. */
export function prochainBloc(events, objId, now = new Date()) {
  return events
    .filter((e) => e.type === "etude" && e.statut === "planifie" && e.start >= now && e.objIds.includes(objId))
    .sort((a, b) => a.start - b.start)[0] || null;
}

/* ------------------------------------------------------------ échéances */

export const LIBELLE_ECHEANCE = { examen: "Examen", tp: "Remise TP", projet: "Remise projet", labo: "Remise labo" };
export const COULEUR_ECHEANCE = { examen: "exam", tp: "remise", projet: "tp", labo: "labo" };

export function dateEcheance(e) {
  return e.heure ? new Date(`${e.date}T${e.heure}:00`) : (() => { const d = parseYmd(e.date); d.setHours(23, 59); return d; })();
}

/** Préparation et indicateur d'une échéance. */
export function preparation(ech, { objectifs, events, now = new Date() }) {
  const blocs = events.filter((ev) => estBloc(ev) && ev.echeance === ech.id);
  const prevus = blocs.filter((ev) => ev.statut === "planifie" && ev.end > now);
  const heuresPlanifiees = prevus.reduce((s, ev) => s + minutesPrevues(ev), 0) / 60;
  let fait, total, restantH, libelle;
  if (ech.type === "examen") {
    const chaps = ech.chapitres || [];
    const objs = objectifs.filter((o) => o.cours === ech.cours && (chaps.length === 0 || chaps.includes(o.chapitre)));
    fait = maitrises(objs);
    total = objs.length;
    restantH = objs.filter((o) => o.statut !== "maitrise").reduce((s, o) => s + (Number(o.poids) || 1), 0) * HEURES_PAR_POIDS;
    libelle = "objectifs";
  } else {
    const faitesH = blocs.reduce((s, ev) => s + minutesFaites(ev), 0) / 60;
    fait = faitesH;
    total = Number(ech.effortHeures) || 0;
    restantH = Math.max(0, total - faitesH);
    libelle = "heures";
  }
  const jours = joursEntre(now, dateEcheance(ech));
  let indicateur;
  if (restantH <= 0) indicateur = "ok";
  else if (prevus.length === 0) indicateur = "aplanifier";
  else if (heuresPlanifiees >= restantH) indicateur = "ok";
  else if (heuresPlanifiees >= 0.75 * restantH) indicateur = "serre";
  else indicateur = jours < 7 ? "risque" : "serre";
  return { fait, total, libelle, restantH, heuresPlanifiees, prevus, blocs, indicateur, jours };
}

export const INDICATEURS = {
  ok: { label: "En bonne voie", cls: "good" },
  serre: { label: "Serré", cls: "warn" },
  risque: { label: "À risque", cls: "bad" },
  aplanifier: { label: "À planifier", cls: "warn" },
};

/** Groupe les échéances : cette semaine, semaine prochaine, plus tard. */
export function grouperEcheances(echs, lundi, now = new Date()) {
  const g = { semaine: [], prochaine: [], plusTard: [], passees: [] };
  const finSemaine = new Date(lundi.getTime() + 7 * DAY);
  const finProchaine = new Date(lundi.getTime() + 14 * DAY);
  for (const e of echs) {
    const d = dateEcheance(e);
    if (d < now) g.passees.push(e);
    else if (d < finSemaine) g.semaine.push(e);
    else if (d < finProchaine) g.prochaine.push(e);
    else g.plusTard.push(e);
  }
  for (const k in g) g[k].sort((a, b) => dateEcheance(a) - dateEcheance(b));
  return g;
}
