// Éléments du plan : actions (cocher, note de séance), tiroirs « élément » et « phases ». Voir docs/DESIGN.md §13.
import { h, toast } from "../ui.js";
import { drawer, boutonSupprimer } from "./forms.js";
import { duree, heure, jourCourt } from "../dates.js";
import { dateEcheance, COULEUR_ECHEANCE } from "../model.js";
import { NOTES, objectifsCouverts } from "../revision.js";
import { MODES, phasesDe, phasesParDefaut, idPhase, estEtude, seanceDepuisElement } from "../jauge.js";
import { messageErreur } from "../agenda.js";

export const couleurEch = (e) => `var(--c-${COULEUR_ECHEANCE[e.type] || "autre"})`;

/** Données lues par les calculs de jauge. */
export const donnees = (state) => ({ objectifs: state.objectifs, seances: state.seances, plan: state.plan || [], projets: state.projets, taches: state.taches });

export const nouvelId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

/** Échéances à venir, de la plus proche à la plus lointaine. */
export const echeancesFutures = (state) => state.echeances.filter((e) => dateEcheance(e) >= state.now).sort((a, b) => dateEcheance(a) - dateEcheance(b));

/** Étiquette « Phase · Échéance » d'un élément, avec la couleur de l'échéance. */
export function lienElement(state, item) {
  const e = item.echeance && state.echeances.find((x) => x.id === item.echeance);
  if (!e) return null;
  const ph = phasesDe(e).find((p) => p.id === item.phase);
  return h("span", { class: "lk", style: { borderColor: couleurEch(e) } }, ph ? `${ph.nom} · ${e.titre}` : e.titre);
}

/** Bloc de l'agenda lié à un élément (⏱), s'il existe et qu'il est chargé. */
export const blocDe = (state, item) => item.eventId ? (state.horizonEvents || []).find((e) => e.id === item.eventId) || null : null;

/* ------------------------------------------------------------ actions */

/** Coche ou décoche un élément. Cocher écrit la séance (sans note) puis ouvre la note facultative pour un élément d'étude. */
export async function basculerElement(ctx, item) {
  const { store, state } = ctx;
  if (!store) return toast("La base du dashboard n'est pas disponible dans cette vue.", "bad");
  const fait = !item.fait;
  try {
    if (!fait) {
      await store.update(`plan/${item.id}`, { fait: false, faitLe: null });
      await store.delete(`seances/p-${item.id}`).catch(() => {});
      if (ctx.noteItem === item.id) ctx.noteItem = null;
      return;
    }
    const quand = new Date();
    await store.update(`plan/${item.id}`, { fait: true, faitLe: quand.toISOString() });
    const e = item.echeance && state.echeances.find((x) => x.id === item.echeance);
    const cours = item.cours || e?.cours || null;
    const ouvreNote = estEtude(item, state.echeances);
    if (ouvreNote || item.tache) {
      await store.set(`seances/p-${item.id}`, seanceDepuisElement(item, { cours, minutes: Number(item.dureeMin) || 0, quand }));
      for (const id of item.obj || []) {
        const o = state.objectifs.find((x) => x.id === id);
        if (!o) continue;
        const data = { dernierePratique: quand.toISOString() };
        if (!o.statut || o.statut === "afaire") data.statut = "encours";
        await store.update(`objectifs/${id}`, data).catch(() => {});
      }
      const t = item.tache && state.taches.find((x) => x.id === item.tache);
      if (t && (t.statut || "afaire") === "afaire") await store.update(`taches/${t.id}`, { statut: "encours" }).catch(() => {});
    }
    if (ouvreNote) { ctx.noteItem = item.id; ctx.noteForm = { note: "", minutes: String(Number(item.dureeMin) || 0) }; ctx.rerender(); }
  } catch (e) {
    toast(`Impossible de mettre à jour l'élément : ${e.message || e.code}`, "bad");
  }
}

/** Placer (ou retirer du jour) un élément : glisser-déposer ou tiroir. */
export async function placerElement(ctx, id, jour) {
  const item = (ctx.state.plan || []).find((x) => x.id === id);
  if (!item || (item.jour || null) === (jour || null)) return;
  try { await ctx.store.update(`plan/${id}`, { jour: jour || null }); }
  catch (e) { toast(`Impossible de déplacer l'élément : ${e.message || e.code}`, "bad"); }
}

/* ------------------------------------------------------------ note de séance (facultative) */

export function renderNoteElement(ctx) {
  const item = (ctx.state.plan || []).find((x) => x.id === ctx.noteItem);
  if (!item) return null;
  const f = (ctx.noteForm ||= { note: "", minutes: String(Number(item.dureeMin) || 0) });
  const fermer = () => { ctx.noteItem = null; ctx.noteForm = null; ctx.rerender(); };
  const enregistrer = async () => {
    const minutes = Math.max(1, Math.round(Number(f.minutes) || Number(item.dureeMin) || 1));
    try {
      await ctx.store.update(`seances/p-${item.id}`, { note: f.note || null, minutes });
      toast(f.note ? "Note enregistrée." : "Durée enregistrée.");
    } catch (e) { toast(`Note non enregistrée : ${e.message || e.code}`, "bad"); }
    fermer();
  };
  return h("div", { class: "scrim center", onclick: (e) => { if (e.target === e.currentTarget) fermer(); } },
    h("div", { class: "pop notepop", role: "dialog", "aria-label": "Comment ça s'est passé ?" },
      h("h4", null, "Comment ça s'est passé ?"),
      h("div", { class: "muted small" }, `${item.titre} · ${duree(Number(item.dureeMin) || 0)} · facultatif`),
      h("div", { class: "opts four" }, ...NOTES.map((n) => h("button", { type: "button", class: `opt ${f.note === n.id ? "on" : ""}`, "aria-pressed": f.note === n.id ? "true" : "false", onclick: () => { f.note = f.note === n.id ? "" : n.id; ctx.rerender(); } }, n.label))),
      h("div", { class: "row small" }, h("label", { for: "nt-min", class: "muted" }, "Durée réelle (min)"), h("input", { class: "input mini", id: "nt-min", type: "number", min: "5", step: "5", value: f.minutes, oninput: (e) => (f.minutes = e.target.value) })),
      h("div", { class: "row end" }, h("button", { class: "btn", type: "button", onclick: fermer }, "Passer"), h("button", { class: "btn primary", type: "button", onclick: enregistrer }, "Enregistrer"))));
}

/* ------------------------------------------------------------ tiroir « élément » */

const field = (label, id, input, aide) => h("div", { class: "field" }, h("label", { for: id }, label), input, aide ? h("div", { class: "muted small" }, aide) : null);

export function renderElementForm(ctx) {
  const { state } = ctx;
  const edit = ctx.editId ? (state.plan || []).find((x) => x.id === ctx.editId) : null;
  const f = (ctx.form ||= edit
    ? { titre: edit.titre || "", duree: String(edit.dureeMin || 60), jour: edit.jour || "", echeance: edit.echeance || "", phase: edit.phase || "", obj: new Set(edit.obj || []), heure: "" }
    : { titre: "", duree: "60", jour: ctx.prefill?.jour ?? "", echeance: ctx.prefill?.echeance || "", phase: ctx.prefill?.phase || "", obj: new Set(ctx.prefill?.obj || []), heure: "" });
  const echs = echeancesFutures(state);
  const ech = state.echeances.find((x) => x.id === f.echeance);
  const phases = ech ? phasesDe(ech) : [];
  if (ech && f.phase && !phases.some((p) => p.id === f.phase)) f.phase = "";
  const objs = ech && ech.type === "examen" ? objectifsCouverts(ech, state.objectifs).sort((a, b) => a.id.localeCompare(b.id)) : [];
  const bloc = edit && blocDe(state, edit);

  const body = h("form", { class: "col gap", id: "form-el", onsubmit: (e) => { e.preventDefault(); saveElement(ctx, edit); } },
    field("Titre", "fl-titre", h("input", { class: "input", id: "fl-titre", required: true, placeholder: "Série d'exercices du ch. 5", value: f.titre, oninput: (e) => (f.titre = e.target.value) })),
    h("div", { class: "grid2" },
      field("Durée (minutes)", "fl-duree", h("input", { class: "input", id: "fl-duree", type: "number", min: "5", step: "5", required: true, value: f.duree, oninput: (e) => (f.duree = e.target.value) })),
      field("Jour", "fl-jour", h("input", { class: "input", id: "fl-jour", type: "date", value: f.jour, oninput: (e) => (f.jour = e.target.value) }), "Vide = à placer.")),
    field("Fait avancer", "fl-ech", h("select", { class: "input", id: "fl-ech", onchange: (e) => { f.echeance = e.target.value; f.phase = ""; f.obj.clear(); ctx.rerender(); } },
      h("option", { value: "" }, "Rien (élément libre)"), ...echs.map((x) => h("option", { value: x.id, selected: x.id === f.echeance }, `${x.titre} · ${x.cours}`)))),
    ech ? (phases.length
      ? field("Phase", "fl-phase", h("select", { class: "input", id: "fl-phase", onchange: (e) => { f.phase = e.target.value; } },
          h("option", { value: "" }, "Aucune"), ...phases.map((p) => h("option", { value: p.id, selected: p.id === f.phase }, p.nom))))
      : h("p", { class: "muted small" }, "Cette échéance n'a pas encore de phases. Définis-les depuis Aujourd'hui pour que l'élément fasse avancer sa jauge.")) : null,
    objs.length ? h("details", { class: "field", open: f.obj.size > 0 },
      h("summary", { class: "flabel" }, `Objectifs visés (${f.obj.size})`),
      h("div", { class: "col objlist" }, ...objs.map((o) => h("label", { class: "check" },
        h("input", { type: "checkbox", checked: f.obj.has(o.id), onchange: (e) => { e.target.checked ? f.obj.add(o.id) : f.obj.delete(o.id); } }), h("span", null, o.texte))))) : null,
    bloc
      ? h("div", { class: "field" }, h("span", { class: "flabel" }, "Moment protégé"),
          h("div", { class: "row" }, h("span", { class: "chip accent" }, `⏱ ${jourCourt(bloc.start)}, ${heure(bloc.start)}`),
            h("button", { class: "btn", type: "button", onclick: () => retirerHeure(ctx, edit, bloc) }, "Retirer l'heure")))
      : field("Mettre à l'horaire (facultatif)", "fl-heure", h("input", { class: "input time", id: "fl-heure", type: "time", value: f.heure, oninput: (e) => (f.heure = e.target.value) }),
          "Protège un moment : un bloc est créé dans l'agenda SchoolDashboard, visible dans Calendrier. Il faut un jour."),
  );
  const foot = [edit ? boutonSupprimer(ctx, "Supprimer", () => supprimerElement(ctx, edit)) : null, h("span", { class: "spacer" }),
    h("button", { class: "btn", type: "button", onclick: () => ctx.closeDrawer() }, "Annuler"),
    h("button", { class: "btn primary", type: "submit", form: "form-el", disabled: ctx.saving }, ctx.saving ? "Enregistrement…" : edit ? "Enregistrer" : "Ajouter")];
  return drawer(ctx, edit ? "Modifier l'élément" : "Nouvel élément", body, foot);
}

async function saveElement(ctx, edit) {
  const { state } = ctx;
  const f = ctx.form;
  const titre = f.titre.trim();
  const dureeMin = Math.round(Number(f.duree));
  if (!titre) return toast("Donne un titre à l'élément.", "bad");
  if (!(dureeMin >= 5)) return toast("La durée doit être d'au moins 5 minutes.", "bad");
  if (f.heure && !f.jour) return toast("Pour mettre l'élément à l'horaire, choisis un jour.", "bad");
  const ech = state.echeances.find((x) => x.id === f.echeance);
  const doc = {
    titre, dureeMin, jour: f.jour || null, echeance: ech ? ech.id : null, phase: ech && f.phase ? f.phase : null,
    cours: ech ? ech.cours : edit?.cours || null, obj: ech && f.obj.size ? [...f.obj] : [], fait: edit?.fait || false,
  };
  const id = edit?.id || nouvelId();
  ctx.saving = true; ctx.rerender();
  try {
    if (edit) await ctx.store.update(`plan/${id}`, doc);
    else await ctx.store.set(`plan/${id}`, { ...doc, ordre: (state.plan || []).length });
  } catch (e) {
    ctx.saving = false; ctx.rerender();
    return toast(`Impossible d'enregistrer : ${e.message || e.code}`, "bad");
  }
  if (f.heure && f.jour && !edit?.eventId) {
    try {
      if (!ctx.agenda?.calendarId) throw { code: "no_calendar", message: "Agenda indisponible" };
      const debut = new Date(`${f.jour}T${f.heure}:00`);
      const tag = { type: ech && ech.type === "examen" ? "etude" : "tp", cours: doc.cours || undefined, statut: "planifie" };
      if (!tag.cours) delete tag.cours;
      if (ech) tag.echeance = ech.id.replace("__", "/");
      const res = await ctx.agenda.creer({ titre, tag, debut, fin: new Date(+debut + dureeMin * 60000), allDay: false, note: "" });
      const eventId = res.id || res.event?.id || null;
      if (eventId) await ctx.store.update(`plan/${id}`, { eventId });
    } catch (e) { toast(e.code === "no_calendar" || e.code === "no_mcp" ? "Agenda indisponible : l'élément est enregistré sans heure." : `Agenda : ${messageErreur(e)}`, "bad"); }
  }
  toast(edit ? "Élément modifié." : "Élément ajouté.");
  ctx.saving = false;
  ctx.closeDrawer();
}

async function retirerHeure(ctx, item, bloc) {
  try {
    if (ctx.agenda?.calendarId) { await ctx.agenda.retirer({ id: bloc.id }); await ctx.agenda.rafraichir(); }
    await ctx.store.update(`plan/${item.id}`, { eventId: null });
    toast("Heure retirée : l'élément reste dans le plan.");
  } catch (e) { toast(`Agenda : ${messageErreur(e)}`, "bad"); }
}

async function supprimerElement(ctx, item) {
  ctx.saving = true; ctx.rerender();
  try {
    const bloc = blocDe(ctx.state, item);
    if (bloc && ctx.agenda?.calendarId) { await ctx.agenda.retirer({ id: bloc.id }).catch(() => {}); await ctx.agenda.rafraichir(); }
    await ctx.store.delete(`plan/${item.id}`);
    await ctx.store.delete(`seances/p-${item.id}`).catch(() => {});
    toast("Élément supprimé.");
    ctx.saving = false;
    ctx.closeDrawer();
  } catch (e) {
    ctx.saving = false; ctx.rerender();
    toast(`Impossible de supprimer : ${e.message || e.code}`, "bad");
  }
}

/* ------------------------------------------------------------ tiroir « phases » */

export function renderPhasesForm(ctx) {
  const { state } = ctx;
  const ech = state.echeances.find((x) => x.id === ctx.editId);
  if (!ech) return drawer(ctx, "Phases", h("p", { class: "muted" }, "Cette échéance n'existe plus."));
  const f = (ctx.form ||= {
    debut: ech.debut || "",
    phases: (phasesDe(ech).length ? phasesDe(ech) : phasesParDefaut(ech, state.now)).map((p) => ({ ...p, part: String(p.part), pct: String(p.pct || 0) })),
  });
  const total = f.phases.reduce((s, p) => s + (Number(p.part) || 0), 0);
  const ligne = (p, i) => h("div", { class: "phrow" },
    h("div", { class: "phhead" }, h("span", { class: "mono muted" }, `${i + 1}`),
      h("input", { class: "input", "aria-label": `Nom de la phase ${i + 1}`, value: p.nom, placeholder: "Nom", oninput: (e) => (p.nom = e.target.value) }),
      h("button", { class: "btn ghost", type: "button", "aria-label": `Retirer la phase ${i + 1}`, disabled: f.phases.length <= 1, onclick: () => { f.phases.splice(i, 1); ctx.rerender(); } }, "✕")),
    h("div", { class: "grid3" },
      field("Part (%)", `ph-part-${i}`, h("input", { class: "input", id: `ph-part-${i}`, type: "number", min: "0", max: "100", step: "5", value: p.part, oninput: (e) => { p.part = e.target.value; majTotal(); } })),
      field("Limite", `ph-lim-${i}`, h("input", { class: "input", id: `ph-lim-${i}`, type: "date", value: p.limite, oninput: (e) => (p.limite = e.target.value) })),
      field("Progression", `ph-mode-${i}`, h("select", { class: "input", id: `ph-mode-${i}`, onchange: (e) => { p.mode = e.target.value; ctx.rerender(); } }, ...MODES.map(([v, l]) => h("option", { value: v, selected: v === p.mode }, l))))),
    p.mode === "manuel" ? field("Avancement (%)", `ph-pct-${i}`, h("input", { class: "input", id: `ph-pct-${i}`, type: "number", min: "0", max: "100", step: "5", value: p.pct, oninput: (e) => (p.pct = e.target.value) })) : null);
  const majTotal = () => { const el = document.getElementById("ph-total"); if (el) { const t = f.phases.reduce((s, p) => s + (Number(p.part) || 0), 0); el.textContent = `Total des parts : ${t} %`; el.classList.toggle("bad-t", t !== 100); } };
  const body = h("form", { class: "col gap", id: "form-ph", onsubmit: (e) => { e.preventDefault(); savePhases(ctx, ech); } },
    h("p", { class: "muted small" }, `${ech.titre} · ${ech.cours}. Chaque phase a une part du travail et une date limite ; la jauge « où je devrais être » en découle.`),
    field("Début du travail (facultatif)", "ph-debut", h("input", { class: "input", id: "ph-debut", type: "date", value: f.debut, oninput: (e) => (f.debut = e.target.value) }), "Par défaut, 7 jours avant la première limite."),
    ...f.phases.map(ligne),
    h("div", { class: "row" },
      h("button", { class: "btn", type: "button", onclick: () => { f.phases.push({ id: "", nom: "", part: "0", limite: ech.date, mode: "temps", pct: "0" }); ctx.rerender(); } }, "+ Phase"),
      h("button", { class: "btn ghost", type: "button", onclick: () => { f.phases = phasesParDefaut(ech, state.now).map((p) => ({ ...p, part: String(p.part), pct: "0" })); ctx.rerender(); } }, "Modèle par défaut")),
    h("div", { id: "ph-total", class: `small ${total !== 100 ? "bad-t" : "muted"}` }, `Total des parts : ${total} %`));
  const foot = [h("span", { class: "spacer" }), h("button", { class: "btn", type: "button", onclick: () => ctx.closeDrawer() }, "Annuler"),
    h("button", { class: "btn primary", type: "submit", form: "form-ph", disabled: ctx.saving }, ctx.saving ? "Enregistrement…" : "Enregistrer")];
  return drawer(ctx, "Phases de l'échéance", body, foot);
}

async function savePhases(ctx, ech) {
  const f = ctx.form;
  const ids = [];
  const phases = f.phases.map((p) => {
    const id = p.id && !ids.includes(p.id) ? p.id : idPhase(p.nom, ids);
    ids.push(id);
    const out = { id, nom: p.nom.trim(), part: Math.round(Number(p.part) || 0), limite: p.limite, mode: p.mode };
    if (p.mode === "manuel") out.pct = Math.min(100, Math.max(0, Math.round(Number(p.pct) || 0)));
    return out;
  });
  if (phases.some((p) => !p.nom || !p.limite)) return toast("Chaque phase a besoin d'un nom et d'une limite.", "bad");
  if (phases.reduce((s, p) => s + p.part, 0) !== 100) return toast("Les parts doivent totaliser 100 %.", "bad");
  for (let i = 1; i < phases.length; i++) if (phases[i].limite < phases[i - 1].limite) return toast("Les limites doivent se suivre dans l'ordre.", "bad");
  if (f.debut && f.debut > phases[0].limite) return toast("Le début doit précéder la première limite.", "bad");
  ctx.saving = true; ctx.rerender();
  try {
    await ctx.store.update(`echeances/${ech.id}`, { phases, debut: f.debut || null });
    toast("Phases enregistrées.");
    ctx.saving = false;
    ctx.closeDrawer();
  } catch (e) {
    ctx.saving = false; ctx.rerender();
    toast(`Impossible d'enregistrer : ${e.message || e.code}`, "bad");
  }
}

