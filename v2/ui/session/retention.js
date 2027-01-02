// « Révisions courtes » : une phrase à régler dans la bande du bas, et une ligne
// par cours sous la vague. Tout ce qu'on touche se voit tout de suite.
import { annulerBande, fermerBande, finirBande, ouvrirBande, placerBande } from "./bande.js";
import { apercu, garde, ui, vue } from "./etat.js";
import { abandonner, brancherPiste, bulleOuverte, cacher } from "./gestes.js";
import { etager, lignes, surDeuxEtages } from "./lignes.js";
import { bilan, phrase } from "./mots.js";
import { $, $$, fmt, pluriel } from "./outils.js";
import { chapitresDe, deRust, JOURS_MAX, prochain, ranger, rappel, versRust } from "./reglage.js";

const choix = $("#r-choix");
const DOUX = { focusVisible: false, preventScroll: true };

// `r` : le réglage qu'on essaie ; `choisis` : les cours cochés ; `ouvert` : le
// cours dont on voit les chapitres ; `mot` : ce qu'on règle dans la phrase.
export const reglage = { r: null, choisis: new Set(), ouvert: null, mot: null };

const action = (r) => ({ type: "retention", retention: versRust(r) });

// Montre l'effet d'un réglage ; la promesse finit quand l'écran est à jour
// (vrai), ou qu'un autre essai le remplace (faux). `doux` : la vague et les
// blocs glissent, sauf pendant qu'on tire.
let attente = null;
export function essayer(r = reglage.r, doux = true) {
  if (!ui.ajout) return; // « Garder » est en route, ou la bande est fermée.
  reglage.r = r;
  ui.ajout.doux = doux;
  attente?.(false);
  return new Promise((fini) => {
    attente = fini;
    apercu(action(r), (v, erreur) => {
      if (erreur) avertir(erreur);
      if (reglage.r) peindre(r);
      fini(!erreur);
    });
  });
}

let dite = "";
function peindre(r = reglage.r) {
  // Le rappel qu'on réglait vient d'être enlevé sur sa ligne.
  if (reglage.mot && reglage.mot !== "h" && !reglage.r.ecarts.some((e) => e.k === reglage.mot)) {
    reglage.mot = null;
    choix.hidden = true;
  }
  // Une phrase pareille reste en place, avec le mot où est le clavier.
  const neuve = phrase(reglage.r, reglage.mot);
  if (neuve !== dite) $("#r-phrase").innerHTML = dite = neuve;
  $("#r-couper").textContent = reglage.r.active ? "Couper" : "Planifier";
  $("#r-couper").classList.toggle("rouge", reglage.r.active);
  for (const el of $$("[data-lignes]")) el.hidden = !r.active;
  if (r.active) lignes(vue, { ...reglage, r }, brancher);
  $("#r-bilan").innerHTML = bilan(garde, vue, [...reglage.choisis]);
}

// ---- Ouvrir, garder, annuler ----------------------------------------------------

export function ouvrirRetention() {
  const r = deRust(garde.retention);
  const chapitres = chapitresDe(garde);
  const cours = chapitres[0]?.cours;
  // Un cours déjà ouvert montre d'où les jours se comptent, si la semaine garde
  // sa place : 28 px par ligne.
  const rangs = new Set(chapitres.map((ch) => ch.c)).size + chapitres.filter((ch) => ch.cours === cours).length;
  const place = !surDeuxEtages() && rangs * 28 <= innerHeight - 640;
  Object.assign(reglage, { r, mot: null, ouvert: place ? cours : null });
  reglage.choisis.clear();
  choix.hidden = true;
  // La couche des révisions, après celles des cours, est celle qui ressort.
  ouvrirBande("retention", { revisions: true, cours: garde.cours.length }, replacer);
  peindre();
  replacer();
  $("#retention").focus({ preventScroll: true });
}

function replacer() {
  etager();
  placerBande();
  essayer();
}

function fermer(quitter) {
  if (!reglage.r) return;
  abandonner();
  attente?.(false);
  reglage.r = null;
  quitter();
  $("#rt0")?.focus({ preventScroll: true });
}

const annuler = () => fermer(annulerBande);
$("#r-annuler").addEventListener("click", annuler);
// Pendant que ça part, plus rien ne se touche.
const figer = (oui) => $$("[data-bande=retention]").forEach((el) => (el.inert = oui));
$("#r-garder").addEventListener("click", async () => {
  if (!ui.ajout) return;
  const { r } = reglage;
  figer(true);
  attente?.(false);
  const fini = await finirBande(action(r), r.active ? "Révisions courtes gardées." : "Révisions courtes coupées.");
  figer(false);
  if (fini) fermer(fermerBande);
  else $("#r-garder").focus(DOUX);
});
$("#r-couper").addEventListener("click", async () => {
  reglage.choisis.clear();
  editer(null);
  if (await essayer({ ...reglage.r, active: !reglage.r.active })) replacer(); // Les lignes viennent d'arriver, ou de partir.
});
addEventListener("keydown", (v) => {
  if (v.key !== "Escape" || !reglage.r || !ui.ajout) return;
  if (bulleOuverte()) abandonner();
  else if (reglage.mot) finir();
  else annuler();
});

// ---- Changer un mot ----------------------------------------------------------------

function editer(voulu) {
  // La phrase se remet en ordre ; deux fois le même jour n'en font qu'un.
  const ecarts = ranger(reglage.r.ecarts);
  const k = voulu === "h" || ecarts.some((e) => e.k === voulu) ? voulu : null;
  reglage.r = { ...reglage.r, ecarts };
  reglage.mot = k;
  cacher();
  choix.hidden = !k;
  if (k === "h") {
    choix.innerHTML = [0.25, 0.5, 0.75, 1]
      .map((h) => `<button type="button" class="chip" data-h="${h}" aria-pressed="${reglage.r.h === h}">${fmt(h)}</button>`)
      .join("");
  } else if (k) {
    choix.innerHTML = `<button type="button" class="ico" data-p="-1" aria-label="Un jour de moins">−</button>
      <input type="range" min="1" max="${JOURS_MAX}" aria-label="Jours après avoir fini le chapitre">
      <button type="button" class="ico" data-p="1" aria-label="Un jour de plus">+</button>
      <button type="button" class="txt rouge" data-oter>Enlever ce rappel</button>`;
    choix.querySelector("input").value = reglage.r.ecarts.find((e) => e.k === k).n;
  }
  peindre();
  if (k) (choix.querySelector("[aria-pressed=true]") ?? choix.querySelector("input, button")).focus(DOUX);
}

// Referme le choix : la phrase se remet en ordre.
function finir(r = reglage.r) {
  const k = reglage.mot;
  reglage.r = r;
  editer(null);
  essayer();
  ($(`#r-phrase [data-m="${k}"]`) ?? $("#r-garder")).focus(DOUX);
}

function mettre(n, doux) {
  const k = reglage.mot;
  const jours = Math.max(1, Math.min(JOURS_MAX, n));
  const g = choix.querySelector("input");
  g.value = jours;
  g.setAttribute("aria-valuetext", pluriel(jours, "jour", "jours"));
  const ecarts = reglage.r.ecarts.map((e) => (e.k === k ? { k, n: jours } : e));
  essayer({ ...reglage.r, ecarts }, doux);
}

choix.addEventListener("input", (v) => mettre(+v.target.value, false));
choix.addEventListener("click", (v) => {
  const b = v.target.closest("button");
  const { r, mot } = reglage;
  if (b?.dataset.h) finir({ ...r, h: +b.dataset.h });
  else if (b?.dataset.p) mettre(r.ecarts.find((e) => e.k === mot).n + +b.dataset.p, true);
  else if (b) finir({ ...r, ecarts: r.ecarts.filter((e) => e.k !== mot) });
});
$("#r-phrase").addEventListener("click", (v) => {
  const b = v.target.closest("button");
  if (!b) return;
  if (b.dataset.m) return b.dataset.m === reglage.mot ? finir() : editer(b.dataset.m);
  const e = rappel(prochain(reglage.r.ecarts));
  reglage.r = { ...reglage.r, ecarts: [...reglage.r.ecarts, e] };
  editer(e.k);
  essayer();
});

// ---- Les lignes ----------------------------------------------------------------------

// Une ligne neuve reçoit ses gestes : cocher, ouvrir, remettre, et ses points.
function brancher(z, l) {
  brancherPiste(z.querySelector(".piste"));
  const clic = (q, f) =>
    z.querySelector(q)?.addEventListener("click", () => {
      cacher();
      f();
    });
  clic(".coche", () => {
    if (!reglage.choisis.delete(l.cle)) reglage.choisis.add(l.cle);
    peindre();
  });
  // Un seul cours ouvert à la fois, pour garder la vague et la semaine à l'écran.
  clic(".nm", () => {
    reglage.ouvert = reglage.ouvert === l.cle ? null : l.cle;
    peindre();
    replacer();
  });
  clic(".retour", () => {
    const propres = { ...reglage.r.propres };
    delete propres[l.cle];
    for (const ch of chapitresDe(vue)) if (ch.cours === l.cle) delete propres[ch.cle];
    essayer({ ...reglage.r, propres });
  });
}
