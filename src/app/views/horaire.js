// Horaire des cours : séances en fond dans le Calendrier, panneau d'une séance et onglet
// « Horaire et plan de cours » de la page d'un cours. Voir docs/DESIGN.md §12.
import { h, toast } from "../ui.js";
import { addDays, startOfWeek, heure, jourCourt, JOURS_LONGS, MOIS_LONGS, dateCourte, ymd } from "../dates.js";
import { objectifsDuChapitre } from "../model.js";
import { extrairePdf } from "./connaissances.js";
import {
  JOURS_HORAIRE, PRESENCES, habitude, docPlan, seancesSession, renduAu, prochaineSeance, creneauValide, finSessionDe, chevauche, toutesSeances,
} from "../horaire.js";

export const SEL = "se:";
const LIB_TYPE = { theorie: "Théorie", labo: "Labo" };
const PRES_COURT = { oui: "✓ j'y vais", non: "pas cette fois", decide: "à décider" };

const chapitreDe = (state, sigle, cle) => state.chapitres.find((c) => c.id === `${sigle}__${cle}`);
/** « Ch. 7 Transformée de Fourier », ou la matière libre. */
export function matiereSeance(state, s, court = false) {
  if (s.chapitre) {
    const ch = chapitreDe(state, s.cours, s.chapitre);
    if (!ch) return s.chapitre;
    return court ? `ch. ${ch.num ?? ""} ${ch.titre}`.replace("ch.  ", "") : `Ch. ${ch.num ?? ""} — ${ch.titre}`.replace("Ch.  — ", "");
  }
  return s.matiere || "";
}

/** Séances d'une journée pour la grille (toutes, y compris « pas cette fois »). */
export const seancesDuJour = (state, d) => toutesSeances(state, d, addDays(d, 1));

/** Blocs qui chevauchent une séance : décalés vers la droite. */
export function idsDecales(evs, seances) {
  return new Set(evs.filter((ev) => seances.some((s) => chevauche(s, ev.start, ev.end))).map((ev) => ev.id));
}

/** Séance en fond dans une colonne de la grille. */
export function elSeance(ctx, s, hMin, px) {
  const { state } = ctx;
  const cours = state.cours.find((c) => c.id === s.cours);
  const top = ((s.start.getHours() - hMin) * 60 + s.start.getMinutes()) / 60 * px;
  const hauteur = Math.max(20, ((s.end - s.start) / 3600000) * px - 2);
  const mat = matiereSeance(state, s, true);
  const sel = ctx.selection === SEL + s.id;
  return h("button", {
    class: `se ${s.presence === "oui" ? "go" : s.presence === "non" ? "skip" : "decide"} ${sel ? "sel" : ""}`, type: "button",
    style: { top: `${top}px`, height: `${hauteur}px` }, "--k": cours?.couleur || "var(--text-3)",
    "aria-label": `Séance de cours ${s.cours}, ${heure(s.start)} – ${heure(s.end)}, ${PRES_COURT[s.presence]}${mat ? `, ${mat}` : ""}`,
    onclick: (e) => { e.stopPropagation(); if (!ctx.placement) ctx.select(SEL + s.id); },
  },
  h("span", { class: "t" }, `${LIB_TYPE[s.type]} · ${s.cours}`),
  h("span", { class: "s" }, [PRES_COURT[s.presence], mat].filter(Boolean).join(" · ")));
}

/** Retrouve la séance sélectionnée (id de plansCours) dans la semaine affichée ou l'horizon. */
function seanceSelectionnee(ctx) {
  const id = ctx.selection.slice(SEL.length);
  const [sigle, jour] = id.split("__");
  const d = new Date(`${jour}T00:00:00`);
  if (Number.isNaN(+d)) return null;
  return toutesSeances({ ...ctx.state, cours: ctx.state.cours.filter((c) => c.id === sigle) }, d, addDays(d, 1)).find((s) => s.id === id) || null;
}

async function ecrirePlan(ctx, cours, s, patch) {
  if (!ctx.store) return toast("La base du dashboard n'est pas disponible dans cette vue.", "bad");
  const doc = docPlan(cours, s, patch);
  try {
    if (doc) await ctx.store.set(`plansCours/${s.id}`, doc);
    else if (s.plan) await ctx.store.delete(`plansCours/${s.id}`);
  } catch (e) {
    toast(`Impossible d'enregistrer la séance : ${e.message || e.code}`, "bad");
  }
}

async function majCours(ctx, sigle, data, ok) {
  if (!ctx.store) return toast("La base du dashboard n'est pas disponible dans cette vue.", "bad");
  try { await ctx.store.update(`cours/${sigle}`, data); if (ok) toast(ok); }
  catch (e) { toast(`Impossible d'enregistrer : ${e.message || e.code}`, "bad"); }
}

function radioHabitude(ctx, cours) {
  const hab = habitude(cours);
  return h("div", { class: "radio", role: "radiogroup", "aria-label": "Habitude pour ce cours" },
    ...Object.entries(PRESENCES).map(([k, l]) => h("button", { type: "button", role: "radio", class: hab === k ? "on" : "", "aria-checked": hab === k ? "true" : "false",
      onclick: () => majCours(ctx, cours.id, { presence: k }) }, h("i", { "aria-hidden": "true" }), l)));
}

/** Panneau Détails d'une séance. */
export function detailsSeance(ctx) {
  const { state } = ctx;
  const s = seanceSelectionnee(ctx);
  if (!s) return h("p", { class: "muted" }, "Cette séance n'existe plus dans l'horaire.");
  const cours = state.cours.find((c) => c.id === s.cours);
  const hab = habitude(cours);
  const d = s.start;
  const quand = `${JOURS_LONGS[d.getDay()]} ${d.getDate()} ${MOIS_LONGS[d.getMonth()]} · ${heure(s.start)} – ${heure(s.end)}${s.local ? ` · ${s.local}` : ""}`;
  const choix = (k, l) => h("button", { type: "button", class: s.presence === k ? "on" : "", "aria-pressed": s.presence === k ? "true" : "false",
    onclick: () => ecrirePlan(ctx, cours, s, { presence: k }) }, l);
  const objs = s.chapitre ? objectifsDuChapitre(state.objectifs, s.cours, s.chapitre) : [];
  const passees = seancesSession(cours, state, state.now).filter((x) => x.end <= s.start && x.chapitre);
  const avant = passees[passees.length - 1];
  return [
    h("span", { class: "chip" }, h("i", { class: "dot", style: { background: cours?.couleur || "var(--text-3)" } }), `Séance de cours · ${LIB_TYPE[s.type].toLowerCase()}`),
    h("div", null, h("h2", null, cours?.nom || s.cours), h("div", { class: "muted cap" }, quand.charAt(0).toUpperCase() + quand.slice(1))),
    h("div", { class: "col gap-s" },
      h("div", { class: "big2", role: "group", "aria-label": "Présence" }, choix("oui", "✓ J'y vais"), choix("non", "Pas cette fois")),
      s.exception
        ? h("div", { class: "muted small" }, `Exception : d'habitude ${hab === "non" ? "tu n'y vas pas" : hab === "oui" ? "tu y vas" : "tu décides chaque semaine"}. `,
            h("button", { class: "link accent", type: "button", onclick: () => ecrirePlan(ctx, cours, s, { presence: null }) }, "Revenir à l'habitude"))
        : s.presence === "decide" ? h("div", { class: "muted small" }, "À décider : choisis pour cette séance.") : null),
    h("div", { class: "card" }, h("h3", null, "Selon le plan de cours"),
      s.chapitre || s.matiere
        ? [h("div", null, h("b", null, matiereSeance(state, s))),
            avant ? h("div", { class: "muted small" }, `Séance précédente : ${matiereSeance(state, avant, true)}`) : null,
            s.chapitre ? h("div", { class: "small", style: { color: objs.length ? "var(--text-2)" : "var(--warn)" } }, objs.length ? `${objs.length} objectifs extraits pour ce chapitre` : "Objectifs de ce chapitre : pas encore extraits") : null]
        : h("div", { class: "muted small" }, "Aucune matière prévue pour cette séance."),
      h("div", { class: "row" },
        h("button", { class: "btn", type: "button", onclick: () => ctx.openConnaissances(s.cours) }, "+ Connaissances"),
        h("a", { class: "link small", href: `#c-${s.cours}`, onclick: () => (ctx.coursOnglet = "horaire") }, "Modifier le plan →"))),
    cours ? h("div", { class: "card" }, h("h3", null, "Habitude pour ce cours"), radioHabitude(ctx, cours),
      h("a", { class: "link accent small", href: `#c-${s.cours}`, onclick: () => (ctx.coursOnglet = "horaire") }, "Modifier l'horaire →")) : null,
    h("div", { class: "muted small" }, "Les séances restent en fond : elles ne comptent pas dans la charge et rien n'est ajouté à planifier si tu n'y vas pas."),
  ];
}

/** Légende des séances (seulement si un cours a un horaire). */
export function legendeSeances(state) {
  if (!state.cours.some((c) => c.horaire?.length)) return [];
  return [
    h("span", { class: "muted" }, "Cours :"),
    h("span", null, h("i", { class: "sw se-go" }), "j'y vais"),
    h("span", null, h("i", { class: "sw se-skip" }), "pas cette fois"),
  ];
}

/** Ligne de l'Agenda pour une séance où l'on va. */
export function ligneSeance(ctx, s) {
  const cours = ctx.state.cours.find((c) => c.id === s.cours);
  const mat = matiereSeance(ctx.state, s, true);
  return h("button", { class: `agr se-row ${ctx.selection === SEL + s.id ? "sel" : ""}`, type: "button", onclick: () => ctx.select(SEL + s.id) },
    h("span", { class: "h" }, `${heure(s.start)} – ${heure(s.end)}`),
    h("span", { class: "k se-k", "--k": cours?.couleur || "var(--text-3)", "aria-hidden": "true" }),
    h("span", { class: "ell" }, `${LIB_TYPE[s.type]}${mat ? ` · ${mat}` : ""}`, h("span", { class: "c" }, s.cours)),
    h("span", { class: "s" }, ["cours", s.local].filter(Boolean).join(" · ")));
}

/* ------------------------------------------------------------ page du cours */

/** Onglets de la page d'un cours. */
export function ongletsCours(ctx) {
  const on = ctx.coursOnglet === "horaire" ? "horaire" : "objectifs";
  const tab = (k, l) => h("button", { type: "button", role: "tab", class: on === k ? "on" : "", "aria-selected": on === k ? "true" : "false", onclick: () => { ctx.coursOnglet = k; ctx.rerender(); } }, l);
  return h("div", { class: "ctabs", role: "tablist" }, tab("objectifs", "Objectifs"), tab("horaire", "Horaire et plan de cours"));
}

export function renderHoraireCours(ctx, cours) {
  return h("div", { class: "horaire-grid" },
    h("div", { class: "col gap" }, carteHoraire(ctx, cours), h("div", { class: "card" }, h("h3", null, "Est-ce que j'y vais ?"), radioHabitude(ctx, cours),
      h("div", { class: "muted small" }, "Habitude par défaut. Chaque séance peut faire exception dans le Calendrier."))),
    tablePlan(ctx, cours));
}

function carteHoraire(ctx, cours) {
  const ed = ctx.edHoraire?.cours === cours.id ? ctx.edHoraire : null;
  const slots = cours.horaire || [];
  const fin = finSessionDe(cours, ctx.state.echeances);
  const lignes = slots.map((s, i) => ed?.index === i ? formCreneau(ctx, cours, ed)
    : h("div", { class: "slot" },
        h("b", null, JOURS_HORAIRE[s.jour - 1]?.replace(/^./, (c) => c.toUpperCase()) || "?"),
        h("span", null, `${heure(at(s.debut))} – ${heure(at(s.fin))}`, s.local ? h("span", { class: "muted" }, ` · ${s.local}`) : null),
        h("span", { class: `kind ${s.type === "labo" ? "lab" : ""}`, "--k": cours.couleur || "var(--text-3)" }, LIB_TYPE[s.type === "labo" ? "labo" : "theorie"]),
        h("button", { class: "link small", type: "button", onclick: () => { ctx.edHoraire = { cours: cours.id, index: i, ...s }; ctx.rerender(); } }, "Modifier")));
  return h("div", { class: "card" }, h("h3", null, "Horaire de la session"),
    lignes.length || ed ? lignes : h("div", { class: "muted small" }, "Aucun créneau. Ajoute les heures de cours pour les voir en fond dans le Calendrier."),
    ed && ed.index === null ? formCreneau(ctx, cours, ed) : h("button", { class: "link small start", type: "button", onclick: () => { ctx.edHoraire = { cours: cours.id, index: null, jour: 1, debut: "08:30", fin: "11:20", local: "", type: "theorie" }; ctx.rerender(); } }, "+ Ajouter un créneau"),
    h("dl", { class: "kv wide" },
      h("dt", null, "Session"),
      h("dd", { class: "row wrap" },
        h("input", { class: "input sm", type: "date", "aria-label": "Début de la session", value: cours.debutSession || "", onchange: (e) => majCours(ctx, cours.id, { debutSession: e.target.value || null }) }),
        "→",
        h("input", { class: "input sm", type: "date", "aria-label": "Fin de la session", value: cours.finSession || "", placeholder: fin || "", onchange: (e) => majCours(ctx, cours.id, { finSession: e.target.value || null }) }),
        !cours.finSession && fin ? h("span", { class: "muted small" }, `(sinon dernière échéance : ${dateCourte(new Date(`${fin}T12:00:00`))})`) : null),
      h("dt", null, "Pas de cours"),
      h("dd", { class: "col gap-s" },
        ...(cours.sansCours || []).map((x, i) => h("span", { class: "row" }, libellePlage(x),
          h("button", { class: "link small", type: "button", "aria-label": `Retirer ${libellePlage(x)}`, onclick: () => majCours(ctx, cours.id, { sansCours: cours.sansCours.filter((_, j) => j !== i) }) }, "Retirer"))),
        formSansCours(ctx, cours))));
}

const at = (hhmm) => { const [a, b] = hhmm.split(":").map(Number); const d = new Date(); d.setHours(a, b, 0, 0); return d; };
function libellePlage(x) {
  const [a, b] = String(x).split("..");
  const f = (s) => dateCourte(new Date(`${s}T12:00:00`));
  return b ? `${f(a)} → ${f(b)}` : f(a);
}

function formSansCours(ctx, cours) {
  const f = (ctx.sansCoursForm ||= { a: "", b: "" });
  return h("form", { class: "row wrap", onsubmit: (e) => {
    e.preventDefault();
    if (!f.a) return toast("Choisis au moins une date.", "bad");
    const v = f.b && f.b > f.a ? `${f.a}..${f.b}` : f.a;
    majCours(ctx, cours.id, { sansCours: [...(cours.sansCours || []), v].sort() });
    ctx.sansCoursForm = { a: "", b: "" };
  } },
  h("input", { class: "input sm", type: "date", "aria-label": "Premier jour sans cours", value: f.a, oninput: (e) => (f.a = e.target.value) }),
  h("input", { class: "input sm", type: "date", "aria-label": "Dernier jour (facultatif)", value: f.b, oninput: (e) => (f.b = e.target.value) }),
  h("button", { class: "btn sm", type: "submit" }, "+ Ajouter"));
}

function formCreneau(ctx, cours, ed) {
  const fermer = () => { ctx.edHoraire = null; ctx.rerender(); };
  const enregistrer = async () => {
    const s = { jour: Number(ed.jour), debut: ed.debut, fin: ed.fin, local: (ed.local || "").trim(), type: ed.type === "labo" ? "labo" : "theorie" };
    if (!creneauValide(s)) return toast("Vérifie le jour et les heures (la fin doit suivre le début).", "bad");
    const horaire = [...(cours.horaire || [])];
    if (ed.index === null) horaire.push(s); else horaire[ed.index] = s;
    horaire.sort((a, b) => a.jour - b.jour || a.debut.localeCompare(b.debut));
    ctx.edHoraire = null;
    await majCours(ctx, cours.id, { horaire });
  };
  return h("form", { class: "slot-form", onsubmit: (e) => { e.preventDefault(); enregistrer(); } },
    h("select", { class: "input sm", "aria-label": "Jour", onchange: (e) => (ed.jour = Number(e.target.value)) },
      ...JOURS_HORAIRE.map((j, i) => h("option", { value: i + 1, selected: Number(ed.jour) === i + 1 }, j))),
    h("input", { class: "input sm time", type: "time", "aria-label": "Début", value: ed.debut, step: 300, oninput: (e) => (ed.debut = e.target.value) }),
    h("input", { class: "input sm time", type: "time", "aria-label": "Fin", value: ed.fin, step: 300, oninput: (e) => (ed.fin = e.target.value) }),
    h("input", { class: "input sm", type: "text", "aria-label": "Local", placeholder: "Local", value: ed.local || "", oninput: (e) => (ed.local = e.target.value) }),
    h("select", { class: "input sm", "aria-label": "Type", onchange: (e) => (ed.type = e.target.value) },
      h("option", { value: "theorie", selected: ed.type !== "labo" }, "Théorie"), h("option", { value: "labo", selected: ed.type === "labo" }, "Labo")),
    h("div", { class: "row" },
      ed.index !== null ? h("button", { class: "btn ghost sm bad-t", type: "button", onclick: () => { const horaire = (cours.horaire || []).filter((_, j) => j !== ed.index); ctx.edHoraire = null; majCours(ctx, cours.id, { horaire }); } }, "Retirer") : null,
      h("span", { class: "spacer" }),
      h("button", { class: "btn sm", type: "button", onclick: fermer }, "Annuler"),
      h("button", { class: "btn primary sm", type: "submit" }, "Enregistrer")));
}

function tablePlan(ctx, cours) {
  const { state } = ctx;
  const now = state.now;
  const seances = seancesSession(cours, state, now);
  const rendu = renduAu(seances, now);
  const prochaine = prochaineSeance(seances, now);
  const chaps = state.chapitres.filter((c) => c.cours === cours.id).sort((a, b) => (a.ordre ?? a.num ?? 0) - (b.ordre ?? b.num ?? 0));
  const imp = ctx.importPlan?.cours === cours.id ? ctx.importPlan : null;
  const lundiAuj = +startOfWeek(now);

  const semaines = new Map();
  for (const s of seances) {
    const k = +startOfWeek(s.start);
    if (!semaines.has(k)) semaines.set(k, []);
    semaines.get(k).push(s);
  }
  const debut = cours.debutSession ? startOfWeek(new Date(`${cours.debutSession}T12:00:00`)) : null;
  const lignes = [];
  // Les semaines passées sont repliées, sauf la précédente (§12.2).
  const seuil = lundiAuj - 7 * 86400000;
  const cachees = ctx.planPasse === cours.id ? [] : [...semaines.keys()].filter((k) => k < seuil);
  if (cachees.length) {
    const n = cachees.reduce((t, k) => t + semaines.get(k).length, 0);
    lignes.push(h("button", { class: "pr-more", type: "button", onclick: () => { ctx.planPasse = cours.id; ctx.rerender(); } }, `Afficher ${n} séance${n > 1 ? "s" : ""} passée${n > 1 ? "s" : ""}`));
  }
  for (const [k, liste] of semaines) {
    if (cachees.includes(k)) continue;
    const n = debut ? Math.round((k - debut) / (7 * 86400000)) + 1 : null;
    lignes.push(h("div", { class: "pr-wk", id: k === lundiAuj ? "plan-cur" : null }, `${n ? `Semaine ${n} · ` : ""}${dateCourte(new Date(k))}${k === lundiAuj ? " (cette semaine)" : ""}`));
    for (const s of liste) lignes.push(lignePlan(ctx, cours, s, chaps, { passe: s.end <= now, cur: prochaine?.id === s.id }));
  }
  const chRendu = rendu ? chapitreDe(state, cours.id, rendu) : null;
  return h("div", { class: "plan" },
    h("div", { class: "plan-h" },
      h("b", { class: "serif" }, "Plan de cours"),
      h("span", { class: "muted small" }, [`${seances.length} séance${seances.length > 1 ? "s" : ""}`, chRendu ? `rendu au ch. ${chRendu.num ?? chRendu.titre}` : null].filter(Boolean).join(" · ")),
      h("span", { class: "spacer" }),
      ctx.sample ? h("label", { class: `btn ${imp?.busy ? "disabled" : ""}`, for: "plan-pdf" }, imp?.busy || "Importer le plan de cours (PDF)",
        h("input", { type: "file", id: "plan-pdf", accept: "application/pdf,.pdf", class: "sr", disabled: !!imp?.busy, onchange: (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) importerPlan(ctx, cours, f); } })) : null),
    imp?.error ? h("div", { class: "banner warn small" }, imp.error) : null,
    seances.length
      ? h("div", { class: "plan-body" },
          h("div", { class: "pr hd" }, h("span", null, "Séance"), h("span", null, "Matière prévue"), h("span", null, "Présence"), h("span", null, "Objectifs")),
          ...lignes)
      : h("p", { class: "muted pad" }, cours.horaire?.length ? "Aucune séance dans les dates de la session." : "Ajoute l'horaire du cours pour voir ses séances ici."));
}

function lignePlan(ctx, cours, s, chaps, { passe, cur }) {
  const { state } = ctx;
  const objs = s.chapitre ? objectifsDuChapitre(state.objectifs, cours.id, s.chapitre) : [];
  const lib = passe ? (s.presence === "oui" ? "✓ allé" : s.presence === "non" ? "pas allé" : "—") : PRES_COURT[s.presence] === "pas cette fois" ? "je n'y vais pas" : PRES_COURT[s.presence];
  const suivante = s.presence === "oui" ? "non" : "oui";
  return h("div", { class: `pr ${passe ? "past" : ""} ${cur ? "cur" : ""}` },
    h("span", null, `${jourCourt(s.start)}`, s.type === "labo" ? h("span", { class: "muted small" }, " · labo") : null),
    h("span", { class: "row pr-mat" },
      h("select", { class: `input sm bare ${s.chapitre ? "" : "court"}`, "aria-label": `Chapitre prévu le ${jourCourt(s.start)}`, onchange: (e) => ecrirePlan(ctx, cours, s, { chapitre: e.target.value || null, matiere: e.target.value ? null : s.matiere }) },
        h("option", { value: "", selected: !s.chapitre }, s.chapitre ? "— autre —" : "—"),
        ...chaps.map((c) => { const k = c.id.split("__")[1]; return h("option", { value: k, selected: s.chapitre === k }, `Ch. ${c.num ?? ""} — ${c.titre}`); })),
      s.chapitre ? null : h("input", { class: "input sm bare grow", type: "text", placeholder: "matière prévue", "aria-label": "Matière prévue", value: s.matiere || "",
        onchange: (e) => ecrirePlan(ctx, cours, s, { matiere: e.target.value.trim() || null }) })),
    h("button", { class: `ppr ${s.presence === "oui" ? "go" : ""}`, type: "button", title: passe ? "Corriger la présence" : "Changer la présence", "--k": cours.couleur || "var(--text-3)",
      onclick: () => ecrirePlan(ctx, cours, s, { presence: suivante }) }, lib),
    s.chapitre ? h("span", { class: `small ${objs.length ? "good-t" : "warn-t"}` }, objs.length ? `${objs.length} extraits` : "à extraire") : h("span", { class: "muted small" }, "—"));
}

/* ------------------------------------------------------------ import du plan de cours */

async function importerPlan(ctx, cours, file) {
  const { state } = ctx;
  const imp = (ctx.importPlan = { cours: cours.id, busy: "Lecture du PDF…", error: "" });
  ctx.rerender();
  try {
    const pages = await extrairePdf(file, (i, n) => { imp.busy = `Lecture du PDF… ${i}/${n}`; if (i % 5 === 0 || i === n) ctx.rerender(); });
    const texte = pages.join("\n\n").trim();
    if (texte.length < 80) throw new Error("Ce PDF ne contient presque pas de texte (scanné ?).");
    const seances = seancesSession(cours, state, state.now);
    if (!seances.length) throw new Error("Ajoute d'abord l'horaire et les dates de la session : Claude répartit le plan sur ces séances.");
    const chaps = state.chapitres.filter((c) => c.cours === cours.id).map((c) => ({ cle: c.id.split("__")[1], num: c.num, titre: c.titre }));
    imp.busy = "Claude lit le plan de cours…";
    ctx.rerender();
    const prompt = `Tu aides un étudiant à remplir le plan de cours de ${cours.id} (${cours.nom || ""}).
Séances du cours (id, date, jour, type) :
${seances.map((s) => `${s.id} · ${ymd(s.start)} · ${JOURS_LONGS[s.start.getDay()]} · ${s.type}`).join("\n")}
Chapitres déjà créés (clé, numéro, titre) : ${JSON.stringify(chaps)}
Plan de cours (texte du PDF) :
${texte.slice(0, 60000)}

Pour chaque séance, indique la matière prévue selon le plan de cours. Si elle correspond à un chapitre existant, donne sa clé ; sinon écris la matière en moins de 60 caractères (ex. « Ch. 8 — Applications », « Révision », « Examen partiel »). Laisse de côté une séance dont le plan ne dit rien.
Réponds seulement avec ce JSON :
{"seances":[{"id":"…","chapitre":"c7"|null,"matiere":"…"|null}]}`;
    const out = await ctx.sample.json(prompt, { modelTier: "default" });
    const parId = new Map(seances.map((s) => [s.id, s]));
    const cles = new Set(chaps.map((c) => c.cle));
    let n = 0;
    for (const r of out?.seances || []) {
      const s = parId.get(r?.id);
      if (!s) continue;
      const chapitre = cles.has(r.chapitre) ? r.chapitre : null;
      const matiere = chapitre ? null : String(r.matiere || "").slice(0, 80).trim() || null;
      if (!chapitre && !matiere) continue;
      const doc = docPlan(cours, s, { chapitre, matiere });
      if (doc) { await ctx.store.set(`plansCours/${s.id}`, doc); n++; }
    }
    ctx.importPlan = null;
    toast(n ? `${n} séance${n > 1 ? "s" : ""} remplie${n > 1 ? "s" : ""} d'après le plan de cours. Corrige au besoin.` : "Claude n'a rien trouvé à placer dans ce plan de cours.", n ? "" : "bad");
  } catch (e) {
    imp.busy = "";
    imp.error = e.message || String(e.code || e);
  }
  ctx.rerender();
}
