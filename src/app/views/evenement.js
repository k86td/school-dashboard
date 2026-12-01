// Tiroir « Modifier l'événement » : titre, horaire, type, cours, objectifs, échéance et notes
// d'un événement de l'agenda SchoolDashboard (seulement ceux qui portent une balise [sd]).
import { h, box, toast } from "../ui.js";
import { addDays, parseYmd, ymd } from "../dates.js";
import { messageErreur } from "../agenda.js";
import { formatTag, compactObj, objTagId } from "../tag.js";
import { dateEcheance } from "../model.js";
import { drawer, boutonSupprimer } from "./forms.js";

const TYPES = [["etude", "Étude"], ["tp", "TP / projet"], ["labo", "Labo"], ["examen", "Examen"], ["remise", "Remise"]];
const estBlocType = (t) => t === "etude" || t === "tp";
const echeanceType = (t) => t === "examen" || t === "remise";
const hhmm = (d) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
const field = (label, id, input, aide) => h("div", { class: "field" }, h("label", { for: id }, label), input, aide ? h("div", { class: "muted small" }, aide) : null);

/** Échéance de la base liée à un examen ou une remise : elle se modifie par son propre formulaire. */
export function echeanceLiee(state, ev) {
  if (!["examen", "remise"].includes(ev.type)) return null;
  return state.echeances.find((e) => e.eventId === ev.id) || state.echeances.find((e) => e.id === ev.echeance) || null;
}

export const evenementModifiable = (ev) => !!ev?.tag;

function trouver(ctx) {
  return [...(ctx.state.weekEvents || []), ...(ctx.state.horizonEvents || [])].find((e) => e.id === ctx.editId) || null;
}

export function renderEvenementForm(ctx) {
  const { state } = ctx;
  const nouveau = ctx.nouveau;
  // Création (glisser sur la grille) : un événement vide avec une balise à remplir.
  const ev = nouveau ? { tag: {}, cours: "", titre: "", type: "etude", allDay: false, start: nouveau.debut, end: nouveau.fin, lieu: "", note: "", echeance: "", objIds: [] } : trouver(ctx);
  if (nouveau && !state.cours.length) {
    return drawer(ctx, "Nouvel événement", h("div", { class: "col gap" }, h("p", { class: "muted" }, "Ajoute d'abord un cours."),
      h("button", { class: "btn primary", type: "button", onclick: () => ctx.openCoursForm() }, "+ Cours")));
  }
  if (!ev || !evenementModifiable(ev)) {
    return drawer(ctx, "Modifier l'événement", h("p", { class: "muted" }, "Cet événement n'est plus dans l'agenda, ou il n'a pas été créé par le dashboard."));
  }
  const f = (ctx.form ||= {
    titre: ev.titre, type: ev.type, cours: ev.cours || state.cours.find((c) => c.id === ctx.dernierCours)?.id || [...state.cours].sort((a, b) => (a.ordre ?? 0) - (b.ordre ?? 0))[0]?.id || "", allDay: ev.allDay,
    date: ymd(ev.start), debut: ev.allDay ? "09:00" : hhmm(ev.start), fin: ev.allDay ? "10:00" : hhmm(ev.end),
    lieu: ev.lieu, note: ev.note, echeance: ev.echeance || "", obj: new Set(ev.objIds),
  });
  const coursOpts = state.cours.some((c) => c.id === f.cours) || !f.cours ? state.cours : [{ id: f.cours, nom: "(cours absent de la base)" }, ...state.cours];
  const bloc = estBlocType(f.type);

  const echs = state.echeances.filter((e) => e.cours === f.cours).sort((a, b) => dateEcheance(a) - dateEcheance(b));
  const chaps = state.chapitres.filter((c) => c.cours === f.cours).sort((a, b) => (a.ordre ?? a.num ?? 0) - (b.ordre ?? b.num ?? 0));
  // Objectifs du cours choisi seulement ; si l'échéance est un examen, ses chapitres seulement.
  const objs = state.objectifs.filter((o) => o.cours === f.cours);
  const ech = state.echeances.find((e) => e.id === f.echeance);
  const chapsEch = ech?.type === "examen" && ech.chapitres?.length ? ech.chapitres : null;
  let groupes = chaps.map((c) => ({ k: c.id.split("__")[1], titre: `Ch. ${c.num ?? ""} ${c.titre}`, objs: objs.filter((o) => o.chapitre === c.id.split("__")[1]) }));
  const orphelins = objs.filter((o) => !chaps.some((c) => c.id === `${o.cours}__${o.chapitre}`));
  if (orphelins.length) groupes.push({ k: "_autres", titre: "Autres", objs: orphelins });
  groupes = groupes.filter((g) => g.objs.length);
  const tousGroupes = groupes.length;
  if (chapsEch && !f.tousChapitres) groupes = groupes.filter((g) => chapsEch.includes(g.k) || g.objs.some((o) => f.obj.has(o.id)));
  f.ouverts ||= new Set(groupes.filter((g) => g.objs.some((o) => f.obj.has(o.id))).map((g) => g.k));
  const objCheck = (o) => h("label", { class: "check" },
    h("input", { type: "checkbox", id: `fv-o-${o.id}`, checked: f.obj.has(o.id), onchange: (e) => { e.target.checked ? f.obj.add(o.id) : f.obj.delete(o.id); ctx.rerender(); } }),
    box(o.statut), h("span", null, o.texte));

  const body = h("form", { class: "col gap", id: "form-ev", onsubmit: (e) => { e.preventDefault(); enregistrer(ctx, ev); } },
    h("div", { class: "field" }, h("span", { class: "flabel" }, "Type"),
      h("div", { class: "seg" }, ...TYPES.map(([v, l]) => h("button", { type: "button", class: f.type === v ? "on" : "", "aria-pressed": f.type === v ? "true" : "false", onclick: () => { f.type = v; ctx.rerender(); } }, l)))),
    field("Titre", "fv-titre", h("input", { class: "input", id: "fv-titre", required: true, autofocus: !!nouveau, placeholder: "Ch. 5 Séries de Fourier", value: f.titre, oninput: (e) => (f.titre = e.target.value) })),
    h("div", { class: "grid2" },
      field("Cours", "fv-cours", h("select", { class: "input", id: "fv-cours", onchange: (e) => { f.cours = e.target.value; f.obj.clear(); f.echeance = ""; f.ouverts = null; ctx.rerender(); } },
        ...coursOpts.map((c) => h("option", { value: c.id, selected: c.id === f.cours }, `${c.id} · ${c.nom}`)))),
      field("Date", "fv-date", h("input", { class: "input", id: "fv-date", type: "date", required: true, value: f.date, oninput: (e) => (f.date = e.target.value) }))),
    h("label", { class: "check" }, h("input", { type: "checkbox", id: "fv-allday", checked: f.allDay, onchange: (e) => { f.allDay = e.target.checked; ctx.rerender(); } }), h("span", null, "Toute la journée")),
    h("div", { class: "grid3" },
      f.allDay ? null : field("Début", "fv-debut", h("input", { class: "input", id: "fv-debut", type: "time", step: 300, value: f.debut, oninput: (e) => (f.debut = e.target.value) })),
      f.allDay ? null : field("Fin", "fv-fin", h("input", { class: "input", id: "fv-fin", type: "time", step: 300, value: f.fin, oninput: (e) => (f.fin = e.target.value) })),
      field("Lieu", "fv-lieu", h("input", { class: "input", id: "fv-lieu", value: f.lieu, oninput: (e) => (f.lieu = e.target.value) }))),
    bloc
      ? field("Prépare", "fv-ech", h("select", { class: "input", id: "fv-ech", onchange: (e) => { f.echeance = e.target.value; f.tousChapitres = false; ctx.rerender(); } },
          h("option", { value: "", selected: !f.echeance }, "Aucune échéance"),
          ...echs.map((e) => h("option", { value: e.id, selected: e.id === f.echeance }, `${e.titre} · ${e.date}`))))
      : null,
    bloc
      ? h("div", { class: "field" }, h("span", { class: "flabel" }, `Objectifs visés${f.obj.size ? ` (${f.obj.size})` : ""}`),
          chapsEch && tousGroupes > groupes.length || f.tousChapitres
            ? h("div", { class: "muted small row wrap" }, f.tousChapitres ? "Tous les chapitres du cours." : `Chapitres de « ${ech.titre} » seulement.`,
                h("button", { class: "btn ghost mini", type: "button", onclick: () => { f.tousChapitres = !f.tousChapitres; ctx.rerender(); } }, f.tousChapitres ? "Chapitres de l'examen" : "Voir tout le cours"))
            : null,
          groupes.length
            ? h("div", { class: "col obj-groupes" }, ...groupes.map((g) => {
                const n = g.objs.filter((o) => f.obj.has(o.id)).length;
                const open = f.ouverts.has(g.k) || groupes.length === 1;
                return h("details", { class: "obj-groupe", open, ontoggle: (e) => { e.target.open ? f.ouverts.add(g.k) : f.ouverts.delete(g.k); } },
                  h("summary", null, h("span", null, g.titre), h("span", { class: "muted small" }, n ? `${n} sur ${g.objs.length} visés` : `${g.objs.length} objectifs`)),
                  h("div", { class: "col" }, ...g.objs.map(objCheck)));
              }))
            : h("div", { class: "muted small" }, "Ce cours n'a pas encore d'objectifs. Ajoute des connaissances pour en créer."))
      : null,
    echeanceType(f.type)
      ? h("div", { class: "banner" }, "Les examens et les remises sont des échéances : elles apparaissent dans la page Échéances et servent au plan de révision. Continue dans le formulaire d'échéance pour choisir les chapitres couverts ou l'effort estimé.")
      : null,
    field("Notes", "fv-note", h("textarea", { class: "input area", id: "fv-note", rows: 4, style: { minHeight: "90px" }, oninput: (e) => (f.note = e.target.value) }, f.note)),
  );
  const foot = [nouveau ? h("span", { class: "muted small" }, "Écrit dans l'agenda SchoolDashboard.") : boutonSupprimer(ctx, "Supprimer", () => supprimer(ctx, ev)), h("span", { class: "spacer" }),
    h("button", { class: "btn", type: "button", onclick: () => ctx.closeDrawer() }, "Annuler"),
    h("button", { class: "btn primary", type: "submit", form: "form-ev", disabled: ctx.saving }, ctx.saving ? "Enregistrement…" : echeanceType(f.type) ? "Continuer comme échéance →" : nouveau ? "Créer" : "Enregistrer")];
  return drawer(ctx, nouveau ? "Nouvel événement" : "Modifier l'événement", body, foot);
}

/** Nouvelle balise à partir du formulaire, en gardant les autres clés (statut, fin réelle…). */
export function tagFormulaire(ev, f) {
  const tag = { ...ev.tag, type: f.type, cours: f.cours };
  if (estBlocType(f.type)) {
    const ids = [...f.obj].map(objTagId).sort();
    if (ids.length) tag.obj = compactObj(ids); else delete tag.obj;
    if (f.echeance) tag.echeance = objTagId(f.echeance); else delete tag.echeance;
    tag.statut ||= "planifie";
  } else {
    delete tag.obj; delete tag.statut; delete tag.fin;
    if (f.cours !== ev.cours) delete tag.echeance;
  }
  return tag;
}

async function enregistrer(ctx, ev) {
  if (ctx.saving) return;
  const f = ctx.form;
  const titre = f.titre.trim();
  if (!titre || !f.date || !f.cours) return toast("Indique le titre, le cours et la date.", "bad");
  let debut, fin;
  if (f.allDay) {
    const jours = ev.allDay ? Math.max(1, Math.round((ev.end - ev.start) / 86400000)) : 1;
    debut = parseYmd(f.date); fin = addDays(debut, jours);
  }
  else {
    if (!f.debut || !f.fin || f.fin <= f.debut) return toast("La fin doit suivre le début.", "bad");
    debut = new Date(`${f.date}T${f.debut}:00`); fin = new Date(`${f.date}T${f.fin}:00`);
  }
  // Un examen ou une remise doit aussi exister dans la base (page Échéances) : on passe par son formulaire,
  // qui crée l'événement ou rattache celui-ci.
  if (echeanceType(f.type)) return versEcheance(ctx, ev, f, titre);
  const tag = tagFormulaire(ev, f);
  const note = f.note.trim();
  ctx.saving = true; ctx.rerender();
  ctx.dernierCours = f.cours;
  if (ctx.nouveau) {
    try {
      const res = await ctx.agenda.creer({ titre, tag, note, debut, fin, allDay: f.allDay, lieu: f.lieu.trim() });
      if (res.id || res.event?.id) ctx.selection = res.id || res.event.id;
    } catch (e) {
      ctx.saving = false; ctx.rerender();
      return toast(messageErreur(e), "bad");
    }
    toast(`« ${titre} » ajouté à l'agenda.`);
    return ctx.closeDrawer();
  }
  try {
    await ctx.agenda.majEvenement(ev, {
      titre, debut, fin, allDay: f.allDay, lieu: f.lieu.trim(),
      description: note ? `${formatTag(tag)}\n----\n${note}` : formatTag(tag),
      type: f.type !== ev.type ? f.type : undefined,
    });
    await ctx.agenda.rafraichir();
  } catch (e) {
    ctx.saving = false; ctx.rerender();
    return toast(messageErreur(e), "bad");
  }
  toast(`« ${titre} » modifié.`);
  ctx.closeDrawer();
}

async function supprimer(ctx, ev) {
  ctx.saving = true; ctx.rerender();
  try {
    await ctx.agenda.retirer(ev);
    await ctx.agenda.rafraichir();
  } catch (e) {
    ctx.saving = false; ctx.rerender();
    return toast(messageErreur(e), "bad");
  }
  if (ctx.selection === ev.id) ctx.selection = null;
  toast(`« ${ev.titre} » supprimé de l'agenda.`);
  ctx.closeDrawer();
}

/** Ouvre le formulaire d'échéance pré-rempli à partir de l'événement. */
export function preRemplirEcheance(ev, f, titre, nouveau) {
  return {
    type: f.type === "examen" ? "examen" : "tp",
    cours: f.cours, titre, date: f.date,
    debut: f.allDay ? "09:00" : f.debut, fin: f.allDay ? "11:50" : f.fin,
    lieu: f.lieu || "", chapitres: new Set(), effort: "",
    eventId: nouveau ? null : ev.id,
  };
}

function versEcheance(ctx, ev, f, titre) {
  ctx.openEcheanceForm(f.cours, null, preRemplirEcheance(ev, f, titre, !!ctx.nouveau));
}
