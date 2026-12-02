// Vue Calendrier : sélecteur Jour / Semaine / Mois / Agenda. Voir docs/DESIGN.md §11.
import { h } from "../ui.js";
import { addDays, sameDay, startOfDay, startOfWeek, heure, duree, JOURS, JOURS_LONGS, MOIS_LONGS, ymd } from "../dates.js";
import { estBloc, marque, minutesPrevues, minutesFaites } from "../model.js";
import { renderSemaine, renderJour, renderPanel, entete, legende, tousEvenements, TYPE_CLASS } from "./semaine.js";
import { nomTag } from "./projets.js";
import { toutesSeances } from "../horaire.js";
import { ligneSeance } from "./horaire.js";

/** Bloc encore « vide » (pointillé) : étude ou bloc de tâche pas encore marqué. */
const vide = (ev) => (ev.type === "etude" || !!ev.tache) && !marque(ev);
const titrePill = (ev) => (ev.type === "remise" && !/^remise/i.test(ev.titre) ? `Remise · ${ev.titre}` : ev.titre);

export function renderCalendrier(ctx) {
  if (ctx.vue === "jour") return renderJour(ctx);
  if (ctx.vue === "mois") return renderMois(ctx);
  if (ctx.vue === "agenda") return renderAgenda(ctx);
  return renderSemaine(ctx);
}

export function renderCalendrierPanel(ctx) {
  if (ctx.vue === "mois" && !(ctx.selection && tousEvenements(ctx.state).some((e) => e.id === ctx.selection))) return panneauJour(ctx);
  return renderPanel(ctx);
}

/* ------------------------------------------------------------ mois */

/** Premier lundi de la grille du mois et nombre de semaines (5 ou 6). */
export function grilleMois(premier) {
  const debut = startOfWeek(premier);
  const fin = new Date(premier.getFullYear(), premier.getMonth() + 1, 0);
  const semaines = Math.ceil((Math.round((startOfDay(fin) - debut) / 86400000) + 1) / 7);
  return { debut, semaines };
}

function finSession(state) {
  const fins = state.echeances.filter((e) => e.type === "examen").map((e) => e.date).sort();
  return fins.length ? fins[fins.length - 1] : null;
}

function renderMois(ctx) {
  const { state } = ctx;
  const premier = ctx.mois;
  const now = state.now;
  const { debut, semaines } = grilleMois(premier);
  const evs = state.moisEvents || [];
  const fin = finSession(state);
  const top = entete(ctx, `${MOIS_LONGS[premier.getMonth()]} ${premier.getFullYear()}`, fin ? `fin de session le ${Number(fin.slice(8))} ${MOIS_LONGS[Number(fin.slice(5, 7)) - 1]}` : "");
  const legend = h("div", { class: "legend" },
    ...["examen", "remise", "labo"].map((t) => h("span", null, h("i", { class: `sw ${TYPE_CLASS[t]}` }), { examen: "Examen", remise: "Remise", labo: "Labo" }[t])),
    fin ? h("span", null, h("i", { class: "sw hors" }), "hors session") : null,
    h("span", { class: "spacer" }),
    h("span", { class: "muted" }, "Charge du jour :"),
    h("span", null, h("i", { class: "sw etude-plein" }), "étude"),
    h("span", null, h("i", { class: "sw tp" }), "tâches"));

  const max = 5 * 60; // une barre pleine = 5 h
  const cases = [...Array(semaines * 7)].map((_, i) => {
    const d = addDays(debut, i);
    const jour = evs.filter((ev) => (ev.allDay ? ev.start <= d && ev.end > d : sameDay(ev.start, d)));
    const marques = jour.filter((ev) => ev.type === "examen" || ev.type === "remise").sort((a, b) => a.start - b.start);
    const labos = jour.filter((ev) => ev.type === "labo");
    const etude = jour.filter((ev) => ev.type === "etude").reduce((s, e) => s + minutesPrevues(e), 0);
    const taches = jour.filter((ev) => ev.type === "tp").reduce((s, e) => s + minutesPrevues(e), 0);
    const hors = fin && ymd(d) > fin;
    const cls = ["mc", d.getMonth() !== premier.getMonth() ? "out" : "", sameDay(d, now) ? "today" : "", ctx.moisJour && sameDay(d, ctx.moisJour) ? "sel" : "", hors ? "hors" : ""].filter(Boolean).join(" ");
    const visibles = [...marques, ...labos];
    const place = 3;
    return h("div", { class: cls, role: "button", tabindex: "0", "aria-label": `${JOURS_LONGS[d.getDay()]} ${d.getDate()} ${MOIS_LONGS[d.getMonth()]}`,
      onclick: () => { ctx.moisJour = d; ctx.selection = null; ctx.rerender(); },
      ondblclick: () => { ctx.allerA(d); ctx.setVue("jour"); },
      onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); ctx.moisJour = d; ctx.selection = null; ctx.rerender(); } } },
      h("span", { class: "n" }, d.getDate()),
      ...visibles.slice(0, place).map((ev) => ev.type === "labo"
        ? h("button", { class: "mlab", type: "button", title: ev.titre, onclick: (e) => { e.stopPropagation(); ctx.moisJour = d; ctx.select(ev.id); } }, ev.titre)
        : h("button", { class: `pill ${TYPE_CLASS[ev.type]} ${ctx.selection === ev.id ? "sel" : ""}`, type: "button", title: ev.titre,
            onclick: (e) => { e.stopPropagation(); ctx.moisJour = d; ctx.select(ev.id); } }, ev.allDay ? titrePill(ev) : `${titrePill(ev)} · ${heure(ev.start)}`)),
      visibles.length > place ? h("span", { class: "muted small mplus" }, `+ ${visibles.length - place}`) : null,
      etude + taches > 0
        ? h("div", { class: "load", title: `${duree(etude)} d'étude · ${duree(taches)} de tâches` },
            h("span", { class: "lb" },
              h("i", { class: "e", style: { width: `${Math.min(100, (etude / max) * 100)}%` } }),
              h("i", { class: "t", style: { width: `${Math.min(100 - Math.min(100, (etude / max) * 100), (taches / max) * 100)}%` } })),
            duree(etude + taches))
        : null);
  });

  return h("section", { class: "main", "aria-label": "Mois" }, top, legend,
    h("div", { class: "mois", style: { gridTemplateRows: `30px repeat(${semaines}, minmax(0, 1fr))` } },
      ...["LUN", "MAR", "MER", "JEU", "VEN", "SAM", "DIM"].map((j) => h("div", { class: "mdh" }, j)),
      ...cases));
}

function panneauJour(ctx) {
  const { state } = ctx;
  const d = ctx.moisJour || startOfDay(state.now);
  const evs = tousEvenements(state).filter((ev) => (ev.allDay ? ev.start <= d && ev.end > d : sameDay(ev.start, d))).sort((a, b) => (b.allDay - a.allDay) || a.start - b.start);
  const blocs = evs.filter((e) => estBloc(e) && !e.allDay);
  const etude = blocs.filter((e) => e.type === "etude").reduce((s, e) => s + minutesPrevues(e), 0);
  const taches = blocs.filter((e) => e.type === "tp").reduce((s, e) => s + minutesPrevues(e), 0);
  const titre = `${JOURS_LONGS[d.getDay()]} ${d.getDate()} ${MOIS_LONGS[d.getMonth()]}`;
  return h("aside", { class: "panel", "aria-label": "Journée" },
    h("div", { class: "ptop" }, h("span", { class: "ptitle cap" }, titre)),
    h("div", { class: "pbody" },
      blocs.length ? h("div", { class: "muted small" }, [`${duree(etude + taches)} prévues`, etude ? `${duree(etude)} étude` : null, taches ? `${duree(taches)} tâches` : null].filter(Boolean).join(" · ")) : null,
      evs.length
        ? h("div", { class: "card" }, h("h3", null, "Au programme"),
            ...evs.map((ev) => h("button", { class: "obj jrow-btn", type: "button", onclick: () => ctx.select(ev.id) },
              h("span", { class: `dot sq ${TYPE_CLASS[ev.type]} ${vide(ev) ? "plan" : ""}`, "aria-hidden": "true" }),
              h("div", null, h("div", null, ev.titre, ev.statut === "complet" || ev.statut === "depasse" ? h("span", { class: "accent-t" }, " ✓") : null),
                h("div", { class: "muted small" }, [ev.allDay ? "journée" : `${heure(ev.start)} – ${heure(ev.end)}`, ev.cours || (ev.tagCat ? nomTag(state, ev.tagCat) : "")].filter(Boolean).join(" · "))))))
        : h("p", { class: "muted" }, "Rien de prévu ce jour-là."),
      h("button", { class: "btn", type: "button", style: { alignSelf: "flex-start" }, onclick: () => { ctx.allerA(d); ctx.setVue("jour"); } }, "Ouvrir la journée")));
}

/* ------------------------------------------------------------ agenda */

const FILTRES = { tout: () => true, echeances: (e) => e.type === "examen" || e.type === "remise", blocs: (e) => estBloc(e) };

function renderAgenda(ctx) {
  const { state } = ctx;
  const now = state.now;
  const auj = startOfDay(now);
  const filtre = FILTRES[ctx.agendaFiltre] || FILTRES.tout;
  const evs = tousEvenements(state).filter((e) => e.end > auj && e.start < addDays(auj, 60) && filtre(e));
  // Séances de cours où l'on va : une ligne grise, seulement dans « Tout » (§12.1).
  if ((ctx.agendaFiltre || "tout") === "tout") evs.push(...toutesSeances(state, auj, addDays(auj, 60)).filter((s) => s.presence === "oui" && s.end > now).map((s) => ({ ...s, seance: true, allDay: false })));
  evs.sort((a, b) => a.start - b.start || (b.allDay - a.allDay));
  const top = entete(ctx, "À venir", "à partir d'aujourd'hui", { nav: false });
  const filtres = h("div", { class: "seg", role: "group", "aria-label": "Filtrer" },
    ...[["tout", "Tout"], ["echeances", "Échéances"], ["blocs", "Blocs"]].map(([k, l]) =>
      h("button", { type: "button", class: (ctx.agendaFiltre || "tout") === k ? "on" : "", "aria-pressed": (ctx.agendaFiltre || "tout") === k ? "true" : "false", onclick: () => { ctx.agendaFiltre = k; ctx.rerender(); } }, l)));
  const legend = legende([h("span", null, h("i", { class: "sw st-planifie neutre" }), "planifié"), filtres]);

  const jours = new Map();
  for (const ev of evs) {
    const d = ev.allDay && ev.start < auj ? auj : startOfDay(ev.start);
    const k = ymd(d);
    if (!jours.has(k)) jours.set(k, { d, evs: [] });
    jours.get(k).evs.push(ev);
  }
  const groupes = [...jours.values()].map(({ d, evs }, gi) => {
    const estAuj = sameDay(d, now);
    const lignes = [];
    let nowMis = !estAuj;
    for (const ev of evs) {
      if (!nowMis && !ev.allDay && ev.start > now) { lignes.push(h("div", { class: "nowrow" }, heure(now))); nowMis = true; }
      lignes.push(ev.seance ? ligneSeance(ctx, ev) : ligneAgenda(ctx, ev));
    }
    if (!nowMis) lignes.push(h("div", { class: "nowrow" }, heure(now)));
    return h("div", { class: `agd ${estAuj ? "today" : ""}` },
      h("div", { class: "d" }, `${JOURS[d.getDay()].replace(".", "").toUpperCase()}${estAuj ? " · aujourd'hui" : ""}`, h("b", null, d.getDate()), d.getDate() === 1 || gi === 0 ? h("span", { class: "muted small" }, MOIS_LONGS[d.getMonth()]) : null),
      h("div", { class: "agl" }, ...lignes));
  });
  return h("section", { class: "main", "aria-label": "Agenda" }, top, legend,
    h("div", { class: "agenda-list" }, groupes.length ? groupes : h("p", { class: "muted pad" }, "Rien de prévu dans les 60 prochains jours.")));
}

function ligneAgenda(ctx, ev) {
  const { state } = ctx;
  const etat = [];
  if (ev.statut === "complet" || ev.statut === "depasse") etat.push(`✓${ev.fin ? ` fini ${heure(ev.fin)}` : ""}${ev.statut === "depasse" && ev.fin > ev.end ? ` · +${duree((ev.fin - ev.end) / 60000)}` : ""}`);
  else if (ev.statut === "partiel") etat.push(`partiel · ${duree(minutesFaites(ev))}`);
  else if (ev.tache) etat.push("tâche · planifié");
  else if (ev.type === "etude") etat.push(`planifié${ev.objIds.length ? ` · ${ev.objIds.length} obj.` : ""}`);
  if (ev.lieu) etat.push(ev.lieu);
  const fort = ev.type === "examen" || ev.type === "remise";
  return h("button", { class: `agr ${fort ? "big" : ""} ${ctx.selection === ev.id ? "sel" : ""}`, type: "button", "data-ev": ev.id, onclick: () => ctx.select(ev.id, estBloc(ev)) },
    h("span", { class: "h" }, ev.allDay ? "journée" : `${heure(ev.start)} – ${heure(ev.end)}`),
    h("span", { class: `k ${TYPE_CLASS[ev.type]} ${vide(ev) ? "plan" : ""}`, "aria-hidden": "true" }),
    h("span", { class: "ell" }, titrePill(ev), h("span", { class: "c" }, ev.cours || (ev.tagCat ? nomTag(state, ev.tagCat) : ""))),
    h("span", { class: "s" }, etat.join(" · ")));
}
