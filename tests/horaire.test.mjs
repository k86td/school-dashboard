import test from "node:test";
import assert from "node:assert/strict";
import { seancesCours, toutesSeances, renduAu, docPlan, planId, habitude, sansCours, finSessionDe, creneauValide, prochaineSeance } from "../src/app/horaire.js";

const MAT = {
  id: "MAT-1900", debutSession: "2026-08-31", finSession: "2026-12-18", presence: "non",
  horaire: [{ jour: 1, debut: "08:30", fin: "11:20", local: "VCH-2830", type: "theorie" }, { jour: 3, debut: "08:00", fin: "09:50", type: "theorie" }],
  sansCours: ["2026-10-12..2026-10-16", "2026-11-11"],
};
const semaine = [new Date("2026-11-30T00:00:00-05:00"), new Date("2026-12-07T00:00:00-05:00")];

test("séances générées à partir des créneaux, avec l'habitude du cours", () => {
  const s = seancesCours(MAT, [], ...semaine);
  assert.equal(s.length, 2);
  assert.equal(s[0].id, "MAT-1900__2026-11-30__0830");
  assert.equal(s[0].start.getHours(), 8);
  assert.equal(s[0].local, "VCH-2830");
  assert.equal(s[1].id, "MAT-1900__2026-12-02__0800");
  assert.ok(s.every((x) => x.presence === "non" && !x.exception));
});

test("exception, chapitre et matière viennent de plansCours", () => {
  const plans = [{ id: "MAT-1900__2026-12-02__0800", cours: "MAT-1900", presence: "oui", chapitre: "c7" }];
  const [, mer] = seancesCours(MAT, plans, ...semaine);
  assert.equal(mer.presence, "oui");
  assert.equal(mer.exception, true);
  assert.equal(mer.chapitre, "c7");
});

test("pas de séance hors session ni les jours sans cours", () => {
  assert.equal(seancesCours(MAT, [], new Date("2026-10-12T00:00:00-04:00"), new Date("2026-10-19T00:00:00-04:00")).length, 0);
  assert.equal(seancesCours(MAT, [], new Date("2026-11-09T00:00:00-05:00"), new Date("2026-11-16T00:00:00-05:00")).length, 1); // mer. 11 nov. sans cours
  assert.equal(seancesCours(MAT, [], new Date("2026-12-21T00:00:00-05:00"), new Date("2026-12-28T00:00:00-05:00")).length, 0);
  assert.equal(sansCours(MAT, "2026-10-14"), true);
  assert.equal(sansCours(MAT, "2026-10-17"), false);
});

test("fin de session : finSession, sinon dernière échéance du cours", () => {
  assert.equal(finSessionDe({ id: "X" }, [{ cours: "X", date: "2026-12-10" }, { cours: "X", date: "2026-12-16" }, { cours: "Y", date: "2027-01-01" }]), "2026-12-16");
  assert.equal(finSessionDe({ id: "X", finSession: "2026-12-18" }, []), "2026-12-18");
});

test("habitude par défaut : j'y vais", () => {
  assert.equal(habitude({}), "oui");
  assert.equal(habitude({ presence: "decide" }), "decide");
});

test("rendu au : chapitre de la dernière séance passée qui en a un", () => {
  const plans = [{ id: "MAT-1900__2026-11-30__0830", cours: "MAT-1900", chapitre: "c6" }, { id: "MAT-1900__2026-12-02__0800", cours: "MAT-1900", chapitre: "c7" }];
  const s = seancesCours(MAT, plans, ...semaine);
  assert.equal(renduAu(s, new Date("2026-12-01T12:00:00-05:00")), "c6");
  assert.equal(prochaineSeance(s, new Date("2026-12-01T12:00:00-05:00")).id, "MAT-1900__2026-12-02__0800");
});

test("docPlan : la présence n'est gardée que si elle diffère de l'habitude", () => {
  const [lun] = seancesCours(MAT, [], ...semaine);
  assert.deepEqual(docPlan(MAT, lun, { presence: "oui" }), { cours: "MAT-1900", date: "2026-11-30", debut: "08:30", chapitre: null, matiere: null, presence: "oui" });
  assert.equal(docPlan(MAT, lun, { presence: "non" }), null);
  assert.equal(docPlan(MAT, lun, { chapitre: "c6" }).presence, null);
});

test("toutesSeances mélange les cours, triées", () => {
  const IFT = { id: "IFT-1004", horaire: [{ jour: 1, debut: "16:30", fin: "18:20" }] };
  const s = toutesSeances({ cours: [IFT, MAT], plansCours: [], echeances: [] }, ...semaine);
  assert.deepEqual(s.map((x) => x.cours), ["MAT-1900", "IFT-1004", "MAT-1900"]);
  assert.equal(s[1].presence, "oui");
});

test("créneau valide", () => {
  assert.equal(creneauValide({ jour: 2, debut: "8:30", fin: "11:20" }), true);
  assert.equal(creneauValide({ jour: 2, debut: "11:30", fin: "11:20" }), false);
  assert.equal(creneauValide({ jour: 8, debut: "8:30", fin: "11:20" }), false);
  assert.equal(planId("A", new Date("2026-12-02T08:05:00-05:00")), "A__2026-12-02__0805");
});
