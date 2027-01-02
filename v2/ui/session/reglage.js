// Le réglage des révisions courtes, sans écran : quels jours valent pour un
// cours ou un chapitre, et ce qu'un geste y change.
//
// Un chapitre réglé passe avant son cours, un cours réglé avant le réglage
// simple. Chaque rappel garde un numéro (`k`), pour que son point glisse au
// lieu de sauter quand son nombre de jours (`n`) change.
export const JOURS_MAX = 90;
export const RAPPELS_MAX = 8;
let numero = 0;
export const rappel = (n) => ({ k: `r${numero++}`, n });

const numeroter = (l) => l.map(rappel);
const enJours = (l) => ranger(l).map((e) => e.n);
const parCle = (o, f) => Object.fromEntries(Object.entries(o).map(([cle, l]) => [cle, f(l)]));

// Du côté Rust, un rappel n'est que son nombre de jours.
export const deRust = (r) => ({ ...r, ecarts: numeroter(r.ecarts), propres: parCle(r.propres ?? {}, numeroter) });
export const versRust = (r) => ({ ...r, ecarts: enJours(r.ecarts), propres: parCle(r.propres, enJours) });

// Le dernier examen d'un cours : ses révisions s'arrêtent là.
export const dernierExamen = (vue, c) =>
  Math.max(...vue.travaux.filter((i) => i.c === c && i.examen && !i.retire && !i.absent).map((i) => i.d));

// Les chapitres d'examen de chaque cours, dans l'ordre où ils se finissent.
// Un chapitre peut revenir dans deux examens : c'est le même. Après le dernier
// examen du cours, plus rien à réviser.
export function chapitresDe(vue) {
  const vus = new Map();
  for (const i of vue.travaux) {
    if (i.retire || i.absent || dernierExamen(vue, i.c) < vue.aujourdhui) continue;
    for (const { chapitre, nom } of i.parties) {
      if (!chapitre || chapitre.jour == null || vus.has(chapitre.cle)) continue;
      vus.set(chapitre.cle, { ...chapitre, nom, c: i.c, cours: vue.cours[i.c].sigle });
    }
  }
  return [...vus.values()].sort((a, b) => a.c - b.c || a.jour - b.jour);
}

export const duCours = (r, cours) => r.propres[cours] ?? r.ecarts;
export const duChapitre = (r, ch) => r.propres[ch.cle] ?? duCours(r, ch.cours);

// Change les jours de ces lignes (sigles de cours, ou clés de chapitres). Un
// cours emporte ses chapitres déjà réglés.
export function appliquer(r, cles, chapitres, f) {
  const propres = { ...r.propres };
  for (const cle of cles) {
    const ch = chapitres.find((x) => x.cle === cle);
    if (ch) {
      if (!cles.includes(ch.cours)) propres[cle] = f(duChapitre(r, ch));
      continue;
    }
    for (const x of chapitres) if (x.cours === cle && propres[x.cle]) propres[x.cle] = f(propres[x.cle]);
    propres[cle] = f(duCours(r, cle));
  }
  return { ...r, propres };
}

// En ordre, sans deux fois le même jour.
export const ranger = (l) =>
  [...l].sort((a, b) => a.n - b.n).filter((e, k, tous) => tous.findIndex((x) => x.n === e.n) === k);

const pareils = (a, b) => a.length === b.length && a.every((e, k) => e.n === b[k].n);

// Après un geste : rien de réglé pour rien. Tous les cours pareils, c'est le
// réglage simple qui change.
export function nettoyer(r, cours, chapitres) {
  const propres = parCle(r.propres, ranger);
  let ecarts = ranger(r.ecarts);
  if (cours.length && cours.every((c) => propres[c] && pareils(propres[c], propres[cours[0]]))) {
    ecarts = propres[cours[0]];
    for (const c of cours) delete propres[c];
  }
  const n = { ...r, ecarts, propres };
  for (const x of chapitres) if (propres[x.cle] && pareils(propres[x.cle], duCours(n, x.cours))) delete propres[x.cle];
  for (const c of cours) if (propres[c] && pareils(propres[c], ecarts)) delete propres[c];
  return n;
}

// Le prochain rappel à proposer : le double du dernier, sinon au milieu du
// plus grand trou.
export function prochain(l, max = JOURS_MAX) {
  const n = [0, ...l.map((e) => e.n)].sort((a, b) => a - b);
  const dernier = n.at(-1);
  if (!dernier) return Math.min(2, max);
  if (dernier <= 28 && dernier * 2 <= max) return dernier * 2;
  let [trou, milieu] = [0, dernier + 1];
  for (let k = 1; k < n.length; k++) {
    if (n[k] - n[k - 1] > Math.max(1, trou)) [trou, milieu] = [n[k] - n[k - 1], Math.round((n[k] + n[k - 1]) / 2)];
  }
  return Math.min(milieu, max);
}
