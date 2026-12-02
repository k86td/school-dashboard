// Aide à la planification : prochaines échéances (étude à planifier par chapitre) et tâches à planifier.
// Colonne de droite de la vue Jour et onglet « Cette semaine ». Voir docs/DESIGN.md §11.3 et §11.6.
import { h, icon, bar, toast } from "../ui.js";
import { duree, JOURS, depuis } from "../dates.js";
import { dateEcheance } from "../model.js";
import { echeancesAVenir, tachesAPlanifier, deplacerChapitre } from "../aplanifier.js";
import { arrondi } from "../projets.js";
import { tousEvenements } from "./semaine.js";

const COULEUR = { examen: "var(--c-exam)", tp: "var(--c-remise)", projet: "var(--c-remise)", labo: "var(--c-remise)" };

export function renderAPlanifier(ctx, { jours = 7 } = {}) {
  const { state } = ctx;
  const now = state.now;
  const events = tousEvenements(state);
  const echs = echeancesAVenir({ ...state, events }, { jours, now });
  const taches = tachesAPlanifier({ ...state, events, now });
  // Le premier examen à venir s'ouvre tout seul, une fois ; ensuite on respecte les choix.
  ctx.echOuvertes ||= new Set();
  const premier = echs.find((x) => x.etude);
  if (premier && !ctx.echAuto) { ctx.echOuvertes.add(premier.ech.id); ctx.echAuto = true; }

  return h("div", { class: "aplan" },
    h("section", null, h("h5", null, "Prochaines échéances"),
      echs.length ? echs.map((x) => rangeeEcheance(ctx, x)) : h("p", { class: "muted small" }, `Aucune échéance d'ici ${jours} jours.`)),
    h("section", null, h("h5", null, "Tâches à planifier"),
      taches.length ? taches.map((x) => rangeeTache(ctx, x)) : h("p", { class: "muted small" }, "Tout est planifié.")),
  );
}

function rangeeEcheance(ctx, x) {
  const { ech, prep, etude } = x;
  const d = dateEcheance(ech);
  const quand = `${JOURS[d.getDay()]} ${d.getDate()}`;
  const ouverte = etude && ctx.echOuvertes.has(ech.id);
  const basculer = () => { ouverte ? ctx.echOuvertes.delete(ech.id) : ctx.echOuvertes.add(ech.id); ctx.rerender(); };
  const titre = h("div", { class: "ap-titre" },
    h("span", { class: "dot", style: { background: COULEUR[ech.type] || "var(--c-remise)" } }),
    h("span", { class: "ell" }, ech.titre), h("span", { class: "mono muted sig" }, ech.cours));
  const resume = x.aPlanifierMin > 0 ? `${duree(x.aPlanifierMin)} ${etude ? "d'étude " : ""}à planifier` : "tout est planifié";
  let corps;
  if (etude) {
    const frac = prep.total ? prep.fait / prep.total : 0;
    corps = [
      bar(frac),
      h("div", { class: "muted small" }, `Préparation ${Math.round(frac * 100)} % · ${resume}`),
      ouverte ? listeChapitres(ctx, ech, etude) : null,
    ];
  } else {
    corps = [h("div", { class: "muted small" }, prep.total ? `${resume}` : "Pas d'effort estimé")];
  }
  return h("div", { class: "ap-row ech" },
    h("span", { class: "when" }, quand),
    h("div", { class: "ap-body" },
      etude
        ? h("button", { class: "ap-tog", type: "button", "aria-expanded": ouverte ? "true" : "false", title: ouverte ? "Replier" : "Voir l'étude à planifier", onclick: basculer }, titre, h("span", { class: `chev ${ouverte ? "" : "ferme"}` }, icon("chevron")))
        : titre,
      ...corps));
}

function listeChapitres(ctx, ech, etude) {
  const cles = etude.chapitres.map((c) => c.chapitre);
  const ordonner = async (k, avant) => {
    if (!ctx.store) return toast("La base du dashboard n'est pas disponible dans cette vue.", "bad");
    const ordre = deplacerChapitre(cles, k, avant);
    try { await ctx.store.update(`echeances/${ech.id}`, { ordreManuel: ordre }); } catch (e) { toast(`Ordre non enregistré : ${e.message || e.code}`, "bad"); }
  };
  const rows = etude.chapitres.map((c, i) => {
    const plein = c.aPlanifierMin <= 0;
    const detail = plein
      ? `tout planifié${c.planifieMin ? ` · ${duree(arrondi(c.planifieMin))}` : ""}`
      : `${duree(c.aPlanifierMin)} à planifier${c.planifieMin ? ` · ${duree(arrondi(c.planifieMin))} déjà planifiée${c.planifieMin >= 120 ? "s" : ""}` : ""} · ${c.derniere ? `pratiqué ${depuis(c.derniere, ctx.state.now)}` : "jamais pratiqué"}`;
    const row = h("div", { class: `ap-chap ${plein ? "plein" : ""}`, draggable: ctx.store ? "true" : null, "data-chap": c.chapitre },
      ctx.store ? h("span", { class: "grip", title: "Glisser pour changer l'ordre", "aria-hidden": "true" }, icon("poignee")) : null,
      h("span", { class: `ring etude ${plein ? "full" : ""}`, "aria-hidden": "true" }),
      h("div", { class: "ap-body" }, h("div", null, c.titre), h("div", { class: "muted small" }, detail)),
      plein ? null : h("button", { class: "btn sm", type: "button", onclick: () => ctx.planifierEtude(ech, c) }, "Planifier"),
      ctx.store ? h("span", { class: "sr-move" },
        i > 0 ? h("button", { class: "link small", type: "button", "aria-label": `Monter ${c.titre}`, onclick: () => ordonner(c.chapitre, cles[i - 1]) }, "↑") : null,
        i < cles.length - 1 ? h("button", { class: "link small", type: "button", "aria-label": `Descendre ${c.titre}`, onclick: () => ordonner(c.chapitre, cles[i + 2] ?? null) }, "↓") : null) : null);
    row.addEventListener("dragstart", (e) => { ctx.chapGlisse = c.chapitre; e.dataTransfer.effectAllowed = "move"; row.classList.add("drag"); });
    row.addEventListener("dragend", () => { ctx.chapGlisse = null; row.classList.remove("drag"); });
    row.addEventListener("dragover", (e) => { if (ctx.chapGlisse) { e.preventDefault(); row.classList.add("over"); } });
    row.addEventListener("dragleave", () => row.classList.remove("over"));
    row.addEventListener("drop", (e) => {
      e.preventDefault();
      row.classList.remove("over");
      const k = ctx.chapGlisse;
      ctx.chapGlisse = null;
      if (k && k !== c.chapitre) ordonner(k, c.chapitre);
    });
    return row;
  });
  return h("div", { class: "ap-chaps" },
    ...rows,
    etude.manuel && ctx.store
      ? h("div", { class: "muted small ap-manuel" }, "Ordre manuel · ",
          h("button", { class: "link small", type: "button", onclick: () => ctx.store.update(`echeances/${ech.id}`, { ordreManuel: null }).catch((e) => toast(e.message || e.code, "bad")) }, "réinitialiser"))
      : null);
}

function rangeeTache(ctx, x) {
  const { tache: t, projet: p } = x;
  const detail = [p.titre, `${duree(x.aPlanifierMin)} à planifier`, x.planifieMin ? `${duree(x.planifieMin)} planifiée${x.planifieMin >= 120 ? "s" : ""}` : null].filter(Boolean).join(" · ");
  return h("div", { class: "ap-row" },
    h("span", { class: "ring tp", "aria-hidden": "true" }),
    h("div", { class: "ap-body" },
      h("a", { class: "link plain", href: `#p-${p.id}`, onclick: () => (ctx.tacheSel = t.id) }, t.titre),
      h("div", { class: "muted small" }, detail)),
    h("button", { class: "btn sm", type: "button", onclick: () => ctx.planifierBloc(t.id, Math.min(x.aPlanifierMin, 180)) }, "Planifier"));
}
