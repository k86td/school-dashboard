// Aujourd'hui : jauges « où j'en suis, où je devrais être » par échéance + liste du jour liée. Voir docs/DESIGN.md §13.2-13.3.
import { h, bar, toast } from "../ui.js";
import { JOURS_LONGS, MOIS_LONGS, JOURS, duree, ymd, joursEntre, depuis } from "../dates.js";
import { dateEcheance, LIBELLE_ECHEANCE, aRevoir } from "../model.js";
import { jauge, ETATS, gainElement, projection, elementsDuJour, libelleEcartMin, phasesParDefaut } from "../jauge.js";
import { donnees, couleurEch, lienElement, basculerElement, echeancesFutures, blocDe, nouvelId } from "./plan.js";
import { heure } from "../dates.js";

const JOURS_PROCHES = 14;

export function renderAujourdhui(ctx) {
  const { state } = ctx;
  const now = state.now;
  const data = donnees(state);
  const aujourdhui = ymd(now);
  const echs = echeancesFutures(state);
  const jauges = echs.map((e) => jauge(e, data, now));
  const proches = jauges.filter((j) => j.jours <= JOURS_PROCHES || j.mode === "sans");
  const loin = jauges.filter((j) => !proches.includes(j));
  const comptes = {};
  for (const j of jauges) if (j.etat) comptes[j.etat] = (comptes[j.etat] || 0) + 1;
  const resume = [["risque", "à risque"], ["retard", "en retard"], ["ok", "dans les temps"], ["avance", "en avance"]].filter(([k]) => comptes[k]);

  const top = h("header", { class: "top" },
    h("h1", null, "Aujourd'hui"),
    h("span", { class: "sub" }, `${JOURS_LONGS[now.getDay()]} ${now.getDate()} ${MOIS_LONGS[now.getMonth()]}`),
    h("span", { class: "spacer" }),
    h("button", { class: "btn primary", type: "button", onclick: () => ctx.openEcheanceForm() }, "+ Échéance"));

  let gauches;
  if (!state.dbReady) gauches = h("div", { class: "banner muted" }, state.dbError ? `La base est indisponible : ${state.dbError.message || state.dbError.code}` : "Chargement…");
  else if (!echs.length) gauches = h("div", { class: "empty" }, h("h2", null, "Aucune échéance à venir"),
    h("p", { class: "muted" }, "Ajoute tes échéances (ou dépose tes plans de cours dans une conversation avec Claude) : chacune aura sa jauge."),
    h("button", { class: "btn primary", type: "button", onclick: () => ctx.openEcheanceForm() }, "+ Échéance"));
  else gauches = [
    h("div", { class: "sum" }, ...resume.map(([k, l]) => h("span", { class: `status ${ETATS[k].cls}` }, `${comptes[k]} ${l}`))),
    ...proches.map((j) => rangee(ctx, j)),
    loin.length ? h("h3", { class: "glabel later-h" }, "Plus tard") : null,
    ...loin.map((j) => rangee(ctx, j, true)),
  ];

  return h("section", { class: "main" }, top,
    h("div", { class: "content ajd" },
      h("section", { class: "ajd-jauges" },
        h("h2", { class: "sec-t" }, "Où j'en suis, où je devrais être"),
        h("div", { class: "muted small" }, "Le trait blanc est la cible d'aujourd'hui, calculée à partir des phases de chaque échéance."),
        gauches),
      h("section", { class: "ajd-jour" }, listeDuJour(ctx, data, aujourdhui, jauges))));
}

/* ------------------------------------------------------------ jauges */

function barre(j, compact) {
  const total = j.phases.reduce((s, p) => s + p.part, 0) || 1;
  return h("div", { class: `gauge ${compact ? "compact" : ""}`, role: "img", "aria-label": `Progression ${Math.round(j.progression)} %, cible ${Math.round(j.cible)} %` },
    ...j.phases.map((p) => h("div", { class: "ph", style: { flex: String(Math.max(1, p.part)) / total } }, h("i", { style: { width: `${Math.min(100, p.pct)}%` } }))),
    h("span", { class: "mk", style: { left: `${Math.min(100, j.cible).toFixed(1)}%` } }, compact ? null : h("b", null, `cible ${Math.round(j.cible)} %`)));
}

function rangee(ctx, j, loin) {
  const { state } = ctx;
  const e = j.ech;
  const d = dateEcheance(e);
  const sel = ctx.jaugeSel === e.id;
  const cours = state.cours.find((c) => c.id === e.cours);
  const meta = [e.cours, LIBELLE_ECHEANCE[e.type]].join(" · ");
  const quand = j.jours <= 0 ? "aujourd'hui" : j.jours === 1 ? "demain" : `dans ${Math.round(j.jours)} j`;
  const date = h("div", { class: "edate" }, h("span", null, JOURS[d.getDay()].toUpperCase()), h("b", null, d.getDate()), h("small", null, quand));
  const titre = h("div", { class: "ti" }, h("b", null, e.titre), h("span", { class: "muted" }, ` · ${meta}`));
  if (j.mode === "sans") {
    return h("div", { class: `gr ${loin ? "later" : ""}`, style: { "--ech": couleurEch(e) } }, date,
      h("div", { class: "gmain" }, titre, h("div", { class: "muted small" }, "Pas encore de phases : la jauge a besoin d'un plan (Comprendre → Pratiquer → Réviser).")),
      h("div", { class: "gside" }, h("button", { class: "btn", type: "button", disabled: !ctx.store, onclick: () => ctx.openPhasesForm(e.id) }, "Définir les phases")));
  }
  const etat = ETATS[j.etat];
  const ecart = libelleEcartMin(j.ecartMin, duree);
  const courant = j.phases.find((p) => p.pct < 100)?.id;
  return h("div", { class: `gr ${sel ? "sel" : ""} ${loin ? "later" : ""}`, style: { "--ech": couleurEch(e) } },
    h("button", { class: "gr-hit", type: "button", "aria-expanded": sel ? "true" : "false", "aria-label": `${e.titre} : détails de la jauge`, onclick: () => { ctx.jaugeSel = sel ? null : e.id; ctx.rerender(); } }),
    date,
    h("div", { class: "gmain" }, titre, barre(j, loin && !sel),
      loin && !sel ? null : h("div", { class: "pl" }, ...j.phases.map((p) => h("span", { class: p.id === courant ? "cur" : "", style: { flex: String(Math.max(1, p.part)) } }, p.part >= 20 ? p.nom : "")))),
    h("div", { class: "gside" }, h("div", { class: "num" }, `${Math.round(j.progression)} %`, h("span", null, ` / ${Math.round(j.cible)} %`)),
      h("span", { class: `status ${etat.cls}` }, etat.label), ecart && j.etat !== "fini" && j.ecart > 0 ? h("div", { class: "delta" }, ecart) : null),
    sel ? detail(ctx, j) : null);
}

function detail(ctx, j) {
  const { state } = ctx;
  const e = j.ech;
  const lignes = j.phases.map((p, i) => {
    const courant = p.id === (j.phases.find((x) => x.pct < 100)?.id);
    let ligne;
    if (p.mode === "objectifs") ligne = "objectifs vus";
    else if (p.mode === "manuel") ligne = "à la main";
    else if (p.mode === "projet") ligne = "tâches du projet";
    else ligne = `${(state.plan || []).filter((x) => x.echeance === e.id && x.phase === p.id && x.fait).length} / ${(state.plan || []).filter((x) => x.echeance === e.id && x.phase === p.id).length} éléments faits`;
    return h("div", { class: `dp ${courant ? "cur" : ""}` }, h("b", null, `${i + 1} · ${p.nom}`),
      h("div", { class: "muted" }, `${Math.round(p.pct)} % · ${ligne}`),
      h("div", { class: "muted" }, `${p.part} % de la préparation · limite ${p.limite.slice(8)}/${p.limite.slice(5, 7)}`));
  });
  const aujourdhui = ymd(state.now);
  const nb = (state.plan || []).filter((x) => x.jour === aujourdhui && x.echeance === e.id && !x.fait).length;
  return h("div", { class: "detail" }, ...lignes,
    h("div", { class: "dline" },
      j.mode === "phases" ? h("button", { class: "btn", type: "button", disabled: !ctx.store, onclick: () => ctx.openPhasesForm(e.id) }, "Modifier les phases") : null,
      h("button", { class: "btn", type: "button", disabled: !ctx.store, onclick: () => ctx.openElementForm(null, { echeance: e.id, jour: aujourdhui }) }, "+ Élément"),
      h("span", { class: "muted small" }, nb ? `${nb} élément${nb > 1 ? "s" : ""} de la liste du jour ${nb > 1 ? "font" : "fait"} avancer cette jauge.` : "Rien de prévu aujourd'hui pour cette échéance.")));
}

/* ------------------------------------------------------------ liste du jour */

function listeDuJour(ctx, data, aujourdhui, jauges) {
  const { state } = ctx;
  const items = elementsDuJour(data.plan, aujourdhui);
  const parId = new Map(jauges.map((j) => [j.ech.id, j]));
  const totalMin = items.reduce((s, x) => s + (Number(x.dureeMin) || 0), 0);
  const faitMin = items.filter((x) => x.fait).reduce((s, x) => s + (Number(x.dureeMin) || 0), 0);

  const ligne = (x) => {
    const j = x.echeance ? parId.get(x.echeance) : null;
    const gain = j && !x.fait ? gainElement(x, j, data) : 0;
    const c = state.cours.find((k) => k.id === (x.cours || j?.ech.cours));
    const bloc = blocDe(state, x);
    return h("div", { class: `td ${x.fait ? "done" : ""} ${ctx.jaugeSel && x.echeance === ctx.jaugeSel ? "hl" : ""}` },
      h("button", { class: `box ${x.fait ? "ok" : ""}`, type: "button", role: "checkbox", "aria-checked": x.fait ? "true" : "false", "aria-label": `${x.fait ? "Décocher" : "Cocher"} : ${x.titre}`, disabled: !ctx.store, onclick: () => basculerElement(ctx, x) }),
      h("div", null, h("button", { class: "t linkish", type: "button", onclick: () => ctx.openElementForm(x.id) }, x.titre),
        h("div", { class: "m" }, c ? h("span", { class: "dot", style: { background: c.couleur } }) : null, c ? h("span", null, c.id) : null, lienElement(state, x),
          bloc ? h("span", { class: "ck" }, `⏱ ${heure(bloc.start)}`) : null,
          x.tache ? h("span", null, "tâche de projet") : null)),
      h("div", { class: "r" }, duree(Number(x.dureeMin) || 0), gain >= 0.5 ? h("b", null, `+${Math.round(gain)} %`) : null));
  };

  // Rappels « si j'ai le temps » : objectifs à revoir (méthode §5.3) des cours qui ont une échéance proche.
  const coursActifs = new Set(echeancesFutures(state).filter((e) => joursEntre(state.now, dateEcheance(e)) <= 21).map((e) => e.cours));
  const dejaPlaces = new Set(data.plan.filter((p) => !p.fait).flatMap((p) => p.obj || []));
  const rappels = aRevoir(state.objectifs.filter((o) => coursActifs.has(o.cours) && !dejaPlaces.has(o.id)), 2, state.now);

  const projections = [...new Set(items.filter((x) => !x.fait && x.echeance).map((x) => x.echeance))].map((id) => parId.get(id)).filter((j) => j && j.phases)
    .map((j) => ({ j, p: projection(j, data, aujourdhui) })).filter((x) => x.p > x.j.progression + 0.5);

  return [
    h("h2", { class: "sec-t" }, "À faire aujourd'hui"),
    h("div", { class: "muted small" }, "Tiré de ma semaine. Chaque ligne dit ce qu'elle fait avancer."),
    h("div", { class: "today" },
      items.length ? items.map(ligne) : h("div", { class: "td-vide" }, h("p", { class: "muted" }, "Rien de prévu aujourd'hui."), h("p", { class: "muted small" }, "Place des éléments dans Ma semaine, ou ajoutes-en un ici.")),
      rappels.length ? [h("div", { class: "hd" }, "Si j'ai le temps"), ...rappels.map((o) => rappel(ctx, o, aujourdhui))] : null,
      items.length ? h("div", { class: "capline" }, bar(totalMin ? faitMin / totalMin : 0), h("span", null, `${duree(faitMin)} faites sur ${duree(totalMin)}`)) : null),
    projections.length ? h("div", { class: "proj" }, h("b", null, "Si tout est fait ce soir : "),
      projections.map(({ j, p }, i) => `${i ? ", " : ""}${j.ech.titre} à ${Math.round(p)} %`).join(""), ` (cible d'aujourd'hui : ${projections.map(({ j }) => Math.round(j.cible) + " %").join(", ")}).`) : null,
    h("div", { class: "row" },
      h("button", { class: "btn", type: "button", disabled: !ctx.store, onclick: () => ctx.openElementForm(null, { jour: aujourdhui }) }, "+ Ajouter un élément"),
      h("button", { class: "btn", type: "button", onclick: () => ctx.go("ma-semaine") }, "Ouvrir ma semaine")),
  ];
}

function rappel(ctx, o, aujourdhui) {
  const { state } = ctx;
  const c = state.cours.find((k) => k.id === o.cours);
  const ech = echeancesFutures(state).find((e) => e.cours === o.cours && e.type === "examen");
  const phase = ech ? phasesParDefautId(ech) : "";
  const ajouter = async () => {
    try {
      await ctx.store.set(`plan/${nouvelId()}`, { titre: `Rappel : ${o.texte}`.slice(0, 120), dureeMin: 20, jour: aujourdhui, echeance: ech?.id || null, phase: phase || null, cours: o.cours, obj: [o.id], fait: false, ordre: (state.plan || []).length });
      toast("Rappel ajouté à aujourd'hui.");
    } catch (e) { toast(`Impossible d'ajouter : ${e.message || e.code}`, "bad"); }
  };
  return h("div", { class: "td" }, h("span", { class: "box dashed", "aria-hidden": "true" }),
    h("div", null, h("div", { class: "t" }, `Rappel : ${o.texte}`),
      h("div", { class: "m" }, c ? h("span", { class: "dot", style: { background: c.couleur } }) : null, h("span", null, o.cours), h("span", null, o.dernierePratique ? `pratiqué ${depuis(o.dernierePratique, state.now)}` : "jamais pratiqué"))),
    h("div", { class: "r" }, "20 min", h("button", { class: "btn mini-btn", type: "button", disabled: !ctx.store, onclick: ajouter }, "+ Aujourd'hui")));
}

/** Dernière phase d'une échéance (la révision) : là où un rappel compte. */
function phasesParDefautId(ech) {
  const ph = ech.phases?.length ? ech.phases : [];
  return ph.length ? ph[ph.length - 1].id : "";
}
