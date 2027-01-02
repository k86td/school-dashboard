// V2 : les cours par session dans « Organiser ».
import assert from "node:assert/strict";
import { test } from "node:test";
import { $, $$, evenement, installer, messages, texte, toucher } from "./ecran.mjs";
import { planFictif } from "./plan-fictif.mjs";

const SESSIONS = [["A2026", "Automne 2026"], ["H2027", "Hiver 2027"], ["E2027", "Été 2027"]];
const cours = (nom, plus = {}) => ({
  cle: nom, nom, details: "Dossier LearnHarness trouvé", c: null, choisie: null, trouvee: "Hiver 2027", ajoute: false, ...plus,
});
const trimestre = (nom, plus) => ({ nom, courant: false, passe: false, cours: [], ...plus });
const hiver = (...l) => trimestre("Hiver 2027", { courant: true, cours: l });
const automne = trimestre("Automne 2026", {
  passe: true,
  cours: [cours("Math2", { cle: "folder_1", trouvee: "Automne 2026" }), cours("<OSA>")],
});
const vue = (...trimestres) => ({ trimestres, sessions_offertes: SESSIONS });

const ranges = [];
let refus = null;
let reponse = null;
const plan = { ...planFictif(), estimations: [{ sorte: "devoir", h: 3 }] };
installer({
  session: () => ({ vue: plan, avis: [], a_relier: [], cours: [], sigles: ["GEL-2000", "GEL-9999"] }),
  ranger_cours: ({ demande }) => {
    if (refus) throw refus;
    ranges.push(demande);
    return reponse ?? vue(hiver(), automne);
  },
});
globalThis.SORTES = { devoir: "Devoir" };
globalThis.montrerOrganiser = (v) => montrerLesCours(v);
await import("../v2/ui/session/index.js");
await import("../v2/ui/cours.js");
const { ajouterUnTravail } = await import("../v2/ui/session/fiches.js");

const options = () => $$("#ct option").map((o) => o.textContent + ("selected" in o.attributs ? "*" : ""));
const envoyer = async (session) => {
  $("#ct").value = session;
  await evenement("#cf", "submit");
};

test("la session courante en haut, les passées repliées avec leurs cours à côté", () => {
  montrerLesCours(vue(hiver(cours("GEL-9999", { c: 7 })), automne));
  const [courante, passee] = $$(".trimestre");
  assert.equal(courante.balise, "section");
  assert.match(courante.textContent, /^Hiver 2027session courante ?Ajouter un cours/);
  assert.equal(courante.querySelector(".titre-ligne").textContent, "GEL-9999");
  assert.equal(courante.querySelector(".dot").attributs.style, "background:var(--c1)");
  assert.equal(passee.balise, "details");
  assert.equal(passee.attributs.open, undefined);
  assert.equal(passee.querySelector("summary").textContent, "Automne 2026Math2, <OSA>");
  assert.equal(passee.querySelector(".dot").attributs.style, undefined);
  assert.equal($$("#cours-plus").length, 1);
});

test("une session dépliée le reste quand la page se refait", async () => {
  const passee = $("details");
  passee.open = true;
  await evenement(passee, "toggle");
  montrerLesCours(vue(hiver(), automne));
  assert.equal($("details").attributs.open, "");
  assert.match(texte("section.trimestre"), /Aucun cours pour l'instant/);
  $("details").open = false;
  await evenement("details", "toggle");
  montrerLesCours(vue(hiver(), automne));
  assert.equal($("details").attributs.open, undefined);
});

test("ajouter un cours : la session courante est déjà choisie, un refus laisse la fiche ouverte", async () => {
  await toucher("#cours-plus");
  assert.equal(texte("#dt"), "Ajouter un cours");
  assert.deepEqual(options(), ["Automne 2026", "Hiver 2027*", "Été 2027"]);
  assert.equal($("#cr"), null);
  $("#cg").value = "antennes";
  refus = "« antennes » n'est pas un sigle (ex. MAT-1900).";
  await envoyer("H2027");
  assert.equal(messages.at(-1), refus);
  assert.equal($("#fiche").open, true);
  refus = null;
  $("#cg").value = "gel 2000";
  await envoyer("H2027");
  assert.deepEqual(ranges.at(-1), { cours: "gel 2000", nouveau: true, trimestre: "H2027" });
  assert.equal(messages.at(-1), "Ajouté sous « Hiver 2027 ».");
  assert.equal($("#fiche").open, false);
});

test("déplacer un cours, puis le remettre où l'app le trouve", async () => {
  montrerLesCours(vue(hiver(), automne));
  await toucher("[data-cle=folder_1]");
  assert.equal(texte("#dt"), "Math2");
  assert.deepEqual(options(), ["Trouvée par l'app : Automne 2026*", "Automne 2026", "Hiver 2027", "Été 2027"]);
  reponse = vue(hiver(), trimestre("Été 2027", { cours: [automne.cours[0]] }));
  await envoyer("E2027");
  assert.deepEqual(ranges.at(-1), { cours: "folder_1", nouveau: false, trimestre: "E2027" });
  assert.equal(messages.at(-1), "Math2 est sous « Été 2027 ».");
  const perdu = cours("PHI-1000", { choisie: "H2027", trouvee: null });
  montrerLesCours(vue(hiver(perdu)));
  await toucher("[data-cle=PHI-1000]");
  assert.deepEqual(options(), ["Pas encore trouvée par l'app", "Automne 2026", "Hiver 2027*", "Été 2027"]);
  reponse = vue(hiver(), trimestre("Session à trouver", { cours: [perdu] }));
  await envoyer("");
  assert.deepEqual(ranges.at(-1), { cours: "PHI-1000", nouveau: false, trimestre: null });
  assert.equal(messages.at(-1), "PHI-1000 est sous « Session à trouver ».");
});

test("un cours ajouté à la main se retire", async () => {
  montrerLesCours(vue(hiver(cours("GEL-2000", { choisie: "H2027", trouvee: null, ajoute: true }))));
  await toucher("[data-cle=GEL-2000]");
  assert.deepEqual(options(), ["Automne 2026", "Hiver 2027*", "Été 2027"]);
  await toucher("#cr");
  assert.deepEqual(ranges.at(-1), { cours: "GEL-2000", nouveau: false, trimestre: null });
  assert.equal(messages.at(-1), "GEL-2000 est retiré.");
});

test("un cours rangé dans la session s'offre quand on ajoute un travail, une seule fois", () => {
  ajouterUnTravail();
  const sigles = $$("#cc option").map((o) => o.attributs.value);
  assert.deepEqual(sigles, ["GEL-9999", "MAT-9991", "GEL-2000", "", "+"]);
});
