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
  ui.retour = null;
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

// ---- Le panneau

const barre = () => $(".retro [type=range]");
const tirer = (n) => evenement(barre(), "input", { value: String(n) });
const lacher = () => evenement(barre(), "change");
const gestes = () => demandes.filter(([c]) => c === "agir").map(([, a]) => a);

test("« C'est fait » compte tout de suite et ouvre le panneau, sans rien demander", async () => {
  await toucher(bouton(ligne("Interruptions"), "fait"));
  assert.deepEqual(gestes(), [{ type: "revision_faite", d: AUJ, k: `intra|${CH2}|2j` }]);
  assert.ok($(".retro").matches(".ouvert"));
  assert.match(texte(".quest"), /Tire la barre, si tu veux\.$/);
  assert.equal(barre().value, 75);
  assert.equal(texte(".suite"), "Prochaine révision du ch. 2 dans 5 jours, lundi 25 janv., comme prévu.");
  assert.ok(document.activeElement === barre());
  await toucher(".retro [data-a=fermer]");
  assert.equal($(".retro"), null);
  assert.equal(gestes().length, 1);
  assert.ok(document.activeElement === bouton(ligne("Interruptions"), "dire"));
});

test("tirer la barre montre la prochaine avant de la garder", async () => {
  montrer(fait());
  await toucher(bouton(ligne("Interruptions"), "dire"));
  assert.ok(document.activeElement === barre());
  const avant = $(".retro");
  await evenement(barre(), "pointerdown");
  await tirer(31);
  assert.equal(texte(".quest output"), "30 %");
  assert.equal(texte(".suite"), "Prochaine révision du ch. 2 dans 2 jours, vendredi 22 janv., au lieu du 25 janv.");
  assert.deepEqual(gestes(), []);
  assert.deepEqual(demandes.at(-1), ["essayer_action", { type: "retour_revision", d: AUJ, k: "s0", retenu: 30, note: "" }]);
  await evenement(barre(), "pointerup");
  await lacher();
  assert.equal(gestes()[0].retenu, 30);
  assert.deepEqual(messages, ["30 % gardé pour le ch. 2."]);
  assert.ok($(".retro") === avant, "le même panneau, pour que tout glisse");
  assert.equal(texte(".quest output"), "30 %");
});

test("la barre ramenée à 75 % se garde aussi, et un geste interrompu ne garde rien", async () => {
  montrer(fait());
  await toucher(bouton(ligne("Interruptions"), "dire"));
  await evenement(barre(), "pointerdown");
  await tirer(50);
  await evenement(barre(), "pointercancel");
  assert.deepEqual([gestes().length, texte(".quest output")], [0, ""]);
  await evenement(barre(), "pointerdown");
  await tirer(50);
  await tirer(75);
  await evenement(barre(), "pointerup");
  assert.deepEqual(gestes().map((a) => a.retenu), [75]);
  // Toucher le bouton sans le bouger dit « comme prévu ».
  montrer(fait());
  await evenement(barre(), "pointerdown");
  await evenement(barre(), "pointerup");
  assert.deepEqual(gestes().map((a) => a.retenu), [75, 75]);
  // Au clavier, sans doigt.
  await tirer(74);
  await lacher();
  assert.equal(gestes()[2].retenu, 74);
});

test("un repère met son %, et une annulation revient à ce qui est gardé", async () => {
  montrer(fait());
  await toucher(bouton(ligne("Interruptions"), "dire"));
  await toucher(".reperes [data-p=10]");
  assert.equal(gestes()[0].retenu, 10);
  assert.equal(texte(".suite"), "Prochaine révision du ch. 2 demain, jeudi 21 janv., au lieu du 25 janv.");
  montrer(fait());
  assert.equal(texte(".quest output"), "");
  assert.equal(barre().value, 75);
});

const ecrire = async (texte) => {
  await evenement(".retro .note", "input", { value: texte });
};
const quitter = async () => {
  document.activeElement = null;
  await evenement(".retro .note", "blur");
};

test("la note se garde en quittant sa case, et revient dans le panneau", async () => {
  montrer(retour(30));
  await toucher(bouton(ligne("Interruptions"), "dire"));
  await toucher(".retro [data-a=note]");
  assert.ok(document.activeElement === $(".retro .note") && $(".retro").matches(".notee"));
  await ecrire(" Les priorités ");
  await quitter();
  // Un bouton touché juste après redessine la page avant que la note parte.
  toutDessiner();
  await passer();
  assert.deepEqual(gestes(), [{ type: "retour_revision", d: AUJ, k: "s0", retenu: 30, note: " Les priorités " }]);
  assert.match(messages[0], /^Note gardée/);
  await quitter();
  await passer();
  assert.equal(gestes().length, 1, "rien de neuf, rien à garder");
  await evenement(".retro .note", "keydown", { key: "Enter" });
  assert.equal(document.activeElement, null);
});

test("la barre prend le doigt pendant que la note attend", async () => {
  montrer(retour(30, "Avant"));
  await toucher(bouton(ligne("Interruptions"), "dire"));
  await ecrire("");
  await evenement(barre(), "pointerdown");
  await quitter();
  await passer();
  assert.deepEqual(gestes(), [], "rien ne se redessine sous le doigt");
  await evenement(barre(), "pointerup");
  assert.equal(gestes()[0].note, "");
  assert.equal(messages[0], "Note enlevée.");
  await ecrire("Encore");
  await tirer(50);
  await lacher();
  await quitter();
  await passer();
  assert.deepEqual([gestes().length, gestes()[1].note, gestes()[1].retenu], [2, "Encore", 50], "un seul geste pour les deux");
});

test("fermer garde la note, et un refus la laisse dans sa case", async () => {
  montrer(fait());
  await toucher(bouton(ligne("Interruptions"), "dire"));
  await ecrire("Les priorités");
  etat.refus = "Non.";
  await quitter();
  await passer();
  assert.equal($(".retro .note").value, "Les priorités");
  await toucher(".retro [data-a=fermer]");
  assert.ok($(".retro"), "refusée, rien ne se ferme");
  etat.refus = null;
  await toucher(".retro [data-a=fermer]");
  await calme();
  assert.equal($(".retro"), null);
  assert.equal(gestes().at(-1).note, "Les priorités");
  assert.match(ligne("Interruptions").textContent, /prochaine le/);
});

test("une révision changée de jour garde son panneau", async () => {
  montrer(fait());
  await toucher(bouton(ligne("Interruptions"), "dire"));
  const v = structuredClone(fait());
  jour(v, AUJ - 1).faits.push(jour(v, AUJ).faits.pop());
  montrer(v, AUJ - 1);
  await toucher(".reperes [data-p=10]");
  assert.equal(gestes()[0].d, AUJ - 1);
  await toucher(".retro [data-a=defaire]");
  assert.equal(gestes()[1].d, AUJ - 1);
});

test("remettre à faire enlève la séance et ferme le panneau", async () => {
  montrer(retour(30));
  await toucher(bouton(ligne("Interruptions"), "dire"));
  await toucher(".retro [data-a=defaire]");
  assert.deepEqual(gestes(), [{ type: "retirer_seance", d: AUJ, k: "s0" }]);
  assert.equal($(".retro"), null);
  assert.ok(bouton(ligne("Interruptions"), "fait"));
});

test("un refus n'ouvre rien", async () => {
  etat.refus = "Non.";
  await toucher(bouton(ligne("Interruptions"), "fait"));
  assert.equal(ui.retour, null);
  assert.equal($(".retro"), null);
  assert.deepEqual(messages, ["Non."]);
});

test("la phrase dit aussi une révision en plus, choisie, d'aujourd'hui, ou aucune", async () => {
  montrer(fait());
  await toucher(bouton(ligne("Interruptions"), "dire"));
  const phrase = (changer) => {
    const v = structuredClone(fait());
    changer(v, jour(v, AUJ + 5).rappels);
    montrer(v);
    return texte(".suite");
  };
  assert.match(phrase((_, [r]) => (r.ajoutee = true)), /en plus de ce qui était prévu\.$/);
  assert.match(phrase((_, [r]) => (r.deplacee = true)), /le jour que tu as choisi\.$/);
  assert.equal(phrase((_, l) => l.pop()), "Plus de révision du ch. 2 d'ici l'examen.");
  assert.match(phrase((v, l) => jour(v, AUJ).rappels.push(l.pop())), /aujourd'hui, comme prévu/);
  const encore = (v) => jour(v, AUJ + 1).faits.push({ ...jour(v, AUJ).faits[0], k: "s9", rev: "autre" });
  assert.equal(phrase(encore), "Tu l'as révisé de nouveau depuis.");
});

test("sans numéro de chapitre, la phrase reste juste", async () => {
  await toucher(bouton(ligne("matière"), "fait"));
  assert.equal(texte(".suite"), "Plus de révision d'ici l'examen.");
  await toucher(".reperes [data-p=50]");
  assert.equal(messages.at(-1), "50 % gardé.");
});

// ---- Le fil du chapitre

const marque = (q) => $$(".fil").at(-1).children.find((z) => z.dataset.q === q);
const place = (q) => parseFloat(marque(q).style["--x"]);

test("le fil place les révisions entre la fin du chapitre et l'examen", async () => {
  montrer(retour(30));
  await toucher(bouton(ligne("Interruptions"), "dire"));
  assert.equal(place("debut"), 0);
  assert.equal(place("fin"), 100);
  assert.equal(marque("debut-mot").textContent, "fini le 18 janv.");
  assert.equal(marque("ps0").textContent, "30 %");
  const suivante = `intra|${CH2}|7j`;
  assert.ok(place("fs0") < place(suivante) && place(suivante) < place("sans"));
  assert.ok(marque(suivante).matches(".proche"));
  // Plus proche ou plus loin : le même point glisse, et l'ancien jour reste.
  const point = marque(suivante);
  const [avant, sans] = [place(suivante), place("sans")];
  await toucher(".reperes [data-p=95]");
  assert.ok(marque(suivante) === point);
  assert.ok(place(suivante) > sans && sans > avant);
  assert.equal(marque("prochaine-mot").textContent, "26 janv.");
});

test("une révision qui part s'efface du fil, et sans date il n'y a pas de fil", async () => {
  montrer(fait());
  await toucher(bouton(ligne("Interruptions"), "dire"));
  const v = structuredClone(fait());
  jour(v, AUJ + 5).rappels = [];
  montrer(v);
  await passer();
  assert.equal(marque(`intra|${CH2}|7j`), undefined);
  assert.equal(marque("prochaine-mot"), undefined);
  v.travaux.find((i) => i.id === "intra").parties[0].chapitre.prevu = true;
  montrer(structuredClone(v));
  assert.equal(marque("debut-mot").textContent, "fini vers le 18 janv.");
  v.travaux.find((i) => i.id === "intra").parties[0].chapitre = null;
  montrer(structuredClone(v));
  assert.ok($(".fil").hidden);
});

test("les lignes du réglage ne montrent pas une révision posée en plus", async () => {
  const { revisionsDe } = await import("../v2/ui/session/lignes.js");
  const v = structuredClone(base);
  const reglage = { ecarts: [], propres: {} };
  const avant = revisionsDe(v, reglage).length;
  poser(v, "intra", CH2, 9, AUJ + 7, { ajoutee: true });
  assert.equal(revisionsDe(v, reglage).length, avant);
});

// ---- Aujourd'hui

test("dans « Aujourd'hui », la révision cochée reste le temps de le dire", async () => {
  document.body.dataset.page = "aujourdhui";
  $("#page-aujourdhui").hidden = false;
  toutDessiner();
  const l = $$("#page-aujourdhui .lignes > div").find((z) => z.textContent.includes("Interruptions"));
  await toucher(l.querySelector("[data-fait]"));
  assert.ok($("#page-aujourdhui .retro").matches(".ouvert"));
  assert.match(texte("#page-aujourdhui .auj-retour"), /Réviser ch\. 2 : Interruptions ?fait/);
  await toucher(".reperes [data-p=50]");
  assert.match(texte("#page-aujourdhui .suite"), /au lieu du 25 janv/);
  await toucher(".retro [data-a=fermer]");
  assert.equal($("#page-aujourdhui .auj-retour"), null);
});
