// Tiroirs « + Cours » et « + Échéance ».
import { h, icon, toast } from "../ui.js";
import { addDays, parseYmd, ymd } from "../dates.js";
import { slug } from "../store.js";
import { messageErreur } from "../agenda.js";
import { replaceTag } from "../tag.js";

export const COULEURS_COURS = ["#6fa8dc", "#c586c0", "#9ccc65", "#e0a96d", "#5fc4c4", "#d98fa8", "#b39ddb", "#a1887f"];

export function drawer(ctx, titre, body, foot) {
  return h("div", { class: "scrim", onclick: (e) => { if (e.target === e.currentTarget) ctx.closeDrawer(); } },
    h("div", { class: "drawer", role: "dialog", "aria-modal": "true", "aria-label": titre },
      h("header", { class: "dtop" }, h("h2", null, titre), h("span", { class: "spacer" }),
        h("button", { class: "btn icon", type: "button", "aria-label": "Fermer", onclick: () => ctx.closeDrawer() }, icon("fermer"))),
      h("div", { class: "dbody" }, body),
      foot ? h("footer", { class: "dfoot" }, foot) : null));
}

const field = (label, id, input, aide) => h("div", { class: "field" }, h("label", { for: id }, label), input, aide ? h("div", { class: "muted small" }, aide) : null);

/* ------------------------------------------------------------ + Cours / modifier un cours */

/** Bouton de suppression en deux temps (la page ne peut pas ouvrir confirm()). */
export function boutonSupprimer(ctx, label, action) {
  if (!ctx.confirm) return h("button", { class: "btn danger-ghost", type: "button", onclick: () => { ctx.confirm = true; ctx.rerender(); } }, label);
  return [h("span", { class: "small bad-t" }, "Supprimer pour de bon ?"),
    h("button", { class: "btn danger", type: "button", disabled: ctx.saving, onclick: action }, "Confirmer"),
    h("button", { class: "btn ghost", type: "button", onclick: () => { ctx.confirm = false; ctx.rerender(); } }, "Non")];
}

export function renderCoursForm(ctx) {
  const edit = ctx.editId ? ctx.state.cours.find((c) => c.id === ctx.editId) : null;
  const f = (ctx.form ||= edit
    ? { sigle: edit.id, nom: edit.nom || "", couleur: edit.couleur || COULEURS_COURS[0], session: edit.session || "", debutSession: edit.debutSession || "" }
    : { sigle: "", nom: "", couleur: COULEURS_COURS[ctx.state.cours.length % COULEURS_COURS.length], session: ctx.state.cours.find((c) => c.session)?.session || "", debutSession: ctx.state.cours.find((c) => c.debutSession)?.debutSession || "" });
  const body = h("form", { class: "col gap", id: "form-cours", onsubmit: (e) => { e.preventDefault(); saveCours(ctx, edit); } },
    field("Sigle", "fc-sigle", h("input", { class: "input mono", id: "fc-sigle", required: true, readonly: !!edit, placeholder: "MAT-1900", value: f.sigle, oninput: (e) => (f.sigle = e.target.value.toUpperCase()) }), edit ? "Le sigle ne change pas : il sert d'identifiant dans l'agenda et la base." : "Lettres, chiffres et tiret, comme sur l'horaire."),
    field("Nom du cours", "fc-nom", h("input", { class: "input", id: "fc-nom", required: true, placeholder: "Mathématiques de l'ingénieur", value: f.nom, oninput: (e) => (f.nom = e.target.value) })),
    h("div", { class: "field" }, h("span", { class: "flabel" }, "Couleur"),
      h("div", { class: "swatches" }, ...COULEURS_COURS.map((c) => h("button", { type: "button", class: `swatch ${f.couleur === c ? "on" : ""}`, style: { background: c }, "aria-label": `Couleur ${c}`, "aria-pressed": f.couleur === c ? "true" : "false", onclick: () => { f.couleur = c; ctx.rerender(); } })))),
    h("div", { class: "grid2" },
      field("Session", "fc-session", h("input", { class: "input", id: "fc-session", placeholder: "A2026", value: f.session, oninput: (e) => (f.session = e.target.value) })),
      field("Début de la session", "fc-debut", h("input", { class: "input", id: "fc-debut", type: "date", value: f.debutSession, oninput: (e) => (f.debutSession = e.target.value) }), "Sert au numéro de semaine.")),
    edit ? h("p", { class: "muted small" }, "Supprimer le cours retire aussi ses chapitres, objectifs, échéances et sources de la base. Les événements de l'agenda restent.") : null,
  );
  const foot = [edit ? boutonSupprimer(ctx, "Supprimer le cours", () => supprimerCours(ctx, edit)) : null, h("span", { class: "spacer" }),
    h("button", { class: "btn", type: "button", onclick: () => ctx.closeDrawer() }, "Annuler"),
    h("button", { class: "btn primary", type: "submit", form: "form-cours", disabled: ctx.saving }, ctx.saving ? "Enregistrement…" : edit ? "Enregistrer" : "Ajouter le cours")];
  return drawer(ctx, edit ? `Modifier ${edit.id}` : "Ajouter un cours", body, foot);
}

async function saveCours(ctx, edit) {
  const f = ctx.form;
  const sigle = f.sigle.trim().replace(/\s+/g, "-");
  if (!edit) {
    if (!/^[A-Z0-9][A-Z0-9-]{1,19}$/.test(sigle)) return toast("Le sigle accepte des lettres, des chiffres et des tirets (ex. MAT-1900).", "bad");
    if (ctx.state.cours.some((c) => c.id === sigle)) return toast("Ce cours existe déjà.", "bad");
  }
  ctx.saving = true; ctx.rerender();
  try {
    const data = { nom: f.nom.trim(), couleur: f.couleur, session: f.session.trim(), debutSession: f.debutSession || null };
    if (edit) await ctx.store.update(`cours/${sigle}`, data);
    else await ctx.store.set(`cours/${sigle}`, { ...data, ordre: ctx.state.cours.length });
    toast(edit ? `Cours ${sigle} modifié.` : `Cours ${sigle} ajouté.`);
    ctx.saving = false;
    ctx.closeDrawer();
    if (!edit) ctx.go(`c-${sigle}`);
  } catch (e) {
    ctx.saving = false; ctx.rerender();
    toast(`Impossible d'enregistrer le cours : ${e.message || e.code}`, "bad");
  }
}

async function supprimerCours(ctx, c) {
  const { state, store } = ctx;
  ctx.saving = true; ctx.rerender();
  try {
    for (const col of ["objectifs", "chapitres", "echeances", "sources"])
      for (const d of state[col].filter((x) => x.cours === c.id)) await store.delete(`${col}/${d.id}`);
    await store.delete(`cours/${c.id}`);
    toast(`Cours ${c.id} supprimé.`);
    ctx.saving = false;
    ctx.closeDrawer();
    ctx.go("cours");
  } catch (e) {
    ctx.saving = false; ctx.rerender();
    toast(`Suppression incomplète : ${e.message || e.code}`, "bad");
  }
}

/* ------------------------------------------------------------ + Échéance */

const TYPES = [["examen", "Examen"], ["tp", "Remise TP"], ["projet", "Projet"], ["labo", "Remise labo"]];

const hhmm = (d) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

export function renderEcheanceForm(ctx) {
  const { state } = ctx;
  const edit = ctx.editId ? state.echeances.find((e) => e.id === ctx.editId) : null;
  if (!ctx.form) {
    if (edit) {
      const ev = (state.horizonEvents || []).find((x) => x.id === edit.eventId);
      ctx.form = {
        type: edit.type, cours: edit.cours, titre: edit.titre || "", date: edit.date,
        debut: edit.heure || (ev && !ev.allDay ? hhmm(ev.start) : "09:00"),
        fin: ev && !ev.allDay ? hhmm(ev.end) : "11:50",
        lieu: ev?.lieu || "", chapitres: new Set(edit.chapitres || []), effort: edit.effortHeures ? String(edit.effortHeures) : "",
      };
    } else {
      ctx.form = { type: "examen", cours: ctx.drawerCours || state.cours[0]?.id || "", titre: "", date: ymd(addDays(state.now, 7)), debut: "09:00", fin: "11:50", lieu: "", chapitres: new Set(), effort: "" };
    }
  }
  const f = ctx.form;
  if (!state.cours.length) {
    return drawer(ctx, "Ajouter une échéance", h("div", { class: "col gap" }, h("p", { class: "muted" }, "Ajoute d'abord un cours."),
      h("button", { class: "btn primary", type: "button", onclick: () => ctx.openCoursForm() }, "+ Cours")));
  }
  const chaps = state.chapitres.filter((c) => c.cours === f.cours).sort((a, b) => (a.ordre ?? a.num ?? 0) - (b.ordre ?? b.num ?? 0));
  const body = h("form", { class: "col gap", id: "form-ech", onsubmit: (e) => { e.preventDefault(); saveEcheance(ctx, edit); } },
    h("div", { class: "field" }, h("span", { class: "flabel" }, "Type"),
      h("div", { class: "seg" }, ...TYPES.map(([v, l]) => h("button", { type: "button", class: f.type === v ? "on" : "", "aria-pressed": f.type === v ? "true" : "false", onclick: () => { f.type = v; ctx.rerender(); } }, l)))),
    h("div", { class: "grid2" },
      field("Cours", "fe-cours", h("select", { class: "input", id: "fe-cours", disabled: !!edit, onchange: (e) => { f.cours = e.target.value; f.chapitres.clear(); ctx.rerender(); } },
        ...state.cours.map((c) => h("option", { value: c.id, selected: c.id === f.cours }, `${c.id} · ${c.nom}`)))),
      field("Date", "fe-date", h("input", { class: "input", id: "fe-date", type: "date", required: true, value: f.date, oninput: (e) => (f.date = e.target.value) }))),
    field("Titre", "fe-titre", h("input", { class: "input", id: "fe-titre", required: true, placeholder: f.type === "examen" ? "Partiel 2" : "TP2 — Parseur JSON", value: f.titre, oninput: (e) => (f.titre = e.target.value) })),
    f.type === "examen"
      ? [h("div", { class: "grid3" },
          field("Début", "fe-debut", h("input", { class: "input", id: "fe-debut", type: "time", value: f.debut, oninput: (e) => (f.debut = e.target.value) })),
          field("Fin", "fe-fin", h("input", { class: "input", id: "fe-fin", type: "time", value: f.fin, oninput: (e) => (f.fin = e.target.value) })),
          field("Local", "fe-lieu", h("input", { class: "input", id: "fe-lieu", placeholder: "VCH-2830", value: f.lieu, oninput: (e) => (f.lieu = e.target.value) }))),
        h("div", { class: "field" }, h("span", { class: "flabel" }, "Chapitres couverts"),
          chaps.length ? h("div", { class: "col" }, ...chaps.map((c) => {
            const k = c.id.split("__")[1];
            return h("label", { class: "check" }, h("input", { type: "checkbox", id: `fe-ch-${k}`, checked: f.chapitres.has(k), onchange: (e) => (e.target.checked ? f.chapitres.add(k) : f.chapitres.delete(k)) }), h("span", null, `Ch. ${c.num ?? ""} ${c.titre}`));
          }), h("div", { class: "muted small" }, "Aucun coché = tout le cours."))
            : h("div", { class: "muted small" }, "Ce cours n'a pas encore de chapitres : l'examen couvrira tout le cours. Tu pourras l'associer aux chapitres en ajoutant des connaissances."))]
      : field("Effort estimé (heures)", "fe-effort", h("input", { class: "input", id: "fe-effort", type: "number", min: "0", step: "0.5", placeholder: "6", value: f.effort, oninput: (e) => (f.effort = e.target.value) }), "Remise à 23 h 59 ce jour-là. Les blocs TP/projet seront placés à la prochaine revue."),
  );
  const foot = [edit ? boutonSupprimer(ctx, "Supprimer", () => supprimerEcheance(ctx, edit)) : h("span", { class: "muted small" }, "Écrit dans l'agenda SchoolDashboard et dans la base."), h("span", { class: "spacer" }),
    h("button", { class: "btn", type: "button", onclick: () => ctx.closeDrawer() }, "Annuler"),
    h("button", { class: "btn primary", type: "submit", form: "form-ech", disabled: ctx.saving }, ctx.saving ? "Enregistrement…" : edit ? "Enregistrer" : "Ajouter")];
  return drawer(ctx, edit ? "Modifier l'échéance" : "Ajouter une échéance", body, foot);
}

/** Heures de l'événement d'agenda d'une échéance. */
function plage(f) {
  const jour = parseYmd(f.date);
  const timed = f.type === "examen" && f.debut && f.fin;
  return {
    timed,
    debut: timed ? new Date(`${f.date}T${f.debut}:00`) : jour,
    fin: timed ? new Date(`${f.date}T${f.fin}:00`) : addDays(jour, 1),
  };
}

async function saveEcheance(ctx, edit) {
  const f = ctx.form;
  const titre = f.titre.trim();
  if (!titre || !f.date || !f.cours) return toast("Indique le cours, le titre et la date.", "bad");
  if (f.type === "examen" && f.debut && f.fin && f.fin <= f.debut) return toast("La fin de l'examen doit suivre son début.", "bad");
  let id = edit?.id;
  if (!id) {
    const base = slug(titre).toLowerCase();
    id = `${f.cours}__${base}`;
    for (let i = 2; ctx.state.echeances.some((e) => e.id === id); i++) id = `${f.cours}__${base}-${i}`;
  }
  const tagId = id.replace("__", "/");
  const doc = { cours: f.cours, type: f.type, titre, date: f.date, chapitres: [], heure: null, effortHeures: null };
  if (f.type === "examen") {
    doc.chapitres = [...f.chapitres];
    if (f.debut) doc.heure = f.debut;
  } else {
    doc.effortHeures = Number(f.effort) || 0;
  }
  ctx.saving = true; ctx.rerender();
  // 1. Agenda
  // f.eventId : événement déjà dans l'agenda (créé depuis la semaine) à rattacher à cette échéance.
  let eventId = edit?.eventId || f.eventId || null;
  try {
    if (!ctx.agenda?.calendarId) throw { code: ctx.agenda ? "no_calendar" : "no_mcp", message: "Agenda indisponible" };
    const { timed, debut, fin } = plage(f);
    const tag = { type: f.type === "examen" ? "examen" : "remise", cours: f.cours, echeance: tagId };
    const lieu = f.type === "examen" ? f.lieu.trim() : "";
    const ev = eventId ? (ctx.state.horizonEvents || []).find((x) => x.id === eventId) : null;
    if (eventId) {
      await ctx.agenda.modifier(eventId, { titre, debut, fin, allDay: !timed, lieu, description: replaceTag(ev?.description || "", { ...(ev?.tag || {}), ...tag }) });
    } else {
      const res = await ctx.agenda.creer({ titre, tag, debut, fin, allDay: !timed, lieu, note: f.type === "examen" ? "" : "Remise à 23 h 59." });
      eventId = res.id || res.event?.id || null;
    }
  } catch (e) {
    toast(e.code === "no_calendar" || e.code === "no_mcp" ? "Agenda indisponible : l'échéance est seulement enregistrée dans la base." : `Agenda : ${messageErreur(e)}`, "bad");
  }
  // 2. Base
  try {
    await ctx.store.set(`echeances/${id}`, { ...doc, eventId });
    toast(edit ? `Échéance « ${titre} » modifiée.` : `Échéance « ${titre} » ajoutée.`);
    ctx.saving = false;
    ctx.closeDrawer();
  } catch (e) {
    ctx.saving = false; ctx.rerender();
    toast(`Impossible d'enregistrer : ${e.message || e.code}`, "bad");
  }
}

async function supprimerEcheance(ctx, e) {
  ctx.saving = true; ctx.rerender();
  if (e.eventId && ctx.agenda?.calendarId) {
    try { await ctx.agenda.retirer({ id: e.eventId }); await ctx.agenda.rafraichir(); }
    catch (err) { toast(`Agenda : ${messageErreur(err)}. L'événement reste dans l'agenda.`, "bad"); }
  }
  try {
    await ctx.store.delete(`echeances/${e.id}`);
    toast(`Échéance « ${e.titre} » supprimée.`);
    if (ctx.selection === e.id) ctx.selection = null;
    ctx.saving = false;
    ctx.closeDrawer();
  } catch (err) {
    ctx.saving = false; ctx.rerender();
    toast(`Impossible de supprimer : ${err.message || err.code}`, "bad");
  }
}
