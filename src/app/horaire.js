// Horaire des cours : séances récurrentes affichées en fond, présence et plan de cours.
// Voir docs/DESIGN.md §12. Les séances sont calculées ici à partir de cours/{sigle}.horaire ;
// seuls les exceptions de présence et le plan (chapitre prévu) sont stockés dans plansCours.
import { addDays, startOfDay, ymd, parseYmd } from "./dates.js";

export const JOURS_HORAIRE = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];
export const PRESENCES = { oui: "J'y vais", non: "Je n'y vais pas", decide: "Je décide chaque semaine" };

const pad = (n) => String(n).padStart(2, "0");
/** 1 = lundi … 7 = dimanche */
export const jourHoraire = (d) => ((d.getDay() + 6) % 7) + 1;

/** Habitude du cours (oui par défaut : un horaire saisi est un cours où l'on va, sauf avis contraire). */
export const habitude = (cours) => (cours?.presence === "non" || cours?.presence === "decide" ? cours.presence : "oui");

/** Id du document plansCours d'une séance : MAT-1900__2026-12-02__0800 */
export const planId = (sigle, debut) => `${sigle}__${ymd(debut)}__${pad(debut.getHours())}${pad(debut.getMinutes())}`;

function aHeure(d, hhmm) {
  const [hh, mm] = String(hhmm || "0:0").split(":").map(Number);
  const x = new Date(d);
  x.setHours(hh || 0, mm || 0, 0, 0);
  return x;
}

/** Dernier jour de cours : finSession du cours, sinon la dernière échéance du cours, sinon null. */
export function finSessionDe(cours, echeances = []) {
  if (cours?.finSession) return cours.finSession;
  const dates = echeances.filter((e) => e.cours === cours?.id && e.date).map((e) => e.date).sort();
  return dates.length ? dates[dates.length - 1] : null;
}

/** Jour sans cours (« 2026-10-12 » ou plage « 2026-10-12..2026-10-16 »). */
export function sansCours(cours, jour) {
  return (cours?.sansCours || []).some((s) => {
    const [a, b] = String(s).split("..");
    return b ? jour >= a && jour <= b : jour === a;
  });
}

/**
 * Séances d'un cours entre a (inclus) et b (exclu).
 * { id, cours, start, end, type, local, presence: oui|non|decide, exception, chapitre, matiere, plan }
 */
export function seancesCours(cours, plans, a, b, { echeances = [] } = {}) {
  const slots = (cours?.horaire || []).filter((s) => s && s.jour && s.debut && s.fin);
  if (!slots.length) return [];
  const debut = cours.debutSession || null;
  const fin = finSessionDe(cours, echeances);
  const mesPlans = new Map(plans.filter((p) => p.cours === cours.id).map((p) => [p.id, p]));
  const hab = habitude(cours);
  const out = [];
  for (let d = startOfDay(a); d < b; d = addDays(d, 1)) {
    const jour = ymd(d);
    if ((debut && jour < debut) || (fin && jour > fin) || sansCours(cours, jour)) continue;
    for (const s of slots) {
      if (Number(s.jour) !== jourHoraire(d)) continue;
      const start = aHeure(d, s.debut);
      const end = aHeure(d, s.fin);
      if (end <= start) continue;
      const id = planId(cours.id, start);
      const plan = mesPlans.get(id) || null;
      const exception = plan?.presence === "oui" || plan?.presence === "non";
      out.push({
        id, cours: cours.id, start, end, type: s.type === "labo" ? "labo" : "theorie", local: s.local || "",
        presence: exception ? plan.presence : hab, exception,
        chapitre: plan?.chapitre || null, matiere: plan?.matiere || "", plan,
      });
    }
  }
  return out.sort((x, y) => x.start - y.start);
}

/** Séances de tous les cours entre a et b. */
export function toutesSeances(state, a, b) {
  return (state.cours || []).flatMap((c) => seancesCours(c, state.plansCours || [], a, b, { echeances: state.echeances || [] })).sort((x, y) => x.start - y.start);
}

/** Séances de toute la session d'un cours (bornes : début et fin de session, sinon ±8 semaines autour de now). */
export function seancesSession(cours, state, now = new Date()) {
  const fin = finSessionDe(cours, state.echeances || []);
  const a = cours.debutSession ? parseYmd(cours.debutSession) : addDays(startOfDay(now), -56);
  const b = fin ? addDays(parseYmd(fin), 1) : addDays(startOfDay(now), 56);
  return seancesCours(cours, state.plansCours || [], a, b, { echeances: state.echeances || [] });
}

/** Chapitre de la dernière séance passée qui en a un (« rendu au ch. N »), ou null. */
export function renduAu(seances, now = new Date()) {
  const passees = seances.filter((s) => s.start <= now && s.chapitre);
  return passees.length ? passees[passees.length - 1].chapitre : null;
}

/** Prochaine séance (pas encore finie), ou null. */
export const prochaineSeance = (seances, now = new Date()) => seances.find((s) => s.end > now) || null;

/** Une séance chevauche-t-elle l'intervalle [a, b[ ? */
export const chevauche = (s, a, b) => s.start < b && s.end > a;

/**
 * Document plansCours à écrire après un changement (patch : presence, chapitre, matiere).
 * La présence n'est stockée que si elle diffère de l'habitude. Renvoie null s'il n'y a plus rien à garder.
 */
export function docPlan(cours, s, patch = {}) {
  const hab = habitude(cours);
  const presence = "presence" in patch ? patch.presence : s.exception ? s.presence : null;
  const doc = {
    cours: cours.id,
    date: ymd(s.start),
    debut: `${pad(s.start.getHours())}:${pad(s.start.getMinutes())}`,
    chapitre: ("chapitre" in patch ? patch.chapitre : s.chapitre) || null,
    matiere: ("matiere" in patch ? patch.matiere : s.matiere) || null,
    presence: presence && presence !== hab && presence !== "decide" ? presence : null,
  };
  return doc.chapitre || doc.matiere || doc.presence ? doc : null;
}

/** Créneau valide pour l'horaire d'un cours. */
export function creneauValide(s) {
  return !!s && Number(s.jour) >= 1 && Number(s.jour) <= 7 && /^\d{1,2}:\d{2}$/.test(s.debut || "") && /^\d{1,2}:\d{2}$/.test(s.fin || "") && toMin(s.fin) > toMin(s.debut);
}
const toMin = (hhmm) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };
