import test from "node:test";
import assert from "node:assert/strict";
import {
  cleCategorie, attend, enAttente, debloque, reelMin, restantMin, etatTache, creeraitCycle, resumeProjet, membresProjet,
  blocsCategorie, ecartCalcule, ecartCategorie, dureeCorrigee, dureeProposee, pct, ECART,
} from "../src/app/projets.js";
import { seanceDoc } from "../src/app/views/semaine.js";
import { normalizeEvent } from "../src/app/model.js";
import { parseTag, formatTag } from "../src/app/tag.js";

const T = (id, o = {}) => ({ id: `tp2__${id}`, projet: "tp2", titre: id, responsable: "moi", estimeMin: 60, statut: "afaire", sousTaches: [], dependances: [], ...o });
const taches = [
  T("enonce", { statut: "terminee", estimeMin: 30 }),
  T("grammaire", { statut: "terminee", responsable: "Julie" }),
  T("lexer", { estimeMin: 120, dependances: ["tp2__grammaire"], sousTaches: [{ texte: "Jetons", fait: true }, { texte: "Nombres", fait: false }] }),
  T("cas", { responsable: "Marc" }),
  T("parseur", { estimeMin: 150, dependances: ["tp2__lexer"] }),
  T("tests", { estimeMin: 90, dependances: ["tp2__cas"] }),
  T("rapport", { responsable: "Julie", dependances: ["tp2__parseur", "tp2__tests"] }),
];
const seances = [
  { id: "e1", tache: "tp2__lexer", projet: "tp2", cours: "IFT-1004", minutes: 75, prevuMin: 60, statut: "depasse", date: "2026-11-30T20:15:00Z" },
];

test("catégorie : cours d'abord, sinon tag", () => {
  assert.equal(cleCategorie({ cours: "IFT-1004", tag: "perso" }), "IFT-1004");
  assert.equal(cleCategorie({ tag: "perso" }), "tag__perso");
  assert.equal(cleCategorie({}), "");
});

test("dépendances : en attente tant qu'une dépendance n'est pas terminée", () => {
  const lexer = taches[2], parseur = taches[4], rapport = taches[6];
  assert.equal(enAttente(lexer, taches), false); // grammaire terminée
  assert.equal(enAttente(parseur, taches), true);
  assert.deepEqual(attend(rapport, taches).map((t) => t.titre), ["parseur", "tests"]);
  assert.deepEqual(debloque(lexer, taches).map((t) => t.titre), ["parseur"]);
});

test("réel = séances + temps hors blocs ; restant ne descend pas sous 0", () => {
  const lexer = taches[2];
  assert.equal(reelMin(lexer, seances), 75);
  assert.equal(reelMin({ ...lexer, horsBlocsMin: 15 }, seances), 90);
  assert.equal(restantMin(lexer, seances), 45);
  assert.equal(restantMin({ ...lexer, estimeMin: 30 }, seances), 0);
  assert.equal(restantMin(taches[0], seances), 0);
});

test("état affiché", () => {
  assert.equal(etatTache(taches[0], taches, seances), "terminee");
  assert.equal(etatTache(taches[2], taches, seances), "encours");
  assert.equal(etatTache(taches[3], taches, seances), "afaire");
  assert.equal(etatTache(taches[4], taches, seances), "attente");
});

test("boucles de dépendances refusées", () => {
  assert.equal(creeraitCycle("tp2__lexer", "tp2__lexer", taches), true);
  assert.equal(creeraitCycle("tp2__lexer", "tp2__rapport", taches), true); // rapport attend parseur qui attend lexer
  assert.equal(creeraitCycle("tp2__rapport", "tp2__lexer", taches), false);
});

test("résumé du projet", () => {
  const r = resumeProjet({ id: "tp2" }, taches, seances);
  assert.equal(r.total, 7);
  assert.equal(r.faites, 2);
  assert.equal(r.attente, 3);
  assert.equal(r.reelMin, 75);
  assert.equal(r.restantMin, 45 + 60 + 150 + 90 + 60);
  assert.deepEqual(membresProjet({ id: "tp2", membres: ["Julie", "Léa"] }, taches), ["moi", "Julie", "Léa", "Marc"]);
});

const bloc = (i, minutes, prevuMin = 60, o = {}) => ({ id: `b${i}`, cours: "IFT-1004", statut: "complet", minutes, prevuMin, date: `2026-11-${String(10 + i).padStart(2, "0")}T20:00:00Z`, ...o });

test("écart : rien sous 4 blocs, puis moyenne pondérée vers les récents", () => {
  assert.equal(ecartCalcule([bloc(1, 90), bloc(2, 90), bloc(3, 90)].reverse()), null);
  assert.equal(ecartCalcule(blocsCategorie([bloc(1, 75), bloc(2, 75), bloc(3, 75), bloc(4, 75)], "IFT-1004")), 25);
  // Les anciens blocs dépassaient de 50 %, les récents sont à l'heure : l'écart penche vers 0.
  const s = [bloc(1, 90), bloc(2, 90), bloc(3, 90), bloc(4, 60), bloc(5, 60), bloc(6, 60)];
  const e = ecartCalcule(blocsCategorie(s, "IFT-1004"));
  assert.ok(e > 0 && e < 25, `écart ${e}`);
});

test("écart : partiels, autres catégories et blocs sans durée prévue ignorés ; fenêtre de 14 blocs", () => {
  const s = [bloc(1, 30, 60, { statut: "partiel" }), bloc(2, 60, 60, { cours: "MAT-1900" }), bloc(3, 60, 0), bloc(4, 80, null)];
  assert.equal(blocsCategorie(s, "IFT-1004").length, 0);
  const beaucoup = Array.from({ length: 20 }, (_, i) => bloc(i, 60));
  const e = ecartCategorie("IFT-1004", beaucoup, []);
  assert.equal(e.utilises, ECART.FENETRE);
  assert.equal(e.valeur, 0);
});

test("écart : la valeur manuelle remplace le calcul", () => {
  const s = [bloc(1, 75), bloc(2, 75), bloc(3, 75), bloc(4, 75)];
  assert.equal(ecartCategorie("IFT-1004", s, []).valeur, 25);
  const e = ecartCategorie("IFT-1004", s, [{ id: "IFT-1004", manuel: 10 }]);
  assert.equal(e.calcule, 25);
  assert.equal(e.valeur, 10);
  assert.equal(ecartCategorie("tag__perso", [], [{ id: "tag__perso", manuel: -10 }]).valeur, -10);
});

test("durées corrigées et proposées", () => {
  assert.equal(dureeCorrigee(120, 25), 150);
  assert.equal(dureeCorrigee(60, -10), 60); // 54 → quart d'heure le plus proche
  const lexer = taches[2];
  assert.equal(dureeProposee(lexer, seances, 25), 75); // 2 h 30 − 1 h 15
  assert.equal(dureeProposee({ ...lexer, estimeMin: 60 }, seances, 0), 60); // rien ne reste : 1 h par défaut
  assert.equal(pct(25), "+25 %");
  assert.equal(pct(-10), "−10 %");
});

test("balise d'un bloc de tâche et séance enregistrée", () => {
  const desc = formatTag({ type: "tp", tag: "perso", projet: "demenagement", tache: "boites", statut: "planifie" });
  assert.equal(desc, "[sd] type=tp tag=perso projet=demenagement tache=boites statut=planifie");
  const ev = normalizeEvent({ id: "x1", summary: "Boîtes", description: `${desc.replace("planifie", "complet")} fin=13:45`, start: { dateTime: "2026-12-05T13:00:00-05:00" }, end: { dateTime: "2026-12-05T14:00:00-05:00" } });
  assert.equal(ev.tache, "demenagement__boites");
  assert.equal(ev.tagCat, "perso");
  const d = seanceDoc(ev, parseTag(ev.description), { statut: "complet" });
  assert.equal(d.prevuMin, 60);
  assert.equal(d.minutes, 45);
  assert.equal(d.tache, "demenagement__boites");
  assert.equal(d.tag, "perso");
  assert.equal(cleCategorie(d), "tag__perso");
});
