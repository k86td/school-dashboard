// Échéances : toutes les échéances de tous les cours, en ordre chronologique.
import { h, bar } from "../ui.js";
import { JOURS, JOURS_LONGS, MOIS_LONGS, duree, heure, startOfWeek, jourCourt } from "../dates.js";
import { dateEcheance, preparation, grouperEcheances, INDICATEURS, LIBELLE_ECHEANCE, COULEUR_ECHEANCE, objectifsDuChapitre, maitrises } from "../model.js";
import { chapitresTexte } from "./cours.js";

const FILTRES_TYPE = [["", "Tous types"], ["examen", "Examens"], ["tp", "Remises TP"], ["projet", "Projets"], ["labo", "Labos"]];

export function renderEcheances(ctx) {
  const { state } = ctx;
  const f = (ctx.filtres ||= { type: "", cours: "", passees: false });
  const now = state.now;
  const echs = state.echeances.filter((e) => (!f.type || e.type === f.type) && (!f.cours || e.cours === f.cours));
  const g = grouperEcheances(echs, startOfWeek(now), now);
  const aVenir = g.semaine.length + g.prochaine.length + g.plusTard.length;

  const top = h("header", { class: "top" },
    h("h1", null, "Échéances"),
    h("span", { class: "sub" }, `tous les cours · ${aVenir} à venir`),
    h("span", { class: "spacer" }),
    h("button", { class: "btn primary", type: "button", onclick: () => ctx.openEcheanceForm(f.cours || null) }, "+ Échéance"),
  );
  const filtre = (val, label, cle, dot) =>
    h("button", { class: `fbtn ${f[cle] === val ? "on" : ""}`, type: "button", "aria-pressed": f[cle] === val ? "true" : "false", onclick: () => { f[cle] = val; ctx.rerender(); } },
      dot ? h("span", { class: "dot", style: { background: dot } }) : null, label);
  const filtres = h("div", { class: "filters" },
    h("div", { class: "fgroup" }, ...FILTRES_TYPE.map(([v, l]) => filtre(v, l, "type"))),
    h("div", { class: "fgroup" }, filtre("", "Tous cours", "cours"), ...state.cours.map((c) => filtre(c.id, c.id, "cours", c.couleur))),
    h("span", { class: "spacer" }),
    h("button", { class: `fbtn ${f.passees ? "on" : ""}`, type: "button", "aria-pressed": f.passees ? "true" : "false", onclick: () => { f.passees = !f.passees; ctx.rerender(); } }, "Passées"),
  );

  const groupe = (titre, list) => list.length ? [h("h3", { class: "glabel" }, titre), ...list.map((e) => ligne(ctx, e))] : [];
  let corps;
  if (!state.dbReady) corps = h("div", { class: "banner muted" }, state.dbError ? `La base est indisponible : ${state.dbError.message || state.dbError.code}` : "Chargement des échéances…");
  else if (!state.echeances.length) corps = h("div", { class: "empty" }, h("h2", null, "Aucune échéance"), h("p", { class: "muted" }, "Ajoute un examen, une remise de TP, de projet ou de labo. Elle sera écrite dans l'agenda SchoolDashboard et dans la base."));
  else corps = [
    ...(f.passees ? groupe("Passées", g.passees) : []),
    ...groupe("Cette semaine", g.semaine),
    ...groupe("Semaine prochaine", g.prochaine),
    ...groupe("Plus tard", g.plusTard),
    aVenir || f.passees ? null : h("p", { class: "muted" }, "Rien à venir avec ces filtres."),
  ];
  return h("section", { class: "main" }, top, filtres, h("div", { class: "content list" }, corps));
}

function ligne(ctx, e) {
  const { state } = ctx;
  const now = state.now;
  const d = dateEcheance(e);
  const c = state.cours.find((x) => x.id === e.cours);
  const p = preparation(e, { objectifs: state.objectifs, events: state.horizonEvents || [], now });
  const ind = INDICATEURS[p.indicateur];
  const passe = d < now;
  const cls = COULEUR_ECHEANCE[e.type];
  const meta = [e.cours, LIBELLE_ECHEANCE[e.type], e.type === "examen" ? chapitresTexte(state, e) : e.heure ? heure(d) : "23 h 59"].filter(Boolean).join(" · ");
  return h("button", { class: `erow ${ctx.selection === e.id ? "sel" : ""}`, type: "button", onclick: () => ctx.select(e.id) },
    h("div", { class: "edate" }, h("span", null, JOURS[d.getDay()].toUpperCase()), h("b", null, d.getDate())),
    h("span", { class: `stripe ${cls}` }),
    h("div", { class: "etitle" }, h("b", null, e.titre), h("span", { class: "muted" }, ` · ${meta}`)),
    h("div", { class: "eprep" },
      p.total ? bar(p.fait / p.total, `var(--c-${cls === "exam" ? "exam" : cls})`) : bar(0),
      h("span", { class: "muted small" }, resumePrep(e, p))),
    passe ? h("span", { class: "status" }, "Passée") : h("span", { class: `status ${ind.cls}` }, ind.label),
  );
}

function resumePrep(e, p) {
  if (e.type === "examen") {
    if (!p.total) return "aucun objectif couvert";
    return `${p.fait} / ${p.total} objectifs · ${p.prevus.length ? `${duree(p.heuresPlanifiees * 60)} planifiées` : "rien de planifié"}`;
  }
  if (!p.total) return "effort non estimé";
  return `${duree(p.fait * 60)} sur ${duree(p.total * 60)} estimées`;
}

export function renderEcheancePanel(ctx) {
  const { state } = ctx;
  const e = state.echeances.find((x) => x.id === ctx.selection);
  const body = e ? detail(ctx, e) : h("p", { class: "muted" }, "Choisis une échéance pour voir sa préparation, les chapitres couverts et les blocs prévus.");
  return h("aside", { class: "panel", "aria-label": "Détails" },
    h("div", { class: "ptop" }, h("span", { class: "tab on" }, "Détails")),
    h("div", { class: "pbody" }, body));
}

function detail(ctx, e) {
  const { state } = ctx;
  const now = state.now;
  const d = dateEcheance(e);
  const cls = COULEUR_ECHEANCE[e.type];
  const p = preparation(e, { objectifs: state.objectifs, events: state.horizonEvents || [], now });
  const ev = (state.horizonEvents || []).find((x) => x.id === e.eventId);
  const quand = `${JOURS_LONGS[d.getDay()]} ${d.getDate()} ${MOIS_LONGS[d.getMonth()]}${ev && !ev.allDay ? ` · ${heure(ev.start)} – ${heure(ev.end)}` : e.heure ? ` · ${heure(d)}` : " · 23 h 59"}${ev?.lieu ? ` · ${ev.lieu}` : ""}`;
  const ecart = p.restantH - p.heuresPlanifiees;
  return [
    h("span", { class: `chip ${cls}` }, h("i", { class: `sw ${cls}` }), LIBELLE_ECHEANCE[e.type]),
    h("div", null, h("h2", null, `${e.titre} — ${e.cours}`), h("div", { class: "muted cap" }, quand.charAt(0).toUpperCase() + quand.slice(1))),
    h("div", { class: "card" }, h("h3", null, "Préparation"),
      bar(p.total ? p.fait / p.total : 0),
      h("div", { class: "muted small" }, e.type === "examen"
        ? `${p.fait} objectifs sur ${p.total} · reste ≈ ${duree(p.restantH * 60)} de travail`
        : `${duree(p.fait * 60)} faites sur ${duree(p.total * 60)} estimées · reste ≈ ${duree(p.restantH * 60)}`),
      h("dl", { class: "kv" },
        h("dt", null, "Planifié"), h("dd", null, `${duree(p.heuresPlanifiees * 60)} en ${p.prevus.length} bloc${p.prevus.length > 1 ? "s" : ""}`),
        h("dt", null, "Écart"), h("dd", { class: ecart > 0.01 ? "warn-t" : "good-t" }, ecart > 0.01 ? `≈ ${duree(ecart * 60)} non couverte${ecart * 60 >= 120 ? "s" : ""}` : "couvert"))),
    e.type === "examen" ? h("div", { class: "card" }, h("h3", null, "Chapitres couverts"),
      ...chapitres(state, e).map((ch) => {
        const objs = objectifsDuChapitre(state.objectifs, e.cours, ch.id.split("__")[1]);
        return h("div", { class: "row between" }, h("span", null, `Ch. ${ch.num ?? ""} ${ch.titre}`), h("span", { class: "muted num" }, `${maitrises(objs)} / ${objs.length}`));
      })) : null,
    h("div", { class: "card" }, h("h3", null, "Blocs prévus"),
      p.prevus.length ? p.prevus.map((b) => h("div", { class: "row" }, h("span", { class: "dot", style: { background: `var(--c-${b.type === "tp" ? "tp" : "etude"})` } }),
        h("span", null, `${JOURS[b.start.getDay()]} ${heure(b.start)} – ${heure(b.end)} · ${b.titre}`)))
        : h("div", { class: "muted small" }, "Aucun bloc prévu. Claude en placera à la prochaine revue.")),
    h("div", { class: "row wrap" },
      h("button", { class: "btn", type: "button", onclick: () => ctx.go("semaine", { semaine: d }) }, "Voir la semaine"),
      h("a", { class: "btn", href: `#c-${e.cours}` }, "Ouvrir le cours"),
      h("button", { class: "btn", type: "button", onclick: () => ctx.openEcheanceForm(e.cours, e.id) }, "Modifier")),
  ];
}

function chapitres(state, e) {
  const list = state.chapitres.filter((c) => c.cours === e.cours);
  const keys = e.chapitres || [];
  return (keys.length ? list.filter((c) => keys.includes(c.id.split("__")[1])) : list).sort((a, b) => (a.ordre ?? a.num ?? 0) - (b.ordre ?? b.num ?? 0));
}

export { jourCourt };
