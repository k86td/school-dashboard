// Builds a LearnHarness data folder shaped like Tristan's, through LearnHarness's own
// store code (folder actions, atomic writes, mermaid plan parsing, tree creation).
// Usage: LH_DATA_DIR=<dir> node gen.mjs <learnharness repo>
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
const LH = process.argv[2];
const { PATHS } = await import(LH + "/config.ts");
const { writeFileAtomicSync } = await import(LH + "/src/store/atomic-write.ts");
const { sourceOrganizationStore } = await import(LH + "/src/store/source-organization.ts");
const { applyOrganizationAction, parseOrganizationAction } = await import(LH + "/src/core/source-organization.ts");
const { parseMermaidPlan } = await import(LH + "/src/agent/tools/mermaid-plan.ts");
const { createTree } = await import(LH + "/src/core/plan-tree.ts");
const { buildSessionTree, flattenSessionTree } = await import(LH + "/src/core/session-folders.ts");

let clock = Date.parse("2026-09-08T14:00:00Z");
const tick = (min = 3) => (clock += min * 60000);
const iso = () => new Date(clock).toISOString();
let n = 0;
const uid = () => `${Date.now().toString(36)}${(n++).toString(36)}`;

// Same id shape and write as chats.ts createChat/writeChat (version stamp, tab JSON).
function writeChat(record) {
  fs.mkdirSync(PATHS.chats, { recursive: true });
  writeFileAtomicSync(path.join(PATHS.chats, `${record.id}.json`), JSON.stringify({ ...record, version: 2 }, null, "\t"));
}
const assistant = (content) => ({ id: `msg_${uid()}`, role: "assistant", content, api: "openai-completions",
  provider: "openrouter", model: "test", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  stopReason: "toolUse", timestamp: tick(1) });
const user = (text) => ({ id: `msg_${uid()}`, role: "user", content: [{ type: "text", text }], timestamp: tick(1) });
const result = (call, details, text = "ok") => ({ id: `msg_${uid()}`, role: "toolResult", toolCallId: call.id,
  toolName: call.name, content: [{ type: "text", text }], details, isError: false, timestamp: tick(1) });
const call = (name, args) => ({ type: "toolCall", id: `call_${uid()}`, name, arguments: args });

function teach(title, mermaid, steps) {
  tick(60 * 24);
  const id = `chat_${Date.now().toString(36)}_${randomUUID().slice(0, 8)}`;
  const createdAt = iso();
  const messages = [user(`Je veux étudier : ${title}`)];
  let tree;
  for (const m of [mermaid].flat()) {
    const parsed = parseMermaidPlan(m);
    if (!parsed.ok) throw new Error(parsed.problems.join("\n"));
    tree = createTree(parsed.plan.nodes, parsed.plan.edges);
    const c = call("plan_init", { mermaid: m });
    messages.push(assistant([{ type: "text", text: "Voici le plan." }, c]), result(c, { ok: true, tree }));
  }
  for (const [kind, nodeId] of steps) {
    const c = kind === "explain"
      ? call("explain", { type: "check", nodeId, question: `Explique ${nodeId}`, explanation: "…" })
      : call("quiz", { type: "check", nodeId, question: `Question sur ${nodeId}`,
          options: [{ label: "A" }, { label: "B" }], correctAnswer: "A", explanation: "…" });
    messages.push(assistant([c]), result(c, { answer: "A", correct: true }), user("ok"));
  }
  writeChat({ id, title, createdAt, updatedAt: iso(), messages, tree });
  return id;
}
function practice(title, problems) {
  tick(60 * 20);
  const id = `chat_${Date.now().toString(36)}_${randomUUID().slice(0, 8)}`;
  const createdAt = iso();
  const messages = [user(`Exercices : ${title}`)];
  for (let i = 0; i < problems; i++) {
    const c = call("problem", { statement: `Exercice ${i + 1}` });
    const d = call("conclude", { outcome: i % 2 ? "solvedWithHints" : "solved" });
    messages.push(assistant([c]), result(c, {}), user("réponse"), assistant([d]), result(d, {}));
  }
  writeChat({ id, title, createdAt, updatedAt: iso(), messages, kind: "practice" });
  return id;
}
function empty(title) { // a session just started, no plan yet
  tick(60 * 30);
  const id = `chat_${Date.now().toString(36)}_${randomUUID().slice(0, 8)}`;
  writeChat({ id, title: title, createdAt: iso(), updatedAt: iso(), messages: [user("Salut")] });
  return id;
}

// Folder actions, exactly as the sidebar sends them (server/source-organization.ts change()).
function act(raw, sourceIds) {
  const action = parseOrganizationAction(raw);
  const fresh = { id: `folder_${randomUUID()}`, createdAt: new Date().toISOString() };
  sourceOrganizationStore.write(applyOrganizationAction(sourceOrganizationStore.read(), action, new Set(sourceIds), fresh));
  return fresh.id;
}

const S = {};
S.math = [
  teach("Intégrales doubles et changement de variables",
    "graph TD\n  rect[Intégrale sur un rectangle] --> fubini[Théorème de Fubini] --> regions[Régions générales]\n  regions --> polaire[Coordonnées polaires] --> jacobien[Jacobien]\n  jacobien --> applications[Aires et masses]",
    [["quiz", "rect"], ["quiz", "fubini"], ["explain", "regions"], ["quiz", "polaire"]]),
  teach("Séries : Taylor, puis Fourier (ch. 4 et 5)",
    ["graph TD\n  taylor[Polynôme de Taylor] --> reste[Reste]",
     "graph TD\n  taylor[Polynôme de Taylor] --> reste[Reste de Lagrange] --> series[Séries entières]\n  series --> rayon[Rayon de convergence]\n  periodiques[Fonctions périodiques] --> coeffs[Coefficients de Fourier] --> convergence[Convergence de Dirichlet] --> parseval[Parseval]"],
    [["quiz", "taylor"], ["quiz", "reste"], ["quiz", "reste"], ["explain", "series"]]),
  practice("Exos intégrales doubles", 3),
];
S.circuits = [
  teach("Thévenin et Norton",
    "graph LR\n  sources[Sources indépendantes] --> thevenin[Équivalent de Thévenin]\n  sources --> norton[Équivalent de Norton]\n  thevenin --> transfo[Transformation de sources]\n  norton --> transfo\n  transfo --> puissance[Transfert maximal de puissance]",
    [["quiz", "sources"], ["quiz", "thevenin"], ["quiz", "norton"], ["quiz", "transfo"], ["quiz", "puissance"]]),
  teach("Analyse nodale et maillage",
    "graph TD\n  kcl[Loi des noeuds] --> nodale[Analyse nodale] --> supernoeud[Supernoeud]\n  kvl[Loi des mailles] --> maillage[Analyse par maillage] --> supermaille[Supermaille]",
    [["quiz", "kcl"], ["quiz", "nodale"]]),
  practice("Exercices Thévenin", 2),
];
S.mesures = [
  teach("Incertitudes et propagation",
    "graph TD\n  types[Types d'erreurs] --> moyenne[Moyenne et écart-type] --> propagation[Propagation des incertitudes] --> chiffres[Chiffres significatifs]",
    [["quiz", "types"]]),
  empty("Oscilloscope"),
];
S.osa = [
  teach("Signaux et systèmes LTI",
    "graph TD\n  signaux[Signaux continus et discrets] --> lti[Systèmes LTI] --> convolution[Convolution] --> reponse[Réponse impulsionnelle]\n  lti --> stabilite[Stabilité BIBO]",
    []),
];
S.logique = [
  teach("Algèbre de Boole et Karnaugh",
    "graph TD\n  portes[Portes logiques] --> boole[Algèbre de Boole] --> canonique[Formes canoniques] --> karnaugh[Tables de Karnaugh]\n  karnaugh --> bascules[Bascules]",
    [["quiz", "portes"], ["quiz", "boole"], ["quiz", "canonique"]]),
];
const libre = teach("Comment apprendre efficacement", "graph TD\n  rappel[Rappel actif] --> espacement[Répétition espacée]", [["quiz", "rappel"]]);

const all = () => fs.readdirSync(PATHS.chats).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5));
const aut = act({ action: "create-folder", name: "Automne 2026", parentId: null }, all());
const noms = { math: "Math2", circuits: "Circuits", mesures: "Mesures", osa: "OSA", logique: "Logique" };
for (const [k, nom] of Object.entries(noms)) {
  const f = act({ action: "create-folder", name: nom, parentId: aut }, all());
  for (const id of S[k]) act({ action: "move", kind: "source", id, parentId: f }, all());
}
// An empty folder made ahead of next semester, like the sidebar allows.
act({ action: "create-folder", name: "Hiver 2027", parentId: null }, all());

// What the LearnHarness sidebar would show, from its own tree builder.
const sessions = all().map((id) => JSON.parse(fs.readFileSync(path.join(PATHS.chats, id + ".json"), "utf8")));
const tree = buildSessionTree(sessions, sourceOrganizationStore.read(), { query: "" });
for (const row of flattenSessionTree(tree, () => true))
  console.log("  ".repeat(row.depth) + (row.type === "folder" ? `[${row.folder.name}]` : row.session.title));
void libre;
