// Méthode de révision : estimation par objectif, risque d'oubli, priorité et plan avant une échéance.
// Calculs purs, sans réseau. Voir docs/DESIGN.md §5.3.
import { DAY } from "./dates.js";
import { HEURES_PAR_POIDS, dateEcheance } from "./model.js";

/** Une note par séance (bloc d'étude), jamais par objectif. */
export const NOTES = [
  { id: "rate", label: "Raté", score: 0 },
  { id: "difficile", label: "Difficile", score: 1 / 3 },
  { id: "correct", label: "Correct", score: 2 / 3 },
  { id: "facile", label: "Facile", score: 1 },
];
const SCORE = Object.fromEntries(NOTES.map((n) => [n.id, n.score]));
export const libelleNote = (id) => NOTES.find((n) => n.id === id)?.label || "";

export const DEMI_VIE_JOURS = 14;  // une note de 14 jours pèse moitié moins qu'une note du jour
export const SEUIL_MAITRISE = 0.75; // au-delà, l'objectif est traité comme maîtrisé pour la coupe
const A_PRIORI = { maitrise: 0.8, encours: 0.4 };
const POIDS_A_PRIORI = 0.25;

const jours = (a, b) => Math.max(0, (b - a) / DAY);

/** Séances notées qui couvrent l'objectif (id de document). */
export const seancesDe = (objId, seances) => seances.filter((s) => Array.isArray(s.obj) && s.obj.includes(objId));

/**
 * Maîtrise estimée d'un objectif (0 à 1) à partir des séances qui le couvrent.
 * Chaque note pèse (récence) × (ciblage) : 0,5^(âge/14 j) × 1/nombre d'objectifs de la séance.
 * Le statut coché dans la page sert d'a priori léger (maîtrisé 0,8, en cours 0,4).
 */
export function estimation(o, seances, now = new Date()) {
  const liste = seancesDe(o.id, seances);
  let somme = 0, poids = 0, notees = 0, derniere = o.dernierePratique ? new Date(o.dernierePratique) : null;
  for (const s of liste) {
    const d = new Date(s.date);
    if (!derniere || d > derniere) derniere = d;
    if (!(s.note in SCORE)) continue;
    const w = Math.pow(0.5, jours(d, now) / DEMI_VIE_JOURS) / Math.max(1, s.obj.length);
    somme += w * SCORE[s.note];
    poids += w;
    notees++;
  }
  const prior = A_PRIORI[o.statut] ?? 0;
  const pp = o.statut in A_PRIORI ? POIDS_A_PRIORI : 0;
  const maitrise = poids + pp > 0 ? (somme + pp * prior) / (poids + pp) : 0;
  return { maitrise, seances: liste.length, notees, derniere };
}

/**
 * Risque d'oubli (0 à 1) = 1 − maîtrise × rétention, rétention = e^(−t / S).
 * La stabilité S (jours) grandit avec la maîtrise et le nombre de séances : un objectif
 * bien su et souvent revu s'oublie lentement. Jamais pratiqué : risque 1.
 */
export function risque(est, now = new Date()) {
  if (!est.derniere && est.maitrise === 0) return 1;
  const stabilite = 2 * (1 + 9 * est.maitrise) * (1 + 0.3 * Math.max(0, est.seances - 1));
  const t = est.derniere ? jours(est.derniere, now) : 30;
  return 1 - est.maitrise * Math.exp(-t / stabilite);
}

/** Libellé court de la maîtrise estimée. */
export function libelleMaitrise(m, seances) {
  if (!seances) return null;
  return m < 0.25 ? "fragile" : m < 0.5 ? "à consolider" : m < SEUIL_MAITRISE ? "correcte" : "solide";
}

const ordreChap = (chapitres, o) => {
  const c = chapitres.find((x) => x.id === `${o.cours}__${o.chapitre}`);
  return c ? (c.ordre ?? c.num ?? 0) : Number(String(o.chapitre).replace(/\D/g, "")) || 0;
};

/** Objectifs couverts par une échéance d'examen (tous ceux du cours si aucun chapitre n'est indiqué). */
export function objectifsCouverts(ech, objectifs) {
  const chaps = ech.chapitres || [];
  return objectifs.filter((o) => o.cours === ech.cours && (chaps.length === 0 || chaps.includes(o.chapitre)));
}

/** Blocs d'étude planifiés avant l'échéance qui peuvent servir à la préparer. */
export function blocsDisponibles(ech, events, now = new Date()) {
  const limite = dateEcheance(ech);
  return events
    .filter((ev) => ev.type === "etude" && ev.statut === "planifie" && ev.end > now && ev.start < limite && ev.cours === ech.cours && (!ev.echeance || ev.echeance === ech.id))
    .sort((a, b) => a.start - b.start);
}

/**
 * Plan de révision d'un examen.
 * Priorité = poids × risque d'oubli. Le temps disponible (blocs d'étude planifiés avant l'examen)
 * est rempli par priorité décroissante. S'il manque, on coupe d'abord les objectifs maîtrisés
 * (cochés ou estimés solides), du moins prioritaire au plus prioritaire, puis les objectifs des
 * chapitres les plus anciens.
 * Renvoie { retenus, coupes, besoinH, dispoH, blocs } ; retenus est trié par priorité décroissante.
 */
export function planRevision(ech, { objectifs, chapitres = [], seances = [], events = [], now = new Date(), dispoH } = {}) {
  const blocs = blocsDisponibles(ech, events, now);
  const dispo = dispoH ?? blocs.reduce((s, ev) => s + (ev.end - ev.start) / 3600000, 0);
  const items = objectifsCouverts(ech, objectifs).map((o) => {
    const est = estimation(o, seances, now);
    const r = risque(est, now);
    const poids = Number(o.poids) || 1;
    const maitrise = o.statut === "maitrise" || est.maitrise >= SEUIL_MAITRISE;
    // Revoir un objectif déjà su prend moins de temps que l'apprendre.
    const heures = poids * HEURES_PAR_POIDS * (maitrise ? 0.5 : 1);
    return { o, est, risque: r, priorite: poids * r, heures, maitrise, ordre: ordreChap(chapitres, o) };
  });
  const besoin = items.reduce((s, x) => s + x.heures, 0);

  // Ordre de coupe : maîtrisés (moins prioritaires d'abord), puis chapitres les plus anciens.
  const ordreCoupe = [...items].sort((a, b) =>
    (b.maitrise - a.maitrise) || (a.maitrise ? a.priorite - b.priorite : a.ordre - b.ordre || a.priorite - b.priorite));
  const coupes = [];
  let total = besoin;
  for (const x of ordreCoupe) {
    if (total <= dispo + 1e-9) break;
    coupes.push({ ...x, raison: x.maitrise ? "maitrise" : "ancien" });
    total -= x.heures;
  }
  const coupesIds = new Set(coupes.map((x) => x.o.id));
  const retenus = items.filter((x) => !coupesIds.has(x.o.id)).sort((a, b) => b.priorite - a.priorite || a.ordre - b.ordre);
  return { retenus, coupes, besoinH: besoin, dispoH: dispo, planifieH: total, blocs };
}

/**
 * Répartit les objectifs retenus dans les blocs disponibles, du plus prioritaire au premier bloc.
 * Un objectif va dans le premier bloc qui a encore la place ; sinon dans celui qui en a le plus.
 * Renvoie [{ ev, obj: [ids de document] }] pour les blocs dont les objectifs changent.
 */
export function repartir(plan) {
  const blocs = plan.blocs.map((ev) => ({ ev, reste: (ev.end - ev.start) / 3600000, obj: [] }));
  if (!blocs.length) return [];
  for (const x of plan.retenus) {
    let b = blocs.find((b) => b.reste >= x.heures - 1e-9);
    if (!b) b = blocs.reduce((m, b) => (b.reste > m.reste ? b : m), blocs[0]);
    b.obj.push(x.o.id);
    b.reste -= x.heures;
  }
  return blocs
    .filter((b) => b.obj.length && [...b.obj].sort().join() !== [...b.ev.objIds].sort().join())
    .map((b) => ({ ev: b.ev, obj: b.obj }));
}
