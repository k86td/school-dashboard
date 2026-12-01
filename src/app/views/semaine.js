// Vue semaine : grille lundi → dimanche, blocs de l'agenda SchoolDashboard.
import { h, icon, bar, box, toast } from "../ui.js";
import { addDays, sameDay, heure, duree, jourCourt, JOURS, JOURS_LONGS, MOIS_LONGS, semaineSession, depuis, ymd } from "../dates.js";
import { lanes, visibleEnd, proportion, minutesFaites, minutesPrevues, estBloc, marque, objectifsDuChapitre, maitrises, dateEcheance, LIBELLE_ECHEANCE } from "../model.js";
import { messageErreur } from "../agenda.js";
import { renderDemande } from "./demande.js";
import { NOTES, libelleNote } from "../revision.js";
import { echeanceLiee, evenementModifiable } from "./evenement.js";
import { demarrer } from "../glisser.js";

const HOUR_PX = 46;
const TYPE_LABEL = { examen: "Examen", remise: "Remise", labo: "Labo", etude: "Étude", tp: "TP / projet", autre: "Autre" };
const TYPE_CLASS = { examen: "exam", remise: "remise", labo: "labo", etude: "etude", tp: "tp", autre: "autre" };
const STATUT_LABEL = { planifie: "Planifié", complet: "Complété", partiel: "Partiel", depasse: "Dépassé", manque: "Manqué" };

export function titreSemaine(ctx) {
  const lundi = ctx.semaine;
  const debut = ctx.state.cours.map((c) => c.debutSession).filter(Boolean).sort()[0];
  const n = semaineSession(debut, lundi);
  return {
    titre: `Semaine du ${lundi.getDate()} ${MOIS_LONGS[lundi.getMonth()]}`,
    sub: `${lundi.getFullYear()}${n && n > 0 ? ` · semaine ${n} de la session` : ""}`,
  };
}

export function renderSemaine(ctx) {
  const { state } = ctx;
  const lundi = ctx.semaine;
  const now = state.now;
  const jours = [...Array(7)].map((_, i) => addDays(lundi, i));
  const evs = state.weekEvents || [];
  const { titre, sub } = titreSemaine(ctx);

  const top = h("header", { class: "top" },
    h("h1", null, titre),
    h("span", { class: "sub" }, sub),
    h("span", { class: "spacer" }),
    freshness(state),
    h("button", { class: "btn icon", type: "button", title: "Actualiser l'agenda", "aria-label": "Actualiser l'agenda", onclick: () => ctx.refreshAgenda() }, icon("rafraichir")),
    h("div", { class: "btn-group" },
      h("button", { class: "btn icon", type: "button", "aria-label": "Semaine précédente", onclick: () => ctx.setSemaine(addDays(lundi, -7)) }, icon("gauche")),
      h("button", { class: "btn", type: "button", onclick: () => ctx.setSemaine(now) }, "Aujourd'hui"),
      h("button", { class: "btn icon", type: "button", "aria-label": "Semaine suivante", onclick: () => ctx.setSemaine(addDays(lundi, 7)) }, icon("droite")),
    ),
  );

  const legend = h("div", { class: "legend" },
    ...["examen", "remise", "labo", "etude", "tp"].map((t) => h("span", null, h("i", { class: `sw ${TYPE_CLASS[t]}` }), TYPE_LABEL[t])),
    h("span", { class: "spacer" }),
    h("span", { class: "muted" }, "Blocs d'étude :"),
    h("span", null, h("i", { class: "sw st-planifie" }), "planifié"),
    h("span", null, h("i", { class: "sw st-complet" }), "complété"),
    h("span", null, h("i", { class: "sw st-partiel" }), "partiel"),
    h("span", null, h("i", { class: "sw st-depasse" }), "dépassé"),
  );

  // Plage horaire : 8 h → 22 h, élargie si un événement déborde.
  let hMin = 8, hMax = 22;
  for (const ev of evs) {
    if (ev.allDay) continue;
    hMin = Math.min(hMin, ev.start.getHours());
    const fin = visibleEnd(ev);
    hMax = Math.max(hMax, fin.getHours() + (fin.getMinutes() ? 1 : 0) + (sameDay(fin, ev.start) ? 0 : 24));
  }
  hMax = Math.min(hMax, 24);
  const heures = [...Array(hMax - hMin)].map((_, i) => hMin + i);

  const head = h("div", { class: "cal-head" },
    h("div", { class: "gutter" }),
    ...jours.map((d) => h("div", { class: `dh ${sameDay(d, now) ? "today" : ""}` }, JOURS[d.getDay()].replace(".", "").toUpperCase(), h("b", null, d.getDate()))),
  );

  const allday = h("div", { class: "cal-allday" },
    h("div", { class: "gutter lbl" }, "journée"),
    ...jours.map((d) => h("div", { class: "ad" },
      ...evs.filter((ev) => ev.allDay && ev.start <= d && ev.end > d).map((ev) =>
        h("button", { class: `pill ${TYPE_CLASS[ev.type]} ${ctx.selection === ev.id ? "sel" : ""}`, type: "button", title: ev.titre, onclick: () => ctx.select(ev.id) },
          ev.type === "remise" ? `Remise · ${ev.titre.replace(/^Remise\s*[·:-]\s*/i, "")}` : ev.titre)),
    )),
  );

  const hoursCol = h("div", { class: "hours" }, ...heures.map((hh) => h("div", null, `${hh} h`)));
  const cols = jours.map((d) => {
    const dayEvs = evs.filter((ev) => !ev.allDay && sameDay(ev.start, d));
    const lay = lanes(dayEvs);
    const col = h("div", { class: `day ${sameDay(d, now) ? "today" : ""}`, style: { height: `${heures.length * HOUR_PX}px` }, "data-jour": ymd(d) });
    if (ctx.agenda?.calendarId) {
      col.title = "Glisser pour créer un événement";
      col.addEventListener("pointerdown", (e) => {
        if (e.target !== col) return;
        demarrer(e, "creer", { ctx, hMin, heurePx: HOUR_PX, col, fini: (r) => r && ctx.openNewEventForm(r.debut, r.fin) });
      });
    }
    for (const ev of dayEvs) col.appendChild(bloc(ctx, ev, lay.get(ev.id), hMin));
    if (sameDay(d, now)) {
      const m = (now.getHours() - hMin) * 60 + now.getMinutes();
      if (m >= 0 && m <= heures.length * 60) col.appendChild(h("div", { class: "now", style: { top: `${(m / 60) * HOUR_PX}px` } }));
    }
    return col;
  });
  const body = h("div", { class: "cal-body" }, hoursCol, ...cols);
  const scroller = h("div", { class: "cal-scroll", id: "cal-scroll" }, body);

  const cal = h("div", { class: "cal" }, h("div", { class: "cal-inner" }, head, allday, scroller));

  return h("section", { class: "main", "aria-label": "Semaine" }, top, legend, banner(ctx), cal);
}

function freshness(state) {
  if (!state.agendaStoredAt) return null;
  const min = Math.round((Date.now() - state.agendaStoredAt) / 60000);
  return h("span", { class: "fresh muted" }, state.agendaRevalidating ? "actualisation…" : min < 1 ? "à jour" : `il y a ${min} min`);
}

function banner(ctx) {
  const { state } = ctx;
  if (state.agendaError) {
    const e = state.agendaError;
    if (e.code === "no_calendar")
      return h("div", { class: "banner warn" }, "Aucun agenda Google nommé « SchoolDashboard » n'est visible. Crée-le dans Google Agenda (le nom doit être exact), puis actualise.");
    if (e.code === "no_mcp") return h("div", { class: "banner" }, "Cette vue ne peut pas lire Google Agenda. Ouvre le dashboard dans claude.ai pour voir la semaine.");
    return h("div", { class: "banner warn" }, messageErreur(e));
  }
  if (state.agendaLoading) return h("div", { class: "banner muted" }, "Lecture de l'agenda SchoolDashboard…");
  if (!(state.weekEvents || []).length)
    return h("div", { class: "banner muted" }, "Rien de prévu cette semaine dans l'agenda SchoolDashboard. Les blocs d'étude seront placés à la prochaine revue avec Claude.");
  return null;
}

function bloc(ctx, ev, lay, hMin) {
  const top = ((ev.start.getHours() - hMin) * 60 + ev.start.getMinutes()) / 60 * HOUR_PX;
  const finVue = visibleEnd(ev);
  const hauteur = Math.max(22, ((finVue - ev.start) / 3600000) * HOUR_PX - 2);
  const w = 100 / (lay?.cols || 1);
  const cls = ["ev", TYPE_CLASS[ev.type]];
  if (estBloc(ev)) cls.push(`st-${ev.statut || "planifie"}`);
  if (ctx.selection === ev.id) cls.push("sel");
  const style = { top: `${top}px`, height: `${hauteur}px`, left: `calc(${(lay?.col || 0) * w}% + 3px)`, width: `calc(${w}% - 6px)` };
  const attrs = { class: cls.join(" "), type: "button", style, "data-ev": ev.id, onclick: () => { if (!ctx.ignorerClic) ctx.select(ev.id, estBloc(ev)); } };
  const mobile = ctx.agenda?.calendarId && evenementModifiable(ev) && !echeanceLiee(ctx.state, ev) && sameDay(ev.start, new Date(ev.end - 1));
  if (mobile) cls.push("draggable");
  attrs.class = cls.join(" ");
  if (ev.type === "etude" && ev.statut === "partiel") attrs["--p"] = `${(proportion(ev) * 100).toFixed(0)}%`;

  const meta = [];
  meta.push(`${heure(ev.start)} – ${heure(ev.end)}`);
  if (ev.lieu) meta.push(ev.lieu);
  if (ev.statut === "complet" && ev.fin) meta.push(`fini ${heure(ev.fin)}`);
  if (ev.statut === "partiel" && ev.fin) meta.push(`arrêté ${heure(ev.fin)}`);
  if (ev.statut === "manque") meta.push("manqué");
  if (ev.objIds.length) meta.push(`${ev.objIds.length} obj.`);

  // Le titre se coupe (…) pour que l'horaire reste toujours visible dans la boîte.
  const lignesTitre = Math.max(1, Math.floor((hauteur - 10 - 14 - (ev.cours ? 13 : 0)) / 15));
  const el = h("button", attrs,
    h("span", { class: "t", style: { WebkitLineClamp: String(lignesTitre) } }, ev.titre),
    h("span", { class: "m" }, meta.join(" · ")),
    ev.cours ? h("span", { class: "tag" }, ev.cours) : null,
    ev.statut === "complet" ? h("span", { class: "st-ic", "aria-label": "complété" }, "✓") : null,
    ev.statut === "partiel" ? h("span", { class: "st-ic" }, `${Math.round(proportion(ev) * 100)} %`) : null,
  );
  if (ev.statut === "depasse" && ev.fin > ev.end) {
    const over = ((ev.fin - ev.end) / 3600000) * HOUR_PX;
    el.appendChild(h("span", { class: "over", style: { height: `${over}px` } }, `+${duree((ev.fin - ev.end) / 60000)}`));
  }
  if (mobile) {
    const geste = (e, mode) => demarrer(e, mode, { ctx, ev, hMin, heurePx: HOUR_PX, col: () => el.parentElement, el, fini: (r) => ctx.deplacerEvenement(ev, r.debut, r.fin) });
    el.addEventListener("pointerdown", (e) => { if (!e.target.closest(".rz")) geste(e, "deplacer"); });
    const rz = h("span", { class: "rz", title: "Étirer pour changer la durée", "aria-hidden": "true" });
    rz.addEventListener("pointerdown", (e) => geste(e, "etirer"));
    el.appendChild(rz);
  }
  el.setAttribute("aria-label", `${TYPE_LABEL[ev.type]} ${ev.titre}, ${jourCourt(ev.start)} ${meta.join(", ")}${estBloc(ev) ? `, ${STATUT_LABEL[ev.statut] || ""}` : ""}`);
  return el;
}

/* ------------------------------------------------------------ popover */

export function renderPopover(ctx) {
  const ev = (ctx.state.weekEvents || []).find((e) => e.id === ctx.popover);
  if (!ev) return null;
  const objs = ev.objIds.map((id) => ctx.state.objectifs.find((o) => o.id === id)).filter(Boolean);
  const seance = (ctx.state.seances || []).find((x) => x.id === ev.id);
  const f = ctx.popForm ||= {
    statut: marque(ev) ? ev.statut : "complet",
    fin: ev.fin ? hhmm(ev.fin) : hhmm(ev.end),
    note: seance?.note || ev.tag?.note || "",
    commentaire: seance?.commentaire || "",
  };
  const opt = (k, ic, label) =>
    h("button", { class: `opt ${f.statut === k ? "on" : ""}`, type: "button", "aria-pressed": f.statut === k ? "true" : "false", onclick: () => {
      f.statut = k;
      if (k === "partiel" && f.fin >= hhmm(ev.end)) f.fin = hhmm(new Date(ev.start.getTime() + minutesPrevues(ev) * 30000));
      if (k === "depasse" && f.fin <= hhmm(ev.end)) f.fin = hhmm(new Date(ev.end.getTime() + 30 * 60000));
      ctx.rerender();
    } }, h("b", null, ic), label);

  const pop = h("div", { class: "pop", role: "dialog", "aria-label": "Comment ça s'est passé ?", id: "pop" },
    h("div", { class: "row between" }, h("h4", null, "Comment ça s'est passé ?"),
      h("button", { class: "btn icon ghost", type: "button", title: "Modifier le bloc", "aria-label": "Modifier le bloc", onclick: () => ctx.openEventForm(ev.id) }, icon("crayon"))),
    h("div", { class: "muted small" }, `${ev.titre} · ${jourCourt(ev.start)} · ${heure(ev.start)} – ${heure(ev.end)}`),
    h("div", { class: "opts" }, opt("complet", "✓", "Complété"), opt("partiel", "½", "Partiel"), opt("depasse", "+", "Dépassé")),
    f.statut !== "complet"
      ? h("label", { class: "row", for: "pop-fin" }, h("span", { class: "muted" }, f.statut === "partiel" ? "Arrêté à" : "Fini à"),
          h("input", { type: "time", id: "pop-fin", class: "input time", value: f.fin, step: 300, oninput: (e) => (f.fin = e.target.value) }))
      : null,
    ev.type === "etude" ? h("div", { class: "col" },
      h("span", { class: "muted" }, "Comment tu as trouvé la séance ?"),
      h("div", { class: "notes", role: "group", "aria-label": "Note de la séance" },
        ...NOTES.map((n) => h("button", { class: `note n-${n.id} ${f.note === n.id ? "on" : ""}`, type: "button", "aria-pressed": f.note === n.id ? "true" : "false",
          onclick: () => { f.note = f.note === n.id ? "" : n.id; ctx.rerender(); } }, n.label))),
      h("textarea", { class: "input area", id: "pop-com", rows: 2, placeholder: "Commentaire (facultatif)", "aria-label": "Commentaire sur la séance",
        oninput: (e) => (f.commentaire = e.target.value) }, f.commentaire)) : null,
    objs.length
      ? h("div", { class: "col" }, h("span", { class: "muted" }, `Objectifs de la séance (${objs.length})`),
          h("ul", { class: "pop-objs" }, ...objs.map((o) => h("li", { class: "small" }, o.texte))))
      : null,
    h("div", { class: "pop-actions" },
      marque(ev) ? h("button", { class: "btn ghost", type: "button", onclick: () => enregistrer(ctx, ev, objs, { statut: "planifie" }) }, "Effacer l'état") : null,
      h("span", { class: "spacer" }),
      h("button", { class: "btn", type: "button", onclick: () => ctx.closePopover() }, "Annuler"),
      h("button", { class: "btn primary", type: "button", disabled: ctx.saving, onclick: () => enregistrer(ctx, ev, objs, f) }, ctx.saving ? "Enregistrement…" : "Enregistrer"),
    ),
  );
  return pop;
}

/** Fin réelle d'un bloc marqué (fin= de la balise, sinon fin prévue). */
function finReelle(ev, tag) {
  if (!tag.fin) return ev.end;
  const [hh, mm] = tag.fin.split(":").map(Number);
  const d = new Date(ev.start); d.setHours(hh, mm, 0, 0);
  return d < ev.start ? new Date(d.getTime() + 86400000) : d;
}

/** Document seances/{eventId} : une note pour toute la séance. */
export function seanceDoc(ev, tag, f) {
  const fin = finReelle(ev, tag);
  const doc = {
    cours: ev.cours, obj: ev.objIds, statut: f.statut, date: fin.toISOString(),
    minutes: Math.round((fin - ev.start) / 60000), note: f.note || null,
    commentaire: (f.commentaire || "").trim() || null, titre: ev.titre,
  };
  if (ev.echeance) doc.echeance = ev.echeance;
  return doc;
}

const hhmm = (d) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

async function enregistrer(ctx, ev, objs, f) {
  if (ctx.saving) return;
  const tag = { ...ev.tag, statut: f.statut };
  delete tag.fin;
  delete tag.note;
  if (f.statut !== "planifie" && f.note) tag.note = f.note;
  if (f.statut === "partiel" || f.statut === "depasse") {
    if (!/^\d{2}:\d{2}$/.test(f.fin || "")) return toast("Indique l'heure de fin réelle.", "bad");
    if (f.statut === "partiel" && f.fin >= hhmm(ev.end)) return toast("Pour un bloc partiel, l'heure d'arrêt doit précéder la fin prévue.", "bad");
    if (f.statut === "depasse" && f.fin <= hhmm(ev.end) && sameDay(ev.start, ev.end)) return toast("Pour un bloc dépassé, l'heure de fin doit suivre la fin prévue.", "bad");
    tag.fin = f.fin;
  }
  ctx.saving = true;
  ctx.rerender();
  try {
    await ctx.agenda.majBalise(ev, tag);
  } catch (e) {
    ctx.saving = false;
    ctx.rerender();
    return toast(messageErreur(e), "bad");
  }
  // Séance notée (base) puis dernière pratique des objectifs visés. Aucune note par objectif.
  if (ctx.store) {
    try {
      if (f.statut === "planifie") await ctx.store.delete(`seances/${ev.id}`).catch(() => {});
      else await ctx.store.set(`seances/${ev.id}`, seanceDoc(ev, tag, f));
    } catch (e) { toast(`Séance non enregistrée : ${e.message || e.code}`, "bad"); }
    if (f.statut !== "planifie") {
      const date = finReelle(ev, tag).toISOString();
      for (const o of objs) {
        const data = {};
        if (!o.dernierePratique || o.dernierePratique < date) data.dernierePratique = date;
        if (o.statut === "afaire" || !o.statut) data.statut = "encours";
        if (!Object.keys(data).length) continue;
        try { await ctx.store.update(`objectifs/${o.id}`, data); } catch (e) { toast(`Objectif non mis à jour : ${e.message || e.code}`, "bad"); }
      }
    }
  }
  ctx.saving = false;
  ctx.closePopover();
  toast(f.statut === "planifie" ? "État effacé." : `Bloc marqué ${STATUT_LABEL[f.statut].toLowerCase()}.`);
}

/* ------------------------------------------------------------ panneau droit */

export function renderPanel(ctx) {
  const tab = ctx.panelTab || "details";
  const ev = [...(ctx.state.weekEvents || []), ...(ctx.state.horizonEvents || [])].find((e) => e.id === ctx.selection);
  return h("aside", { class: "panel", "aria-label": "Panneau" },
    h("div", { class: "ptop" },
      h("button", { class: `tab ${tab === "details" ? "on" : ""}`, type: "button", onclick: () => ctx.setPanelTab("details") }, "Détails"),
      h("button", { class: `tab ${tab === "semaine" ? "on" : ""}`, type: "button", onclick: () => ctx.setPanelTab("semaine") }, "Cette semaine"),
    ),
    h("div", { class: "pbody" }, tab === "details" && ev ? details(ctx, ev) : tab === "details" ? h("p", { class: "muted" }, "Choisis un bloc dans la semaine pour voir ses détails.") : resumeSemaine(ctx)),
    renderDemande(ctx),
  );
}

function details(ctx, ev) {
  const { state } = ctx;
  const cours = state.cours.find((c) => c.id === ev.cours);
  const ech = state.echeances.find((e) => e.id === ev.echeance);
  const objs = ev.objIds.map((id) => state.objectifs.find((o) => o.id === id)).filter(Boolean);
  const chaps = [...new Set(objs.map((o) => o.chapitre))];
  const seance = (state.seances || []).find((x) => x.id === ev.id);
  const d = ev.start;
  const quand = ev.allDay
    ? `${JOURS_LONGS[d.getDay()]} ${d.getDate()} ${MOIS_LONGS[d.getMonth()]}`
    : `${JOURS_LONGS[d.getDay()]} ${d.getDate()} ${MOIS_LONGS[d.getMonth()]} · ${heure(ev.start)} – ${heure(ev.end)}`;
  return [
    h("span", { class: `chip ${TYPE_CLASS[ev.type]}` }, h("i", { class: `dot sw ${TYPE_CLASS[ev.type]}` }), ev.type === "etude" ? "Time-block d'étude" : TYPE_LABEL[ev.type]),
    h("div", null, h("h2", null, ev.titre), h("div", { class: "muted cap" }, quand.charAt(0).toUpperCase() + quand.slice(1))),
    h("dl", { class: "kv" },
      ev.cours ? [h("dt", null, "Cours"), h("dd", null, h("span", { class: "mono" }, ev.cours), cours ? ` ${cours.nom}` : "")] : null,
      ech ? [h("dt", null, "Prépare"), h("dd", null, `${ech.titre} · ${jourCourt(dateEcheance(ech))}`)] : null,
      estBloc(ev) ? [h("dt", null, "Statut"), h("dd", null, h("span", { class: `pill-st st-${ev.statut}` }, STATUT_LABEL[ev.statut] || ev.statut),
        marque(ev) ? h("span", { class: "muted" }, ` ${duree(minutesFaites(ev))} faites`) : null)] : null,
      seance?.note || ev.tag?.note ? [h("dt", null, "Séance"), h("dd", null, h("span", { class: `pill-note n-${seance?.note || ev.tag.note}` }, libelleNote(seance?.note || ev.tag.note)))] : null,
      ev.lieu ? [h("dt", null, "Lieu"), h("dd", null, ev.lieu)] : null,
      ev.type === "autre" ? [h("dt", null, "Origine"), h("dd", { class: "muted" }, "Événement ajouté à la main, sans données du dashboard.")] : null,
    ),
    actions(ctx, ev),
    objs.length
      ? h("div", { class: "card" }, h("h3", null, "Objectifs visés"),
          ...objs.map((o) => h("div", { class: "obj" }, box(o.statut), h("div", null, h("div", null, o.texte), h("div", { class: "muted small" }, o.dernierePratique ? `pratiqué ${depuis(o.dernierePratique, state.now)}` : "jamais pratiqué")))),
          ...chaps.map((c) => {
            const all = objectifsDuChapitre(state.objectifs, ev.cours, c);
            const ch = state.chapitres.find((x) => x.id === `${ev.cours}__${c}`);
            return h("div", { class: "col gap-s" }, bar(maitrises(all) / (all.length || 1)),
              h("a", { class: "muted small link", href: `#c-${ev.cours}`, onclick: () => (ctx.ouvrirChapitre = c) }, `${ch ? `Ch. ${ch.num ?? ""} ${ch.titre}` : c} : ${maitrises(all)} objectifs sur ${all.length} maîtrisés →`));
          }))
      : null,
    seance?.commentaire ? h("div", { class: "card" }, h("h3", null, "Commentaire de séance"), h("p", { class: "pre" }, seance.commentaire)) : null,
    ev.note ? h("div", { class: "card" }, h("h3", null, "Notes"), h("p", { class: "pre" }, ev.note)) : null,
  ];
}

function actions(ctx, ev) {
  const ech = echeanceLiee(ctx.state, ev);
  const modifier = ech
    ? h("button", { class: "btn", type: "button", onclick: () => ctx.openEcheanceForm(ech.cours, ech.id) }, icon("crayon"), "Modifier l'échéance")
    : evenementModifiable(ev) ? h("button", { class: "btn", type: "button", onclick: () => ctx.openEventForm(ev.id) }, icon("crayon"), "Modifier") : null;
  const etat = estBloc(ev) ? h("button", { class: "btn", type: "button", onclick: () => ctx.openPopover(ev.id) }, marque(ev) ? "Modifier l'état du bloc" : "Comment ça s'est passé ?") : null;
  return modifier || etat ? h("div", { class: "row wrap" }, etat, modifier) : null;
}

function resumeSemaine(ctx) {
  const { state } = ctx;
  const evs = state.weekEvents || [];
  const rows = state.cours.map((c) => {
    const mine = evs.filter((e) => e.cours === c.id);
    const etude = mine.filter((e) => e.type === "etude");
    const tp = mine.filter((e) => e.type === "tp");
    const plan = etude.reduce((s, e) => s + minutesPrevues(e), 0);
    const fait = etude.reduce((s, e) => s + minutesFaites(e), 0);
    const tpf = tp.reduce((s, e) => s + minutesFaites(e), 0);
    return h("div", { class: "card" },
      h("div", { class: "row" }, h("span", { class: "dot", style: { background: c.couleur || "var(--text-3)" } }), h("b", { class: "mono" }, c.id), h("span", { class: "muted" }, c.nom)),
      h("div", { class: "stats" },
        h("div", null, h("b", null, duree(plan)), h("span", null, "étude planifiée")),
        h("div", null, h("b", null, duree(fait)), h("span", null, "étude faite")),
        tp.length ? h("div", null, h("b", null, duree(tpf)), h("span", null, "TP faits")) : null),
    );
  });
  const echs = evs.filter((e) => ["examen", "remise"].includes(e.type)).sort((a, b) => a.start - b.start);
  return [
    echs.length ? h("div", { class: "card" }, h("h3", null, "Échéances de la semaine"),
      ...echs.map((e) => h("div", { class: "row between" }, h("span", null, h("i", { class: `sw ${TYPE_CLASS[e.type]}` }), e.titre), h("span", { class: "muted small" }, jourCourt(e.start))))) : null,
    ...rows,
    rows.length ? null : h("p", { class: "muted" }, "Aucun cours dans la base pour l'instant."),
  ];
}

export { TYPE_CLASS, TYPE_LABEL, ymd };
