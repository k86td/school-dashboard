// Projets, tâches et écart prévu / réel. Calculs purs, sans réseau. Voir docs/DESIGN.md §10.
//   projets/{id}          { titre, cours? | tag?, echeance?: "AAAA-MM-JJ", membres: [noms], statut: actif|termine, ordre }
//   tags/{id}             { nom }
//   taches/{projet__id}   { projet, titre, responsable: "moi" | nom, estimeMin, horsBlocsMin?, statut: afaire|encours|terminee,
//                           sousTaches: [{ texte, fait }], dependances: [ids de tâches], ordre }
//   ecarts/{categorie}    { manuel?: nombre en % }   catégorie = sigle du cours, ou « tag__<id> » pour un tag

export const MOI = "moi";

/** Écart prévu / réel : moyenne pondérée des derniers blocs, les plus récents pèsent plus. */
export const ECART = { DEMI_VIE: 5, FENETRE: 14, MINIMUM: 4 };

/** Clé de catégorie d'un projet, d'une séance ou d'un bloc : le cours, sinon le tag. */
export function cleCategorie(x) {
  if (!x) return "";
  if (x.cours) return x.cours;
  return x.tag ? `tag__${x.tag}` : "";
}

export const estTag = (cle) => cle.startsWith("tag__");
export const tagDeCle = (cle) => (estTag(cle) ? cle.slice(5) : "");

export const arrondi = (min, pas = 15) => Math.round(min / pas) * pas;

const parOrdre = (a, b) => (a.ordre ?? 0) - (b.ordre ?? 0) || String(a.titre || "").localeCompare(String(b.titre || ""));

/* ------------------------------------------------------------ tâches */

export const tachesDu = (taches, projetId) => taches.filter((t) => t.projet === projetId).sort(parOrdre);
export const terminee = (t) => t.statut === "terminee";

/** Dépendances non terminées (celles qui existent encore). */
export function attend(t, taches) {
  return (t.dependances || []).map((id) => taches.find((x) => x.id === id)).filter((d) => d && !terminee(d));
}

/** Toutes les dépendances qui existent, terminées ou non. */
export const dependances = (t, taches) => (t.dependances || []).map((id) => taches.find((x) => x.id === id)).filter(Boolean);

export const enAttente = (t, taches) => !terminee(t) && attend(t, taches).length > 0;

/** Tâches qui attendent celle-ci. */
export const debloque = (t, taches) => taches.filter((x) => (x.dependances || []).includes(t.id));

/** Minutes faites : séances liées à la tâche + temps noté hors blocs. */
export function reelMin(t, seances) {
  let m = Number(t.horsBlocsMin) || 0;
  for (const s of seances) if (s.tache === t.id) m += Number(s.minutes) || 0;
  return m;
}

export function restantMin(t, seances) {
  if (terminee(t)) return 0;
  return Math.max(0, (Number(t.estimeMin) || 0) - reelMin(t, seances));
}

/** État affiché : terminee, attente, encours, afaire. « En cours » se déduit aussi du travail déjà fait. */
export function etatTache(t, taches, seances) {
  if (terminee(t)) return "terminee";
  if (enAttente(t, taches)) return "attente";
  if (t.statut === "encours" || reelMin(t, seances) > 0 || (t.sousTaches || []).some((s) => s.fait)) return "encours";
  return "afaire";
}

/** Ajouter depId aux dépendances de tacheId créerait-il une boucle ? */
export function creeraitCycle(tacheId, depId, taches) {
  if (tacheId === depId) return true;
  const vus = new Set();
  const pile = [depId];
  while (pile.length) {
    const id = pile.pop();
    if (id === tacheId) return true;
    if (vus.has(id)) continue;
    vus.add(id);
    const t = taches.find((x) => x.id === id);
    if (t) pile.push(...(t.dependances || []));
  }
  return false;
}

/** Résumé d'un projet pour la carte et l'en-tête. */
export function resumeProjet(p, taches, seances) {
  const liste = tachesDu(taches, p.id);
  const faites = liste.filter(terminee).length;
  return {
    taches: liste,
    total: liste.length,
    faites,
    progression: liste.length ? faites / liste.length : 0,
    reelMin: liste.reduce((s, t) => s + reelMin(t, seances), 0),
    restantMin: liste.reduce((s, t) => s + restantMin(t, seances), 0),
    attente: liste.filter((t) => enAttente(t, taches)).length,
  };
}

/** Membres affichés : moi d'abord, puis les noms du projet et les responsables des tâches. */
export function membresProjet(p, taches) {
  const noms = new Set([MOI]);
  for (const n of p.membres || []) if (n && n.trim()) noms.add(n.trim());
  for (const t of taches || []) if (t.projet === p.id && t.responsable) noms.add(t.responsable);
  return [...noms];
}

/* ------------------------------------------------------------ écart prévu / réel */

/** Blocs terminés d'une catégorie qui servent au calcul, du plus récent au plus ancien. */
export function blocsCategorie(seances, cle) {
  return seances
    .filter((s) => cleCategorie(s) === cle && (s.statut === "complet" || s.statut === "depasse") && Number(s.prevuMin) > 0 && Number(s.minutes) > 0)
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
}

/** Écart calculé en % (ex. 25 pour +25 %), ou null sous le minimum de blocs. */
export function ecartCalcule(blocs) {
  if (blocs.length < ECART.MINIMUM) return null;
  let somme = 0, poids = 0;
  blocs.slice(0, ECART.FENETRE).forEach((s, i) => {
    const w = Math.pow(0.5, i / ECART.DEMI_VIE);
    somme += w * (Number(s.minutes) / Number(s.prevuMin));
    poids += w;
  });
  return Math.round((somme / poids - 1) * 100);
}

/** Écart d'une catégorie : calculé, ajusté à la main, et valeur utilisée (0 s'il n'y a ni l'un ni l'autre). */
export function ecartCategorie(cle, seances, ecarts = []) {
  const blocs = blocsCategorie(seances, cle);
  const calcule = ecartCalcule(blocs);
  const doc = ecarts.find((e) => e.id === cle);
  const manuel = doc && doc.manuel !== null && doc.manuel !== undefined && doc.manuel !== "" && isFinite(Number(doc.manuel)) ? Number(doc.manuel) : null;
  return { cle, blocs, utilises: Math.min(blocs.length, ECART.FENETRE), calcule, manuel, valeur: manuel ?? calcule ?? 0 };
}

export const ecartBloc = (s) => Math.round((Number(s.minutes) / Number(s.prevuMin) - 1) * 100);

/** Durée corrigée par l'écart, au quart d'heure. */
export const dureeCorrigee = (min, pct) => arrondi((Number(min) || 0) * (1 + (pct || 0) / 100));

/** Durée proposée pour un nouveau bloc : temps restant corrigé par l'écart, au moins 15 min (1 h si rien ne reste). */
export function dureeProposee(t, seances, pct) {
  const reste = dureeCorrigee(t.estimeMin, pct) - reelMin(t, seances);
  return reste >= 15 ? arrondi(reste) : 60;
}

/** « +25 % », « −10 % », « 0 % » */
export const pct = (n) => (n > 0 ? `+${n} %` : n < 0 ? `−${-n} %` : "0 %");

/* ------------------------------------------------------------ affichage */

const COULEURS_PERSONNES = ["#7fb3d5", "#b39ddb", "#80cbc4", "#f48fb1", "#9ccc65", "#e0a96d", "#a1887f"];

export function couleurPersonne(nom) {
  if (!nom || nom === MOI) return "#e8a33d";
  let x = 0;
  for (const c of nom) x = (x * 31 + c.charCodeAt(0)) >>> 0;
  return COULEURS_PERSONNES[x % COULEURS_PERSONNES.length];
}
