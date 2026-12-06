// Vue semaine : grille lundi → dimanche, blocs de l'agenda SchoolDashboard.
import { h, icon, bar, box, toast } from "../ui.js";
import { addDays, sameDay, heure, duree, jourCourt, JOURS, JOURS_LONGS, MOIS_LONGS, semaineSession, depuis, ymd } from "../dates.js";
import { lanes, visibleEnd, proportion, minutesFaites, minutesPrevues, estBloc, marque, objectifsDuChapitre, maitrises, dateEcheance, LIBELLE_ECHEANCE } from "../model.js";
import { messageErreur } from "../agenda.js";
import { renderDemande } from "./demande.js";
import { NOTES, libelleNote } from "../revision.js";
import { echeanceLiee, evenementModifiable } from "./evenement.js";
import { demarrer, minutesAuY, aMinutes } from "../glisser.js";
import { cleCategorie, ecartCategorie, dureeProposee, pct } from "../projets.js";
import { nomTag, nomCategorie, evenements } from "./projets.js";
import { renderAPlanifier } from "./aplanifier.js";
import { objTagId, compactObj } from "../tag.js";
import { SEL, elSeance, seancesDuJour, idsDecales, detailsSeance, legendeSeances } from "./horaire.js";

const HOUR_PX = 46;
const HOUR_PX_JOUR = 54;
/** Hauteur d'une heure de la grille affichée (semaine ou jour). */
let PX = HOUR_PX;
const TYPE_LABEL = { examen: "Examen", remise: "Remise", labo: "Labo", etude: "Étude", tp: "Tâche / projet", autre: "Autre" };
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

/** En-tête commun du calendrier : titre, fraîcheur, navigation et sélecteur de vue. */
export function entete(ctx, titre, sub, { nav = true } = {}) {
  const { state } = ctx;
  const VUES = [["jour", "Jour"], ["semaine", "Semaine"], ["mois", "Mois"], ["agenda", "Agenda"]];
  const LIB = { jour: "Jour", semaine: "Semaine", mois: "Mois" };
  return h("header", { class: "top" },
    h("h1", { class: "cap" }, titre),
    sub ? h("span", { class: "sub" }, sub) : null,
    h("span", { class: "spacer" }),
    freshness(state),
    h("button", { class: "btn icon", type: "button", title: "Actualiser l'agenda", "aria-label": "Actualiser l'agenda", onclick: () => ctx.refreshAgenda() }, icon("rafraichir")),
    nav
      ? h("div", { class: "btn-group" },
          h("button", { class: "btn icon", type: "button", "aria-label": `${LIB[ctx.vue]} précédent${ctx.vue === "semaine" ? "e" : ""}`, onclick: () => ctx.deplacerVue(-1) }, icon("gauche")),
          h("button", { class: "btn", type: "button", onclick: () => ctx.allerA(new Date()) }, "Aujourd'hui"),
          h("button", { class: "btn icon", type: "button", "aria-label": `${LIB[ctx.vue]} suivant${ctx.vue === "semaine" ? "e" : ""}`, onclick: () => ctx.deplacerVue(1) }, icon("droite")))
      : h("button", { class: "btn", type: "button", onclick: () => { ctx.allerA(new Date()); document.querySelector(".agenda-list")?.scrollTo?.(0, 0); } }, "Aujourd'hui"),
    h("div", { class: "seg", role: "group", "aria-label": "Vue du calendrier" },
      ...VUES.map(([k, l]) => h("button", { type: "button", class: ctx.vue === k ? "on" : "", "aria-pressed": ctx.vue === k ? "true" : "false", onclick: () => ctx.setVue(k) }, l))),
  );
}

/** Légende des couleurs, commune aux vues. */
export function legende(extra) {
  return h("div", { class: "legend" },
    ...["examen", "remise", "labo", "etude", "tp"].map((t) => h("span", null, h("i", { class: `sw ${TYPE_CLASS[t]}` }), TYPE_LABEL[t])),
    h("span", { class: "spacer" }),
    ...(extra || []));
}

export function renderSemaine(ctx) {
  PX = HOUR_PX;
  const { state } = ctx;
  const lundi = ctx.semaine;
  const now = state.now;
  const jours = [...Array(7)].map((_, i) => addDays(lundi, i));
  const evs = state.weekEvents || [];
  const { titre, sub } = titreSemaine(ctx);

  const top = entete(ctx, titre, sub);

  const legend = legende([
    h("span", { class: "muted" }, "Blocs d'étude :"),
    h("span", null, h("i", { class: "sw st-planifie" }), "planifié"),
    h("span", null, h("i", { class: "sw st-complet" }), "complété"),
    h("span", null, h("i", { class: "sw st-partiel" }), "partiel"),
    h("span", null, h("i", { class: "sw st-depasse" }), "dépassé"),
    ...legendeSeances(state),
  ]);

  const { hMin, heures } = plageHoraire(evs);

  const head = h("div", { class: "cal-head" },
    h("div", { class: "gutter" }),
    ...jours.map((d) => h("div", { class: `dh ${sameDay(d, now) ? "today" : ""}` }, JOURS[d.getDay()].replace(".", "").toUpperCase(), h("b", null, d.getDate()))),
  );

  const allday = h("div", { class: "cal-allday" },
    h("div", { class: "gutter lbl" }, "journée"),
    ...jours.map((d) => h("div", { class: "ad" }, ...pillsJournee(ctx, evs, d))),
  );

  const hoursCol = h("div", { class: "hours" }, ...heures.map((hh) => h("div", null, `${hh} h`)));
  const cols = jours.map((d) => colonne(ctx, d, evs, hMin, heures.length));
  const body = h("div", { class: "cal-body" }, hoursCol, ...cols);
  const scroller = h("div", { class: "cal-scroll", id: "cal-scroll" }, body);

  const cal = h("div", { class: `cal ${ctx.placement ? "placing" : ""}` }, h("div", { class: "cal-inner" }, head, allday, scroller));

  return h("section", { class: "main", "aria-label": "Semaine" }, top, ctx.placement ? bandePlacement(ctx) : legend, banner(ctx), cal);
}

/** Plage horaire : 8 h → minuit, élargie plus tôt si un événement commence avant 8 h. */
function plageHoraire(evs) {
  let hMin = 8, hMax = 24;
  for (const ev of evs) {
    if (ev.allDay) continue;
    hMin = Math.min(hMin, ev.start.getHours());
    const fin = visibleEnd(ev);
    hMax = Math.max(hMax, fin.getHours() + (fin.getMinutes() ? 1 : 0) + (sameDay(fin, ev.start) ? 0 : 24));
  }
  hMax = Math.min(hMax, 24);
  return { hMin, heures: [...Array(hMax - hMin)].map((_, i) => hMin + i) };
}

function pillsJournee(ctx, evs, d) {
  return evs.filter((ev) => ev.allDay && ev.start <= d && ev.end > d).map((ev) =>
    h("button", { class: `pill ${TYPE_CLASS[ev.type]} ${ctx.selection === ev.id ? "sel" : ""}`, type: "button", title: ev.titre, onclick: () => ctx.select(ev.id) },
      ev.type === "remise" ? `Remise · ${ev.titre.replace(/^Remise\s*[·:-]\s*/i, "")}` : ev.titre));
}

/** Colonne d'une journée : blocs, glisser pour créer, mode placement et ligne « maintenant ». */
function colonne(ctx, d, evs, hMin, nbHeures, opts = {}) {
  const now = ctx.state.now;
  const dayEvs = evs.filter((ev) => !ev.allDay && sameDay(ev.start, d));
  const lay = lanes(dayEvs);
  const seances = seancesDuJour(ctx.state, d);
  const decales = idsDecales(dayEvs, seances);
  const col = h("div", { class: `day ${sameDay(d, now) ? "today" : ""}`, style: { height: `${nbHeures * PX}px` }, "data-jour": ymd(d) });
  if (ctx.placement) {
    col.addEventListener("pointermove", (e) => survoler(ctx, col, e, hMin));
    col.addEventListener("click", (e) => { e.stopPropagation(); e.preventDefault(); survoler(ctx, col, e, hMin); poserBloc(ctx); }, true);
  } else if (ctx.agenda?.calendarId) {
    col.title = "Glisser pour créer un événement";
    col.addEventListener("pointerdown", (e) => {
      if (e.target !== col) return;
      demarrer(e, "creer", { ctx, hMin, heurePx: PX, col, fini: (r) => r && ctx.openNewEventForm(r.debut, r.fin) });
    });
  }
  for (const s of seances) col.appendChild(elSeance(ctx, s, hMin, PX));
  for (const ev of dayEvs) col.appendChild(bloc(ctx, ev, lay.get(ev.id), hMin, opts.riche, decales.has(ev.id)));
  if (ctx.placement?.survol?.jour === ymd(d)) col.appendChild(fantome(ctx, hMin));
  if (sameDay(d, now)) {
    const m = (now.getHours() - hMin) * 60 + now.getMinutes();
    if (m >= 0 && m <= nbHeures * 60) col.appendChild(h("div", { class: "now", style: { top: `${(m / 60) * PX}px` } }));
  }
  return col;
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

function bloc(ctx, ev, lay, hMin, riche, decale) {
  const top = ((ev.start.getHours() - hMin) * 60 + ev.start.getMinutes()) / 60 * PX;
  const finVue = visibleEnd(ev);
  const hauteur = Math.max(22, ((finVue - ev.start) / 3600000) * PX - 2);
  const w = 100 / (lay?.cols || 1);
  const cls = ["ev", TYPE_CLASS[ev.type]];
  if (estBloc(ev)) cls.push(`st-${ev.statut || "planifie"}`);
  if (ev.tache) cls.push("tache");
  if (decale) cls.push("decale");
  if (ctx.selection === ev.id) cls.push("sel");
  // Un bloc qui chevauche une séance de cours est décalé pour que la séance reste visible (§12.1).
  const marge = decale && !(lay?.col) ? 22 : 3;
  const style = { top: `${top}px`, height: `${hauteur}px`, left: `calc(${(lay?.col || 0) * w}% + ${marge}px)`, width: `calc(${w}% - ${marge + 3}px)` };
  const attrs = { class: cls.join(" "), type: "button", style, "data-ev": ev.id, onclick: () => { if (!ctx.ignorerClic) ctx.select(ev.id, estBloc(ev)); } };
  const mobile = !ctx.placement && ctx.agenda?.calendarId && evenementModifiable(ev) && !echeanceLiee(ctx.state, ev) && sameDay(ev.start, new Date(ev.end - 1));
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
    ev.cours || ev.tagCat ? h("span", { class: "tag" }, ev.cours || nomTag(ctx.state, ev.tagCat)) : null,
    ev.statut === "complet" ? h("span", { class: "st-ic", "aria-label": "complété" }, "✓") : null,
    ev.statut === "partiel" ? h("span", { class: "st-ic" }, `${Math.round(proportion(ev) * 100)} %`) : null,
    riche ? contenuRiche(ctx, ev, hauteur) : null,
  );
  if (riche) el.classList.add("riche");
  if (ev.statut === "depasse" && ev.fin > ev.end) {
    const over = ((ev.fin - ev.end) / 3600000) * PX;
    el.appendChild(h("span", { class: "over", style: { height: `${over}px` } }, `+${duree((ev.fin - ev.end) / 60000)}`));
  }
  if (mobile) {
    const geste = (e, mode) => demarrer(e, mode, { ctx, ev, hMin, heurePx: PX, col: () => el.parentElement, el, fini: (r) => ctx.deplacerEvenement(ev, r.debut, r.fin) });
    el.addEventListener("pointerdown", (e) => { if (!e.target.closest(".rz")) geste(e, "deplacer"); });
    const rz = h("span", { class: "rz", title: "Étirer pour changer la durée", "aria-hidden": "true" });
    rz.addEventListener("pointerdown", (e) => geste(e, "etirer"));
    el.appendChild(rz);
  }
  if (!el.title) el.title = ev.titre;
  el.setAttribute("aria-label", `${TYPE_LABEL[ev.type]} ${ev.titre}, ${jourCourt(ev.start)} ${meta.join(", ")}${estBloc(ev) ? `, ${STATUT_LABEL[ev.statut] || ""}` : ""}`);
  return el;
}

/** Vue Jour : objectifs (étude) ou sous-tâches visées (tâche), ● fait, ○ à faire. */
function contenuRiche(ctx, ev, hauteur) {
  const { state } = ctx;
  let items = [];
  if (ev.type === "etude") {
    const fait = marque(ev);
    items = ev.objIds.map((id) => state.objectifs.find((o) => o.id === id)).filter(Boolean).map((o) => ({ texte: o.texte, ok: fait || o.statut === "maitrise" }));
  } else if (ev.tache) {
    const t = state.taches.find((x) => x.id === ev.tache);
    const vises = (ev.note || "").split("\n").filter((l) => l.startsWith("• ")).map((l) => l.slice(2).trim());
    const sous = (t?.sousTaches || []).filter((s) => !vises.length || vises.includes(s.texte));
    items = sous.map((s) => ({ texte: s.texte, ok: !!s.fait }));
  }
  const place = Math.floor((hauteur - 44) / 17);
  if (!items.length || place < 1) return null;
  const vus = items.slice(0, place);
  return h("ul", { class: "ev-items" },
    ...vus.map((x) => h("li", { class: x.ok ? "ok" : "" }, x.texte)),
    items.length > vus.length ? h("li", { class: "plus" }, `+ ${items.length - vus.length}`) : null);
}

/* ------------------------------------------------------------ vue jour */

export function renderJour(ctx) {
  PX = HOUR_PX_JOUR;
  const { state } = ctx;
  const d = ctx.jour;
  const now = state.now;
  const evs = (state.weekEvents || []).filter((ev) => ev.allDay ? ev.start <= d && ev.end > d : sameDay(ev.start, d));
  const blocs = evs.filter((ev) => estBloc(ev) && !ev.allDay);
  const prevu = blocs.reduce((s, e) => s + minutesPrevues(e), 0);
  const fait = blocs.reduce((s, e) => s + minutesFaites(e), 0);
  const debut = state.cours.map((c) => c.debutSession).filter(Boolean).sort()[0];
  const n = semaineSession(debut, d);
  const titre = `${JOURS_LONGS[d.getDay()]} ${d.getDate()} ${MOIS_LONGS[d.getMonth()]}`;
  const top = entete(ctx, titre, `${d.getFullYear()}${n && n > 0 ? ` · semaine ${n} de la session` : ""}`);
  const legend = legende([...legendeSeances(state), blocs.length ? h("span", { class: "muted" }, `${duree(prevu)} prévues${fait ? ` · ${duree(fait)} faite${fait >= 120 ? "s" : ""}` : ""}`) : null]);
  const { hMin, heures } = plageHoraire(evs);
  const journee = pillsJournee(ctx, evs, d);
  const grille = h("div", { class: "jour-grid" },
    h("div", { class: "cal-allday jour" }, h("div", { class: "gutter lbl" }, "journée"), h("div", { class: "ad row wrap" }, ...journee)),
    h("div", { class: "cal-scroll", id: "cal-scroll" },
      h("div", { class: "cal-body jour", "--hour": `${PX}px` },
        h("div", { class: "hours" }, ...heures.map((hh) => h("div", null, `${hh} h`))),
        colonne(ctx, d, evs, hMin, heures.length, { riche: true }))));
  const cote = h("aside", { class: "jour-side", "aria-label": "À planifier" }, renderAPlanifier(ctx, { jours: 7 }));
  return h("section", { class: "main", "aria-label": "Jour" }, top, ctx.placement ? bandePlacement(ctx) : legend, banner(ctx),
    h("div", { class: `cal jour-wrap ${ctx.placement ? "placing" : ""}` }, grille, ctx.placement ? null : cote));
}

/* ------------------------------------------------------------ popover */

export function renderPopover(ctx) {
  const ev = tousEvenements(ctx.state).find((e) => e.id === ctx.popover);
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
      if (k === "complet" && f.fin > hhmm(ev.end)) f.fin = hhmm(ev.end);
      ctx.rerender();
    } }, h("b", null, ic), label);

  const pop = h("div", { class: "pop", role: "dialog", "aria-label": "Comment ça s'est passé ?", id: "pop" },
    h("div", { class: "row between" }, h("h4", null, "Comment ça s'est passé ?"),
      h("button", { class: "btn icon ghost", type: "button", title: "Modifier le bloc", "aria-label": "Modifier le bloc", onclick: () => ctx.openEventForm(ev.id) }, icon("crayon"))),
    h("div", { class: "muted small" }, `${ev.titre} · ${jourCourt(ev.start)} · ${heure(ev.start)} – ${heure(ev.end)}`),
    h("div", { class: "opts" }, opt("complet", "✓", "Complété"), opt("partiel", "½", "Partiel"), opt("depasse", "+", "Dépassé")),
    h("label", { class: "row", for: "pop-fin" }, h("span", { class: "muted" }, f.statut === "partiel" ? "Arrêté à" : "Fini à"),
      h("input", { type: "time", id: "pop-fin", class: "input time", value: f.fin, step: 300, oninput: (e) => (f.fin = e.target.value) }),
      f.statut === "complet" ? h("span", { class: "muted small" }, "plus tôt si c'est le cas") : null),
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
    prevuMin: Math.round(minutesPrevues(ev)),
  };
  if (ev.echeance) doc.echeance = ev.echeance;
  if (ev.tagCat) doc.tag = ev.tagCat;
  if (ev.tache) { doc.tache = ev.tache; doc.projet = ev.projet; }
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
  // Complété plus tôt que prévu : la fin réelle compte pour l'écart prévu / réel.
  if (f.statut === "complet" && /^\d{2}:\d{2}$/.test(f.fin || "") && f.fin < hhmm(ev.end) && f.fin > hhmm(ev.start)) tag.fin = f.fin;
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
      const t = ev.tache && ctx.state.taches.find((x) => x.id === ev.tache);
      if (t && (t.statut || "afaire") === "afaire") await ctx.store.update(`taches/${t.id}`, { statut: "encours" }).catch(() => {});
    }
  }
  ctx.saving = false;
  ctx.closePopover();
  toast(f.statut === "planifie" ? "État effacé." : `Bloc marqué ${STATUT_LABEL[f.statut].toLowerCase()}.`);
}

/* ------------------------------------------------------------ panneau droit */

export function renderPanel(ctx) {
  const tab = ctx.panelTab || "details";
  const ev = tousEvenements(ctx.state).find((e) => e.id === ctx.selection);
  return h("aside", { class: "panel", "aria-label": "Panneau" },
    h("div", { class: "ptop" },
      h("button", { class: `tab ${tab === "details" ? "on" : ""}`, type: "button", onclick: () => ctx.setPanelTab("details") }, "Détails"),
      h("button", { class: `tab ${tab === "semaine" ? "on" : ""}`, type: "button", onclick: () => ctx.setPanelTab("semaine") }, "Cette semaine"),
    ),
    h("div", { class: "pbody" }, tab === "details" && ctx.selection?.startsWith(SEL) ? detailsSeance(ctx) : tab === "details" && ev ? details(ctx, ev) : tab === "details" ? h("p", { class: "muted" }, "Choisis un bloc dans le calendrier pour voir ses détails.") : resumeSemaine(ctx)),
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
      !ev.cours && ev.tagCat ? [h("dt", null, "Tag"), h("dd", null, nomTag(state, ev.tagCat))] : null,
      ev.tache ? (() => {
        const t = state.taches.find((x) => x.id === ev.tache);
        const p = state.projets.find((x) => x.id === ev.projet);
        return [h("dt", null, "Tâche"), h("dd", null, t || p ? h("a", { class: "link", href: `#p-${ev.projet}`, onclick: () => (ctx.tacheSel = ev.tache) }, `${t?.titre || "?"}${p ? ` · ${p.titre}` : ""}`) : h("span", { class: "muted" }, "tâche supprimée"))];
      })() : null,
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

/** Onglet « Cette semaine » : totaux, puis l'aide à la planification (même bloc que la vue Jour). */
function resumeSemaine(ctx) {
  const evs = (ctx.state.weekEvents || []).filter((e) => !e.allDay);
  const etude = evs.filter((e) => e.type === "etude");
  const tp = evs.filter((e) => e.type === "tp");
  const plan = etude.reduce((s, e) => s + minutesPrevues(e), 0);
  const fait = etude.reduce((s, e) => s + minutesFaites(e), 0);
  const taches = tp.reduce((s, e) => s + minutesPrevues(e), 0);
  const morceaux = [`${duree(plan)} d'étude planifiée`, fait ? `${duree(fait)} faite${fait >= 120 ? "s" : ""}` : null, taches ? `${duree(taches)} de tâches` : null].filter(Boolean);
  return [
    h("div", { class: "muted small" }, morceaux.join(" · ")),
    renderAPlanifier(ctx, { jours: 7 }),
  ];
}

/** Tous les événements chargés (semaine, mois, horizon), sans doublon. */
export function tousEvenements(state) {
  const vus = new Map();
  for (const e of [...(state.horizonEvents || []), ...(state.moisEvents || []), ...(state.weekEvents || [])]) vus.set(e.id, e);
  return [...vus.values()];
}

export { TYPE_CLASS, TYPE_LABEL, ymd };

/* ------------------------------------------------------------ placer un bloc de tâche */

/**
 * Cible du placement : une tâche (bloc violet) ou un chapitre à étudier pour une échéance (bloc d'étude).
 * Renvoie { pl, titre, sousTitre, cat, cls, t?, p?, ech? } ou null.
 */
function cible(ctx) {
  const pl = ctx.placement;
  if (!pl) return null;
  const { state } = ctx;
  if (pl.etude) {
    const ech = state.echeances.find((e) => e.id === pl.etude.echId);
    if (!ech) return null;
    return { pl, ech, titre: pl.etude.titre, sousTitre: ech.titre, cat: ech.cours, cls: "etude", couleur: "var(--c-etude)" };
  }
  const t = state.taches.find((x) => x.id === pl.tacheId);
  const p = t && state.projets.find((x) => x.id === t.projet);
  return t && p ? { pl, t, p, titre: t.titre, sousTitre: p.titre, cat: p.cours || nomTag(state, p.tag || ""), cls: "tp tache", couleur: "var(--c-tp)" } : null;
}

/** Plage du bloc fantôme d'après la case survolée. */
function plagePlacement(pl) {
  if (!pl.survol) return null;
  const [y, m, d] = pl.survol.jour.split("-").map(Number);
  const jour = new Date(y, m - 1, d);
  const debutMin = Math.max(0, Math.min(pl.survol.min, 24 * 60 - pl.minutes));
  const debut = aMinutes(jour, debutMin);
  return { debut, fin: new Date(debut.getTime() + pl.minutes * 60000) };
}

function bandePlacement(ctx) {
  const x = cible(ctx);
  if (!x) return null;
  return h("div", { class: `placer ${x.pl.etude ? "etude" : ""}`, role: "status" },
    h("span", { class: `ghostsw ${x.pl.etude ? "etude" : ""}`, "aria-hidden": "true" }),
    h("span", null, x.pl.etude ? "Bloc d'étude : " : "Placer un bloc pour ", h("b", null, x.titre), h("span", { class: "muted" }, ` · ${x.sousTitre}`)),
    h("span", { class: "chip mono" }, duree(x.pl.minutes)),
    h("span", { class: "muted small hide-s" }, "Clique sur une case pour le poser · tu pourras l'étirer ensuite"),
    h("span", { class: "spacer" }),
    h("button", { class: "btn", type: "button", onclick: () => ctx.annulerPlacement() }, "Annuler ", h("span", { class: "muted mono kbd" }, "Échap")));
}

function fantome(ctx, hMin) {
  const x = cible(ctx);
  const r = x && plagePlacement(x.pl);
  if (!r) return null;
  const el = h("div", { class: `ev ${x.cls} ghost-pl ${x.pl.etude ? "etude-pl" : ""}`, id: "pl-ghost", "aria-hidden": "true" },
    h("span", { class: "t" }, x.titre), h("span", { class: "m" }), h("span", { class: "tag" }, x.cat));
  placerFantome(el, r, hMin);
  return el;
}

function placerFantome(el, r, hMin) {
  el.style.top = `${((r.debut.getHours() - hMin) * 60 + r.debut.getMinutes()) / 60 * PX}px`;
  el.style.height = `${Math.max(18, ((r.fin - r.debut) / 3600000) * PX - 2)}px`;
  el.querySelector(".m").textContent = `${heure(r.debut)} – ${heure(r.fin)}`;
}

const quandTexte = (r) => {
  const s = `${JOURS_LONGS[r.debut.getDay()]} ${r.debut.getDate()} ${MOIS_LONGS[r.debut.getMonth()]} · ${heure(r.debut)} – ${heure(r.fin)}`;
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/** Le fantôme suit la souris sans re-rendre toute la page. */
function survoler(ctx, col, e, hMin) {
  const pl = ctx.placement;
  if (!pl) return;
  const min = minutesAuY(e.clientY - col.getBoundingClientRect().top, hMin, PX);
  const survol = { jour: col.dataset.jour, min };
  if (pl.survol && pl.survol.jour === survol.jour && pl.survol.min === survol.min) return;
  pl.survol = survol;
  const r = plagePlacement(pl);
  let el = document.getElementById("pl-ghost");
  if (!el) { el = fantome(ctx, hMin); if (!el) return; }
  if (el.parentElement !== col) col.appendChild(el);
  placerFantome(el, r, hMin);
  const q = document.getElementById("pl-quand");
  if (q) q.textContent = quandTexte(r);
}

/** Balise et note du bloc à créer. */
export function blocAPoser(x, sousChoisies = []) {
  if (x.pl.etude) {
    const tag = { type: "etude", cours: x.ech.cours, obj: compactObj(x.pl.etude.objIds.map(objTagId)), echeance: objTagId(x.ech.id), statut: "planifie" };
    return { titre: x.titre, tag, note: "" };
  }
  const { t, p } = x;
  const tag = { type: "tp", statut: "planifie", projet: p.id, tache: t.id.slice(p.id.length + 2) };
  if (p.cours) tag.cours = p.cours; else if (p.tag) tag.tag = p.tag;
  const sous = sousChoisies.map((s) => `• ${s.texte}`);
  return { titre: t.titre, tag, note: sous.length ? `Sous-tâches visées :\n${sous.join("\n")}` : "" };
}

async function poserBloc(ctx) {
  const x = cible(ctx);
  if (!x || x.pl.saving) return;
  const r = plagePlacement(x.pl);
  if (!r) return;
  const { pl } = x;
  const sous = x.t ? (x.t.sousTaches || []).filter((s, i) => pl.sous.has(i)) : [];
  const { titre, tag, note } = blocAPoser(x, sous);
  pl.saving = true;
  ctx.rerender();
  try {
    const res = await ctx.agenda.creer({ titre, tag, note, debut: r.debut, fin: r.fin });
    ctx.placement = null;
    ctx.selection = res.id || res.event?.id || null;
    ctx.panelTab = "details";
    toast(`Bloc posé pour « ${titre} ». Tu peux l'étirer ou le déplacer.`);
  } catch (e) {
    pl.saving = false;
    toast(messageErreur(e), "bad");
  }
  ctx.rerender();
}

export function renderPlacementPanel(ctx) {
  const x = cible(ctx);
  if (!x) return null;
  const { pl } = x;
  const { state } = ctx;
  const r = plagePlacement(pl);
  const regler = (d) => { pl.minutes = Math.max(15, Math.min(12 * 60, pl.minutes + d)); ctx.rerender(); };
  let note, cartes;
  if (pl.etude) {
    const objs = pl.etude.objIds.map((id) => state.objectifs.find((o) => o.id === id)).filter(Boolean);
    note = `Il reste ${duree(pl.etude.aPlanifierMin)} à planifier sur ce chapitre avant « ${x.ech.titre} ».`;
    const deja = tousEvenements(state).filter((e) => e.type === "etude" && e.statut === "planifie" && e.end > state.now && e.objIds.some((id) => pl.etude.objIds.includes(id))).sort((a, b) => a.start - b.start);
    cartes = [
      objs.length ? h("div", { class: "card" }, h("h3", null, "Objectifs visés"), ...objs.map((o) => h("div", { class: "obj" }, box(o.statut), h("span", null, o.texte)))) : null,
      h("div", { class: "card" }, h("h3", null, "Déjà planifié"),
        deja.length ? deja.map((e) => h("div", { class: "obj" }, h("span", { class: "dot", style: { background: "var(--c-etude)", marginTop: "7px" } }), `${JOURS[e.start.getDay()]} ${e.start.getDate()} · ${heure(e.start)} – ${heure(e.end)}`))
          : h("div", { class: "muted small" }, "Aucun autre bloc.")),
    ];
  } else {
    const { t, p } = x;
    const cle = cleCategorie(p);
    const ec = ecartCategorie(cle, state.seances, state.ecarts);
    note = ec.valeur ? `Temps restant sur la tâche, avec ton écart en ${nomCategorie(state, cle)} (${pct(ec.valeur)}).` : "Temps restant sur la tâche.";
    const sous = (t.sousTaches || []).map((s, i) => ({ ...s, i })).filter((s) => !s.fait);
    const deja = evenements(state).filter((e) => e.tache === t.id && e.statut === "planifie" && e.end > state.now).sort((a, b) => a.start - b.start);
    cartes = [
      sous.length ? h("div", { class: "card" }, h("h3", null, "Sous-tâches visées ", h("span", { class: "opt-l" }, "· optionnel")),
        ...sous.map((s) => h("label", { class: "check" },
          h("input", { type: "checkbox", id: `pl-s-${s.i}`, checked: pl.sous.has(s.i), onchange: (e) => (e.target.checked ? pl.sous.add(s.i) : pl.sous.delete(s.i)) }),
          h("span", null, s.texte)))) : null,
      h("div", { class: "card" }, h("h3", null, "Déjà planifié"),
        deja.length ? deja.map((e) => h("div", { class: "obj" }, h("span", { class: "dot", style: { background: "var(--c-tp)", marginTop: "7px" } }), `${JOURS[e.start.getDay()]} ${e.start.getDate()} · ${heure(e.start)} – ${heure(e.end)}`))
          : h("div", { class: "muted small" }, "Aucun autre bloc.")),
    ];
  }
  return h("aside", { class: "panel", "aria-label": "Nouveau bloc" },
    h("div", { class: "ptop" }, h("span", { class: "ptitle" }, pl.etude ? "Nouveau bloc d'étude" : "Nouveau bloc")),
    h("div", { class: "pbody" },
      h("div", null, h("span", { class: "chip" }, h("span", { class: "dot", style: { background: x.couleur } }), x.sousTitre),
        h("h2", { class: "mt" }, x.titre),
        h("div", { class: "muted small", id: "pl-quand" }, r ? quandTexte(r) : "Choisis une case dans le calendrier.")),
      h("div", { class: "card" }, h("h3", null, "Durée"),
        h("div", { class: "row" },
          h("button", { class: "btn icon", type: "button", "aria-label": "Raccourcir de 15 min", onclick: () => regler(-15) }, "−"),
          h("span", { class: "serif adj" }, duree(pl.minutes)),
          h("button", { class: "btn icon", type: "button", "aria-label": "Allonger de 15 min", onclick: () => regler(15) }, "+")),
        h("p", { class: "muted small" }, note)),
      ...cartes,
      pl.saving ? h("div", { class: "muted small" }, "Création du bloc…") : null));
}

/** Durée proposée au début du placement. */
export function dureePlacement(ctx, t) {
  const p = ctx.state.projets.find((x) => x.id === t.projet);
  const ec = ecartCategorie(cleCategorie(p), ctx.state.seances, ctx.state.ecarts);
  return dureeProposee(t, ctx.state.seances, ec.valeur);
}
