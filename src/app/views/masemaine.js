// Ma semaine : plan sans heures, sept colonnes, charge par jour, « À placer » et projection des jauges. Voir docs/DESIGN.md §13.4.
import { h, bar, toast } from "../ui.js";
import { JOURS, JOURS_LONGS, MOIS, addDays, duree, heure, startOfWeek, ymd } from "../dates.js";
import { dateEcheance, LIBELLE_ECHEANCE } from "../model.js";
import { jauge, ETATS, capaciteDe, chargeDuJour, elementsDuJour, aPlacer, projection } from "../jauge.js";
import { donnees, couleurEch, lienElement, basculerElement, placerElement, echeancesFutures, blocDe } from "./plan.js";

export function renderMaSemaine(ctx) {
  const { state } = ctx;
  const now = state.now;
  const lundi = (ctx.planSemaine ||= startOfWeek(now));
  const jours = Array.from({ length: 7 }, (_, i) => addDays(lundi, i));
  const data = donnees(state);
  const aujourdhui = ymd(now);
  const dimanche = jours[6];
  const prevu = jours.reduce((s, d) => s + chargeDuJour(data.plan, ymd(d)), 0);
  const nav = (n) => { ctx.planSemaine = addDays(lundi, 7 * n); ctx.rerender(); };

  const top = h("header", { class: "top" },
    h("h1", null, "Ma semaine"),
    h("span", { class: "sub" }, `${lundi.getDate()} ${MOIS[lundi.getMonth()]} – ${dimanche.getDate()} ${MOIS[dimanche.getMonth()]} · ${duree(prevu)} prévues`),
    h("span", { class: "spacer" }),
    h("button", { class: "btn icon", type: "button", "aria-label": "Semaine précédente", onclick: () => nav(-1) }, "‹"),
    h("button", { class: "btn", type: "button", onclick: () => { ctx.planSemaine = startOfWeek(now); ctx.rerender(); } }, "Aujourd'hui"),
    h("button", { class: "btn icon", type: "button", "aria-label": "Semaine suivante", onclick: () => nav(1) }, "›"));

  const legende = h("div", { class: "legend" },
    ...[["Examen", "var(--c-exam)"], ["Remise", "var(--c-remise)"], ["TP / projet", "var(--c-tp)"], ["Labo", "var(--c-labo)"]].map(([l, c]) => h("span", null, h("i", { style: { background: c } }), l)),
    h("span", { class: "spacer" }), h("span", { class: "muted" }, "Pas d'heure par défaut · ", h("b", { class: "ck" }, "⏱"), " = moment protégé dans l'agenda"));

  if (!state.dbReady) return h("section", { class: "main" }, top, h("div", { class: "content" }, h("div", { class: "banner muted" }, state.dbError ? `La base est indisponible : ${state.dbError.message || state.dbError.code}` : "Chargement…")));

  return h("section", { class: "main" }, top, legende,
    h("div", { class: "content masem" },
      h("div", { class: "wk7" }, ...jours.map((d) => colonne(ctx, d, data, aujourdhui))),
      h("div", { class: "strip" }, aPlacerCarte(ctx, data), projectionCarte(ctx, data, ymd(dimanche)), horaireCarte())));
}

/* ------------------------------------------------------------ colonne d'un jour */

function colonne(ctx, d, data, aujourdhui) {
  const { state } = ctx;
  const jour = ymd(d);
  const items = elementsDuJour(data.plan, jour);
  const charge = chargeDuJour(data.plan, jour);
  const cap = capaciteDe(jour, state.capacite || []);
  const echs = state.echeances.filter((e) => e.date === jour);
  const passe = jour < aujourdhui;
  return h("div", { class: `col7 ${jour === aujourdhui ? "today" : ""} ${passe ? "past" : ""}`,
    ondragover: (e) => { if (ctx.store) { e.preventDefault(); e.currentTarget.classList.add("over"); } },
    ondragleave: (e) => e.currentTarget.classList.remove("over"),
    ondrop: (e) => { e.preventDefault(); e.currentTarget.classList.remove("over"); const id = e.dataTransfer.getData("text/plain"); if (id) placerElement(ctx, id, jour); } },
    h("div", { class: "ch" }, h("span", null, JOURS[d.getDay()].toUpperCase()), h("b", null, d.getDate()),
      h("div", { class: `ld ${charge > cap ? "over" : ""}` }, bar(cap ? Math.min(1, charge / cap) : 0), capacite(ctx, jour, charge, cap))),
    ...echs.map((e) => h("div", { class: "pillb", style: { borderColor: couleurEch(e) } }, `${LIBELLE_ECHEANCE[e.type]} · ${e.titre}`)),
    ...items.map((x) => carte(ctx, x)),
    h("button", { class: "addc", type: "button", disabled: !ctx.store, onclick: () => ctx.openElementForm(null, { jour }) }, "+ Ajouter"));
}

/** « 4 h 30 / 3 h » : un clic sur la capacité la modifie (heures). */
function capacite(ctx, jour, charge, cap) {
  if (ctx.capEdit === jour) {
    const enregistrer = async (val) => {
      ctx.capEdit = null;
      const h_ = Number(String(val).replace(",", "."));
      if (!isFinite(h_) || h_ < 0 || h_ > 24) return ctx.rerender();
      try { await ctx.store.set(`capacite/${jour}`, { minutes: Math.round(h_ * 60) }); } catch (e) { toast(`Capacité non enregistrée : ${e.message || e.code}`, "bad"); }
      ctx.rerender();
    };
    const input = h("input", { class: "input mini", id: `cap-${jour}`, type: "number", min: "0", max: "24", step: "0.5", value: String(cap / 60), "aria-label": "Heures disponibles ce jour",
      onkeydown: (e) => { if (e.key === "Enter") { e.preventDefault(); enregistrer(e.target.value); } else if (e.key === "Escape") { e.stopPropagation(); ctx.capEdit = null; ctx.rerender(); } },
      onblur: (e) => { if (ctx.capEdit === jour) enregistrer(e.target.value); } });
    setTimeout(() => input.focus(), 0);
    return h("span", { class: "capedit" }, duree(charge), " / ", input, " h");
  }
  return h("button", { class: "capbtn", type: "button", title: "Modifier les heures disponibles ce jour", disabled: !ctx.store, onclick: () => { ctx.capEdit = jour; ctx.rerender(); } }, `${duree(charge)} / ${duree(cap)}`);
}

function carte(ctx, x) {
  const { state } = ctx;
  const e = x.echeance && state.echeances.find((k) => k.id === x.echeance);
  const bloc = blocDe(state, x);
  return h("div", { class: `it ${x.fait ? "done" : ""}`, style: { "--c": e ? couleurEch(e) : "var(--c-autre)" }, draggable: ctx.store ? "true" : "false",
    ondragstart: (ev) => { ev.dataTransfer.setData("text/plain", x.id); ev.dataTransfer.effectAllowed = "move"; } },
    h("button", { class: `box ${x.fait ? "ok" : ""}`, type: "button", role: "checkbox", "aria-checked": x.fait ? "true" : "false", "aria-label": `${x.fait ? "Décocher" : "Cocher"} : ${x.titre}`, disabled: !ctx.store, onclick: () => basculerElement(ctx, x) }),
    h("div", { class: "x" }, h("button", { class: "t linkish", type: "button", onclick: () => ctx.openElementForm(x.id) }, x.titre),
      h("div", { class: "m" }, lienElement(state, x)?.textContent || (x.tache ? "Tâche de projet" : "Libre")),
      h("div", { class: "du" }, duree(Number(x.dureeMin) || 0)),
      bloc ? h("div", { class: "ck" }, `⏱ ${heure(bloc.start)} – ${heure(bloc.end)}`) : null));
}

/* ------------------------------------------------------------ bandeau du bas */

function aPlacerCarte(ctx, data) {
  const liste = aPlacer(data.plan);
  return h("div", { class: "pool",
    ondragover: (e) => { if (ctx.store) e.preventDefault(); },
    ondrop: (e) => { e.preventDefault(); const id = e.dataTransfer.getData("text/plain"); if (id) placerElement(ctx, id, null); } },
    h("div", { class: "small" }, h("b", null, "À placer"), h("span", { class: "muted" }, " · Glisse un élément sur un jour (ou ouvre-le pour choisir la date).")),
    liste.length ? liste.map((x) => carte(ctx, x)) : h("p", { class: "muted small" }, "Rien en attente : chaque élément a son jour."),
    h("button", { class: "btn", type: "button", disabled: !ctx.store, onclick: () => ctx.openElementForm() }, "+ Élément à placer"));
}

function projectionCarte(ctx, data, fin) {
  const { state } = ctx;
  const echs = echeancesFutures(state);
  const lignes = echs.map((e) => jauge(e, data, state.now)).filter((j) => j.phases && j.etat !== "fini")
    .map((j) => ({ j, p: projection(j, data, fin) }))
    .filter(({ j }) => (data.plan || []).some((x) => x.echeance === j.ech.id && !x.fait && x.jour && x.jour <= fin) || j.jours <= 7)
    .slice(0, 5);
  return h("div", { class: "card" }, h("h3", null, "Avec ce plan, à la fin de la semaine"),
    lignes.length ? lignes.map(({ j, p }) => {
      const fini = dateEcheance(j.ech) <= addDays(state.now, 7) && p < 99.5;
      return h("div", { class: "pj" }, h("span", null, j.ech.titre),
        h("div", { class: "pjg" }, h("u", { style: { width: `${Math.min(100, j.cible)}%` } }), h("i", { style: { width: `${p}%` } })),
        h("span", { class: `v ${p >= 99.5 ? "ok" : fini ? "wn" : ""}` }, `${Math.round(p)} %`));
    }) : h("p", { class: "muted small" }, "Place des éléments liés à une échéance pour voir où seront tes jauges."),
    h("div", { class: "muted small" }, "La barre claire est la cible d'aujourd'hui."));
}

function horaireCarte() {
  return h("div", { class: "card" }, h("h3", null, "Mettre à l'horaire"),
    h("p", { class: "muted small" }, "Un élément peut recevoir une heure quand tu veux protéger un moment. Il devient alors un bloc de l'agenda SchoolDashboard, visible dans Calendrier."));
}
