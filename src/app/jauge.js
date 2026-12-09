// Jauge « où j'en suis, où je devrais être » et plan de la semaine. Calculs purs, sans réseau.
// Voir docs/DESIGN.md §13.
//   echeances/{id}   + phases: [{ id, nom, part: 0-100, limite: "AAAA-MM-JJ", mode: objectifs|temps|manuel, pct? }], debut?: "AAAA-MM-JJ"
//   plan/{id}        { titre, jour?: "AAAA-MM-JJ", dureeMin, echeance?, phase?, cours?, projet?, tache?, obj?: [ids de document],
//                      fait, faitLe?, ordre }   sans jour = « À placer »
//   capacite/{AAAA-MM-JJ} { minutes }
import { addDays, parseYmd, startOfDay, ymd, joursEntre } from "./dates.js";
import { HEURES_PAR_POIDS, dateEcheance } from "./model.js";
import { objectifsCouverts, seancesDe } from "./revision.js";
import { reelMin, terminee } from "./projets.js";

export const MODES = [["objectifs", "Objectifs vus"], ["temps", "Éléments du plan"], ["manuel", "À la main"]];

/** Capacité par défaut d'une journée, en minutes (dimanche = 0, samedi = 6). */
export const CAPACITE_DEFAUT = { 0: 300, 6: 300, 1: 240, 2: 240, 3: 240, 4: 240, 5: 240 };

export const SEUILS = { dansLesTemps: 3, retard: 15, avance: 10, risqueJours: 2 };

export const ETATS = {
  fini: { label: "Terminé", cls: "good" },
  avance: { label: "En avance", cls: "good" },
  ok: { label: "Dans les temps", cls: "good" },
  retard: { label: "En retard", cls: "warn" },
  risque: { label: "À risque", cls: "bad" },
};

const slugPhase = (nom) => String(nom || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "phase";

/** Id unique de phase à partir du nom (comprendre, comprendre-2…). */
export function idPhase(nom, existants = []) {
  const base = slugPhase(nom);
  let id = base;
  for (let i = 2; existants.includes(id); i++) id = `${base}-${i}`;
  return id;
}

/** Modèles proposés (parts et position de la limite dans le temps disponible, 0 à 1). */
export const MODELES = {
  examen: [
    { nom: "Comprendre", part: 50, mode: "objectifs", frac: 0.5 },
    { nom: "Pratiquer", part: 40, mode: "temps", frac: 0.9 },
    { nom: "Réviser les fragiles", part: 10, mode: "temps", frac: 1 },
  ],
  remise: [
    { nom: "Concevoir", part: 15, mode: "temps", frac: 0.2 },
    { nom: "Réaliser", part: 65, mode: "temps", frac: 0.8 },
    { nom: "Vérifier et rendre", part: 20, mode: "temps", frac: 1 },
  ],
};

/**
 * Phases proposées pour une échéance : les limites s'étalent entre aujourd'hui (ou 14 jours avant
 * la date si elle est plus lointaine) et le jour de l'échéance.
 */
export function phasesParDefaut(ech, now = new Date()) {
  const fin = parseYmd(ech.date);
  const debut = startOfDay(now) > addDays(fin, -14) ? startOfDay(now) : addDays(fin, -14);
  const jours = Math.max(1, joursEntre(debut, fin));
  const modele = ech.type === "examen" ? MODELES.examen : MODELES.remise;
  const ids = [];
  return modele.map((m) => {
    const id = idPhase(m.nom, ids);
    ids.push(id);
    return { id, nom: m.nom, part: m.part, mode: m.mode, limite: ymd(addDays(debut, Math.round(jours * m.frac))) };
  });
}

/** Phases enregistrées, nettoyées (ids uniques, parts positives, limites valides). */
export function phasesDe(ech) {
  const liste = Array.isArray(ech.phases) ? ech.phases : [];
  const ids = [];
  return liste.filter((p) => p && p.nom && /^\d{4}-\d{2}-\d{2}$/.test(p.limite || "")).map((p) => {
    const id = p.id && !ids.includes(p.id) ? p.id : idPhase(p.nom, ids);
    ids.push(id);
    return { id, nom: String(p.nom), part: Math.max(0, Number(p.part) || 0), limite: p.limite, mode: ["objectifs", "temps", "manuel"].includes(p.mode) ? p.mode : "temps", pct: Number(p.pct) || 0 };
  });
}

/** Projet scolaire lié à une échéance : même cours, même date. */
export const projetLie = (ech, projets) => projets.find((p) => p.cours === ech.cours && p.echeance === ech.date && p.statut !== "termine") || null;

/** Heure limite d'une phase : la fin de la journée. */
const finDeJour = (ymdStr) => addDays(parseYmd(ymdStr), 1);

/** Début de chaque phase : la limite de la précédente ; la première commence à `debut` (ou 7 jours avant sa limite). */
export function debutsPhases(ech, phases) {
  const premier = ech.debut ? parseYmd(ech.debut) : addDays(parseYmd(phases[0].limite), -7);
  return phases.map((p, i) => (i === 0 ? premier : finDeJour(phases[i - 1].limite)));
}

/** Cible du jour, de 0 à 100 : parts des phases échues + part de la phase en cours selon le temps écoulé. */
export function cibleAu(phases, debuts, now = new Date()) {
  const total = phases.reduce((s, p) => s + p.part, 0) || 1;
  let somme = 0;
  for (let i = 0; i < phases.length; i++) {
    const fin = finDeJour(phases[i].limite);
    if (now >= fin) { somme += phases[i].part; continue; }
    if (now > debuts[i]) somme += phases[i].part * ((now - debuts[i]) / (fin - debuts[i]));
    break;
  }
  return Math.min(100, (somme / total) * 100);
}

/** Objectifs « vus » : statut changé ou au moins une séance. */
export const objectifVu = (o, seances) => (o.statut && o.statut !== "afaire") || seancesDe(o.id, seances).length > 0;

const elementsPhase = (plan, ech, phaseId) => plan.filter((p) => p.echeance === ech.id && p.phase === phaseId);

/** Progression d'une phase, de 0 à 100. */
export function progressionPhase(ech, ph, { objectifs = [], seances = [], plan = [] }) {
  if (ph.mode === "manuel") return Math.min(100, Math.max(0, ph.pct || 0));
  if (ph.mode === "objectifs") {
    const objs = objectifsCouverts(ech, objectifs);
    return objs.length ? (objs.filter((o) => objectifVu(o, seances)).length / objs.length) * 100 : 0;
  }
  const items = elementsPhase(plan, ech, ph.id);
  const total = items.reduce((s, x) => s + (Number(x.dureeMin) || 0), 0);
  if (!total) return 0;
  return (items.filter((x) => x.fait).reduce((s, x) => s + (Number(x.dureeMin) || 0), 0) / total) * 100;
}

/** Charge totale estimée d'une échéance, en minutes (null si inconnue). */
export function chargeMin(ech, { objectifs = [] }) {
  if (ech.type === "examen") {
    const objs = objectifsCouverts(ech, objectifs);
    return objs.length ? Math.round(objs.reduce((s, o) => s + (Number(o.poids) || 1), 0) * HEURES_PAR_POIDS * 60) : null;
  }
  return ech.effortHeures ? Math.round(Number(ech.effortHeures) * 60) : null;
}

/** Progression d'un projet lié : minutes comptées (réel, ou tout l'estimé si terminée) sur le total estimé. */
export function progressionProjet(projet, taches, seances) {
  const liste = taches.filter((t) => t.projet === projet.id);
  const total = liste.reduce((s, t) => s + (Number(t.estimeMin) || 0), 0);
  if (!total) return null;
  const fait = liste.reduce((s, t) => s + (terminee(t) ? Number(t.estimeMin) || 0 : Math.min(Number(t.estimeMin) || 0, reelMin(t, seances))), 0);
  return (fait / total) * 100;
}

/**
 * Jauge d'une échéance : phases avec leur progression, progression globale, cible du jour, écart et état.
 * mode : « phases » (phases définies), « projet » (projet lié, progression selon ses tâches) ou « sans ».
 */
export function jauge(ech, data, now = new Date()) {
  const base = { ech, now };
  const jours = joursEntre(now, dateEcheance(ech));
  let phases = phasesDe(ech);
  let mode = "phases";
  let progression, cible, lignes;
  if (phases.length) {
    const debuts = debutsPhases(ech, phases);
    lignes = phases.map((p, i) => ({ ...p, debut: debuts[i], pct: progressionPhase(ech, p, data) }));
    const total = phases.reduce((s, p) => s + p.part, 0) || 1;
    progression = lignes.reduce((s, p) => s + (p.part / total) * p.pct, 0);
    cible = cibleAu(phases, debuts, now);
  } else {
    const projet = ech.type !== "examen" && data.projets ? projetLie(ech, data.projets) : null;
    const prog = projet ? progressionProjet(projet, data.taches || [], data.seances || []) : null;
    if (prog === null) return { ...base, mode: "sans", jours };
    mode = "projet";
    const limite = ech.date;
    const debut = addDays(parseYmd(limite), -14);
    phases = [{ id: "projet", nom: "Selon les tâches du projet", part: 100, limite, mode: "projet" }];
    lignes = [{ ...phases[0], debut, pct: prog }];
    progression = prog;
    cible = cibleAu(phases, [debut], now);
  }
  progression = Math.min(100, Math.max(0, progression));
  const ecart = cible - progression;
  const charge = chargeMin(ech, data);
  return { ...base, mode, phases: lignes, progression, cible, ecart, ecartMin: charge ? Math.round((ecart / 100) * charge) : null, charge, jours, etat: etatJauge({ progression, cible, ecart, jours }) };
}

export function etatJauge({ progression, cible, ecart, jours }) {
  if (progression >= 99.5) return "fini";
  if (progression > cible + SEUILS.avance) return "avance";
  if (ecart <= SEUILS.dansLesTemps) return "ok";
  if (ecart > SEUILS.retard || jours < SEUILS.risqueJours) return "risque";
  return "retard";
}

/** Gain d'un élément du plan sur la jauge de son échéance, en points (0 si non lié ou déjà fait). */
export function gainElement(item, j, { objectifs = [], seances = [], plan = [] }) {
  if (!j?.phases || !item.echeance || item.fait) return 0;
  const ph = j.phases.find((p) => p.id === item.phase);
  if (!ph) return 0;
  const total = j.phases.reduce((s, p) => s + p.part, 0) || 1;
  const part = (ph.part / total) * 100;
  if (ph.mode === "objectifs") {
    const objs = objectifsCouverts(j.ech, objectifs);
    if (!objs.length) return 0;
    const ids = new Set(item.obj || []);
    const nouveaux = objs.filter((o) => ids.has(o.id) && !objectifVu(o, seances)).length;
    return (part * nouveaux) / objs.length;
  }
  if (ph.mode !== "temps") return 0;
  const items = elementsPhase(plan, j.ech, ph.id);
  const dur = items.reduce((s, x) => s + (Number(x.dureeMin) || 0), 0);
  return dur ? (part * (Number(item.dureeMin) || 0)) / dur : 0;
}

/** Progression prévue si tous les éléments datés avant `fin` (inclus) sont faits. */
export function projection(j, data, fin) {
  if (!j?.phases) return null;
  const aVenir = (data.plan || []).filter((p) => p.echeance === j.ech.id && !p.fait && p.jour && p.jour <= fin);
  // Le gain d'un élément se calcule sur la phase telle qu'elle est aujourd'hui, sans cumul entre éléments d'une même phase.
  const gain = aVenir.reduce((s, p) => s + gainElement(p, j, data), 0);
  return Math.min(100, j.progression + gain);
}

/* ------------------------------------------------------------ plan de la semaine */

export const capaciteDe = (jour, capacites = []) => {
  const doc = capacites.find((c) => c.id === jour);
  if (doc && isFinite(Number(doc.minutes))) return Number(doc.minutes);
  return CAPACITE_DEFAUT[parseYmd(jour).getDay()];
};

export const elementsDuJour = (plan, jour) => plan.filter((p) => p.jour === jour).sort(parOrdre);
export const aPlacer = (plan) => plan.filter((p) => !p.jour && !p.fait).sort(parOrdre);
export const chargeDuJour = (plan, jour) => elementsDuJour(plan, jour).reduce((s, p) => s + (Number(p.dureeMin) || 0), 0);

function parOrdre(a, b) {
  return (a.ordre ?? 0) - (b.ordre ?? 0) || String(a.titre || "").localeCompare(String(b.titre || ""));
}

/** Élément d'étude : lié à un examen ou à des objectifs (la note de séance alimente la méthode §5.3). */
export function estEtude(item, echeances) {
  if ((item.obj || []).length) return true;
  const e = item.echeance && echeances.find((x) => x.id === item.echeance);
  return !!e && e.type === "examen" && !item.tache;
}

/** Document seances/{id} écrit en cochant un élément d'étude (ou de tâche) fait. */
export function seanceDepuisElement(item, { cours, note, minutes, quand }) {
  const doc = {
    cours: cours || null, obj: item.obj || [], statut: "complet", date: quand.toISOString(),
    minutes: Math.round(minutes), prevuMin: Math.round(Number(item.dureeMin) || minutes), note: note || null, titre: item.titre,
  };
  if (item.echeance) doc.echeance = item.echeance;
  if (item.tache) { doc.tache = item.tache; doc.projet = item.projet; }
  if (!doc.cours) delete doc.cours;
  return doc;
}

/** Libellé de l'écart en temps : « ≈ 1 h 05 » (null si inconnu ou négligeable). */
export function libelleEcartMin(min, formatDuree) {
  if (min === null || min === undefined || Math.abs(min) < 10) return null;
  return `${min > 0 ? "≈ " : "+ "}${formatDuree(Math.abs(min))}`;
}

