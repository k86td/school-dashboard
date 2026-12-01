// Dates en heure locale du visiteur (le connecteur résout le fuseau de l'utilisateur).

export const JOURS = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
export const JOURS_LONGS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
export const MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
export const MOIS_LONGS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
export const DAY = 86400000;

const pad = (n) => String(n).padStart(2, "0");

export function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

export function addDays(d, n) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

/** Lundi 0 h de la semaine de d. */
export function startOfWeek(d) {
  const x = startOfDay(d);
  return addDays(x, -((x.getDay() + 6) % 7));
}

export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Heure locale sans décalage, format attendu par le connecteur Google Agenda. */
export const isoLocal = (d) => `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`;

export function parseYmd(s) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export const sameDay = (a, b) => ymd(a) === ymd(b);

/** 18 h 30, 9 h */
export function heure(d) {
  const m = d.getMinutes();
  return `${d.getHours()} h${m ? " " + pad(m) : ""}`;
}

/** 90 → « 1 h 30 », 45 → « 45 min » */
export function duree(minutes) {
  const t = Math.round(minutes);
  if (t === 0) return "0 h";
  if (t < 60) return `${t} min`;
  const h = Math.floor(t / 60);
  const m = t % 60;
  return `${h} h${m ? " " + pad(m) : ""}`;
}

/** « ven. 4 déc. » */
export const jourCourt = (d) => `${JOURS[d.getDay()]} ${d.getDate()} ${MOIS[d.getMonth()]}`;
export const dateCourte = (d) => `${d.getDate()} ${MOIS[d.getMonth()]}`;

/** Jours de calendrier entre deux dates (b - a). */
export function joursEntre(a, b) {
  return Math.round((startOfDay(b) - startOfDay(a)) / DAY);
}

/** Pour une date passée : aujourd'hui, hier, il y a 5 j, jamais. */
export function depuis(date, now = new Date()) {
  if (!date) return "jamais";
  const n = joursEntre(new Date(date), now);
  if (n <= 0) return "aujourd'hui";
  if (n === 1) return "hier";
  return `il y a ${n} j`;
}

/** Pour une date future : aujourd'hui, demain, dans 3 j. */
export function dans(date, now = new Date()) {
  const n = joursEntre(now, new Date(date));
  if (n < 0) return n === -1 ? "hier" : `il y a ${-n} j`;
  if (n === 0) return "aujourd'hui";
  if (n === 1) return "demain";
  return `dans ${n} j`;
}

/** Semaine de la session (1 = semaine contenant le début), ou null. */
export function semaineSession(debut, d) {
  if (!debut) return null;
  return Math.floor(joursEntre(startOfWeek(parseYmd(debut)), startOfWeek(d)) / 7) + 1;
}
