// Zone « Demander à Claude » de la vue semaine : Claude propose des changements, la personne les applique.
import { h, toast } from "../ui.js";
import { isoLocal, addDays, jourCourt, heure, ymd } from "../dates.js";
import { messageErreur, COLOR_ID } from "../agenda.js";
import { validerOperations, tagAjout } from "../operations.js";
import { objTagId, formatTag } from "../tag.js";
import { dateEcheance } from "../model.js";

const VERBE = { ajouter: "AJOUT", deplacer: "DÉPLACE", renommer: "RENOMME", retirer: "RETIRE" };

export function renderDemande(ctx) {
  if (!ctx.sample || !ctx.agenda?.calendarId) return null;
  const d = (ctx.demande ||= { texte: "", busy: false, proposition: null, error: "" });
  const prop = d.proposition;
  return h("div", { class: "demande" },
    prop ? h("div", { class: "card prop" },
      prop.message ? h("p", { class: "small" }, h("span", { class: "spark", "aria-hidden": "true" }, "✻"), prop.message) : null,
      prop.ok.length
        ? h("ul", { class: "ops" }, ...prop.ok.map((op) => h("li", null, h("span", { class: `opv ${op.op}` }, VERBE[op.op]), h("span", null, decrire(op)))))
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

function decrire(op) {
  const quand = (a, b) => `${jourCourt(a)} ${heure(a)} – ${heure(b)}`;
  if (op.op === "ajouter") return `${op.titre} · ${op.cours} · ${quand(op.debut, op.fin)}`;
  if (op.op === "deplacer") return `${op.ev.titre} : ${quand(op.ev.start, op.ev.end)} → ${quand(op.debut, op.fin)}`;
  if (op.op === "renommer") return `${op.ev.titre} → ${op.titre}`;
  return `${op.ev.titre} · ${quand(op.ev.start, op.ev.end)}`;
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
  const objectifs = state.objectifs.filter((o) => o.statut !== "maitrise").slice(0, 150).map((o) => ({ id: objTagId(o.id), texte: o.texte }));
  return {
    maintenant: isoLocal(state.now).slice(0, 16),
    semaine: { du: isoLocal(lundi).slice(0, 10), au: isoLocal(addDays(lundi, 6)).slice(0, 10) },
    cours: state.cours.map((c) => ({ sigle: c.id, nom: c.nom })),
    evenements: evs, echeances, objectifsNonMaitrises: objectifs,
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
- Types : etude (bloc d'étude), tp (bloc TP/projet), labo, examen, remise. Un bloc d'étude vise si possible des objectifs (ids "SIGLE/cN/oN") et l'échéance qu'il prépare (id "SIGLE/xxx").
- Évite les chevauchements, garde des blocs de 60 à 120 min sauf demande contraire.
- Si la demande est ambiguë ou impossible, ne propose rien et explique pourquoi dans "message".
Réponds seulement avec ce JSON :
{"message":"une ou deux phrases pour l'étudiant","operations":[
 {"op":"ajouter","titre":"…","type":"etude","cours":"SIGLE","debut":"AAAA-MM-JJTHH:MM","fin":"AAAA-MM-JJTHH:MM","obj":["SIGLE/c5/o3"],"echeance":"SIGLE/xxx"},
 {"op":"deplacer","id":"…","debut":"AAAA-MM-JJTHH:MM","fin":"AAAA-MM-JJTHH:MM"},
 {"op":"renommer","id":"…","titre":"…"},
 {"op":"retirer","id":"…"}]}`;
  try {
    const out = await ctx.sample.json(prompt, { modelTier: "default" });
    const v = validerOperations(out?.operations, { events: ctx.state.weekEvents || [], cours: ctx.state.cours });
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
      } else if (op.op === "deplacer") await agenda.deplacer(op.ev, op.debut, op.fin);
      else if (op.op === "renommer") await agenda.renommer(op.ev, op.titre);
      else if (op.op === "retirer") await agenda.retirer(op.ev);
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

