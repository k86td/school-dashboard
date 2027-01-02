// V2 : la phrase sous la semaine (v2/ui/session/alerte.js), dans la vraie page.
import assert from "node:assert/strict";
import { test } from "node:test";
import { $, calme, installer, texte } from "./ecran.mjs";
import { AUJ, LUNDI, planFictif } from "./plan-fictif.mjs";

const vu = { ...planFictif(), manque: null, depasse: null };
installer({
  session: () => ({ vue: vu, avis: [], a_relier: [], cours: [] }),
  aide_disponible: () => false,
  essayer_action: () => vu,
  agir: () => vu,
});
await import("../v2/ui/session/index.js");

async function phrase(plus) {
  Object.assign(vu, { manque: null, depasse: null, ...plus });
  document.dispatchEvent(new Event("ouvrir-session"));
  await calme();
  assert.equal($("#al button"), null, "jamais de bouton : le problème ne peut pas revenir");
  return texte("#al");
}

test("l'app dit de combien elle dépasse, où et pourquoi", async () => {
  const dit = (de, a) => phrase({ depasse: { de, a, h: 3, date: LUNDI + 16 } });
  const fin = "ton maximum de 3 h, pour finir avant le 3 févr\\.$";
  assert.match(await dit(0, 0), new RegExp(`^Cette semaine dépasse ${fin}`));
  assert.match(await dit(1, 1), new RegExp(`^La semaine prochaine dépasse ${fin}`));
  assert.match(await dit(2, 2), new RegExp(`^La semaine du 1er févr. dépasse ${fin}`));
  assert.match(await dit(0, 1), new RegExp(`^Cette semaine et la prochaine dépassent chacune ${fin}`));
  assert.match(await dit(0, 2), new RegExp(`^Les semaines du 18 janv. au 7 févr. dépassent chacune ${fin}`));
});

test("il manque des heures seulement à cause de ses réglages", async () => {
  const depasse = { de: 0, a: 0, h: 3, date: AUJ };
  assert.match(await phrase({ manque: ["intra", 3], depasse }), /^Avec tes réglages, il manque 3 h pour Intra.* avant le 3 févr\.$/);
  assert.equal(await phrase({}), "");
});
