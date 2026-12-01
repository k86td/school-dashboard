// Estimations : écart entre le temps prévu et le temps réel, par cours ou par tag (docs/DESIGN.md §10.4).
import { h, icon, toast } from "../ui.js";
import { duree } from "../dates.js";
import { ECART, cleCategorie, ecartCategorie, ecartBloc, dureeCorrigee, pct, estTag, tagDeCle } from "../projets.js";
import { nomTag } from "./projets.js";

/** Catégories affichées : les cours, puis les tags, puis toute autre catégorie présente dans les séances. */
export function categories(state) {
  const cles = [
    ...[...state.cours].sort((a, b) => (a.ordre ?? 0) - (b.ordre ?? 0) || a.id.localeCompare(b.id)).map((c) => c.id),
    ...[...state.tags].sort((a, b) => String(a.nom).localeCompare(String(b.nom))).map((t) => `tag__${t.id}`),
  ];
  for (const s of state.seances) {
    const c = cleCategorie(s);
    if (c && !cles.includes(c)) cles.push(c);
  }
  return cles;
}

function nom(state, cle) {
  if (estTag(cle)) return h("span", { class: "chip" }, nomTag(state, tagDeCle(cle)));
  const c = state.cours.find((x) => x.id === cle);
  return h("span", { class: "row" }, h("span", { class: "dot", style: { background: c?.couleur || "var(--text-3)" } }), h("span", null, h("b", { class: "mono" }, cle), c ? ` ${c.nom}` : ""));
}

const classe = (v) => (v > 0 ? "over" : v < 0 ? "under" : "");

export function renderEstimations(ctx) {
  const { state } = ctx;
  const top = h("header", { class: "top" }, h("h1", null, "Estimations"), h("span", { class: "sub" }, "écart entre le temps prévu et le temps réel"));
  const intro = h("div", { class: "intro" }, "Calculé automatiquement à partir de tes blocs terminés (étude et tâches), par cours ou par tag. Sert à prévoir la durée des prochains blocs.");
  let corps;
  if (!state.dbReady) corps = h("div", { class: "banner muted" }, state.dbError ? `La base est indisponible : ${state.dbError.message || state.dbError.code}` : "Chargement…");
  else {
    const cles = categories(state);
    if (!cles.length) corps = h("div", { class: "empty" }, h("h2", null, "Aucune catégorie"), h("p", { class: "muted" }, "Ajoute un cours ou un projet avec un tag. L'écart se calcule dès que 4 blocs de la catégorie sont terminés."));
    else corps = h("div", { class: "etable", role: "table" },
      h("div", { class: "eth", role: "row" }, h("span", null, "Catégorie"), h("span", null, "Écart"), h("span", null, "Plus court · · · plus long"), h("span", { class: "r" }, "Basé sur")),
      ...cles.map((cle) => {
        const e = ecartCategorie(cle, state.seances, state.ecarts);
        const sel = ctx.selection === cle;
        const v = e.valeur;
        const sansValeur = e.calcule === null && e.manuel === null;
        return h("button", { class: `etr ${sel ? "sel" : ""}`, type: "button", role: "row", "aria-pressed": sel ? "true" : "false", onclick: () => { ctx.selection = sel ? null : cle; ctx.rerender(); } },
          h("span", { class: "enom" }, nom(state, cle), e.manuel !== null ? h("span", { class: "muted small" }, "ajusté") : null),
          h("span", { class: `fac ${sansValeur ? "none" : classe(v)}` }, sansValeur ? "—" : pct(v)),
          sansValeur
            ? h("span", { class: "muted small" }, `Pas encore assez de blocs (${e.blocs.length} sur ${ECART.MINIMUM})`)
            : h("span", { class: "div", "aria-hidden": "true" }, h("i", { class: v >= 0 ? "o" : "u", style: { width: `${Math.min(50, Math.abs(v))}%` } })),
          h("span", { class: "n" }, `${e.blocs.length} bloc${e.blocs.length > 1 ? "s" : ""}`));
      }));
  }
  return h("section", { class: "main" }, top, intro, h("div", { class: "content" }, corps));
}

export function renderEstimationPanel(ctx) {
  const { state } = ctx;
  const cle = ctx.selection;
  if (!cle || !categories(state).includes(cle)) return null;
  const e = ecartCategorie(cle, state.seances, state.ecarts);
  const v = e.valeur;
  const c = state.cours.find((x) => x.id === cle);
  const ouvert = ctx.tousBlocs === cle;
  const liste = ouvert ? e.blocs : e.blocs.slice(0, 4);
  const explication = e.manuel !== null
    ? "Valeur ajustée à la main : elle remplace le calcul."
    : e.calcule !== null
      ? `Moyenne de tes ${e.utilises} derniers blocs, les plus récents comptent plus.`
      : `Pas encore assez de blocs (${e.blocs.length} sur ${ECART.MINIMUM}) : aucun écart appliqué.`;
  const regler = (n) => setManuel(ctx, cle, n);
  const body = [
    h("div", null, estTag(cle) ? h("span", { class: "chip" }, "Tag") : h("span", { class: "chip" }, h("span", { class: "dot", style: { background: c?.couleur || "var(--text-3)" } }), cle),
      h("h2", { class: "mt" }, estTag(cle) ? nomTag(state, tagDeCle(cle)) : c?.nom || cle)),
    h("div", { class: "card" }, h("h3", null, "Écart utilisé"),
      h("div", { class: `bigpct ${classe(v)}` }, pct(v)),
      h("p", { class: "muted small" }, explication),
      v ? h("div", { class: "ex" }, "Tu prévois ", h("b", null, "2 h"), " → le dashboard planifie ", h("b", null, duree(dureeCorrigee(120, v))), ".") : null),
    h("div", { class: "card" }, h("h3", null, "Derniers blocs"),
      e.blocs.length
        ? [h("div", { class: "bl head" }, h("span", null, "Bloc"), h("span", null, "Prévu"), h("span", null, "Réel"), h("span")),
          ...liste.map((s) => {
            const d = ecartBloc(s);
            return h("div", { class: "bl" }, h("span", null, s.titre || "Bloc"), h("span", { class: "e" }, duree(s.prevuMin)), h("span", { class: "e" }, duree(s.minutes)),
              h("span", { class: `d ${classe(d)}` }, pct(d)));
          }),
          e.blocs.length > 4 ? h("button", { class: "link small", type: "button", onclick: () => { ctx.tousBlocs = ouvert ? null : cle; ctx.rerender(); } }, ouvert ? "Voir moins" : `Voir les ${e.blocs.length} blocs`) : null]
        : h("p", { class: "muted small" }, "Aucun bloc terminé dans cette catégorie. Marque tes blocs (complété, fini plus tôt ou dépassé) dans la semaine.")),
    h("div", { class: "card" }, h("h3", null, "Ajuster à la main"),
      h("div", { class: "row" },
        h("button", { class: "btn icon", type: "button", "aria-label": "Diminuer de 5 %", disabled: !ctx.store, onclick: () => regler(v - 5) }, "−"),
        h("span", { class: "serif adj" }, pct(v)),
        h("button", { class: "btn icon", type: "button", "aria-label": "Augmenter de 5 %", disabled: !ctx.store, onclick: () => regler(v + 5) }, "+"),
        h("span", { class: "spacer" }),
        e.manuel !== null ? h("button", { class: "btn ghost mini", type: "button", onclick: () => setManuel(ctx, cle, null) }, "Revenir au calcul") : h("span", { class: "muted small" }, "calculé")),
      h("p", { class: "muted small" }, "Si tu changes la valeur, elle remplace le calcul jusqu'à ce que tu reviennes au calcul.")),
  ];
  return h("aside", { class: "panel", "aria-label": "Détails" },
    h("div", { class: "ptop" }, h("span", { class: "ptitle" }, "Détails"), h("span", { class: "spacer" }),
      h("button", { class: "btn icon", type: "button", "aria-label": "Fermer", onclick: () => { ctx.selection = null; ctx.rerender(); } }, icon("fermer"))),
    h("div", { class: "pbody" }, body));
}

async function setManuel(ctx, cle, valeur) {
  try {
    if (valeur === null) await ctx.store.delete(`ecarts/${cle}`);
    else await ctx.store.set(`ecarts/${cle}`, { manuel: Math.max(-90, Math.min(300, Math.round(valeur))) });
  } catch (e) { toast(`Écart non enregistré : ${e.message || e.code}`, "bad"); }
}
