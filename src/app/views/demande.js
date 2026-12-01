// Zone « Demander à Claude » de la vue semaine : Claude propose des changements, la personne les applique.
import { h, toast } from "../ui.js";
import { isoLocal, addDays, jourCourt, heure, ymd } from "../dates.js";
import { messageErreur, COLOR_ID } from "../agenda.js";
import { validerOperations, tagAjout, tagModifie } from "../operations.js";
import { objTagId, objDocId, formatTag, replaceTag } from "../tag.js";
import { dateEcheance } from "../model.js";
import { planRevision } from "../revision.js";

const VERBE = { ajouter: "AJOUT", modifier: "MODIFIE", retirer: "RETIRE" };

export function renderDemande(ctx) {
  if (!ctx.sample || !ctx.agenda?.calendarId) return null;
  const d = (ctx.demande ||= { texte: "", busy: false, proposition: null, error: "" });
  const prop = d.proposition;
  return h("div", { class: "demande" },
    prop ? h("div", { class: "card prop" },
      prop.message ? h("p", { class: "small" }, h("span", { class: "spark", "aria-hidden": "true" }, "✻"), prop.message) : null,
      prop.ok.length
        ? h("ul", { class: "ops" }, ...prop.ok.map((op) => h("li", null, h("span", { class: `opv ${op.op}` }, VERBE[op.op]), h("span", null, decrire(op, ctx)))))
        : h("p", { class: "muted small" }, "Aucun changement à appliquer."),
      prop.rejets.length ? h("p", { class: "muted small" }, `${prop.rejets.length} changement${prop.rejets.length > 1 ? "s" : ""} ignoré${prop.rejets.length > 1 ? "s" : ""} : ${prop.rejets.map((r) => r.raison).join(", ")}.`) : null,
      h("div", { class: "row" },
        h("span", { class: "spacer" }),
        h("button", { class: "btn", type: "button", disabled: d.busy, onclick: () => { d.proposition = null; ctx.rerender(); } }, "Annuler"),
        prop.ok.length ? h("button", { class: "btn primary", type: "button", disabled: d.busy, onclick: () => appliquer(ctx) }, d.busy ? "Application…" : "Appliquer") : null))
      : null,
    d.error ? h("div", { class: "banner warn small" }, d.error) : null,
    h("form", { class: "ask", onsubmit: (e) => { e.preventDefault(); demander(ctx); } },
      h("textarea", { class: "input bare", id: "demande-texte", rows: 1, placeholder: "Demander à Claude…", "aria-label": "Demander une modification à Claude",
        oninput: (e) => { d.texte = e.target.value; e.target.style.height = "auto"; e.target.style.height = `${Math.min(e.target.scrollHeight, 140)}px`; },
        onkeydown: (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); demander(ctx); } } }, d.texte),
      h("button", { class: "btn icon", type: "submit", "aria-label": "Envoyer", disabled: d.busy }, d.busy && !prop ? h("span", { class: "spin" }) : "↵")),
  );
}

function decrire(op, ctx) {
  const quand = (a, b) => `${jourCourt(a)} ${heure(a)} – ${heure(b)}`;
  const texte = (id) => ctx.state.objectifs.find((o) => o.id === objDocId(id))?.texte || id;
  if (op.op === "ajouter") return `${op.titre} · ${op.cours} · ${quand(op.debut, op.fin)}${op.obj.length ? ` · ${op.obj.length} obj.` : ""}`;
  if (op.op === "retirer") return `${op.ev.titre} · ${quand(op.ev.start, op.ev.end)}`;
  const ch = [];
  if (op.titre) ch.push(`renommé « ${op.titre} »`);
  if (op.debut) ch.push(`${quand(op.ev.start, op.ev.end)} → ${quand(op.debut, op.fin)}`);
  if (op.obj) {
    const avant = op.ev.objIds.map(objTagId);
    const plus = op.obj.filter((id) => !avant.includes(id)).map(texte);
    const moins = avant.filter((id) => !op.obj.includes(id)).map(texte);
    if (plus.length) ch.push(`+ ${plus.join(", ")}`);
    if (moins.length) ch.push(`− ${moins.join(", ")}`);
  }
  if (op.echeance !== undefined) ch.push(op.echeance ? `prépare ${ctx.state.echeances.find((e) => e.id === objDocId(op.echeance))?.titre || op.echeance}` : "ne prépare plus d'échéance");
  return `${op.ev.titre} (${jourCourt(op.ev.start)}) : ${ch.join(" ; ")}`;
}

function contexte(ctx) {
  const { state } = ctx;
  const lundi = ctx.semaine;
  const evs = (state.weekEvents || []).map((e) => ({
    id: e.id, titre: e.titre, type: e.type, modifiable: !!e.tag, cours: e.cours || undefined,
    debut: e.allDay ? ymd(e.start) : isoLocal(e.start).slice(0, 16),
    fin: e.allDay ? undefined : isoLocal(e.end).slice(0, 16),
    statut: e.statut || undefined, obj: e.objIds.length ? e.objIds.map(objTagId) : undefined,
    echeance: e.echeance ? objTagId(e.echeance) : undefined,
  }));
  const echeances = state.echeances.filter((e) => dateEcheance(e) >= state.now).sort((a, b) => dateEcheance(a) - dateEcheance(b)).slice(0, 12)
    .map((e) => ({ id: objTagId(e.id), titre: e.titre, type: e.type, date: e.date, chapitres: e.chapitres }));
  // Objectifs déjà visés par un bloc de la semaine, même maîtrisés, puis les non maîtrisés.
  const vises = new Set((state.weekEvents || []).flatMap((e) => e.objIds));
  // Priorité de révision (§5.3) pour les examens à venir : la plus haute l'emporte.
  const prio = new Map();
  for (const e of state.echeances.filter((x) => x.type === "examen" && dateEcheance(x) >= state.now)) {
    const plan = planRevision(e, { objectifs: state.objectifs, chapitres: state.chapitres, seances: state.seances || [], events: state.horizonEvents || [], now: state.now });
    for (const x of plan.retenus) if (!prio.has(x.o.id) || prio.get(x.o.id).priorite < x.priorite) prio.set(x.o.id, { priorite: x.priorite });
    for (const x of plan.coupes) if (!prio.has(x.o.id)) prio.set(x.o.id, { priorite: x.priorite, laisseDeCote: true });
  }
  const objectifs = state.objectifs.filter((o) => vises.has(o.id)).concat(state.objectifs.filter((o) => !vises.has(o.id) && (o.statut !== "maitrise" || prio.has(o.id))))
    .sort((a, b) => (prio.get(b.id)?.priorite ?? -1) - (prio.get(a.id)?.priorite ?? -1))
    .slice(0, 200).map((o) => {
      const p = prio.get(o.id);
      return { id: objTagId(o.id), texte: o.texte, priorite: p ? Math.round(p.priorite * 100) / 100 : undefined, laisseDeCote: p?.laisseDeCote || undefined };
    });
  const sel = (state.weekEvents || []).find((e) => e.id === ctx.selection);
  return {
    maintenant: isoLocal(state.now).slice(0, 16),
    evenementSelectionne: sel ? sel.id : undefined,
    semaine: { du: isoLocal(lundi).slice(0, 10), au: isoLocal(addDays(lundi, 6)).slice(0, 10) },
    cours: state.cours.map((c) => ({ sigle: c.id, nom: c.nom })),
    evenements: evs, echeances, objectifs,
  };
}

async function demander(ctx) {
  const d = ctx.demande;
  const consigne = d.texte.trim();
  if (!consigne || d.busy) return;
  d.busy = true; d.error = ""; d.proposition = null;
  ctx.rerender();
  const prompt = `Tu modifies l'agenda d'étude d'un étudiant. Voici l'état actuel (heures locales, sans fuseau) :
${JSON.stringify(contexte(ctx))}

Demande de l'étudiant : « ${consigne} »

Règles :
- Ne modifie que des événements "modifiable": true (référence-les par leur id). Les autres sont des contraintes (occupé).
- Pour changer un événement existant (objectifs, titre, heures, échéance), utilise "modifier" sur son id, avec seulement les champs qui changent. Ne crée jamais un nouvel événement pour modifier un bloc existant, et ne renomme pas un bloc pour y ajouter un objectif.
- "ajouter" sert seulement quand l'étudiant demande un nouveau bloc.
- « Ce bloc », « cette session » ou une demande sans bloc précis désigne "evenementSelectionne" s'il existe. Si plusieurs blocs correspondent et qu'aucun n'est sélectionné, ne propose rien et demande lequel dans "message".
- Les objectifs se désignent par leur id exact pris dans "objectifs" ; n'invente pas d'id.
- Pour choisir les objectifs d'un bloc d'étude, prends ceux de plus haute "priorite" (poids × risque d'oubli) du cours et de l'échéance préparée. Évite ceux marqués "laisseDeCote" (coupés faute de temps) sauf si l'étudiant les demande.
- Types : etude (bloc d'étude), tp (bloc TP/projet), labo, examen, remise. Un bloc d'étude vise si possible des objectifs (ids "SIGLE/cN/oN") et l'échéance qu'il prépare (id "SIGLE/xxx").
- Évite les chevauchements, garde des blocs de 60 à 120 min sauf demande contraire.
- Si la demande est ambiguë ou impossible, ne propose rien et explique pourquoi dans "message".
Réponds seulement avec ce JSON :
{"message":"une ou deux phrases pour l'étudiant","operations":[
 {"op":"ajouter","titre":"…","type":"etude","cours":"SIGLE","debut":"AAAA-MM-JJTHH:MM","fin":"AAAA-MM-JJTHH:MM","obj":["SIGLE/c5/o3"],"echeance":"SIGLE/xxx"},
 {"op":"modifier","id":"…","titre":"…","debut":"AAAA-MM-JJTHH:MM","fin":"AAAA-MM-JJTHH:MM","ajouterObj":["SIGLE/c5/o4"],"retirerObj":["SIGLE/c5/o3"],"echeance":"SIGLE/xxx"},
 {"op":"retirer","id":"…"}]}`;
  try {
    const out = await ctx.sample.json(prompt, { modelTier: "default" });
    const v = validerOperations(out?.operations, { events: ctx.state.weekEvents || [], cours: ctx.state.cours, objectifs: ctx.state.objectifs.map((o) => objTagId(o.id)) });
    d.proposition = { message: String(out?.message || ""), ...v };
    d.texte = "";
  } catch (e) {
    d.error = e?.code === "not_granted" ? "L'accès à Claude n'est pas autorisé pour cette page."
      : e?.code === "rate_limited" ? "Trop de demandes pour le moment. Réessaie dans une minute."
      : e?.code === "invalid_json" ? "La réponse de Claude n'était pas lisible. Reformule ta demande."
      : `Claude n'a pas pu répondre : ${e?.message || e?.code || e}`;
  }
  d.busy = false;
  ctx.rerender();
}

async function appliquer(ctx) {
  const d = ctx.demande;
  const { agenda } = ctx;
  d.busy = true;
  ctx.rerender();
  let faits = 0;
  for (const op of d.proposition.ok) {
    try {
      if (op.op === "ajouter") {
        await agenda.mcp.callTool("Google Calendar", "create_event", {
          calendarId: agenda.calendarId, summary: op.titre, description: formatTag(tagAjout(op)),
          startTime: isoLocal(op.debut), endTime: isoLocal(op.fin), colorId: COLOR_ID[op.type], notificationLevel: "NONE",
        });
      } else if (op.op === "modifier") {
        const champs = { titre: op.titre, debut: op.debut, fin: op.fin };
        if (op.obj || op.echeance !== undefined) champs.description = replaceTag(op.ev.description, tagModifie(op.ev, op));
        await agenda.majEvenement(op.ev, champs);
      } else if (op.op === "retirer") await agenda.retirer(op.ev);
      faits++;
    } catch (e) {
      toast(`${VERBE[op.op]} ${op.titre || op.ev?.titre} : ${messageErreur(e)}`, "bad");
    }
  }
  await agenda.rafraichir();
  d.busy = false;
  d.proposition = null;
  toast(`${faits} changement${faits > 1 ? "s" : ""} appliqué${faits > 1 ? "s" : ""} à l'agenda.`);
  ctx.rerender();
}

