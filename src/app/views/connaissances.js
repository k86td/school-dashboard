// Flow « Ajouter des connaissances » : PDF ou texte collé → chapitres → objectifs → échéances.
import { h, icon, toast } from "../ui.js";
import { slug } from "../store.js";
import { dateEcheance } from "../model.js";
import { jourCourt } from "../dates.js";
import { drawer } from "./forms.js";

const PDFJS = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
const PDFJS_WORKER = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
const MAX_SECTION_CHARS = 60000;

export function nouveauFlow(cours) {
  return { step: 1, cours: cours || "", mode: "pdf", file: null, pages: null, texte: "", titre: "", busy: "", error: "", resume: "", sections: [], echeances: null, ajustement: "" };
}

/* ------------------------------------------------------------ pdf.js */

let pdfjsPromise = null;
function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = res;
    s.onerror = () => rej(new Error(`Chargement impossible : ${src}`));
    document.head.appendChild(s);
  });
}
function pdfjs() {
  // Le worker est chargé comme script : pdf.js l'utilise alors dans la page (pas de Worker d'une autre origine).
  pdfjsPromise ||= loadScript(PDFJS).then(() => loadScript(PDFJS_WORKER)).then(() => {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
    return window.pdfjsLib;
  });
  return pdfjsPromise;
}

export async function extrairePdf(file, onProgress) {
  const lib = await pdfjs();
  const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    let txt = "";
    let lastY = null;
    for (const it of tc.items) {
      const y = it.transform?.[5];
      if (lastY !== null && y !== undefined && Math.abs(y - lastY) > 2) txt += "\n";
      txt += it.str;
      if (y !== undefined) lastY = y;
    }
    pages.push(txt.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim());
    onProgress?.(i, doc.numPages);
  }
  return pages;
}

/* ------------------------------------------------------------ appels à Claude */

function contexteCours(ctx, sigle) {
  const { state } = ctx;
  const c = state.cours.find((x) => x.id === sigle);
  const chaps = state.chapitres.filter((x) => x.cours === sigle).sort((a, b) => (a.num ?? 0) - (b.num ?? 0));
  return {
    cours: `${sigle}${c ? ` (${c.nom})` : ""}`,
    chapitres: chaps.map((x) => ({ cle: x.id.split("__")[1], num: x.num, titre: x.titre })),
  };
}

const REGLES_OBJECTIFS = `Un objectif est une compétence vérifiable, formulée avec un verbe à l'infinitif (ex. « Calculer les coefficients d'une série de Fourier »), en français, en moins de 90 caractères.
Poids : 1 = environ 30 min de travail, 2 = 1 h, 3 = 1 h 30, 4 = 2 h et plus.
Marque "doublon": true si l'objectif reprend un objectif existant du chapitre (liste fournie).
Entre 3 et 10 objectifs par chapitre, sans répétition.`;

async function decouperPdf(ctx, f) {
  const sample = ctx.sample;
  const cc = contexteCours(ctx, f.cours);
  const tetes = f.pages.map((p, i) => `--- page ${i + 1} ---\n${p.slice(0, 220)}`).join("\n");
  const prompt = `Tu aides un étudiant à importer des notes de cours.
Cours : ${cc.cours}
Chapitres existants (clé, numéro, titre) : ${JSON.stringify(cc.chapitres)}
Document : « ${f.titre} », ${f.pages.length} pages. Voici le début de chaque page :
${tetes.slice(0, 180000)}

Repère les chapitres couverts par ce document et les pages de chacun. Rattache une section à un chapitre existant quand c'est la suite ou le même sujet (donne sa clé), sinon propose un nouveau chapitre (cle null). Garde le numéro de chapitre du document s'il en a un ; sinon prends un numéro qui suit les existants. Ignore les parties qui ne sont pas de la matière (révision, annexes, réponses, index).
Réponds seulement avec ce JSON :
{"resume":"une phrase pour l'étudiant","sections":[{"cle":"c6"|null,"num":7,"titre":"Transformée de Fourier","pageDebut":112,"pageFin":138}]}`;
  const out = await sample.json(prompt, { modelTier: "default" });
  const sections = (out?.sections || []).filter((s) => s && s.titre).map((s) => ({
    cle: cc.chapitres.some((c) => c.cle === s.cle) ? s.cle : null,
    num: Number(s.num) || null,
    titre: String(s.titre).slice(0, 120),
    pageDebut: clamp(Number(s.pageDebut) || 1, 1, f.pages.length),
    pageFin: clamp(Number(s.pageFin) || f.pages.length, 1, f.pages.length),
    objectifs: [],
  }));
  if (!sections.length) throw new Error("Claude n'a trouvé aucun chapitre dans ce PDF.");
  f.resume = String(out.resume || "");
  for (let i = 0; i < sections.length; i++) {
    const s = sections[i];
    f.busy = `Objectifs du chapitre ${i + 1} sur ${sections.length}…`;
    ctx.rerender();
    const texte = f.pages.slice(s.pageDebut - 1, s.pageFin).map((p, j) => `--- page ${s.pageDebut + j} ---\n${p}`).join("\n").slice(0, MAX_SECTION_CHARS);
    s.objectifs = await objectifsPour(ctx, f, s, texte);
  }
  return sections;
}

async function objectifsPour(ctx, f, s, texte) {
  const existants = ctx.state.objectifs.filter((o) => o.cours === f.cours && o.chapitre === s.cle).map((o) => o.texte);
  const prompt = `Cours : ${contexteCours(ctx, f.cours).cours}
Chapitre : ${s.num ? `Ch. ${s.num} ` : ""}${s.titre}
Objectifs déjà présents dans ce chapitre : ${JSON.stringify(existants)}
${REGLES_OBJECTIFS}
Texte du chapitre :
${texte}

Réponds seulement avec ce JSON : {"objectifs":[{"texte":"…","poids":2,"doublon":false}]}`;
  const out = await ctx.sample.json(prompt, { modelTier: "default" });
  return normObjectifs(Array.isArray(out) ? out : out?.objectifs);
}

async function decouperTexte(ctx, f) {
  const cc = contexteCours(ctx, f.cours);
  const existants = ctx.state.objectifs.filter((o) => o.cours === f.cours).map((o) => ({ cle: o.chapitre, texte: o.texte }));
  const prompt = `Tu aides un étudiant à importer de la matière de cours.
Cours : ${cc.cours}
Chapitres existants (clé, numéro, titre) : ${JSON.stringify(cc.chapitres)}
Objectifs existants : ${JSON.stringify(existants).slice(0, 20000)}
${REGLES_OBJECTIFS}
Texte collé :
${f.texte.slice(0, 150000)}

Repère les chapitres couverts. Rattache une section à un chapitre existant quand c'est le même sujet (donne sa clé), sinon propose un nouveau chapitre (cle null). Garde le numéro de chapitre du texte s'il en a un ; sinon prends un numéro qui suit les existants. Propose les objectifs de chaque section.
Réponds seulement avec ce JSON :
{"resume":"une phrase pour l'étudiant","sections":[{"cle":"c6"|null,"num":7,"titre":"…","objectifs":[{"texte":"…","poids":2,"doublon":false}]}]}`;
  const out = await ctx.sample.json(prompt, { modelTier: "default" });
  f.resume = String(out?.resume || "");
  const sections = (out?.sections || []).filter((s) => s && s.titre).map((s) => ({
    cle: cc.chapitres.some((c) => c.cle === s.cle) ? s.cle : null,
    num: Number(s.num) || null,
    titre: String(s.titre).slice(0, 120),
    objectifs: normObjectifs(s.objectifs),
  }));
  if (!sections.length) throw new Error("Claude n'a trouvé aucun chapitre dans ce texte.");
  return sections;
}

async function ajuster(ctx, f) {
  const consigne = f.ajustement.trim();
  if (!consigne) return;
  f.busy = "Claude ajuste la proposition…";
  f.error = "";
  ctx.rerender();
  try {
    const actuel = f.sections.map((s) => ({ cle: s.cle, num: s.num, titre: s.titre, pageDebut: s.pageDebut, pageFin: s.pageFin, objectifs: s.objectifs.filter((o) => !o.retire).map((o) => ({ texte: o.texte, poids: o.poids, doublon: o.doublon })) }));
    const prompt = `Voici une proposition de chapitres et d'objectifs pour le cours ${contexteCours(ctx, f.cours).cours} :
${JSON.stringify(actuel)}
Chapitres existants : ${JSON.stringify(contexteCours(ctx, f.cours).chapitres)}
${REGLES_OBJECTIFS}
L'étudiant demande : « ${consigne} »
Applique la demande et renvoie la proposition complète, même forme. Réponds seulement avec ce JSON : {"sections":[…]}`;
    const out = await ctx.sample.json(prompt, { modelTier: "default" });
    const cc = contexteCours(ctx, f.cours);
    const sections = (out?.sections || []).filter((s) => s && s.titre).map((s) => ({
      cle: cc.chapitres.some((c) => c.cle === s.cle) ? s.cle : null,
      num: Number(s.num) || null,
      titre: String(s.titre).slice(0, 120),
      pageDebut: s.pageDebut ? Number(s.pageDebut) : undefined,
      pageFin: s.pageFin ? Number(s.pageFin) : undefined,
      objectifs: normObjectifs(s.objectifs),
    }));
    if (sections.length) { f.sections = sections; f.ajustement = ""; }
  } catch (e) {
    f.error = erreurSample(e);
  }
  f.busy = "";
  ctx.rerender();
}

function normObjectifs(list) {
  return (Array.isArray(list) ? list : []).filter((o) => o && o.texte).slice(0, 15).map((o) => ({
    texte: String(o.texte).slice(0, 160),
    poids: clamp(Math.round(Number(o.poids) || 1), 1, 4),
    doublon: !!o.doublon,
    garder: !o.doublon,
    retire: false,
  }));
}

const clamp = (n, a, b) => Math.max(a, Math.min(b, n));

function erreurSample(e) {
  switch (e?.code) {
    case "not_granted": return "L'accès à Claude n'est pas autorisé pour cette page.";
    case "rate_limited": return "Trop de demandes à Claude pour le moment. Réessaie dans une minute.";
    case "invalid_json": return "La réponse de Claude n'était pas lisible. Réessaie, ou réduis la source.";
    default: return `Claude n'a pas pu répondre : ${e?.message || e?.code || e}`;
  }
}

/* ------------------------------------------------------------ rendu */

export function renderConnaissances(ctx) {
  const f = ctx.flow;
  const { state } = ctx;
  const coursNom = f.cours ? `Ajouter des connaissances · ${f.cours}` : "Ajouter des connaissances";
  const steps = h("ol", { class: "steps" },
    ...["Source", "Objectifs", "Échéances"].map((l, i) => h("li", { class: f.step > i + 1 ? "done" : f.step === i + 1 ? "on" : "" }, h("span", { class: "n" }, f.step > i + 1 ? "✓" : String(i + 1)), l)));
  let body, foot;
  if (!ctx.sample) {
    body = [steps, h("div", { class: "banner warn" }, "Cette vue ne peut pas interroger Claude. Ouvre le dashboard dans claude.ai, ou importe la matière pendant la revue avec Claude.")];
  } else if (f.step === 1) [body, foot] = etapeSource(ctx, f, steps);
  else if (f.step === 2) [body, foot] = etapeObjectifs(ctx, f, steps);
  else [body, foot] = etapeEcheances(ctx, f, steps);
  return drawer(ctx, coursNom, body, foot);
}

function etapeSource(ctx, f, steps) {
  const { state } = ctx;
  const body = [steps,
    !ctx.drawerCours ? h("div", { class: "field" }, h("label", { for: "kn-cours" }, "Cours"),
      h("select", { class: "input", id: "kn-cours", onchange: (e) => { f.cours = e.target.value; ctx.rerender(); } },
        h("option", { value: "" }, "Choisir un cours…"), ...state.cours.map((c) => h("option", { value: c.id, selected: c.id === f.cours }, `${c.id} · ${c.nom}`)))) : null,
    h("div", { class: "field" }, h("span", { class: "flabel" }, "Source"),
      h("div", { class: "row" },
        h("button", { type: "button", class: `fbtn ${f.mode === "pdf" ? "on accent" : ""}`, onclick: () => { f.mode = "pdf"; f.error = ""; ctx.rerender(); } }, "PDF"),
        h("button", { type: "button", class: `fbtn ${f.mode === "texte" ? "on accent" : ""}`, onclick: () => { f.mode = "texte"; f.error = ""; ctx.rerender(); } }, "Texte collé"))),
    f.mode === "pdf"
      ? h("label", { class: "drop", for: "kn-file" },
          icon("fichier"),
          h("span", null, f.file ? `${f.file.name}${f.pages ? ` · ${f.pages.length} pages` : ""}` : "Choisir un PDF (notes, diapos, énoncé)"),
          h("input", { type: "file", id: "kn-file", accept: "application/pdf,.pdf", class: "sr", onchange: (e) => { f.file = e.target.files[0] || null; f.pages = null; f.titre = f.file?.name.replace(/\.pdf$/i, "") || ""; f.error = ""; ctx.rerender(); } }))
      : h("div", { class: "field" },
          h("label", { for: "kn-titre" }, "Titre de la source"),
          h("input", { class: "input", id: "kn-titre", placeholder: "Notes du cours 9", value: f.titre, oninput: (e) => (f.titre = e.target.value) }),
          h("label", { for: "kn-texte" }, "Texte"),
          h("textarea", { class: "input area", id: "kn-texte", rows: 12, placeholder: "Colle ici le plan de cours, des notes ou un énoncé…", oninput: (e) => { f.texte = e.target.value; majPret(f); } }, f.texte)),
    f.busy ? h("div", { class: "banner muted", role: "status" }, h("span", { class: "spin" }), f.busy) : null,
    f.error ? h("div", { class: "banner warn" }, f.error) : null,
  ];
  const pret = estPret(f);
  const foot = [h("span", { class: "muted small" }, "Site web et livre viendront plus tard."), h("span", { class: "spacer" }),
    h("button", { class: "btn primary", type: "button", id: "kn-go", disabled: !pret || !!f.busy, onclick: () => analyser(ctx, f) }, "Analyser avec Claude")];
  return [body, foot];
}

const estPret = (f) => !!f.cours && (f.mode === "pdf" ? !!f.file : f.texte.trim().length > 40);
function majPret(f) {
  const b = document.getElementById("kn-go");
  if (b) b.disabled = !estPret(f) || !!f.busy;
}

async function analyser(ctx, f) {
  f.error = "";
  try {
    if (f.mode === "pdf") {
      f.busy = "Lecture du PDF…";
      ctx.rerender();
      f.pages = await extrairePdf(f.file, (i, n) => { f.busy = `Lecture du PDF… page ${i} sur ${n}`; if (i % 5 === 0 || i === n) ctx.rerender(); });
      const total = f.pages.reduce((s, p) => s + p.length, 0);
      if (total < f.pages.length * 20) {
        f.busy = "";
        f.error = "Ce PDF semble scanné : il ne contient presque pas de texte. Copie le texte et utilise « Texte collé ».";
        return ctx.rerender();
      }
      f.busy = "Claude repère les chapitres…";
      ctx.rerender();
      f.sections = await decouperPdf(ctx, f);
    } else {
      if (!f.titre.trim()) f.titre = "Texte collé";
      f.busy = "Claude repère les chapitres et les objectifs…";
      ctx.rerender();
      f.sections = await decouperTexte(ctx, f);
    }
    f.busy = "";
    f.step = 2;
  } catch (e) {
    f.busy = "";
    f.error = e?.code ? erreurSample(e) : e.message || String(e);
  }
  ctx.rerender();
}

function etapeObjectifs(ctx, f, steps) {
  const { state } = ctx;
  const existants = state.chapitres.filter((c) => c.cours === f.cours).sort((a, b) => (a.num ?? 0) - (b.num ?? 0));
  const nbObj = f.sections.reduce((s, x) => s + x.objectifs.filter((o) => o.garder && !o.retire).length, 0);
  const heures = f.sections.reduce((s, x) => s + x.objectifs.filter((o) => o.garder && !o.retire).reduce((t, o) => t + o.poids, 0), 0) * 0.5;
  const body = [steps,
    f.resume ? h("p", { class: "claude-note" }, h("span", { class: "spark", "aria-hidden": "true" }, "✻"), f.resume) : null,
    ...f.sections.map((s, si) => h("section", { class: "ksec" },
      h("header", null,
        s.cle
          ? h("span", { class: "serif ktitle" }, chapLabel(existants, s.cle))
          : h("div", { class: "ktitle knew" },
              h("span", { class: "serif" }, "Ch."),
              h("input", { class: "input mini knum", type: "number", min: "0", "aria-label": "Numéro du chapitre", id: `kn-num-${si}`, value: s.num ?? "", oninput: (e) => (s.num = Number(e.target.value) || null) }),
              h("input", { class: "input mini serif ktit", "aria-label": "Titre du chapitre", id: `kn-tit-${si}`, value: s.titre, oninput: (e) => (s.titre = e.target.value) })),
        h("div", { class: "kmeta" },
          h("span", { class: s.cle ? "muted small" : "chip accent small" }, s.cle ? "existant" : "nouveau"),
          s.pageDebut ? h("span", { class: "muted small nowrap" }, `p. ${s.pageDebut} à ${s.pageFin}`) : null,
          h("select", { class: "input mini ksel", "aria-label": "Rattacher à", title: "Rattacher à un chapitre existant", id: `kn-sec-${si}`, onchange: (e) => { s.cle = e.target.value || null; ctx.rerender(); } },
            h("option", { value: "", selected: !s.cle }, "Nouveau chapitre"),
            ...existants.map((c) => { const k = c.id.split("__")[1]; return h("option", { value: k, selected: s.cle === k }, `Ch. ${c.num ?? ""} ${c.titre}`); })))),
      s.objectifs.some((o) => !o.retire) ? null : h("div", { class: "muted small kempty" }, "Aucun objectif proposé pour ce chapitre."),
      ...s.objectifs.map((o, oi) => o.retire ? null : h("div", { class: `kobj ${o.garder ? "" : "off"}` },
        h("input", { type: "checkbox", id: `kn-o-${si}-${oi}`, checked: o.garder, "aria-label": "Garder cet objectif", onchange: (e) => { o.garder = e.target.checked; ctx.rerender(); } }),
        h("input", { class: "input bare", value: o.texte, "aria-label": "Texte de l'objectif", id: `kn-t-${si}-${oi}`, oninput: (e) => (o.texte = e.target.value) }),
        o.doublon ? h("span", { class: "mono small muted" }, "doublon") : null,
        h("select", { class: "input mini mono", "aria-label": "Poids", id: `kn-p-${si}-${oi}`, onchange: (e) => { o.poids = Number(e.target.value); ctx.rerender(); } },
          ...[1, 2, 3, 4].map((p) => h("option", { value: p, selected: o.poids === p }, `poids ${p}`))),
        h("button", { class: "btn icon ghost", type: "button", "aria-label": "Retirer", onclick: () => { o.retire = true; ctx.rerender(); } }, icon("fermer")))),
      h("button", { class: "link small", type: "button", onclick: () => { s.objectifs.push({ texte: "", poids: 1, doublon: false, garder: true, retire: false }); ctx.rerender(); } }, "+ Ajouter un objectif"),
    )),
    h("form", { class: "ask", onsubmit: (e) => { e.preventDefault(); ajuster(ctx, f); } },
      h("input", { class: "input bare", id: "kn-ajust", placeholder: "Demander un ajustement à Claude…", value: f.ajustement, oninput: (e) => (f.ajustement = e.target.value) }),
      h("button", { class: "btn icon", type: "submit", "aria-label": "Envoyer", disabled: !!f.busy }, "↵")),
    f.busy ? h("div", { class: "banner muted", role: "status" }, h("span", { class: "spin" }), f.busy) : null,
    f.error ? h("div", { class: "banner warn" }, f.error) : null,
  ];
  const foot = [h("button", { class: "btn", type: "button", onclick: () => { f.step = 1; ctx.rerender(); } }, "‹ Retour"), h("span", { class: "spacer" }),
    h("span", { class: "muted small" }, `${f.sections.length} chapitre${f.sections.length > 1 ? "s" : ""} · ${nbObj} objectifs · ≈ ${String(heures).replace(".", ",")} h`),
    h("button", { class: "btn primary", type: "button", disabled: !nbObj || !!f.busy, onclick: () => { f.step = 3; ctx.rerender(); } }, "Continuer")];
  return [body, foot];
}

function chapLabel(existants, cle) {
  const c = existants.find((x) => x.id.endsWith(`__${cle}`));
  return c ? `Ch. ${c.num ?? ""} — ${c.titre}` : cle;
}

function etapeEcheances(ctx, f, steps) {
  const { state } = ctx;
  const now = state.now;
  const exams = state.echeances.filter((e) => e.cours === f.cours && e.type === "examen" && dateEcheance(e) >= now).sort((a, b) => dateEcheance(a) - dateEcheance(b));
  if (!f.echeances) f.echeances = new Set(exams.slice(0, 1).map((e) => e.id)); // pré-coché : le prochain examen
  const body = [steps,
    h("p", null, "Quelles échéances couvrent ces chapitres ?"),
    exams.length ? h("div", { class: "col" }, ...exams.map((e) => h("label", { class: "check card" },
      h("input", { type: "checkbox", id: `kn-e-${e.id}`, checked: f.echeances.has(e.id), onchange: (ev) => (ev.target.checked ? f.echeances.add(e.id) : f.echeances.delete(e.id)) }),
      h("span", null, h("b", null, e.titre), h("span", { class: "muted" }, ` · ${jourCourt(dateEcheance(e))}${(e.chapitres || []).length ? "" : " · tout le cours"}`)))))
      : h("p", { class: "muted" }, "Aucun examen à venir pour ce cours. Tu pourras en ajouter un avec « + Échéance »."),
    h("p", { class: "muted small" }, "Les blocs d'étude seront placés à la prochaine revue avec Claude."),
    f.busy ? h("div", { class: "banner muted", role: "status" }, h("span", { class: "spin" }), f.busy) : null,
    f.error ? h("div", { class: "banner warn" }, f.error) : null,
  ];
  const foot = [h("button", { class: "btn", type: "button", onclick: () => { f.step = 2; ctx.rerender(); } }, "‹ Retour"), h("span", { class: "spacer" }),
    h("button", { class: "btn primary", type: "button", disabled: !!f.busy, onclick: () => enregistrer(ctx, f) }, "Enregistrer")];
  return [body, foot];
}

async function enregistrer(ctx, f) {
  const { state, store } = ctx;
  f.busy = "Enregistrement…";
  f.error = "";
  ctx.rerender();
  try {
    const stamp = new Date().toISOString().slice(0, 10);
    let sourceId = `${f.cours}__${slug(f.titre || "source").toLowerCase()}-${stamp}`;
    for (let i = 2; state.sources.some((s) => s.id === sourceId); i++) sourceId = `${sourceId}-${i}`;
    let assetId = null;
    if (f.mode === "pdf" && f.file && ctx.assets) {
      try { assetId = (await ctx.assets.upload(f.file)).id; } catch { /* le PDF reste utilisable sans copie */ }
    }
    const touches = [];
    const utilises = new Set(state.chapitres.filter((c) => c.cours === f.cours).map((c) => c.id.split("__")[1]));
    for (const s of f.sections) {
      const objs = s.objectifs.filter((o) => o.garder && !o.retire && o.texte.trim());
      if (!objs.length) continue;
      let cle = s.cle;
      if (!cle) {
        let n = s.num || utilises.size + 1;
        cle = `c${n}`;
        while (utilises.has(cle)) cle = `c${++n}`;
        utilises.add(cle);
        await store.set(`chapitres/${f.cours}__${cle}`, { cours: f.cours, num: n, titre: s.titre.trim(), ordre: n });
      }
      touches.push(cle);
      const deja = state.objectifs.filter((o) => o.cours === f.cours && o.chapitre === cle).map((o) => Number(o.id.split("__o")[1]) || 0);
      let next = Math.max(0, ...deja) + 1;
      for (const o of objs) {
        await store.set(`objectifs/${f.cours}__${cle}__o${next++}`, {
          cours: f.cours, chapitre: cle, texte: o.texte.trim(), statut: "afaire", poids: o.poids,
          dernierePratique: null, source: sourceId, pages: s.pageDebut ? `${s.pageDebut}-${s.pageFin}` : null,
        });
      }
    }
    await store.set(`sources/${sourceId}`, {
      cours: f.cours, type: f.mode === "pdf" ? "pdf" : "texte", titre: f.titre || f.file?.name || "Source",
      assetId, pages: f.pages?.length || null, chapitres: touches,
    });
    for (const id of f.echeances || []) {
      const e = state.echeances.find((x) => x.id === id);
      if (!e || !(e.chapitres || []).length) continue; // vide = tout le cours
      await store.update(`echeances/${id}`, { chapitres: [...new Set([...(e.chapitres || []), ...touches])] });
    }
    toast(`${touches.length} chapitre${touches.length > 1 ? "s" : ""} enregistré${touches.length > 1 ? "s" : ""}.`);
    f.busy = "";
    ctx.closeDrawer();
    ctx.go(`c-${f.cours}`);
  } catch (e) {
    f.busy = "";
    f.error = `Enregistrement incomplet : ${e.message || e.code}. Ce qui a été écrit reste dans la base.`;
    ctx.rerender();
  }
}
