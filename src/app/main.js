// Point d'entrée : capacités, état, navigation et rendu.
import { h, icon, toast } from "./ui.js";
import { addDays, startOfWeek, startOfDay } from "./dates.js";
import { Agenda, estRefus } from "./agenda.js";
import { Store } from "./store.js";
import { renderPopover, renderPlacementPanel, dureePlacement } from "./views/semaine.js";
import { renderCalendrier, renderCalendrierPanel, grilleMois } from "./views/calendrier.js";
import { renderProjets, renderProjet, renderTachePanel, renderProjetForm, renderTacheForm } from "./views/projets.js";
import { renderEstimations, renderEstimationPanel } from "./views/estimations.js";
import { COLLECTIONS } from "./store.js";
import { renderApercu, renderCours } from "./views/cours.js";
import { renderEcheances, renderEcheancePanel } from "./views/echeances.js";
import { renderCoursForm, renderEcheanceForm } from "./views/forms.js";
import { renderConnaissances, nouveauFlow } from "./views/connaissances.js";
import { renderAujourdhui } from "./views/aujourdhui.js";
import { renderMaSemaine } from "./views/masemaine.js";
import { renderNoteElement, renderElementForm, renderPhasesForm } from "./views/plan.js";
import { renderEvenementForm } from "./views/evenement.js";
import { messageErreur } from "./agenda.js";

const root = document.getElementById("app");
document.documentElement.lang ||= "fr"; // césure française des titres de blocs

const state = {
  now: new Date(),
  cours: [], chapitres: [], objectifs: [], echeances: [], sources: [], seances: [],
  projets: [], tags: [], taches: [], ecarts: [], plansCours: [], plan: [], capacite: [],
  dbReady: false, dbError: null,
  weekEvents: [], horizonEvents: [], weekCurrentEvents: [], moisEvents: [],
  agendaLoading: true, agendaError: null, agendaStoredAt: null, agendaRevalidating: false,
};

const ctx = {
  state,
  route: { page: "aujourdhui" },
  jaugeSel: null,
  planSemaine: null,
  noteItem: null,
  noteForm: null,
  capEdit: null,
  semaine: startOfWeek(new Date()),
  vue: ["jour", "semaine", "mois", "agenda"].includes(memo("sd.vue")) ? memo("sd.vue") : "semaine",
  jour: startOfDay(new Date()),
  mois: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  moisJour: null,
  agendaFiltre: "tout",
  coursReplies: !!memo("sd.coursReplies"),
  selection: null,
  popover: null,
  popForm: null,
  panelTab: "details",
  drawer: null,
  drawerCours: null,
  form: null,
  flow: null,
  saving: false,
  agenda: null,
  store: null,
  sample: null,
  assets: null,
  userName: "",

  rerender: () => schedule(),
  go(hash, opts = {}) {
    if (opts.selection !== undefined) this.selection = opts.selection;
    if (opts.semaine) this.allerA(opts.semaine, true);
    if (location.hash !== `#${hash}`) location.hash = hash;
    else route();
  },
  setSemaine(d, silent) {
    const lundi = startOfWeek(d);
    if (+lundi === +this.semaine) return silent || schedule();
    this.semaine = lundi;
    this.popover = null;
    watchWeek();
    if (!silent) schedule();
  },
  /** Vue du calendrier : jour, semaine, mois ou agenda (préférence locale). */
  setVue(v) {
    if (this.vue === v) return;
    this.vue = v;
    memo("sd.vue", v);
    this.popover = null;
    if (v === "mois") { this.moisJour ||= this.jour; watchMois(); }
    schedule();
  },
  /** Ancre toutes les échelles sur la date d. */
  allerA(d, silent) {
    this.jour = startOfDay(d);
    const premier = new Date(d.getFullYear(), d.getMonth(), 1);
    const autreMois = +premier !== +this.mois;
    this.mois = premier;
    if (this.vue === "mois") this.moisJour = this.jour;
    this.setSemaine(d, true);
    if (autreMois) watchMois();
    if (!silent) schedule();
  },
  deplacerVue(n) {
    if (this.vue === "jour") this.allerA(addDays(this.jour, n));
    else if (this.vue === "mois") {
      this.allerA(new Date(this.mois.getFullYear(), this.mois.getMonth() + n, 1));
    } else this.allerA(addDays(this.semaine, 7 * n));
  },
  /** Mode placement pour un chapitre à étudier (étude à planifier d'une échéance). */
  planifierEtude(ech, c) {
    if (!this.agenda?.calendarId) return toast("L'agenda n'est pas disponible dans cette vue.", "bad");
    const ouverts = c.objIds.filter((id) => state.objectifs.find((o) => o.id === id)?.statut !== "maitrise");
    const minutes = Math.max(30, Math.min(120, Math.round(c.aPlanifierMin / 15) * 15));
    this.placement = { etude: { echId: ech.id, chapitre: c.chapitre, titre: c.titre, objIds: ouverts.length ? ouverts : c.objIds, aPlanifierMin: c.aPlanifierMin }, minutes, sous: new Set(), survol: null, saving: false };
    this.selection = null;
    this.popover = null;
    if (this.vue !== "jour") this.setVue("semaine");
    this.go("calendrier");
  },
  select(id, openPop) {
    this.selection = id;
    this.panelTab = "details";
    this.popover = openPop ? id : null;
    this.popForm = null;
    schedule();
  },
  openPopover(id) { this.popover = id; this.popForm = null; schedule(); },
  closePopover() { this.popover = null; this.popForm = null; schedule(); },
  setPanelTab(t) { this.panelTab = t; schedule(); },
  refreshAgenda() { if (this.agenda) { state.agendaRevalidating = true; this.agenda.rafraichir(); schedule(); } else boot(); },
  openCoursForm(sigle) { if (!this.store) return toast("La base du dashboard n'est pas disponible dans cette vue.", "bad"); this.drawer = "cours"; this.editId = sigle || null; this.form = null; this.confirm = false; schedule(); },
  openEcheanceForm(sigle, echId, prefill) { if (!this.store) return toast("La base du dashboard n'est pas disponible dans cette vue.", "bad"); this.drawer = "echeance"; this.drawerCours = sigle || null; this.editId = echId || null; this.nouveau = null; this.form = prefill || null; this.confirm = false; schedule(); },
  openEventForm(id) { if (!this.agenda?.calendarId) return toast("L'agenda n'est pas disponible dans cette vue.", "bad"); this.popover = null; this.popForm = null; this.drawer = "evenement"; this.editId = id; this.nouveau = null; this.form = null; this.confirm = false; schedule(); },
  openNewEventForm(debut, fin) {
    if (!this.agenda?.calendarId) return toast("L'agenda n'est pas disponible dans cette vue.", "bad");
    this.popover = null; this.popForm = null; this.drawer = "evenement"; this.editId = null; this.nouveau = { debut, fin }; this.form = null; this.confirm = false; schedule();
  },
  /** Déplacement ou nouvelle durée par glisser : affichage immédiat, puis écriture dans l'agenda. */
  async deplacerEvenement(ev, debut, fin) {
    if (!debut || (+debut === +ev.start && +fin === +ev.end)) return schedule();
    const avant = { start: ev.start, end: ev.end };
    ev.start = debut; ev.end = fin;
    schedule();
    try {
      await this.agenda.majEvenement(ev, { debut, fin, allDay: false });
      await this.agenda.rafraichir();
    } catch (e) {
      Object.assign(ev, avant);
      schedule();
      toast(messageErreur(e), "bad");
    }
  },
  openProjetForm(id, prefill, focus) {
    if (!this.store) return toast("La base du dashboard n'est pas disponible dans cette vue.", "bad");
    this.drawer = "projet"; this.editId = id || null; this.prefill = prefill || null; this.form = null; this.confirm = false; schedule();
    if (focus) setTimeout(() => document.getElementById(focus)?.focus(), 30);
  },
  openTacheForm(projetId, tacheId, focus) {
    if (!this.store) return toast("La base du dashboard n'est pas disponible dans cette vue.", "bad");
    this.drawer = "tache"; this.drawerProjet = projetId; this.editId = tacheId || null; this.form = null; this.confirm = false;
    this.prefill = focus === "ft-resp-nom" ? { responsable: "__autre" } : null;
    schedule();
    if (focus) setTimeout(() => document.getElementById(focus)?.focus(), 30);
  },
  /** Mode placement : la semaine affiche un bloc fantôme qui suit la souris ; un clic le pose. */
  planifierBloc(tacheId, minutes) {
    const t = state.taches.find((x) => x.id === tacheId);
    if (!t) return;
    if (!this.agenda?.calendarId) return toast("L'agenda n'est pas disponible dans cette vue.", "bad");
    this.placement = { tacheId, minutes: minutes ? Math.max(15, Math.round(minutes / 15) * 15) : dureePlacement(this, t), sous: new Set(), survol: null, saving: false };
    this.selection = null;
    this.popover = null;
    if (this.vue !== "jour") this.setVue("semaine");
    this.go("calendrier");
  },
  annulerPlacement() { this.placement = null; schedule(); },
  openElementForm(id, prefill) { if (!this.store) return toast("La base du dashboard n'est pas disponible dans cette vue.", "bad"); this.drawer = "element"; this.editId = id || null; this.prefill = prefill || null; this.form = null; this.confirm = false; schedule(); },
  openPhasesForm(echId) { if (!this.store) return toast("La base du dashboard n'est pas disponible dans cette vue.", "bad"); this.drawer = "phases"; this.editId = echId; this.form = null; this.confirm = false; schedule(); },
  openConnaissances(sigle) { if (!this.store) return toast("La base du dashboard n'est pas disponible dans cette vue.", "bad"); this.drawer = "connaissances"; this.drawerCours = sigle || null; this.flow = nouveauFlow(sigle); schedule(); },
  closeDrawer() { this.drawer = null; this.prefill = null; this.nouveau = null; this.form = null; this.flow = null; this.saving = false; this.editId = null; this.confirm = false; schedule(); },
};

/* ------------------------------------------------------------ routes (#calendrier, #cours, #c-MAT-1900, #echeances) ; #semaine reste accepté */

function route() {
  const hash = location.hash.slice(1);
  const avant = ctx.route.page;
  if (hash.startsWith("c-")) ctx.route = { page: "cours1", sigle: hash.slice(2) };
  else if (hash.startsWith("p-")) ctx.route = { page: "projet", id: decodeURIComponent(hash.slice(2)) };
  else if (hash === "ma-semaine") ctx.route = { page: "masemaine" };
  else if (hash === "calendrier" || hash === "semaine") ctx.route = { page: "semaine" };
  else if (hash === "projets") ctx.route = { page: "projets" };
  else if (hash === "estimations") ctx.route = { page: "estimations" };
  else if (hash === "cours") ctx.route = { page: "cours" };
  else if (hash === "echeances") ctx.route = { page: "echeances" };
  else ctx.route = { page: "aujourdhui" };
  if (ctx.route.page !== "semaine") { ctx.popover = null; ctx.placement = null; }
  ctx.menuOuvert = false;
  if (ctx.route.page === "estimations" && avant !== "estimations") ctx.selection = null;
  schedule();
  document.querySelector(".content")?.scrollTo?.(0, 0);
}
window.addEventListener("hashchange", route);

/* ------------------------------------------------------------ rendu */

let pending = false;
function schedule() {
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => {
    pending = false;
    // Pendant un glissement, le DOM de la grille est manipulé à la main : on rend après.
    if (ctx.dragging) return setTimeout(schedule, 120);
    render();
  });
}

function sidebar() {
  const p = ctx.route.page;
  const lien = (hash, ic, label, on) => h("a", { href: `#${hash}`, class: on ? "on" : "", "aria-current": on ? "page" : null }, icon(ic), h("span", null, label));
  const session = state.cours.find((c) => c.session)?.session;
  const replie = ctx.coursReplies;
  return h("aside", { class: `side ${ctx.menuOuvert ? "ouvert" : ""}`, id: "side" },
    h("div", { class: "brand" }, "Études"),
    h("nav", { class: "nav", "aria-label": "Navigation" },
      lien("aujourdhui", "aujourdhui", "Aujourd'hui", p === "aujourdhui"),
      lien("ma-semaine", "masemaine", "Ma semaine", p === "masemaine"),
      lien("calendrier", "calendrier", "Calendrier", p === "semaine"),
      lien("cours", "cours", "Cours", p === "cours"),
      lien("echeances", "echeances", "Échéances", p === "echeances"),
      lien("projets", "projets", "Projets", p === "projets" || p === "projet"),
      lien("estimations", "estimations", "Estimations", p === "estimations")),
    h("div", { class: "side-courses" },
      h("button", { class: `side-h ${replie ? "replie" : ""}`, type: "button", "aria-expanded": replie ? "false" : "true", onclick: () => { ctx.coursReplies = !replie; memo("sd.coursReplies", ctx.coursReplies ? "1" : ""); schedule(); } },
        session ? `Session ${session}` : "Cours", icon("chevron")),
      ...(replie ? [] : [...state.cours].sort((a, b) => (a.ordre ?? 0) - (b.ordre ?? 0) || a.id.localeCompare(b.id)).map((c) =>
        h("a", { href: `#c-${c.id}`, class: `course ${p === "cours1" && ctx.route.sigle === c.id ? "on" : ""}`, title: `${c.id} · ${c.nom}` },
          h("span", { class: "dot", style: { background: c.couleur || "var(--text-3)" } }), h("span", { class: "ell" }, c.nom || c.id), h("span", { class: "sig" }, c.id)))),
      ctx.store && !replie ? h("button", { class: "course add", type: "button", onclick: () => ctx.openCoursForm() }, icon("plus"), "Ajouter un cours") : null),
    ctx.userName ? h("div", { class: "me" }, h("span", { class: "avatar" }, ctx.userName.charAt(0).toUpperCase()), h("span", null, ctx.userName)) : null,
  );
}

const TITRES = { aujourdhui: "Aujourd'hui", masemaine: "Ma semaine", semaine: "Calendrier", cours: "Cours", cours1: "Cours", echeances: "Échéances", projets: "Projets", projet: "Projets", estimations: "Estimations" };

/** Écran étroit : barre du haut compacte, le menu ouvre la barre latérale par-dessus. */
function barreMobile() {
  const ouvert = !!ctx.menuOuvert;
  return h("header", { class: "mbar" },
    h("button", { class: "btn icon ghost", type: "button", "aria-label": "Menu", "aria-expanded": ouvert ? "true" : "false", "aria-controls": "side",
      onclick: () => { ctx.menuOuvert = !ouvert; schedule(); } }, icon("menu")),
    h("span", { class: "brand" }, "Études"),
    h("span", { class: "mbar-page" }, TITRES[ctx.route.page] || ""));
}

/**
 * Panneau droit en fenêtre étroite : il glisse par-dessus et s'ouvre de lui-même quand on choisit
 * quelque chose (bloc, échéance, tâche, jour du mois). Fermé, un bouton du haut le rouvre.
 */
function contenuPanneau() {
  const p = ctx.route.page;
  if (p === "semaine") return ctx.placement ? "placement" : ctx.popover ? "" : ctx.selection || (ctx.vue === "mois" && ctx.moisJour ? `j${+ctx.moisJour}` : "");
  if (p === "projet") return ctx.tacheSel || "";
  return ctx.selection || "";
}
function suivrePanneau() {
  const p = ctx.route.page, vue = p === "semaine" ? ctx.vue : "";
  const c = contenuPanneau();
  const avant = ctx.panneauSuivi;
  ctx.panneauSuivi = { p, vue, c };
  if (!avant || avant.p !== p || avant.vue !== vue) { ctx.panneauOuvert = !!c && (c === "placement" || p !== "semaine" || vue !== "mois"); return; }
  if (c === avant.c) return;
  ctx.panneauOuvert = !!c;
}
function boutonsPanneau(main, panel) {
  const top = main.querySelector?.(".top");
  if (top) top.append(h("button", { class: "btn icon ptoggle", type: "button", title: "Panneau de détails", "aria-label": "Panneau de détails", "aria-pressed": ctx.panneauOuvert ? "true" : "false",
    onclick: () => { ctx.panneauOuvert = !ctx.panneauOuvert; schedule(); } }, icon("panneau")));
  const ptop = panel.querySelector(".ptop");
  if (ptop && !ptop.querySelector("[aria-label='Fermer']")) ptop.append(h("span", { class: "spacer" }), h("button", { class: "btn icon pfermer", type: "button", "aria-label": "Fermer le panneau", onclick: () => { ctx.panneauOuvert = false; schedule(); } }, icon("fermer")));
}

/** Préférence locale (onglet, vue) : jamais indispensable, le stockage peut être absent. */
function memo(cle, val) {
  try { if (val === undefined) return localStorage.getItem(cle); if (val) localStorage.setItem(cle, val); else localStorage.removeItem(cle); } catch { /* stockage indisponible */ }
  return null;
}

function render() {
  state.now = new Date();
  const scrollTop = document.getElementById("cal-scroll")?.scrollTop;
  const contentTop = document.querySelector(".content")?.scrollTop;
  const drawerTop = document.querySelector(".dbody")?.scrollTop;
  const focus = document.activeElement?.id ? { id: document.activeElement.id, s: document.activeElement.selectionStart, e: document.activeElement.selectionEnd } : null;

  const p = ctx.route.page;
  let main, panel = null;
  if (p === "semaine") { main = renderCalendrier(ctx); panel = ctx.placement ? renderPlacementPanel(ctx) || renderCalendrierPanel(ctx) : renderCalendrierPanel(ctx); }
  else if (p === "aujourdhui") main = renderAujourdhui(ctx);
  else if (p === "masemaine") main = renderMaSemaine(ctx);
  else if (p === "cours") main = renderApercu(ctx);
  else if (p === "cours1") main = renderCours(ctx, ctx.route.sigle);
  else if (p === "projets") main = renderProjets(ctx);
  else if (p === "projet") { main = renderProjet(ctx, ctx.route.id); panel = renderTachePanel(ctx); }
  else if (p === "estimations") { main = renderEstimations(ctx); panel = renderEstimationPanel(ctx); }
  else { main = renderEcheances(ctx); panel = renderEcheancePanel(ctx); }

  if (panel) { suivrePanneau(); boutonsPanneau(main, panel); }
  const app = h("div", { class: `app ${panel ? "" : "no-panel"} ${panel && ctx.panneauOuvert ? "panneau-ouvert" : ""} ${ctx.menuOuvert ? "menu-ouvert" : ""}` },
    barreMobile(), sidebar(), main, panel,
    h("div", { class: "voile", "aria-hidden": "true", onclick: () => { ctx.menuOuvert = false; ctx.panneauOuvert = false; schedule(); } }));
  const layers = [];
  if (p === "semaine" && ctx.popover) layers.push(renderPopover(ctx));
  if (ctx.drawer === "cours") layers.push(renderCoursForm(ctx));
  else if (ctx.drawer === "echeance") layers.push(renderEcheanceForm(ctx));
  else if (ctx.drawer === "evenement") layers.push(renderEvenementForm(ctx));
  else if (ctx.drawer === "connaissances") layers.push(renderConnaissances(ctx));
  else if (ctx.drawer === "projet") layers.push(renderProjetForm(ctx));
  else if (ctx.drawer === "tache") layers.push(renderTacheForm(ctx));
  else if (ctx.drawer === "element") layers.push(renderElementForm(ctx));
  else if (ctx.drawer === "phases") layers.push(renderPhasesForm(ctx));
  if (ctx.noteItem) layers.push(renderNoteElement(ctx));
  root.replaceChildren(app, ...layers.filter(Boolean));

  const sc = document.getElementById("cal-scroll");
  if (sc) {
    if (scrollTop !== undefined) sc.scrollTop = scrollTop;
    else if (!sc.dataset.init) { sc.scrollTop = 0; sc.dataset.init = "1"; }
  }
  if (contentTop) { const c = document.querySelector(".content"); if (c) c.scrollTop = contentTop; }
  if (drawerTop) { const d = document.querySelector(".dbody"); if (d) d.scrollTop = drawerTop; }
  placePopover();
  if (focus) {
    const el = document.getElementById(focus.id);
    if (el) { el.focus({ preventScroll: true }); try { if (focus.s != null) el.setSelectionRange(focus.s, focus.e); } catch { /* type sans sélection */ } }
  }
}

function placePopover() {
  const pop = document.getElementById("pop");
  if (!pop) return;
  const target = document.querySelector(`[data-ev="${CSS.escape(ctx.popover)}"]`);
  const r = target?.getBoundingClientRect();
  const pw = pop.offsetWidth, ph = pop.offsetHeight;
  const vw = window.innerWidth, vh = window.innerHeight;
  let left = r ? r.right + 10 : (vw - pw) / 2;
  if (left + pw > vw - 12) left = r ? r.left - pw - 10 : 12;
  left = Math.max(12, Math.min(left, vw - pw - 12));
  let top = r ? r.top : (vh - ph) / 2;
  top = Math.max(12, Math.min(top, vh - ph - 12));
  pop.style.left = `${left}px`;
  pop.style.top = `${top}px`;
}

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (ctx.noteItem) { ctx.noteItem = null; ctx.noteForm = null; schedule(); }
  else if (ctx.popover) ctx.closePopover();
  else if (ctx.drawer) ctx.closeDrawer();
  else if (ctx.menuOuvert) { ctx.menuOuvert = false; schedule(); }
  else if (ctx.panneauOuvert && window.matchMedia("(max-width: 1439px)").matches) { ctx.panneauOuvert = false; schedule(); }
  else if (ctx.placement) ctx.annulerPlacement();
});
document.addEventListener("mousedown", (e) => {
  if (!ctx.popover) return;
  if (e.target.closest("#pop") || e.target.closest(`[data-ev]`)) return;
  ctx.closePopover();
});
window.addEventListener("resize", () => placePopover());

/* ------------------------------------------------------------ agenda */

let stopWeek = null, stopHorizon = null, stopCurrent = null, stopMois = null;

/** Mois affiché : toute la grille (5 ou 6 semaines). Chargé seulement quand la vue Mois sert. */
function watchMois() {
  if (!ctx.agenda?.calendarId || ctx.vue !== "mois") return;
  stopMois?.();
  const premier = ctx.mois;
  const { debut, semaines } = grilleMois(premier);
  stopMois = ctx.agenda.watch(debut, addDays(debut, semaines * 7), (r) => {
    if (+premier !== +ctx.mois) return;
    if (r.error) { if (estRefus(r.error)) state.moisEvents = []; }
    else state.moisEvents = r.events;
    schedule();
  });
}

function watchWeek() {
  if (!ctx.agenda?.calendarId) return;
  stopWeek?.();
  state.agendaLoading = true;
  const lundi = ctx.semaine;
  stopWeek = ctx.agenda.watch(lundi, addDays(lundi, 7), (r) => {
    if (+lundi !== +ctx.semaine) return;
    if (r.error) {
      if (estRefus(r.error)) state.weekEvents = [];
      state.agendaError = r.error;
    } else {
      state.weekEvents = r.events;
      state.agendaError = null;
      state.agendaStoredAt = r.storedAt;
      state.agendaRevalidating = r.revalidating;
    }
    state.agendaLoading = false;
    schedule();
  });
}

function watchHorizon() {
  const debut = addDays(startOfWeek(new Date()), -7);
  stopHorizon?.();
  stopHorizon = ctx.agenda.watch(debut, addDays(debut, 140), (r) => {
    if (r.error) { if (estRefus(r.error)) state.horizonEvents = []; }
    else state.horizonEvents = r.events;
    const lundi = startOfWeek(new Date());
    state.weekCurrentEvents = state.horizonEvents.filter((e) => e.start >= lundi && e.start < addDays(lundi, 7));
    schedule();
  });
}

async function initAgenda(mcp) {
  if (!mcp) {
    state.agendaLoading = false;
    state.agendaError = { code: "no_mcp" };
    return schedule();
  }
  ctx.agenda = new Agenda(mcp);
  try {
    await ctx.agenda.trouver();
  } catch (e) {
    state.agendaLoading = false;
    state.agendaError = e;
    ctx.agenda.calendarId = null;
    return schedule();
  }
  state.agendaError = null;
  watchWeek();
  watchHorizon();
  watchMois();
}

/* ------------------------------------------------------------ démarrage */

async function boot() {
  route();
  const c = window.claude;
  if (!c?.use) {
    state.agendaLoading = false;
    state.agendaError = { code: "no_mcp" };
    state.dbError = { code: "absent", message: "ouvre le dashboard dans claude.ai" };
    return schedule();
  }
  const [mcp, db, sample, assets, user] = await Promise.all(["mcp", "db", "sample", "assets", "user"].map((n) => c.use(n).catch(() => null)));
  ctx.sample = sample;
  ctx.assets = assets;
  if (user) user.me().then((m) => { ctx.userName = m?.name || ""; schedule(); }).catch(() => {});
  if (db) {
    ctx.store = new Store(db, () => {
      for (const k of COLLECTIONS) state[k] = ctx.store.data[k];
      state.dbReady = ctx.store.ready;
      state.dbError = ctx.store.error;
      schedule();
    });
    ctx.store.start();
  } else {
    state.dbError = { code: "absent", message: "connecte-toi à claude.ai pour voir tes cours" };
  }
  await initAgenda(mcp);
  schedule();
}

// Ligne « maintenant » et dates relatives : rafraîchies chaque minute.
setInterval(() => schedule(), 60000);

boot();
