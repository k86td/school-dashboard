// « Révisions courtes », en mots : la phrase qu'on règle, et ce qu'elle change.
import { vue } from "./etat.js";
import { chapitresDe, RAPPELS_MAX } from "./reglage.js";
import { dire, ecart, esc, fmt, lundi, pluriel, quart, somme } from "./outils.js";

export const enListe = (l) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} et ${l.at(-1)}`);
export const nomDuCours = (sigle) => vue.cours.find((c) => c.sigle === sigle)?.court ?? sigle;

// « Une révision de 15 min, 2, 7 et 21 jours après avoir fini un chapitre. »
// `ouvert` : le mot qu'on est en train de régler.
export function phrase({ active, h, ecarts }, ouvert) {
  if (!active) return "Aucune révision courte n'est prévue.";
  const mot = (k, texte) =>
    `<button type="button" data-m="${k}" aria-expanded="${ouvert === k}">${texte}</button>`;
  const jours = ecarts.map(({ k, n }, rang) => {
    const reste = ecarts.length - 1 - rang;
    return `<span>${mot(k, n)}${reste > 1 ? "," : ""}</span>${reste === 1 ? " et" : ""}`;
  });
  const un = ecarts.length === 1 && ecarts[0].n === 1;
  const quand = jours.length ? `${jours.join(" ")} <span>jour${un ? "" : "s"}` : "<span>mais aucun jour choisi,";
  const plus = ecarts.length < RAPPELS_MAX ? ' <button type="button" id="r-plus">+ rappel</button>' : "";
  return `<span>Une révision de ${mot("h", fmt(h))},</span> ${quand}</span> <span>après avoir fini</span> <span>un chapitre.${plus}</span>`;
}

const revisions = (v) => v.journees.flatMap((j) => j.rappels.map((q) => ({ k: q.k, h: q.h, d: j.d })));

// Combien de révisions d'ici les finals, et ce que ça fait aux semaines.
// `ensemble` : les cours cochés, qu'un geste change d'un coup. Sur un petit
// écran, la vague suffit pour le détail.
export function bilan(avant, apres, ensemble = []) {
  const [a, b] = [avant, apres].map(revisions);
  const heures = (l) => somme(l.map((q) => q.h));
  const n = b.length - a.length;
  const h = quart(heures(b) - heures(a));
  const ecarts = [n && ecart(n, String), h && ecart(h)].filter(Boolean).join(", ");
  const total = b.length
    ? `<b>${pluriel(b.length, "révision", "révisions")}, ${fmt(heures(b))} d'ici les finals</b>${ecarts && ` (${ecarts})`}.`
    : "<b>Aucune révision à venir.</b>";
  const pour = pourQui(apres, ensemble);
  const [effet, detail] = dit(avant, apres, JSON.stringify(a) === JSON.stringify(b));
  return `<span>${total}</span> ${pour && `<span>${pour}</span> `}<span${detail ? ' class="detail"' : ""}>${effet}</span>`;
}

function pourQui({ retention: r, ...v }, ensemble) {
  if (ensemble.length === 1) return "Coche un autre cours pour les changer ensemble.";
  if (ensemble.length) return `${esc(enListe(ensemble.map(nomDuCours)))} changent ensemble.`;
  const chapitres = r.active ? chapitresDe(v) : [];
  if (!chapitres.length || chapitres.some((ch) => !r.propres?.[ch.cours])) return "";
  return "Chaque cours a ses propres jours, la phrase ne les change pas.";
}

function dit(avant, apres, pareil) {
  const semaine = (w) => `La semaine du ${dire(lundi(w))}`;
  const trop = apres.total.findIndex(
    (h, w) => w >= apres.w0 && quart(h) > apres.max && quart(avant.total[w]) <= apres.max,
  );
  if (trop >= 0) return [`${semaine(trop)} dépasse ton maximum de ${fmt(apres.max)}.`];
  const ecarts = apres.total.map((h, w) => Math.abs(quart(h - avant.total[w])));
  const plusGros = ecarts.indexOf(Math.max(...ecarts));
  if (ecarts[plusGros]) {
    return [`${semaine(plusGros)} passe de ${fmt(avant.total[plusGros])} à ${fmt(apres.total[plusGros])}.`, true];
  }
  if (!pareil) return ["Le total de chaque semaine reste pareil.", true];
  if (!apres.retention.active) return [""];
  return ["Un chapitre est fini à 100 %, dans LearnHarness ou à la main.", true];
}
