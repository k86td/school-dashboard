// « Cours et objectifs » (aperçu de tous les cours) et page d'un cours.
import { h, bar, box, STATUT_OBJ, toast } from "../ui.js";
import { depuis, dans, jourCourt, dateCourte, duree, heure, JOURS } from "../dates.js";
import {
  objectifsDuCours, objectifsDuChapitre, maitrises, dernierePratique, oublie, aRevoir, prochainBloc,
  dateEcheance, preparation, LIBELLE_ECHEANCE, COULEUR_ECHEANCE, minutesPrevues, minutesFaites,
} from "../model.js";

const COURT = { examen: "Examen", tp: "TP", projet: "Projet", labo: "Labo" };
const chapitresDe = (state, sigle) =>
  state.chapitres.filter((c) => c.cours === sigle).sort((a, b) => (a.ordre ?? a.num ?? 0) - (b.ordre ?? b.num ?? 0));
const chapKey = (ch) => ch.id.split("__")[1];
const chapNom = (ch) => `Ch. ${ch.num ?? ""} ${ch.titre}`.replace("Ch.  ", "");
const echeancesDe = (state, sigle) =>
  state.echeances.filter((e) => e.cours === sigle).sort((a, b) => dateEcheance(a) - dateEcheance(b));

function vide(ctx, texte) {
  return h("div", { class: "empty" },
    h("h2", null, "Aucun cours pour l'instant"),
    h("p", { class: "muted" }, texte),
    h("div", { class: "row" },
      h("button", { class: "btn primary", type: "button", onclick: () => ctx.openCoursForm() }, "+ Cours"),
    ),
  );
}

function boutons(ctx, sigle) {
  return [
    h("button", { class: "btn", type: "button", onclick: () => ctx.openEcheanceForm(sigle) }, "+ Échéance"),
    h("button", { class: "btn primary", type: "button", onclick: () => ctx.openConnaissances(sigle) }, "+ Connaissances"),
  ];
}

export function renderApercu(ctx) {
  const { state } = ctx;
  const cours = [...state.cours].sort((a, b) => (a.ordre ?? 0) - (b.ordre ?? 0) || a.id.localeCompare(b.id));
  const session = cours.find((c) => c.session)?.session;
  const top = h("header", { class: "top" },
    h("h1", null, "Cours et objectifs"),
    h("span", { class: "sub" }, [session ? `Session ${session}` : null, `${cours.length} cours`].filter(Boolean).join(" · ")),
    h("span", { class: "spacer" }),
    ...(cours.length ? boutons(ctx) : []),
  );
  if (!state.dbReady) return h("section", { class: "main" }, top, h("div", { class: "content" }, chargement(state)));
  if (!cours.length) return h("section", { class: "main" }, top, h("div", { class: "content" }, vide(ctx, "Ajoute tes cours de la session ici, ou demande à Claude de les créer pendant la revue. Chaque cours aura ses chapitres, ses objectifs et ses échéances.")));

  const now = state.now;
  const semaine = state.weekCurrentEvents || [];
  const cols = cours.map((c) => {
    const objs = objectifsDuCours(state.objectifs, c.id);
    const echs = echeancesDe(state, c.id).filter((e) => dateEcheance(e) >= now).slice(0, 3);
    const mine = semaine.filter((e) => e.cours === c.id);
    const plan = mine.filter((e) => e.type === "etude").reduce((s, e) => s + minutesPrevues(e), 0);
    const fait = mine.filter((e) => e.type === "etude").reduce((s, e) => s + minutesFaites(e), 0);
    const tp = mine.filter((e) => e.type === "tp").reduce((s, e) => s + minutesFaites(e), 0);
    const chaps = chapitresDe(state, c.id);
    const revoir = aRevoir(objs, 3, now);
    return h("article", { class: "ccol" },
      h("div", { class: "sec" },
        h("div", { class: "row" }, h("span", { class: "dot", style: { background: c.couleur || "var(--text-3)" } }), h("span", { class: "mono" }, c.id)),
        h("h2", null, c.nom || c.id),
        bar(maitrises(objs) / (objs.length || 1)),
        h("div", { class: "muted small" }, objs.length ? `${maitrises(objs)} objectifs maîtrisés sur ${objs.length}` : "Aucun objectif encore"),
      ),
      h("div", { class: "sec" }, h("h3", null, "Prochaines échéances"),
        echs.length ? echs.map((e) => {
          const d = dateEcheance(e);
          const proche = (d - now) / 86400000 < 3;
          return h("div", { class: "row between" },
            h("span", { class: "row" }, h("span", { class: "chip" }, COURT[e.type] || e.type), h("span", null, e.titre)),
            h("span", { class: `small ${proche ? "bad-t" : "muted"}` }, proche ? `${JOURS[d.getDay()]} · ${dans(d, now)}` : dateCourte(d)));
        }) : h("div", { class: "muted small" }, "Aucune échéance à venir")),
      h("div", { class: "sec stats" },
        h("div", null, h("b", null, duree(plan)), h("span", null, "étude planifiée")),
        h("div", null, h("b", null, duree(fait)), h("span", null, "faite cette semaine")),
        tp ? h("div", null, h("b", null, duree(tp)), h("span", null, "TP faits")) : null),
      h("div", { class: "sec" }, h("h3", null, "Chapitres"),
        chaps.length ? chaps.map((ch) => {
          const o = objectifsDuChapitre(state.objectifs, c.id, chapKey(ch));
          const dp = dernierePratique(o);
          return h("div", { class: "chrow" }, h("span", { class: "ell" }, chapNom(ch)), bar(maitrises(o) / (o.length || 1)),
            h("span", { class: `small ${oublie(dp, now) ? "warn-t" : "muted"}` }, depuis(dp, now)));
        }) : h("div", { class: "muted small" }, "Ajoute des connaissances pour créer les chapitres")),
      revoir.length ? h("div", { class: "sec" }, h("h3", null, "À revoir"),
        revoir.map((o) => h("div", { class: "row between" }, h("span", { class: "row" }, box(o.statut), h("span", null, o.texte)),
          h("span", { class: `small nowrap ${oublie(o.dernierePratique, now) ? "warn-t" : "muted"}` }, depuis(o.dernierePratique, now))))) : null,
      h("div", { class: "sec foot" }, h("a", { class: "link accent", href: `#c-${c.id}` }, "Ouvrir le cours →")),
    );
  });
  return h("section", { class: "main" }, top, h("div", { class: "content" }, h("div", { class: "ccols" }, ...cols)));
}

function chargement(state) {
  if (state.dbError) return h("div", { class: "banner warn" }, `La base du dashboard est indisponible : ${state.dbError.message || state.dbError.code}`);
  return h("div", { class: "banner muted" }, "Chargement des cours…");
}

export function renderCours(ctx, sigle) {
  const { state } = ctx;
  const c = state.cours.find((x) => x.id === sigle);
  const top = h("header", { class: "top" },
    h("span", { class: "mono big" }, sigle), h("h1", null, c?.nom || ""),
    h("span", { class: "spacer" }), ...(c ? boutons(ctx, sigle) : []));
  if (!state.dbReady) return h("section", { class: "main" }, top, h("div", { class: "content" }, chargement(state)));
  if (!c) return h("section", { class: "main" }, top, h("div", { class: "content" }, h("p", { class: "muted" }, "Ce cours n'existe pas dans la base.")));

  const now = state.now;
  const evs = state.horizonEvents || [];
  const echs = echeancesDe(state, sigle).filter((e) => dateEcheance(e) >= new Date(now.getTime() - 14 * 86400000));
  const cartes = echs.map((e) => {
    const d = dateEcheance(e);
    const p = preparation(e, { objectifs: state.objectifs, events: evs, now });
    const passe = d < now;
    const chapsTxt = e.type === "examen" ? chapitresTexte(state, e) : "";
    return h("button", { class: `ecard ${COULEUR_ECHEANCE[e.type]}`, type: "button", onclick: () => ctx.go(`echeances`, { selection: e.id }) },
      h("div", { class: "small muted" }, h("span", { class: "chip" }, LIBELLE_ECHEANCE[e.type]), ` · ${jourCourt(d)}${passe ? "" : ` · ${dans(d, now)}`}`),
      h("div", { class: "et" }, [e.titre, chapsTxt].filter(Boolean).join(" · ")),
      passe ? h("div", { class: "muted small" }, "Passée")
        : p.total ? [bar(p.fait / p.total, e.type === "examen" ? "" : `var(--c-${COULEUR_ECHEANCE[e.type]})`),
          h("div", { class: "muted small" }, e.type === "examen"
            ? `${p.fait} objectifs sur ${p.total} · ${duree(p.heuresPlanifiees * 60)} d'étude planifiées`
            : `${duree(p.fait * 60)} sur ${duree(p.total * 60)} estimées · ${p.prevus.length} blocs TP planifiés`)]
        : h("div", { class: "muted small" }, e.type === "examen" ? "Aucun objectif couvert encore" : "Effort non estimé"),
    );
  });

  const chaps = chapitresDe(state, sigle);
  ctx.ouverts ||= new Set();
  if (ctx.ouvrirChapitre) { ctx.ouverts.add(`${sigle}__${ctx.ouvrirChapitre}`); ctx.ouvrirChapitre = null; }
  const blocsChap = chaps.map((ch) => {
    const key = chapKey(ch);
    const objs = objectifsDuChapitre(state.objectifs, sigle, key).sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
    const dp = dernierePratique(objs);
    const open = ctx.ouverts.has(ch.id);
    return h("section", { class: `chap ${open ? "open" : ""}` },
      h("button", { class: "chap-h", type: "button", "aria-expanded": open ? "true" : "false", onclick: () => { open ? ctx.ouverts.delete(ch.id) : ctx.ouverts.add(ch.id); ctx.rerender(); } },
        h("span", { class: "serif" }, `Ch. ${ch.num ?? ""} — ${ch.titre}`),
        h("span", { class: "spacer" }),
        h("span", { class: `small ${oublie(dp, now) ? "warn-t" : "muted"}` }, dp ? `pratiqué ${depuis(dp, now)}` : "jamais pratiqué"),
        bar(maitrises(objs) / (objs.length || 1)),
        h("span", { class: "muted small num" }, `${maitrises(objs)} / ${objs.length}`)),
      open ? h("div", { class: "tbl-wrap" }, h("table", { class: "tbl" },
        h("thead", null, h("tr", null, h("th", { class: "w-box" }), h("th", null, "Objectif"), h("th", null, "Statut"), h("th", null, "Dernière pratique"), h("th", null, "Prochain bloc"))),
        h("tbody", null, ...objs.map((o) => {
          const pb = prochainBloc(evs, o.id, now);
          return h("tr", null,
            h("td", null, h("button", { class: "boxbtn", type: "button", "aria-label": o.statut === "maitrise" ? "Marquer non maîtrisé" : "Marquer maîtrisé", onclick: () => setStatut(ctx, o, o.statut === "maitrise" ? "encours" : "maitrise") }, box(o.statut))),
            h("td", null, o.texte, o.pages ? h("span", { class: "muted small" }, ` · p. ${o.pages}`) : null),
            h("td", null, h("button", { class: `pill-st obj-${o.statut || "afaire"}`, type: "button", title: "Changer le statut", onclick: () => setStatut(ctx, o, suivant(o.statut)) }, STATUT_OBJ[o.statut || "afaire"])),
            h("td", { class: oublie(o.dernierePratique, now) ? "warn-t" : "muted" }, depuis(o.dernierePratique, now)),
            h("td", { class: "muted" }, pb ? `${JOURS[pb.start.getDay()]} ${heure(pb.start)}` : "—"));
        })),
        objs.length ? null : h("tbody", null, h("tr", null, h("td", { colspan: 5, class: "muted" }, "Aucun objectif dans ce chapitre.")))))
        : null,
    );
  });

  return h("section", { class: "main" }, top,
    h("div", { class: "content" },
      cartes.length ? h("div", { class: "ecards" }, ...cartes) : h("div", { class: "banner muted" }, "Aucune échéance pour ce cours. Ajoute un examen ou une remise avec « + Échéance »."),
      chaps.length ? blocsChap : h("div", { class: "empty" }, h("p", { class: "muted" }, "Pas encore de chapitres. Importe des notes, diapos ou un énoncé avec « + Connaissances » : Claude en tire les chapitres et les objectifs.")),
    ));
}

const suivant = (s) => (s === "maitrise" ? "afaire" : s === "encours" ? "maitrise" : "encours");

async function setStatut(ctx, o, statut) {
  if (!ctx.store) return;
  try { await ctx.store.update(`objectifs/${o.id}`, { statut }); }
  catch (e) { toast(`Impossible d'enregistrer : ${e.message || e.code}`, "bad"); }
}

export function chapitresTexte(state, e) {
  const ch = e.chapitres || [];
  if (!ch.length) return "tout le cours";
  const nums = ch.map((k) => state.chapitres.find((c) => c.id === `${e.cours}__${k}`)?.num ?? k.replace(/^c/, "")).map(Number).filter((n) => !isNaN(n)).sort((a, b) => a - b);
  if (!nums.length) return "";
  const suite = nums.every((n, i) => i === 0 || n === nums[i - 1] + 1);
  return nums.length === 1 ? `Ch. ${nums[0]}` : suite ? `Ch. ${nums[0]} à ${nums.at(-1)}` : `Ch. ${nums.join(", ")}`;
}
