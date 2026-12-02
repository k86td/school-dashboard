// « À planifier » : temps d'étude et de tâches pas encore posé dans l'agenda. Calculs purs.
// Voir docs/DESIGN.md §11.6.
import { DAY } from "./dates.js";
import { dateEcheance, preparation, minutesPrevues, estBloc } from "./model.js";
import { planRevision } from "./revision.js";
import { MOI, terminee, enAttente, reelMin, cleCategorie, ecartCategorie, dureeCorrigee, arrondi } from "./projets.js";

/** Blocs planifiés à venir (pas encore marqués). */
const aVenir = (events, now) => events.filter((e) => estBloc(e) && e.statut === "planifie" && e.end > now);

/* ------------------------------------------------------------ tâches */

/**
 * Tâches à moi, ni terminées ni en attente, avec du temps à planifier :
 * à planifier = estimé corrigé par l'écart − réel − blocs planifiés à venir.
 */
export function tachesAPlanifier({ taches = [], projets = [], seances = [], ecarts = [], events = [], now = new Date() }) {
  const futurs = aVenir(events, now);
  const out = [];
  for (const t of taches) {
    if (terminee(t) || enAttente(t, taches)) continue;
    if (t.responsable && t.responsable !== MOI) continue;
    const p = projets.find((x) => x.id === t.projet);
    if (!p || p.statut === "termine") continue;
    const ec = ecartCategorie(cleCategorie(p), seances, ecarts).valeur;
    const budget = dureeCorrigee(t.estimeMin, ec);
    const reel = reelMin(t, seances);
    const planifie = futurs.filter((e) => e.tache === t.id).reduce((s, e) => s + minutesPrevues(e), 0);
    const reste = arrondi(budget - reel - planifie);
    if (reste < 15) continue;
    out.push({ tache: t, projet: p, aPlanifierMin: reste, planifieMin: planifie, budgetMin: budget, reelMin: reel });
  }
  const cle = (x) => x.projet.echeance || "9999";
  return out.sort((a, b) => cle(a).localeCompare(cle(b)) || (a.projet.ordre ?? 0) - (b.projet.ordre ?? 0) || (a.tache.ordre ?? 0) - (b.tache.ordre ?? 0));
}

/* ------------------------------------------------------------ étude */

/**
 * Étude à planifier pour un examen, par chapitre.
 * Besoin d'un chapitre = somme des heures de ses objectifs dans le plan de révision (§5.3),
 * moins le temps des blocs d'étude planifiés à venir qui visent ces objectifs (un bloc qui vise
 * plusieurs chapitres est partagé au prorata des objectifs).
 * Ordre : priorité décroissante (max des priorités des objectifs), chapitres déjà couverts en dernier,
 * sauf ordre manuel de l'échéance.
 */
export function etudeAPlanifier(ech, { objectifs = [], chapitres = [], seances = [], events = [], now = new Date() }) {
  const plan = planRevision(ech, { objectifs, chapitres, seances, events, now, dispoH: Infinity });
  const items = [...plan.retenus, ...plan.coupes];
  const parChap = new Map();
  for (const x of items) {
    const k = x.o.chapitre;
    const c = parChap.get(k) || { chapitre: k, cours: ech.cours, besoinMin: 0, planifieMin: 0, priorite: 0, derniere: null, objIds: [], ordre: x.ordre };
    c.besoinMin += x.heures * 60;
    c.priorite = Math.max(c.priorite, x.priorite);
    const d = x.est.derniere;
    if (d && (!c.derniere || d > c.derniere)) c.derniere = d;
    c.objIds.push(x.o.id);
    parChap.set(k, c);
  }
  const limite = dateEcheance(ech);
  for (const e of aVenir(events, now)) {
    if (e.type !== "etude" || e.cours !== ech.cours || e.start >= limite) continue;
    if (e.echeance && e.echeance !== ech.id) continue;
    const vises = e.objIds.map((id) => objectifs.find((o) => o.id === id)).filter((o) => o && parChap.has(o.chapitre));
    if (!vises.length) continue;
    const part = minutesPrevues(e) / vises.length;
    for (const o of vises) parChap.get(o.chapitre).planifieMin += part;
  }
  let liste = [...parChap.values()].map((c) => {
    const ch = chapitres.find((x) => x.id === `${ech.cours}__${c.chapitre}`);
    return { ...c, titre: ch ? `Ch. ${ch.num ?? ""} ${ch.titre}`.trim() : c.chapitre, aPlanifierMin: Math.max(0, arrondi(c.besoinMin - c.planifieMin)) };
  });
  // Ce qui reste à planifier d'abord, par priorité ; les chapitres déjà couverts en dernier.
  liste.sort((a, b) => (b.aPlanifierMin > 0) - (a.aPlanifierMin > 0) || b.priorite - a.priorite || a.ordre - b.ordre);
  const manuel = Array.isArray(ech.ordreManuel) && ech.ordreManuel.length ? ech.ordreManuel : null;
  if (manuel) {
    const rang = (k) => { const i = manuel.indexOf(k); return i < 0 ? manuel.length : i; };
    liste = liste.map((c, i) => ({ c, i })).sort((a, b) => rang(a.c.chapitre) - rang(b.c.chapitre) || a.i - b.i).map((x) => x.c);
  }
  return { chapitres: liste, aPlanifierMin: liste.reduce((s, c) => s + c.aPlanifierMin, 0), manuel: !!manuel };
}

/** Nouvel ordre manuel après avoir déplacé le chapitre `k` avant `avant` (null = à la fin). */
export function deplacerChapitre(ordre, k, avant) {
  const out = ordre.filter((x) => x !== k);
  const i = avant ? out.indexOf(avant) : -1;
  if (i < 0) out.push(k); else out.splice(i, 0, k);
  return out;
}

/* ------------------------------------------------------------ échéances à venir */

/**
 * Échéances des `jours` prochains jours avec ce qu'il reste à planifier.
 * Examen : détail par chapitre. Autre remise : heures d'effort restantes moins les blocs planifiés.
 */
export function echeancesAVenir(state, { jours = 7, now = new Date() } = {}) {
  const fin = new Date(now.getTime() + jours * DAY);
  const events = state.events || [];
  return (state.echeances || [])
    .filter((e) => { const d = dateEcheance(e); return d >= now && d < fin; })
    .sort((a, b) => dateEcheance(a) - dateEcheance(b))
    .map((ech) => {
      const prep = preparation(ech, { objectifs: state.objectifs || [], events, now });
      if (ech.type === "examen") {
        const etude = etudeAPlanifier(ech, { ...state, events, now });
        return { ech, prep, etude, aPlanifierMin: etude.aPlanifierMin };
      }
      const reste = arrondi(Math.max(0, prep.restantH - prep.heuresPlanifiees) * 60);
      return { ech, prep, etude: null, aPlanifierMin: reste };
    });
}
