// Échéances : toutes les échéances de tous les cours, en ordre chronologique.
import { h, bar, toast } from "../ui.js";
import { planRevision, repartir, libelleMaitrise } from "../revision.js";
import { messageErreur } from "../agenda.js";
import { replaceTag, compactObj, objTagId } from "../tag.js";
import { JOURS, JOURS_LONGS, MOIS_LONGS, duree, heure, startOfWeek, jourCourt, depuis } from "../dates.js";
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
    h("div", { class: "ptop" }, h("span", { class: "ptitle" }, "Détails")),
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
    e.type === "examen" ? planCard(ctx, e) : null,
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

/* ------------------------------------------------------------ plan de révision (§5.3) */

const RAISON = { maitrise: "maîtrisé", ancien: "chapitre ancien" };

function planCard(ctx, e) {
  const { state } = ctx;
  const now = state.now;
  const plan = planRevision(e, { objectifs: state.objectifs, chapitres: state.chapitres, seances: state.seances || [], events: state.horizonEvents || [], now });
  if (!plan.retenus.length && !plan.coupes.length) return null;
  const chap = (o) => state.chapitres.find((c) => c.id === `${o.cours}__${o.chapitre}`);
  const ligne = (x, coupe) => h("div", { class: `plan-row ${coupe ? "coupe" : ""}` },
    h("span", null, x.o.texte),
    coupe ? h("span", { class: "small" }, RAISON[x.raison]) : h("span", { class: "prio", title: "Priorité = poids × risque d'oubli" }, x.priorite.toFixed(1)),
    h("span", { class: "muted small" }, [
      chap(x.o) ? `Ch. ${chap(x.o).num ?? ""}` : x.o.chapitre,
      x.est.derniere ? `pratiqué ${depuis(x.est.derniere, now)}` : "jamais pratiqué",
      libelleMaitrise(x.est.maitrise, x.est.notees) ? `maîtrise ${libelleMaitrise(x.est.maitrise, x.est.notees)}` : null,
      `risque ${Math.round(x.risque * 100)} %`,
      duree(x.heures * 60),
    ].filter(Boolean).join(" · ")));

  const r = (ctx.repartition?.echId === e.id) ? ctx.repartition : null;
  const proposer = () => {
    const ops = repartir(plan);
    ctx.repartition = { echId: e.id, ops };
    if (!ops.length) toast(plan.blocs.length ? "Les blocs visent déjà ces objectifs." : "Aucun bloc d'étude planifié avant l'examen.");
    ctx.rerender();
  };
  const texte = (id) => state.objectifs.find((o) => o.id === id)?.texte || id;

  return h("div", { class: "card" }, h("h3", null, "Plan de révision"),
    h("div", { class: "plan-sum" },
      h("span", null, `Besoin ≈ ${duree(plan.besoinH * 60)}`),
      h("span", null, `Disponible ${duree(plan.dispoH * 60)} (${plan.blocs.length} bloc${plan.blocs.length > 1 ? "s" : ""} d'étude)`),
      plan.coupes.length ? h("span", { class: "warn-t" }, `${plan.coupes.length} laissé${plan.coupes.length > 1 ? "s" : ""} de côté`) : h("span", { class: "good-t" }, "tout rentre")),
    plan.retenus.length ? h("div", null, h("div", { class: "muted small" }, "À réviser, par priorité"), ...plan.retenus.map((x) => ligne(x, false))) : null,
    plan.coupes.length ? h("details", null, h("summary", { class: "small" }, `Laissés de côté faute de temps (${plan.coupes.length})`),
      ...plan.coupes.map((x) => ligne(x, true))) : null,
    r && r.ops.length ? h("div", { class: "col gap-s" },
      h("div", { class: "muted small" }, "Répartition proposée dans les blocs :"),
      h("ul", { class: "ops" }, ...r.ops.map((op) => h("li", null, h("span", { class: "opv modifier" }, "MODIFIE"),
        h("span", null, `${op.ev.titre} (${jourCourt(op.ev.start)} ${heure(op.ev.start)}) : ${op.obj.map(texte).join(", ")}`)))),
      h("div", { class: "row" }, h("span", { class: "spacer" }),
        h("button", { class: "btn", type: "button", disabled: ctx.saving, onclick: () => { ctx.repartition = null; ctx.rerender(); } }, "Annuler"),
        h("button", { class: "btn primary", type: "button", disabled: ctx.saving, onclick: () => appliquerRepartition(ctx, e, r.ops) }, ctx.saving ? "Application…" : "Appliquer")))
      : plan.blocs.length && plan.retenus.length ? h("div", { class: "row" },
          h("button", { class: "btn", type: "button", onclick: proposer, title: "Remplit les blocs planifiés avant l'examen avec les objectifs retenus, du plus prioritaire au premier bloc" }, "Répartir dans les blocs"))
      : null,
  );
}

async function appliquerRepartition(ctx, ech, ops) {
  if (!ctx.agenda?.calendarId) return toast("L'agenda n'est pas disponible dans cette vue.", "bad");
  ctx.saving = true; ctx.rerender();
  let faits = 0;
  for (const op of ops) {
    const tag = { ...op.ev.tag, obj: compactObj(op.obj.map(objTagId)), echeance: objTagId(ech.id) };
    try { await ctx.agenda.majEvenement(op.ev, { description: replaceTag(op.ev.description, tag) }); faits++; }
    catch (err) { toast(`${op.ev.titre} : ${messageErreur(err)}`, "bad"); }
  }
  await ctx.agenda.rafraichir();
  ctx.saving = false; ctx.repartition = null;
  toast(`${faits} bloc${faits > 1 ? "s" : ""} mis à jour.`);
  ctx.rerender();
}
