// Projets et tâches : liste des projets, page d'un projet, panneau d'une tâche, tiroirs projet et tâche.
import { h, icon, bar, toast } from "../ui.js";
import { JOURS, MOIS, duree, heure, jourCourt, parseYmd } from "../dates.js";
import { slug } from "../store.js";
import { marque } from "../model.js";
import {
  MOI, tachesDu, terminee, attend, dependances, debloque, reelMin, restantMin, etatTache, creeraitCycle,
  resumeProjet, membresProjet, cleCategorie, ecartCategorie, dureeCorrigee, pct, couleurPersonne,
} from "../projets.js";
import { drawer, boutonSupprimer } from "./forms.js";

const ETAT = { terminee: "Terminée", attente: "En attente", encours: "En cours", afaire: "À faire" };

/* ------------------------------------------------------------ petits morceaux */

export const nomPersonne = (n) => (n === MOI ? "Moi" : n);
const nomCourt = (n) => (n === MOI ? "toi" : n);

export function avatar(ctx, nom) {
  const lettre = nom === MOI ? (ctx.userName || "Moi").charAt(0).toUpperCase() : String(nom).charAt(0).toUpperCase();
  return h("span", { class: "av", style: { background: couleurPersonne(nom) }, title: nomPersonne(nom) }, lettre);
}

/** Pastille de catégorie : cours (point de couleur + sigle) ou tag. */
export function chipCategorie(state, p) {
  if (p.cours) {
    const c = state.cours.find((x) => x.id === p.cours);
    return h("span", { class: "chip" }, h("span", { class: "dot", style: { background: c?.couleur || "var(--text-3)" } }), p.cours);
  }
  if (p.tag) return h("span", { class: "chip" }, nomTag(state, p.tag));
  return h("span", { class: "chip" }, "Sans catégorie");
}

export const nomTag = (state, id) => state.tags.find((t) => t.id === id)?.nom || id;

/** « programmation », « Perso » : nom de la catégorie dans une phrase. */
export function nomCategorie(state, cle) {
  if (!cle) return "";
  if (cle.startsWith("tag__")) return nomTag(state, cle.slice(5));
  const c = state.cours.find((x) => x.id === cle);
  return c?.nom ? c.nom.charAt(0).toLowerCase() + c.nom.slice(1) : cle;
}

function echeanceTexte(p, fort) {
  if (!p.echeance) return null;
  const d = parseYmd(p.echeance);
  const date = fort ? `${jourCourt(d)} · 23 h 59` : jourCourt(d);
  return p.cours ? ["Remise ", fort ? h("b", null, date) : date] : ["Avant le ", fort ? h("b", null, `${d.getDate()} ${MOIS[d.getMonth()]}`) : `${d.getDate()} ${MOIS[d.getMonth()]}`];
}

/** Événements connus (semaine affichée + horizon), sans doublon. */
export function evenements(state) {
  const vus = new Map();
  for (const e of [...(state.horizonEvents || []), ...(state.weekEvents || [])]) vus.set(e.id, e);
  return [...vus.values()];
}

const prochainsBlocs = (state, filtre) =>
  evenements(state).filter((e) => e.type === "tp" && e.statut === "planifie" && e.end > state.now && filtre(e)).sort((a, b) => a.start - b.start);

const plage = (e) => `${heure(e.start)} – ${heure(e.end)}`;

/* ------------------------------------------------------------ liste des projets */

export function renderProjets(ctx) {
  const { state } = ctx;
  const f = (ctx.fp ||= { filtre: "", termines: false, tagSaisi: null });
  const actifs = state.projets.filter((p) => p.statut !== "termine");
  const termines = state.projets.filter((p) => p.statut === "termine");
  const tags = [...state.tags].sort((a, b) => String(a.nom).localeCompare(String(b.nom)));
  const garde = (p) => !f.filtre || (f.filtre === "cours" ? !!p.cours : p.tag === f.filtre);

  const top = h("header", { class: "top" },
    h("h1", null, "Projets"),
    h("span", { class: "sub" }, `${actifs.length} actif${actifs.length > 1 ? "s" : ""}`),
    h("span", { class: "spacer" }),
    h("button", { class: "btn primary", type: "button", onclick: () => ctx.openProjetForm(null, f.filtre && f.filtre !== "cours" ? { tag: f.filtre } : null) }, "+ Projet"));

  const fb = (val, label) => h("button", { class: `fbtn ${f.filtre === val ? "on" : ""}`, type: "button", "aria-pressed": f.filtre === val ? "true" : "false", onclick: () => { f.filtre = val; ctx.rerender(); } }, label);
  const filtres = h("div", { class: "filters" },
    h("div", { class: "fgroup" }, fb("", "Tous"), fb("cours", "Cours"), ...tags.map((t) => fb(t.id, t.nom)),
      f.tagSaisi !== null
        ? h("form", { class: "row", onsubmit: (e) => { e.preventDefault(); creerTag(ctx, f.tagSaisi).then((id) => { if (id) { f.tagSaisi = null; f.filtre = id; ctx.rerender(); } }); } },
            h("input", { class: "input mini", id: "nouveau-tag", autofocus: true, placeholder: "Nom du tag", value: f.tagSaisi, "aria-label": "Nom du nouveau tag",
              oninput: (e) => (f.tagSaisi = e.target.value), onkeydown: (e) => { if (e.key === "Escape") { e.stopPropagation(); f.tagSaisi = null; ctx.rerender(); } } }),
            h("button", { class: "btn mini", type: "submit" }, "Ajouter"))
        : ctx.store ? h("button", { class: "fbtn dashed", type: "button", onclick: () => { f.tagSaisi = ""; ctx.rerender(); setTimeout(() => document.getElementById("nouveau-tag")?.focus(), 0); } }, "+ Tag") : null),
    h("span", { class: "spacer" }),
    h("button", { class: `fbtn ${f.termines ? "on" : ""}`, type: "button", "aria-pressed": f.termines ? "true" : "false", onclick: () => { f.termines = !f.termines; ctx.rerender(); } }, "Terminés"));

  let corps;
  if (!state.dbReady) corps = h("div", { class: "banner muted" }, state.dbError ? `La base est indisponible : ${state.dbError.message || state.dbError.code}` : "Chargement des projets…");
  else if (!state.projets.length) {
    corps = h("div", { class: "empty" }, h("h2", null, "Aucun projet"),
      h("p", { class: "muted" }, "Un projet regroupe des tâches, avec leurs responsables, leurs durées et leurs dépendances. Lie-le à un cours (TP, projet de session) ou classe-le avec un tag (Perso, Maison…)."),
      h("button", { class: "btn primary", type: "button", onclick: () => ctx.openProjetForm() }, "+ Projet"));
  } else {
    const visibles = actifs.filter(garde);
    const groupes = [];
    const coursP = visibles.filter((p) => p.cours).sort((a, b) => ordreCours(state, a) - ordreCours(state, b) || (a.ordre ?? 0) - (b.ordre ?? 0));
    if (coursP.length) groupes.push(["Cours", coursP]);
    const tagIds = [...new Set([...tags.map((t) => t.id), ...visibles.filter((p) => !p.cours && p.tag).map((p) => p.tag)])];
    for (const id of tagIds) {
      const l = visibles.filter((p) => !p.cours && p.tag === id).sort((a, b) => (a.ordre ?? 0) - (b.ordre ?? 0));
      if (l.length) groupes.push([nomTag(state, id), l]);
    }
    const sans = visibles.filter((p) => !p.cours && !p.tag);
    if (sans.length) groupes.push(["Sans catégorie", sans]);
    const nouveau = h("button", { class: "pc new", type: "button", onclick: () => ctx.openProjetForm(null, f.filtre && f.filtre !== "cours" ? { tag: f.filtre } : f.filtre === "cours" ? { classement: "cours" } : null) }, "+ Nouveau projet");
    const vide = f.filtre && f.filtre !== "cours" && !state.projets.some((p) => p.tag === f.filtre);
    corps = [
      ...groupes.map(([titre, l], i) => [h("h3", { class: "glabel" }, titre),
        h("div", { class: "pgrid" }, ...l.map((p) => carte(ctx, p)), i === groupes.length - 1 ? nouveau : null)]),
      groupes.length ? null : h("div", { class: "pgrid" }, nouveau),
      vide ? h("div", { class: "row" }, h("span", { class: "muted small" }, "Aucun projet n'utilise ce tag."),
        h("button", { class: "btn ghost mini", type: "button", onclick: () => supprimerTag(ctx, f.filtre) }, "Supprimer le tag")) : null,
      termines.length ? h("button", { class: "link pdone", type: "button", "aria-expanded": f.termines ? "true" : "false", onclick: () => { f.termines = !f.termines; ctx.rerender(); } },
        `${f.termines ? "⌄" : "›"} ${termines.length} projet${termines.length > 1 ? "s" : ""} terminé${termines.length > 1 ? "s" : ""}`) : null,
      f.termines && termines.length ? h("div", { class: "pgrid" }, ...termines.filter(garde).map((p) => carte(ctx, p))) : null,
    ];
  }
  return h("section", { class: "main" }, top, filtres, h("div", { class: "content plist" }, corps));
}

const ordreCours = (state, p) => state.cours.find((c) => c.id === p.cours)?.ordre ?? 99;

function carte(ctx, p) {
  const { state } = ctx;
  const r = resumeProjet(p, state.taches, state.seances);
  const prochain = prochainsBlocs(state, (e) => e.projet === p.id)[0];
  const tacheProchain = prochain && state.taches.find((t) => t.id === prochain.tache);
  return h("a", { class: `pc ${p.statut === "termine" ? "fini" : ""}`, href: `#p-${p.id}` },
    h("div", { class: "pmeta" }, chipCategorie(state, p), p.echeance ? h("span", null, echeanceTexte(p)) : h("span", { class: "muted" }, "Sans échéance")),
    h("h4", null, p.titre),
    bar(r.progression, "var(--c-tp)"),
    h("div", { class: "row between small t2" },
      h("span", null, r.total ? `${r.faites} / ${r.total} tâches · ${duree(r.restantMin)} restant` : "Aucune tâche"),
      r.attente ? h("span", { class: "wait" }, `${r.attente} en attente`) : null),
    h("div", { class: "row between small t2" },
      prochain
        ? h("span", { class: "row ell" }, h("span", { class: "dot", style: { background: "var(--c-tp)" } }), `Prochain : ${tacheProchain?.titre || prochain.titre} · ${JOURS[prochain.start.getDay()]} ${heure(prochain.start)}`)
        : h("span", { class: "muted" }, p.statut === "termine" ? "Terminé" : "Rien de planifié"),
      h("span", { class: "avs" }, ...membresProjet(p, state.taches).map((n) => avatar(ctx, n)))));
}

async function creerTag(ctx, nom) {
  nom = String(nom || "").trim();
  if (!nom) return null;
  const exist = ctx.state.tags.find((t) => String(t.nom).toLowerCase() === nom.toLowerCase());
  if (exist) return exist.id;
  let id = slug(nom).toLowerCase();
  for (let i = 2; ctx.state.tags.some((t) => t.id === id); i++) id = `${slug(nom).toLowerCase()}-${i}`;
  try {
    await ctx.store.set(`tags/${id}`, { nom });
    return id;
  } catch (e) {
    toast(`Tag non créé : ${e.message || e.code}`, "bad");
    return null;
  }
}

async function supprimerTag(ctx, id) {
  try {
    await ctx.store.delete(`tags/${id}`);
    ctx.fp.filtre = "";
    toast("Tag supprimé.");
  } catch (e) { toast(`Tag non supprimé : ${e.message || e.code}`, "bad"); }
}

/* ------------------------------------------------------------ page d'un projet */

export function renderProjet(ctx, id) {
  const { state } = ctx;
  const p = state.projets.find((x) => x.id === id);
  if (!p) {
    return h("section", { class: "main" },
      h("header", { class: "top" }, h("a", { class: "crumb", href: "#projets" }, "Projets ›")),
      h("div", { class: "content" }, h("div", { class: "banner muted" }, !state.dbReady ? "Chargement du projet…" : "Ce projet n'existe plus.")));
  }
  const r = resumeProjet(p, state.taches, state.seances);
  const top = h("header", { class: "top" },
    h("a", { class: "crumb", href: "#projets" }, "Projets ›"),
    h("h1", null, p.titre),
    chipCategorie(state, p),
    p.statut === "termine" ? h("span", { class: "chip" }, "Terminé") : null,
    h("span", { class: "spacer" }),
    h("button", { class: "btn icon", type: "button", title: "Modifier le projet", "aria-label": "Modifier le projet", onclick: () => ctx.openProjetForm(p.id) }, icon("crayon")),
    h("button", { class: "btn", type: "button", onclick: () => ctx.openProjetForm(p.id, null, "fp-membres") }, "Membres"),
    h("button", { class: "btn primary", type: "button", onclick: () => ctx.openTacheForm(p.id) }, "+ Tâche"));

  const head = h("div", { class: "phead" },
    p.echeance ? h("span", null, echeanceTexte(p, true)) : h("span", { class: "muted" }, "Sans échéance"),
    h("div", { class: "pbar" }, bar(r.progression, "var(--c-tp)")),
    h("span", null, `${r.faites} / ${r.total} tâches`),
    h("span", { class: "mono" }, `${duree(r.reelMin)} réel · ${duree(r.restantMin)} restant`),
    r.attente ? h("span", { class: "chip" }, `${r.attente} en attente`) : null,
    h("span", { class: "spacer" }),
    h("span", { class: "avs" }, ...membresProjet(p, state.taches).map((n) => avatar(ctx, n))));

  const nt = (ctx.nouvelleTache ||= { projet: p.id, texte: "" });
  if (nt.projet !== p.id) Object.assign(nt, { projet: p.id, texte: "" });
  const lignes = [];
  for (const t of r.taches) {
    lignes.push(ligneTache(ctx, t));
    if (!terminee(t)) for (const [i, s] of (t.sousTaches || []).entries()) lignes.push(ligneSous(ctx, t, s, i));
  }
  const ajout = ctx.store ? h("form", { class: "tr add", onsubmit: (e) => { e.preventDefault(); ajouterTache(ctx, p, nt.texte); } },
    h("span", { class: "plus", "aria-hidden": "true" }, "+"),
    h("input", { class: "input bare", id: "nouvelle-tache", placeholder: "Ajouter une tâche…", "aria-label": "Ajouter une tâche", value: nt.texte, oninput: (e) => (nt.texte = e.target.value) })) : null;

  const table = h("div", { class: "tasks", role: "table", "aria-label": "Tâches" },
    h("div", { class: "th", role: "row" }, h("span"), h("span", null, "Tâche"), h("span", null, "Responsable"), h("span", null, "Estimé"), h("span", null, "Réel"), h("span", null, "Planifié")),
    ...lignes,
    ajout,
    !r.total ? h("p", { class: "muted small hint-vide" }, "Ajoute les tâches du projet. Pour chacune : qui s'en charge, combien de temps tu prévois, et ce qu'elle attend.") : null);

  return h("section", { class: "main" }, top, head, h("div", { class: "content ptasks" }, table));
}

function ligneTache(ctx, t) {
  const { state } = ctx;
  const etat = etatTache(t, state.taches, state.seances);
  const reel = reelMin(t, state.seances);
  const att = attend(t, state.taches);
  const sel = ctx.tacheSel === t.id;
  let plan;
  if (terminee(t)) plan = h("span", { class: "muted" }, "—");
  else if (t.responsable && t.responsable !== MOI) plan = h("span", { class: "muted" }, "pas à toi");
  else {
    const b = prochainsBlocs(state, (e) => e.tache === t.id)[0];
    plan = b ? h("span", { class: "row" }, h("span", { class: "dot", style: { background: "var(--c-tp)" } }), `${JOURS[b.start.getDay()]} ${plage(b)}`) : h("span", { class: "muted" }, "non planifié");
  }
  const choisir = () => { ctx.tacheSel = sel ? null : t.id; ctx.rerender(); };
  return h("div", { class: `tr ${etat} ${sel ? "sel" : ""}`, role: "row", tabindex: "0", "aria-selected": sel ? "true" : "false",
    onclick: (e) => { if (!e.target.closest("button")) choisir(); },
    onkeydown: (e) => { if (e.key === "Enter" && e.target === e.currentTarget) choisir(); } },
    h("button", { class: `st ${etat}`, type: "button", title: terminee(t) ? "Rouvrir la tâche" : "Marquer terminée", "aria-label": terminee(t) ? `Rouvrir ${t.titre}` : `Marquer ${t.titre} terminée`,
      onclick: () => (terminee(t) ? rouvrir(ctx, t) : marquerTerminee(ctx, t)) }, terminee(t) ? "✓" : null),
    h("span", { class: "nmc" }, h("span", { class: "nm" }, t.titre),
      etat === "attente" ? h("span", { class: "why" }, h("span", { class: "ar", "aria-hidden": "true" }, "↳"), att.map((d) => `${d.titre} · ${nomCourt(d.responsable || MOI)}`).join(", ")) : null),
    h("span", { class: "who" }, avatar(ctx, t.responsable || MOI), h("span", { class: "ell" }, nomPersonne(t.responsable || MOI))),
    h("span", { class: "num mono" }, t.estimeMin ? duree(t.estimeMin) : "—"),
    h("span", { class: `num mono ${reel > (Number(t.estimeMin) || Infinity) ? "over" : ""}` }, reel ? duree(reel) : "—"),
    h("span", { class: "plan" }, plan));
}

function ligneSous(ctx, t, s, i) {
  return h("div", { class: `tr sub ${s.fait ? "fait" : ""}`, role: "row" },
    h("button", { class: `sbox ${s.fait ? "ok" : ""}`, type: "button", role: "checkbox", "aria-checked": s.fait ? "true" : "false", "aria-label": s.texte, onclick: () => basculerSous(ctx, t, i) }),
    h("span", null, s.texte));
}

/* ------------------------------------------------------------ actions sur les tâches */

async function majTache(ctx, t, data, message) {
  try {
    await ctx.store.update(`taches/${t.id}`, data);
    if (message) toast(message);
  } catch (e) { toast(`Tâche non mise à jour : ${e.message || e.code}`, "bad"); }
}

/** Termine la tâche au complet (sous-tâches comprises) ; celles qui l'attendaient sont libérées. */
export function marquerTerminee(ctx, t) {
  const libres = debloque(t, ctx.state.taches).filter((x) => !terminee(x) && attend(x, ctx.state.taches).every((d) => d.id === t.id));
  return majTache(ctx, t, { statut: "terminee", sousTaches: (t.sousTaches || []).map((s) => ({ ...s, fait: true })) },
    libres.length ? `« ${t.titre} » terminée. ${libres.map((x) => `« ${x.titre} »`).join(", ")} peut commencer.` : `« ${t.titre} » terminée.`);
}

function rouvrir(ctx, t) {
  return majTache(ctx, t, { statut: reelMin(t, ctx.state.seances) > 0 ? "encours" : "afaire" }, `« ${t.titre} » rouverte.`);
}

function basculerSous(ctx, t, i) {
  const sous = (t.sousTaches || []).map((s, j) => (j === i ? { ...s, fait: !s.fait } : s));
  const data = { sousTaches: sous };
  if (t.statut === "afaire" && sous.some((s) => s.fait)) data.statut = "encours";
  return majTache(ctx, t, data);
}

function idTache(state, projetId, titre) {
  const base = slug(titre).toLowerCase();
  let id = `${projetId}__${base}`;
  for (let i = 2; state.taches.some((t) => t.id === id); i++) id = `${projetId}__${base}-${i}`;
  return id;
}

async function ajouterTache(ctx, p, texte) {
  const titre = String(texte || "").trim();
  if (!titre) return;
  const id = idTache(ctx.state, p.id, titre);
  const ordre = Math.max(-1, ...tachesDu(ctx.state.taches, p.id).map((t) => t.ordre ?? 0)) + 1;
  try {
    await ctx.store.set(`taches/${id}`, { projet: p.id, titre, responsable: MOI, estimeMin: 60, statut: "afaire", sousTaches: [], dependances: [], ordre });
    ctx.nouvelleTache.texte = "";
    ctx.tacheSel = id;
    ctx.rerender();
    setTimeout(() => document.getElementById("nouvelle-tache")?.focus(), 0);
  } catch (e) { toast(`Tâche non ajoutée : ${e.message || e.code}`, "bad"); }
}

/* ------------------------------------------------------------ panneau d'une tâche */

export function renderTachePanel(ctx) {
  const { state } = ctx;
  const t = state.taches.find((x) => x.id === ctx.tacheSel && x.projet === ctx.route.id);
  if (!t) return null;
  const p = state.projets.find((x) => x.id === t.projet);
  const etat = etatTache(t, state.taches, state.seances);
  const reel = reelMin(t, state.seances);
  const sous = t.sousTaches || [];
  const cle = cleCategorie(p);
  const ec = ecartCategorie(cle, state.seances, state.ecarts);
  const corrige = dureeCorrigee(t.estimeMin, ec.valeur);
  const membres = membresProjet(p, state.taches);
  const pt = (ctx.panelTache ||= { id: t.id, sous: "", dep: "" });
  if (pt.id !== t.id) Object.assign(pt, { id: t.id, sous: "", dep: "" });

  const deps = dependances(t, state.taches);
  const debl = debloque(t, state.taches);
  const candidats = tachesDu(state.taches, t.projet).filter((x) => x.id !== t.id && !(t.dependances || []).includes(x.id) && !creeraitCycle(t.id, x.id, state.taches));
  const depLigne = (d, retirer) => h("div", { class: "dep" },
    h("span", { class: `st mini ${etatTache(d, state.taches, state.seances)}` }, terminee(d) ? "✓" : null),
    h("span", null, d.titre), h("span", { class: "muted" }, `· ${nomCourt(d.responsable || MOI)}`),
    retirer ? h("button", { class: "x", type: "button", title: "Retirer la dépendance", "aria-label": `Ne plus attendre ${d.titre}`, onclick: retirer }, "×") : null);

  // Blocs : séances faites (base) + blocs planifiés (agenda).
  const faits = state.seances.filter((s) => s.tache === t.id).map((s) => {
    const fin = new Date(s.date);
    return { id: s.id, fait: true, start: new Date(fin - (Number(s.minutes) || 0) * 60000), end: fin };
  });
  const planifies = evenements(state).filter((e) => e.tache === t.id && !marque(e) && !faits.some((f) => f.id === e.id))
    .map((e) => ({ id: e.id, fait: false, start: e.start, end: e.end }));
  const blocs = [...faits, ...planifies].sort((a, b) => a.start - b.start);

  const body = [
    h("div", null, h("a", { class: "chip", href: `#p-${p.id}` }, h("span", { class: "dot", style: { background: "var(--c-tp)" } }), p.titre),
      h("h2", { class: "mt" }, t.titre),
      h("div", { class: "muted small" }, `${ETAT[etat]}${sous.length ? ` · ${sous.filter((s) => s.fait).length} sous-tâche${sous.length > 1 ? "s" : ""} sur ${sous.length}` : ""}`)),
    h("dl", { class: "kv" },
      h("dt", null, "Responsable"),
      h("dd", { class: "who" }, avatar(ctx, t.responsable || MOI),
        h("select", { class: "input bare sel-resp", id: "tp-resp", "aria-label": "Responsable", onchange: (e) => {
          if (e.target.value === "__autre") return ctx.openTacheForm(t.projet, t.id, "ft-resp-nom");
          majTache(ctx, t, { responsable: e.target.value });
        } }, ...membres.map((n) => h("option", { value: n, selected: (t.responsable || MOI) === n }, nomPersonne(n))), h("option", { value: "__autre" }, "Autre personne…"))),
      h("dt", null, "Catégorie"),
      h("dd", null, p.cours ? `${p.cours} · ${nomCategorie(state, cle)}` : p.tag ? nomTag(state, p.tag) : "—")),
    h("div", { class: "card" }, h("h3", null, "Durée"),
      h("div", { class: "stats" },
        h("div", null, h("span", null, "Estimé"), h("b", null, t.estimeMin ? duree(t.estimeMin) : "—")),
        h("div", null, h("span", null, "Réel jusqu'ici"), h("b", null, duree(reel)))),
      h("p", { class: "muted small" }, terminee(t) ? "Tâche terminée." : ec.valeur
        ? [`Avec ton écart habituel en ${nomCategorie(state, cle)} (${pct(ec.valeur)}), prévoir `, h("b", { class: "t1" }, duree(corrige)), `. Il reste ≈ ${duree(Math.max(0, corrige - reel))}.`]
        : `Il reste ≈ ${duree(restantMin(t, state.seances))}.`),
      t.horsBlocsMin ? h("p", { class: "muted small" }, `Dont ${duree(t.horsBlocsMin)} notées hors blocs.`) : null),
    h("div", { class: "card" }, h("h3", null, "Sous-tâches"),
      ...sous.map((s, i) => h("div", { class: "obj sous" },
        h("button", { class: `sbox ${s.fait ? "ok" : ""}`, type: "button", role: "checkbox", "aria-checked": s.fait ? "true" : "false", "aria-label": s.texte, onclick: () => basculerSous(ctx, t, i) }),
        h("span", { class: s.fait ? "barre" : "" }, s.texte),
        h("button", { class: "x", type: "button", title: "Retirer", "aria-label": `Retirer ${s.texte}`, onclick: () => majTache(ctx, t, { sousTaches: sous.filter((_, j) => j !== i) }) }, "×"))),
      h("form", { class: "obj add", onsubmit: (e) => { e.preventDefault(); const x = pt.sous.trim(); if (!x) return; pt.sous = ""; majTache(ctx, t, { sousTaches: [...sous, { texte: x, fait: false }] }); } },
        h("span", { class: "plus", "aria-hidden": "true" }, "+"),
        h("input", { class: "input bare", id: "tp-sous", placeholder: "Ajouter", "aria-label": "Ajouter une sous-tâche", value: pt.sous, oninput: (e) => (pt.sous = e.target.value) }))),
    h("div", { class: "card" }, h("h3", null, "Dépendances"),
      h("div", { class: "muted small" }, "Attend"),
      deps.length ? deps.map((d) => depLigne(d, () => majTache(ctx, t, { dependances: (t.dependances || []).filter((x) => x !== d.id) }))) : h("div", { class: "muted small" }, "Rien : elle peut commencer."),
      candidats.length ? h("select", { class: "input mini", id: "tp-dep", "aria-label": "Attendre une autre tâche", onchange: (e) => {
        if (e.target.value) majTache(ctx, t, { dependances: [...(t.dependances || []), e.target.value] });
      } }, h("option", { value: "" }, "+ Attendre une tâche…"), ...candidats.map((x) => h("option", { value: x.id }, x.titre))) : null,
      debl.length ? [h("div", { class: "muted small mt" }, "Débloque"), ...debl.map((d) => depLigne(d))] : null),
    h("div", { class: "card" }, h("h3", null, "Blocs"),
      blocs.length ? blocs.map((b) => h("button", { class: "obj blocl", type: "button", onclick: () => ctx.go("semaine", { semaine: b.start, selection: b.id }) },
        h("span", { class: `dot ${b.fait ? "" : "vide"}`, style: { background: b.fait ? "var(--c-tp)" : null } }),
        h("span", null, `${JOURS[b.start.getDay()]} ${b.start.getDate()} · ${plage(b)}`), h("span", { class: "muted" }, b.fait ? "· fait" : "· planifié")))
        : h("div", { class: "muted small" }, "Aucun bloc pour l'instant.")),
    h("div", { class: "row wrap" },
      terminee(t) ? null : h("button", { class: "btn", type: "button", onclick: () => ctx.planifierBloc(t.id) }, "Planifier un bloc"),
      terminee(t) ? h("button", { class: "btn", type: "button", onclick: () => rouvrir(ctx, t) }, "Rouvrir") : h("button", { class: "btn", type: "button", onclick: () => marquerTerminee(ctx, t) }, "Marquer terminée")),
  ];
  return h("aside", { class: "panel", "aria-label": "Tâche" },
    h("div", { class: "ptop" }, h("span", { class: "ptitle" }, "Tâche"), h("span", { class: "spacer" }),
      h("button", { class: "btn icon", type: "button", title: "Modifier la tâche", "aria-label": "Modifier la tâche", onclick: () => ctx.openTacheForm(t.projet, t.id) }, icon("crayon")),
      h("button", { class: "btn icon", type: "button", "aria-label": "Fermer", onclick: () => { ctx.tacheSel = null; ctx.rerender(); } }, icon("fermer"))),
    h("div", { class: "pbody" }, body));
}

/* ------------------------------------------------------------ tiroir projet */

const field = (label, id, input, aide) => h("div", { class: "field" }, h("label", { for: id }, label), input, aide ? h("div", { class: "muted small" }, aide) : null);

export function renderProjetForm(ctx) {
  const { state } = ctx;
  const edit = ctx.editId ? state.projets.find((p) => p.id === ctx.editId) : null;
  const pre = ctx.prefill || {};
  const f = (ctx.form ||= edit
    ? { titre: edit.titre || "", classement: edit.cours ? "cours" : "tag", cours: edit.cours || state.cours[0]?.id || "", tag: edit.tag || "", nouveauTag: "", echeance: edit.echeance || "", membres: (edit.membres || []).join(", "), termine: edit.statut === "termine" }
    : { titre: "", classement: pre.tag ? "tag" : pre.classement || (state.cours.length ? "cours" : "tag"), cours: state.cours[0]?.id || "", tag: pre.tag || state.tags[0]?.id || "", nouveauTag: "", echeance: "", membres: "", termine: false });
  const tags = [...state.tags].sort((a, b) => String(a.nom).localeCompare(String(b.nom)));
  const echs = state.echeances.filter((e) => e.cours === f.cours && e.type !== "examen").sort((a, b) => a.date.localeCompare(b.date));
  const body = h("form", { class: "col gap", id: "form-projet", onsubmit: (e) => { e.preventDefault(); enregistrerProjet(ctx, edit); } },
    field("Titre", "fp-titre", h("input", { class: "input", id: "fp-titre", required: true, autofocus: !edit, placeholder: "TP2 — Parseur JSON", value: f.titre, oninput: (e) => (f.titre = e.target.value) })),
    h("div", { class: "field" }, h("span", { class: "flabel" }, "Classement"),
      h("div", { class: "seg" },
        h("button", { type: "button", class: f.classement === "cours" ? "on" : "", "aria-pressed": f.classement === "cours" ? "true" : "false", onclick: () => { f.classement = "cours"; ctx.rerender(); } }, "Lié à un cours"),
        h("button", { type: "button", class: f.classement === "tag" ? "on" : "", "aria-pressed": f.classement === "tag" ? "true" : "false", onclick: () => { f.classement = "tag"; ctx.rerender(); } }, "Tag libre")),
      h("div", { class: "muted small" }, f.classement === "cours" ? "Projet scolaire : il prend la couleur du cours et ses blocs comptent dans l'écart du cours." : "Projet perso ou autre : le tag sert de catégorie (filtre et écart).")),
    f.classement === "cours"
      ? state.cours.length
        ? field("Cours", "fp-cours", h("select", { class: "input", id: "fp-cours", onchange: (e) => { f.cours = e.target.value; ctx.rerender(); } },
            ...state.cours.map((c) => h("option", { value: c.id, selected: c.id === f.cours }, `${c.id} · ${c.nom}`))))
        : h("p", { class: "muted small" }, "Aucun cours dans la base : choisis un tag libre ou ajoute d'abord un cours.")
      : h("div", { class: "field" }, h("label", { for: "fp-tag" }, "Tag"),
          h("select", { class: "input", id: "fp-tag", onchange: (e) => { f.tag = e.target.value; ctx.rerender(); } },
            ...tags.map((t) => h("option", { value: t.id, selected: t.id === f.tag }, t.nom)),
            h("option", { value: "__nouveau", selected: f.tag === "__nouveau" || !tags.length }, "+ Nouveau tag…")),
          f.tag === "__nouveau" || !tags.length ? h("input", { class: "input", id: "fp-nouveau-tag", placeholder: "Perso, Maison…", value: f.nouveauTag, "aria-label": "Nom du nouveau tag", oninput: (e) => (f.nouveauTag = e.target.value) }) : null),
    field(f.classement === "cours" ? "Remise" : "Échéance", "fp-ech",
      h("div", { class: "row" }, h("input", { class: "input", id: "fp-ech", type: "date", value: f.echeance, oninput: (e) => (f.echeance = e.target.value) }),
        f.echeance ? h("button", { class: "btn ghost mini", type: "button", onclick: () => { f.echeance = ""; ctx.rerender(); } }, "Aucune") : null),
      "Facultative."),
    f.classement === "cours" && echs.length ? h("div", { class: "row wrap" }, h("span", { class: "muted small" }, "Reprendre une échéance du cours :"),
      ...echs.map((e) => h("button", { class: "btn mini", type: "button", onclick: () => { f.echeance = e.date; if (!f.titre.trim()) f.titre = e.titre; ctx.rerender(); } }, `${e.titre} · ${jourCourt(parseYmd(e.date))}`))) : null,
    field("Membres", "fp-membres", h("input", { class: "input", id: "fp-membres", placeholder: "Julie, Marc", value: f.membres, oninput: (e) => (f.membres = e.target.value) }),
      "Des noms seulement, séparés par des virgules. Tu restes membre ; c'est toi qui coches l'avancement des autres."),
    edit ? h("label", { class: "check" }, h("input", { type: "checkbox", id: "fp-termine", checked: f.termine, onchange: (e) => (f.termine = e.target.checked) }), h("span", null, "Projet terminé (replié en bas de la liste)")) : null,
    edit ? h("p", { class: "muted small" }, "Supprimer le projet retire aussi ses tâches de la base. Les blocs de l'agenda restent.") : null);
  const foot = [edit ? boutonSupprimer(ctx, "Supprimer le projet", () => supprimerProjet(ctx, edit)) : null, h("span", { class: "spacer" }),
    h("button", { class: "btn", type: "button", onclick: () => ctx.closeDrawer() }, "Annuler"),
    h("button", { class: "btn primary", type: "submit", form: "form-projet", disabled: ctx.saving }, ctx.saving ? "Enregistrement…" : edit ? "Enregistrer" : "Créer le projet")];
  return drawer(ctx, edit ? "Modifier le projet" : "Nouveau projet", body, foot);
}

async function enregistrerProjet(ctx, edit) {
  const { state } = ctx;
  const f = ctx.form;
  const titre = f.titre.trim();
  if (!titre) return toast("Indique le titre du projet.", "bad");
  if (f.classement === "cours" && !state.cours.some((c) => c.id === f.cours)) return toast("Choisis un cours, ou classe le projet avec un tag.", "bad");
  ctx.saving = true; ctx.rerender();
  let tag = null;
  if (f.classement === "tag") {
    tag = f.tag === "__nouveau" || !state.tags.length ? await creerTag(ctx, f.nouveauTag) : f.tag;
    if (!tag) { ctx.saving = false; ctx.rerender(); return toast("Indique un tag.", "bad"); }
  }
  const membres = [...new Set(f.membres.split(",").map((s) => s.trim()).filter((s) => s && s.toLowerCase() !== "moi"))];
  const data = { titre, cours: f.classement === "cours" ? f.cours : null, tag: f.classement === "tag" ? tag : null, echeance: f.echeance || null, membres };
  try {
    if (edit) await ctx.store.update(`projets/${edit.id}`, { ...data, statut: f.termine ? "termine" : "actif" });
    else {
      const base = slug(titre).toLowerCase();
      let id = base;
      for (let i = 2; state.projets.some((p) => p.id === id); i++) id = `${base}-${i}`;
      await ctx.store.set(`projets/${id}`, { ...data, statut: "actif", ordre: state.projets.length });
      ctx.saving = false;
      ctx.closeDrawer();
      toast(`Projet « ${titre} » créé.`);
      return ctx.go(`p-${id}`);
    }
    toast(`Projet « ${titre} » enregistré.`);
    ctx.saving = false;
    ctx.closeDrawer();
  } catch (e) {
    ctx.saving = false; ctx.rerender();
    toast(`Projet non enregistré : ${e.message || e.code}`, "bad");
  }
}

async function supprimerProjet(ctx, p) {
  ctx.saving = true; ctx.rerender();
  try {
    for (const t of ctx.state.taches.filter((x) => x.projet === p.id)) await ctx.store.delete(`taches/${t.id}`);
    await ctx.store.delete(`projets/${p.id}`);
    ctx.saving = false;
    ctx.closeDrawer();
    toast(`Projet « ${p.titre} » supprimé.`);
    ctx.go("projets");
  } catch (e) {
    ctx.saving = false; ctx.rerender();
    toast(`Suppression incomplète : ${e.message || e.code}`, "bad");
  }
}

/* ------------------------------------------------------------ tiroir tâche */

const heures = (min) => (min ? String(Math.round((min / 60) * 100) / 100) : "");
const minutes = (txt) => Math.max(0, Math.round((Number(String(txt).replace(",", ".")) || 0) * 60));

export function renderTacheForm(ctx) {
  const { state } = ctx;
  const p = state.projets.find((x) => x.id === ctx.drawerProjet);
  if (!p) return drawer(ctx, "Tâche", h("p", { class: "muted" }, "Ce projet n'existe plus."));
  const edit = ctx.editId ? state.taches.find((t) => t.id === ctx.editId) : null;
  const membres = membresProjet(p, state.taches);
  const f = (ctx.form ||= edit
    ? { titre: edit.titre, responsable: edit.responsable || MOI, nom: "", estime: heures(edit.estimeMin), hors: heures(edit.horsBlocsMin), statut: edit.statut || "afaire", deps: new Set(edit.dependances || []) }
    : { titre: "", responsable: MOI, nom: "", estime: "1", hors: "", statut: "afaire", deps: new Set() });
  if (ctx.prefill?.responsable) { f.responsable = ctx.prefill.responsable; ctx.prefill = null; }
  const autres = tachesDu(state.taches, p.id).filter((t) => t.id !== edit?.id);
  const body = h("form", { class: "col gap", id: "form-tache", onsubmit: (e) => { e.preventDefault(); enregistrerTache(ctx, p, edit); } },
    field("Titre", "ft-titre", h("input", { class: "input", id: "ft-titre", required: true, autofocus: !edit, placeholder: "Lexer", value: f.titre, oninput: (e) => (f.titre = e.target.value) })),
    h("div", { class: "grid2" },
      field("Responsable", "ft-resp", h("select", { class: "input", id: "ft-resp", onchange: (e) => { f.responsable = e.target.value; ctx.rerender(); } },
        ...membres.map((n) => h("option", { value: n, selected: f.responsable === n }, nomPersonne(n))),
        h("option", { value: "__autre", selected: f.responsable === "__autre" }, "Autre personne…"))),
      f.responsable === "__autre" ? field("Nom", "ft-resp-nom", h("input", { class: "input", id: "ft-resp-nom", placeholder: "Julie", value: f.nom, oninput: (e) => (f.nom = e.target.value) })) : h("span")),
    h("div", { class: "grid2" },
      field("Estimé (heures)", "ft-estime", h("input", { class: "input", id: "ft-estime", type: "number", min: "0", step: "0.25", value: f.estime, oninput: (e) => (f.estime = e.target.value) })),
      field("Fait hors blocs (heures)", "ft-hors", h("input", { class: "input", id: "ft-hors", type: "number", min: "0", step: "0.25", placeholder: "0", value: f.hors, oninput: (e) => (f.hors = e.target.value) }),
        "Temps fait sans bloc dans l'agenda (ex. par Julie).")),
    h("div", { class: "field" }, h("span", { class: "flabel" }, "État"),
      h("div", { class: "seg" }, ...[["afaire", "À faire"], ["encours", "En cours"], ["terminee", "Terminée"]].map(([v, l]) =>
        h("button", { type: "button", class: f.statut === v ? "on" : "", "aria-pressed": f.statut === v ? "true" : "false", onclick: () => { f.statut = v; ctx.rerender(); } }, l)))),
    h("div", { class: "field" }, h("span", { class: "flabel" }, "Attend"),
      autres.length ? h("div", { class: "col" }, ...autres.map((t) => {
        const boucle = edit ? creeraitCycle(edit.id, t.id, state.taches) : false;
        return h("label", { class: `check ${boucle ? "muted" : ""}`, title: boucle ? "Elle attend déjà celle-ci (directement ou non)." : null },
          h("input", { type: "checkbox", id: `ft-dep-${t.id}`, disabled: boucle && !f.deps.has(t.id), checked: f.deps.has(t.id), onchange: (e) => (e.target.checked ? f.deps.add(t.id) : f.deps.delete(t.id)) }),
          h("span", null, t.titre, h("span", { class: "muted" }, ` · ${nomCourt(t.responsable || MOI)}`)));
      }), h("div", { class: "muted small" }, "La tâche reste en attente tant qu'une de celles-ci n'est pas terminée.")) : h("div", { class: "muted small" }, "Aucune autre tâche dans ce projet.")));
  const foot = [edit ? boutonSupprimer(ctx, "Supprimer", () => supprimerTache(ctx, edit)) : null, h("span", { class: "spacer" }),
    h("button", { class: "btn", type: "button", onclick: () => ctx.closeDrawer() }, "Annuler"),
    h("button", { class: "btn primary", type: "submit", form: "form-tache", disabled: ctx.saving }, ctx.saving ? "Enregistrement…" : edit ? "Enregistrer" : "Ajouter la tâche")];
  return drawer(ctx, edit ? "Modifier la tâche" : `Nouvelle tâche · ${p.titre}`, body, foot);
}

async function enregistrerTache(ctx, p, edit) {
  const { state } = ctx;
  const f = ctx.form;
  const titre = f.titre.trim();
  if (!titre) return toast("Indique le titre de la tâche.", "bad");
  const responsable = f.responsable === "__autre" ? f.nom.trim() : f.responsable;
  if (!responsable) return toast("Indique le nom de la personne responsable.", "bad");
  const data = {
    titre, responsable: responsable.toLowerCase() === "moi" ? MOI : responsable,
    estimeMin: minutes(f.estime), horsBlocsMin: minutes(f.hors) || null, statut: f.statut,
    dependances: [...f.deps].filter((id) => state.taches.some((t) => t.id === id) && !(edit && creeraitCycle(edit.id, id, state.taches) && !(edit.dependances || []).includes(id))),
  };
  ctx.saving = true; ctx.rerender();
  try {
    if (edit) {
      if (data.statut === "terminee" && edit.statut !== "terminee") data.sousTaches = (edit.sousTaches || []).map((s) => ({ ...s, fait: true }));
      await ctx.store.update(`taches/${edit.id}`, data);
    } else {
      const id = idTache(state, p.id, titre);
      const ordre = Math.max(-1, ...tachesDu(state.taches, p.id).map((t) => t.ordre ?? 0)) + 1;
      await ctx.store.set(`taches/${id}`, { projet: p.id, ...data, sousTaches: [], ordre });
      ctx.tacheSel = id;
    }
    // Un nouveau nom devient membre du projet.
    if (data.responsable !== MOI && !(p.membres || []).includes(data.responsable)) await ctx.store.update(`projets/${p.id}`, { membres: [...(p.membres || []), data.responsable] });
    toast(edit ? `« ${titre} » enregistrée.` : `« ${titre} » ajoutée.`);
    ctx.saving = false;
    ctx.closeDrawer();
  } catch (e) {
    ctx.saving = false; ctx.rerender();
    toast(`Tâche non enregistrée : ${e.message || e.code}`, "bad");
  }
}

async function supprimerTache(ctx, t) {
  ctx.saving = true; ctx.rerender();
  try {
    for (const x of debloque(t, ctx.state.taches)) await ctx.store.update(`taches/${x.id}`, { dependances: (x.dependances || []).filter((id) => id !== t.id) });
    await ctx.store.delete(`taches/${t.id}`);
    if (ctx.tacheSel === t.id) ctx.tacheSel = null;
    ctx.saving = false;
    ctx.closeDrawer();
    toast(`« ${t.titre} » supprimée.`);
  } catch (e) {
    ctx.saving = false; ctx.rerender();
    toast(`Suppression incomplète : ${e.message || e.code}`, "bad");
  }
}
