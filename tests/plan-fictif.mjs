// Un plan fictif de quatre semaines, et un Rust simulé qui y pose des heures
// en plus : assez pour voir ce que l'écran demande et ce qu'il montre.
export const LUNDI = 20836; // lundi 18 janvier 2027
export const AUJ = LUNDI + 2;
export const iso = (d) => new Date(d * 864e5).toISOString().slice(0, 10);
const jourNumero = (t) => Math.round(Date.parse(t) / 864e5);

const travail = (id, c, titre, d, plus = {}) => ({
  id, c, titre, d: LUNDI + d, cours: ["GEL-9999", "MAT-9991"][c], examen: false, sorte: "tp", etiquette: "", actif: true,
  parties: [{ nom: "Tout", h: 10, p: 0 }], fait: 0, reste: 8, total: 10, ...plus,
});
export const bloc = (id, d, h, plus = {}) => ({
  k: `${id}|${d}`, id, h, quoi: ["Exercices"], de: 0, a: 20, lh: true, mode: "h", vise: 0, moi: false, ferme: false, ...plus,
});

export function planFictif() {
  const v = {
    debut: LUNDI, aujourdhui: AUJ, w0: 0, max: 20, vu: true, retard_total: 0,
    total: [10, 12, 14, 12], couches: [[5, 6, 7, 6], [5, 6, 7, 6]], retard: [0, 0, 0, 0], minimum: [0, 0, 0, 0], tirees: [],
    retention: { active: true, h: 0.25, jours: [2, 7, 21] },
    cours: [{ sigle: "GEL-9999", court: "GEL", actif: true }, { sigle: "MAT-9991", court: "MAT", actif: true }],
    travaux: [
      travail("tp1", 0, "TP 1", 11),
      travail("intra", 0, "Intra", 16, { examen: true, sorte: "examen", etiquette: "Intra" }),
      travail("dev", 1, "Devoir 1", 9),
      travail("quiz", 1, "Quiz 1", 18, { examen: true, sorte: "quiz", etiquette: "Quiz" }),
      travail("fini", 1, "Devoir 0", 12, { reste: 0, fait: 100 }),
    ],
    series: {},
    journees: Array.from({ length: 28 }, (_, n) => ({ d: LUNDI + n, h: 0, min: 0, blocs: [], rappels: [], faits: [], manques: [], lus: [] })),
  };
  for (const [n, id] of [[2, "tp1"], [4, "dev"]]) {
    v.journees[n].blocs.push(bloc(id, n, 2));
    v.journees[n].h = 2;
  }
  return v;
}

// Pose une règle : ses blocs, et la dernière semaine allégée d'autant.
export function poser(v, cle, r) {
  v = structuredClone(v);
  for (const j of v.journees) {
    j.blocs = j.blocs.filter((b) => b.serie !== cle || (j.h -= b.h) < 0);
  }
  delete v.series[cle];
  if (!r) return v;
  const id = r.id ?? v.travaux.find((i) => i.cours === r.cours).id;
  const i = v.travaux.find((x) => x.id === (r.fin.travail ?? id));
  const debut = jourNumero(r.debut);
  const fin = r.fin === "une" ? debut + 6 : r.fin.jour ? jourNumero(r.fin.jour) : i.examen ? i.d - 1 : i.d;
  for (let d = debut; d <= fin; d++) {
    if (!r.jours.includes((d + 3) % 7) || i.reste === 0) continue;
    const j = v.journees[d - LUNDI];
    j.blocs.push(bloc(id, d, r.h, { k: `f${d}|${cle}`, ferme: true, moi: true, serie: cle, ...(r.cours == null ? {} : { cours: r.cours }) }));
    j.h += r.h;
    v.total[Math.floor((d - LUNDI) / 7)] += r.h;
    v.total[3] -= r.h;
  }
  v.series[cle] = { id: null, cours: null, ...r, pose: iso(fin) };
  return v;
}

// Le Rust simulé. `etat.v` est le plan gardé ; `etat.refus` fait échouer.
export function rustFictif() {
  const etat = { v: planFictif(), refus: null };
  const faire = ({ action }) => {
    if (etat.refus) throw etat.refus;
    if (action.type === "serie") return poser(etat.v, action.cle, action.regle);
    if (action.type === "arreter_serie" || action.type === "arreter_chaque_jour") return poser(etat.v, action.serie);
    return structuredClone(etat.v);
  };
  const commandes = {
    session: () => ({ vue: etat.v, avis: [], a_relier: [], cours: [] }),
    aide_disponible: () => false,
    essayer_action: faire,
    agir: (a) => (etat.v = faire(a)),
  };
  return { etat, commandes };
}
