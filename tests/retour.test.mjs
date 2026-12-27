// V2 : le retour après une révision (v2/ui/session/retour.js), dans la vraie
// page, avec un Rust simulé qui rapproche ou éloigne la prochaine.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { $, $$, calme, demandes, evenement, installer, messages, texte, toucher } from "./ecran.mjs";
import { AUJ, LUNDI, planFictif } from "./plan-fictif.mjs";

const CH2 = "Voir ch. 2 : Interruptions";
const FINI = AUJ - 2;

// Le ch. 2 de GEL est fini depuis deux jours : une révision aujourd'hui, une
// autre dans cinq. MAT voit toute la matière d'un coup.
function plan() {
  const v = planFictif();
  const de = (id) => v.travaux.find((i) => i.id === id);
  de("intra").parties = [{ nom: CH2, h: 2, p: 100, chapitre: { cle: "GEL-9999|2", jour: FINI, prevu: false } }];
  de("quiz").parties = [{ nom: "Voir la matière", h: 2, p: 100, chapitre: { cle: "quiz|v", jour: AUJ - 7, prevu: false } }];
  poser(v, "intra", CH2, 2, AUJ);
  poser(v, "intra", CH2, 7, AUJ + 5);
  poser(v, "quiz", "Voir la matière", 7, AUJ);
  return v;
}
const jour = (v, d) => v.journees[d - LUNDI];
function poser(v, id, partie, ecart, d, plus = {}) {
  const r = { k: `${id}|${partie}|${ecart}j`, id, partie, ecart, h: 0.25, prevue: false, deplacee: false, due: d };
  jour(v, d).rappels.push({ ...r, sans_retour: null, ajoutee: false, ...plus });
}

// 75 % : comme prévu. Moins : la prochaine se rapproche.
function faire(v, a) {
  v = structuredClone(v);
  if (a.type === "revision_faite") {
    const j = jour(v, a.d);
    const r = j.rappels.find((r) => r.k === a.k);
    j.rappels = j.rappels.filter((x) => x !== r);
    j.faits.push({ k: `s${j.faits.length}`, id: r.id, h: 0.25, avances: [], note: "", apres: false, rappel: r.partie, rev: r.k, retenu: null });
  } else if (a.type === "retour_revision") {
    const f = jour(v, a.d).faits.find((f) => f.k === a.k);
    f.retenu = a.retenu;
    f.note = a.note.trim();
    const r = v.journees.flatMap((j) => j.rappels.filter((r) => r.id === f.id && r.partie === f.rappel))[0];
    if (!r) return v;
    const sans = r.sans_retour ?? r.due;
    for (const j of v.journees) j.rappels = j.rappels.filter((x) => x !== r);
    const due = a.retenu == null ? sans : a.d + Math.max(1, Math.round(((sans - a.d) * a.retenu) / 75));
    jour(v, due).rappels.push({ ...r, due, sans_retour: due === sans ? null : sans });
  } else if (a.type === "retirer_seance") return structuredClone(base);
  return v;
}

const base = plan();
const etat = { v: base, refus: null };
const essai = ({ action }) => {
  if (etat.refus) throw etat.refus;
  return faire(etat.v, action);
};
installer({
  session: () => ({ vue: etat.v, avis: [], a_relier: [], cours: [] }),
  aide_disponible: () => false,
  essayer_action: essai,
  agir: (a) => (etat.v = essai(a)),
});
// Les minuteries attendent `passer`.
const attente = [];
globalThis.setTimeout = (f) => attente.push(f);
const passer = async () => {
  for (const f of attente.splice(0)) f();
  await calme();
};
await import("../v2/ui/session/index.js");
const { recevoir, ui } = await import("../v2/ui/session/etat.js");
const { toutDessiner } = await import("../v2/ui/session/index.js");

const ligne = (mot) => $$(".rvl").find((z) => z.textContent.includes(mot));
const bouton = (zone, a) => zone.querySelector(`[data-a=${a}]`);
const montrer = (v, d = AUJ) => {
  recevoir((etat.v = v));
  ui.jour = d;
  toutDessiner();
};
const fait = (v = base) => faire(v, { type: "revision_faite", d: AUJ, k: `intra|${CH2}|2j` });
const retour = (retenu, note = "", v = fait()) => faire(v, { type: "retour_revision", d: AUJ, k: "s0", retenu, note });

beforeEach(() => {
  document.body.dataset.page = "session";
  $("#page-session").hidden = false;
  etat.refus = null;
  document.activeElement = null;
  montrer(base);
  demandes.length = messages.length = attente.length = 0;
});

// ---- Dans la journée

test("une révision faite dit ce qui est resté, et quand vient la prochaine", () => {
  montrer(fait());
  assert.match(ligne("Interruptions").textContent, /GEL · fait, prochaine le 25 janv/);
  montrer(retour(30));
  assert.match(ligne("Interruptions").textContent, /fait, 30 %, prochaine le 22 janv/);
});

test("la prochaine révision rappelle ce qu'il en avait dit", () => {
  montrer(retour(30, "Les <priorités>"), AUJ + 2);
  assert.match(ligne("Interruptions").textContent, /déplacée après ton retour ?La dernière fois, 30 % : ?Les <priorités>/);
  montrer(retour(null, "À revoir"), AUJ + 5);
  assert.match(ligne("Interruptions").textContent, /7 jours après la fin du chapitre ?La dernière fois : ?À revoir/);
  montrer(fait(), AUJ + 5);
  assert.doesNotMatch(ligne("Interruptions").textContent, /dernière fois/, "rien de dit, rien à rappeler");
});

test("une révision posée en plus le dit, sauf si elle a été déplacée à la main", () => {
  const v = structuredClone(base);
  poser(v, "quiz", "Voir la matière", 9, AUJ + 1, { ajoutee: true });
  montrer(v, AUJ + 1);
  assert.match(ligne("matière").textContent, /ajoutée après ton retour/);
  jour(v, AUJ + 1).rappels[0].deplacee = true;
  montrer(v, AUJ + 1);
  assert.match(ligne("matière").textContent, /déplacée par toi/);
});

test("les lignes du réglage ne montrent pas une révision posée en plus", async () => {
  const { revisionsDe } = await import("../v2/ui/session/lignes.js");
  const v = structuredClone(base);
  const reglage = { ecarts: [], propres: {} };
  const avant = revisionsDe(v, reglage).length;
  poser(v, "intra", CH2, 9, AUJ + 7, { ajoutee: true });
  assert.equal(revisionsDe(v, reglage).length, avant);
});
