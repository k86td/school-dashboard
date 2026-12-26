// « Ajouter des heures » : une phrase dont on touche les mots, dans une bande
// au bas de la page. La vague et la semaine restent visibles et suivent chaque
// mot ; rien n'est gardé avant « Garder ».
import { agir, apercu, garde, oublierApercu, poserFantome, ui, vue } from "./etat.js";
import {
  $,
  $$,
  couleur,
  dire,
  esc,
  finDuPlan,
  fmt,
  iso,
  journeeDe,
  lundi,
  nom,
  quart,
  somme,
  travail,
  trop_tard,
  versJour,
} from "./outils.js";
import {
  ajuster,
  bout,
  cibles,
  court,
  dates,
  dernierJour,
  deRust,
  direLaFin,
  direLesJours,
  jourDe,
  jusqua,
  limite,
  liste,
  nomDe,
  nomDuJour,
  numeroDuCours,
  pourUnCours,
  versRust,
} from "./regle.js";
import { endroit } from "./vague.js";

const bande = $("#ajout");
const zone = $("#a-choix");
const rangee = $("#a-jours");
const fin = $("#a-fin");
const cle = () => `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// La règle qu'on écrit, et le mot ouvert.
let r = null;
let mot = null;
let retour = 0;
let jourVu = null;

const faisables = (d) =>
  garde.travaux.filter((i) => i.actif && d < trop_tard(i) && i.reste > 0.2).sort((a, b) => a.d - b.d);
const jourCourt = (d) => dire(d, { weekday: "short", day: "numeric", month: "short" });
const sansPoint = (s) => s.replace(/\.$/, "");

// ---- Ouvrir, garder, annuler ----------------------------------------------------

export function ajouterDesHeures(d) {
  const possibles = faisables(d);
  if (!possibles.length) return avertir("Rien à planifier ce jour-là.");
  // Un cours pas encore prévu ce jour-là, si possible.
  const deja = journeeDe(d).blocs.map((b) => travail(b.id).c);
  const i = possibles.find((i) => !deja.includes(i.c)) ?? possibles[0];
  ouvrir({ cle: cle(), neuve: true, h: 1, quoi: `c:${i.cours ?? ""}`, d0: d, jours: [jourDe(d)], fin: "une" });
}

export const modifierLaSerie = (k) => ouvrir({ cle: k, ...deRust(garde.series[k]) });

function ouvrir(regle) {
  r = regle;
  mot = null;
  zone.innerHTML = "";
  retour = scrollY;
  jourVu = ui.jour;
  ui.ajout = { serie: r.cle, cours: numeroDuCours(r) };
  $("#snk").hidden = true;
  $("#a-garder").disabled = true;
  $("#a-oter").hidden = !!r.neuve;
  for (const el of $$("[data-ajout]")) el.hidden = false;
  figer(true);
  poserFantome();
  placer();
  montrer(true);
  bande.focus({ preventScroll: true });
}

function figer(oui) {
  document.body.classList.toggle("regle", oui);
  for (const el of $$(".barre-haut, #flags, #onglets, .tabs, .cols")) el.inert = oui;
}

function fermerLAjout() {
  if (!r) return;
  r = ui.ajout = null;
  for (const el of $$("[data-ajout]")) el.hidden = true;
  figer(false);
  document.body.style.removeProperty("--mer");
  oublierApercu();
  scrollTo(0, retour);
  $("#plu")?.focus({ preventScroll: true });
}

const action = () => ({ type: "serie", cle: r.cle, regle: versRust(r) });

async function garder() {
  const poses = lesPoses(vue);
  const quoi = nomDe(r);
  const quand = sansPoint(poses.length > 1 ? `jusqu'au ${dire(poses.at(-1).d)}` : jourCourt(poses[0].d));
  if (!poses.some((p) => p.d === ui.jour)) ui.jour = poses[0].d;
  await finir(action(), `${quoi} : ${fmt(somme(poses.map((p) => p.h)))} de plus, ${quand}.`);
}

async function finir(geste, message) {
  const { ajout } = ui;
  ui.ajout = null;
  $("#a-garder").disabled = true;
  if (await agir(geste, message)) return fermerLAjout();
  if (!r) return;
  ui.ajout = ajout;
  montrer();
}

const annuler = () => {
  ui.jour = jourVu;
  fermerLAjout();
};
$("#a-annuler").addEventListener("click", annuler);
$("#a-garder").addEventListener("click", garder);
$("#a-oter").addEventListener("click", () =>
  finir({ type: "arreter_serie", serie: r.cle }, `${nomDe(r)} : toutes les heures en plus sont enlevées.`),
);
addEventListener("keydown", (v) => {
  if (v.key !== "Escape" || !r) return;
  if (mot) choisir(null);
  else annuler();
});

// La vague prend la hauteur qui reste au-dessus de la bande.
function placer() {
  const etroit = innerWidth < 700;
  const libre = innerHeight - bande.offsetHeight + zone.offsetHeight - (etroit ? 56 : 58);
  ui.ajout.pile = libre < 430 ? 80 : libre < 540 ? 110 : libre < 640 ? 140 : 180;
  const bas = $("#sj").getBoundingClientRect().bottom - $(".sem").getBoundingClientRect().top;
  // 26 : le haut de la pile, 18 : la ligne « +1 h » des jours.
  const autre = $(".mer").offsetHeight - $("#mer").offsetHeight + bas - $(".pile").offsetHeight + ui.ajout.pile + 26 + 18;
  document.body.style.setProperty("--mer", `${Math.max(150, Math.min(360, libre - autre))}px`);
  scrollTo(0, $(".mer").offsetTop);
}
addEventListener("resize", () => {
  if (!r) return;
  placer();
  montrer();
});

// ---- L'effet, à chaque changement --------------------------------------------------

const lesPoses = (v) =>
  v.journees.flatMap((j) => j.blocs.filter((b) => b.serie === r.cle).map((b) => ({ d: j.d, h: b.h, id: b.id })));

// `doux` : la vague et les blocs glissent ; pas pendant qu'on tire un curseur.
function montrer(doux = false) {
  ajuster(r);
  const dit = { h: fmt(r.h), quoi: nomDe(r), jours: direLesJours(r), fin: sansPoint(direLaFin(r)) };
  for (const b of $$("[data-mot]")) {
    b.textContent = dit[b.dataset.mot];
    b.setAttribute("aria-expanded", mot === b.dataset.mot);
  }
  $("#a-virgule").textContent = r.fin === "une" && r.jours.length === 1 ? "" : ",";
  ui.ajout.cours = numeroDuCours(r);
  ui.ajout.doux = doux;
  apercu(action(), (v, erreur) => {
    if (!r) return;
    const poses = v ? lesPoses(v) : [];
    $("#a-garder").disabled = !poses.length;
    bilan(poses, erreur);
    lesJours(poses);
  });
}

function bilan(poses, erreur) {
  const n = poses.length;
  const dit = (a, b = "", alerte = false) =>
    ($("#a-bilan").innerHTML = `<span>${a}</span> <span${alerte ? "" : ' class="detail"'}>${b}</span>`);
  if (erreur) return dit(esc(erreur));
  if (!n) return dit("<b>Rien à ajouter.</b>", `Il ne reste plus rien à faire pour ${esc(nomDe(r))} ces jours-là.`, true);
  const ou = [...new Set(poses.map((p) => p.id))].map((id) => esc(nom(travail(id))));
  const pour = pourUnCours(r) ? `<span class="detail">, pour ${liste(ou, ", puis ")}</span>` : "";
  const dernier = n > 1 ? `. Le dernier : ${sansPoint(jourCourt(poses.at(-1).d))}` : "";
  const a = `<b>${fmt(somme(poses.map((p) => p.h)))} de plus${n > 1 ? ` en ${n} jours` : ""}</b>${pour}${dernier}.`;

  const avant = garde.total;
  const apres = vue.total;
  const trop = apres.findIndex((h, w) => w >= vue.w0 && quart(h) > vue.max && quart(avant[w]) <= vue.max);
  // Il ne reste rien à avancer après le dernier jour.
  const fini = n < dates(r).length && r.neuve;
  if (trop >= 0) return dit(a, `${fini ? "Ensuite, tout est fait. " : ""}La semaine du ${dire(lundi(trop))} dépasse ton maximum de ${fmt(vue.max)}.`, true);
  if (fini) return dit(a, "Ensuite, tout est fait : ça s'arrête tout seul.", true);
  const ecarts = apres.map((h, w) => h - avant[w]);
  const moins = ecarts.lastIndexOf(Math.min(...ecarts));
  if (quart(-ecarts[moins]) > 0) {
    const [x, y] = [fmt(avant[moins]), fmt(apres[moins])];
    return dit(a, `Le total de ta session ne change pas : la semaine du ${dire(lundi(moins))} passe de ${x} à ${y}.`);
  }
  dit(a, r.neuve ? "Ces heures remplacent celles déjà prévues la même semaine." : "");
}

// Un point par jour ajouté, sous la vague et à la même échelle ; la fin se tire.
function lesJours(poses) {
  const x = endroit;
  rangee.style.setProperty("--c", couleur(ui.ajout.cours));
  rangee.style.setProperty("--x0", `${x(vue.aujourdhui)}px`);
  rangee.querySelector("p").hidden = x(vue.aujourdhui) < 100;
  for (const p of $$("i", rangee)) p.remove();
  const pas = x(vue.aujourdhui + 1) - x(vue.aujourdhui);
  const serre = pas < 9 && poses.some((p, k) => k && p.d - poses[k - 1].d < 2);
  rangee.classList.toggle("serre", serre);
  rangee.insertAdjacentHTML("beforeend", poses.map((p) => `<i style="left:${x(p.d + 0.5).toFixed(1)}px"></i>`).join(""));
  fin.hidden = r.fin === "une";
  if (fin.hidden) return;
  const a = vue.aujourdhui;
  const z = finDuPlan() + 1;
  fin.max = z - a;
  fin.value = bout(r) + 1 - a;
  fin.style.left = `${x(a) - 14}px`;
  fin.style.width = `${x(z) - x(a) + 28}px`;
  fin.setAttribute("aria-valuetext", jourCourt(bout(r)));
}

// La fin se colle à une échéance du même travail ou du même cours.
fin.addEventListener("input", () => {
  const d = Math.max(r.d0, Math.min(limite(r), vue.aujourdhui + +fin.value - 1));
  r.fin = cibles(r).find((i) => (i.examen || !pourUnCours(r)) && dernierJour(i) === d)?.id ?? d;
  if (mot === "fin") peindreLeChoix();
  montrer();
});

// ---- Changer un mot ------------------------------------------------------------------

for (const b of $$("[data-mot]")) {
  b.addEventListener("click", () => choisir(mot === b.dataset.mot ? null : b.dataset.mot));
}

function choisir(m) {
  const avant = mot;
  mot = m;
  peindreLeChoix();
  for (const b of $$("[data-mot]")) b.setAttribute("aria-expanded", mot === b.dataset.mot);
  const vers = m ? (zone.querySelector("[aria-pressed=true]") ?? zone.querySelector("input")) : $(`[data-mot=${avant}]`);
  vers?.focus({ focusVisible: false, preventScroll: true });
}

const puce = (v, choisie, texte, plus = "", c = null) =>
  `<button type="button" class="chip" data-v="${esc(v)}" aria-pressed="${choisie}">${
    c == null ? "" : `<i class="dot" style="background:${couleur(c)}"></i>`
  }<span>${esc(texte)}</span>${plus ? `<span class="s">${plus}</span>` : ""}</button>`;
const champDate = (texte, d, min) =>
  `<label class="a-date">${texte}<input type="date" value="${d == null ? "" : iso(d)}" min="${iso(min)}" max="${iso(limite(r))}"></label>`;

const CHOIX = {
  h() {
    zone.innerHTML = `<button type="button" class="ico" data-p="-0.25" aria-label="15 minutes de moins">−</button>
      <input type="range" min="0.25" max="${Math.max(5, r.h)}" step="0.25" value="${r.h}" aria-label="Durée chaque fois" aria-valuetext="${fmt(r.h)}">
      <button type="button" class="ico" data-p="0.25" aria-label="15 minutes de plus">+</button>`;
    const g = zone.querySelector("input");
    const mettre = (h, doux) => {
      r.h = Math.max(0.25, Math.min(+g.max, h));
      g.value = r.h;
      g.setAttribute("aria-valuetext", fmt(r.h));
      montrer(doux);
    };
    g.addEventListener("input", () => mettre(+g.value));
    for (const b of $$("[data-p]", zone)) b.addEventListener("click", () => mettre(r.h + +b.dataset.p, true));
  },
  quoi() {
    // Un cours montre ses travaux ; un travail ferme la liste.
    const choisi = numeroDuCours(r);
    const cours = vue.cours.map((c, n) => [c, n]).filter(([c]) => c.actif);
    const travaux = faisables(r.d0).filter((i) => i.c === choisi);
    zone.innerHTML = `<p class="s">Un cours, l'app choisit la suite</p>
      ${cours.map(([c, n]) => puce(`c:${c.sigle}`, r.quoi === `c:${c.sigle}`, c.court, "", n)).join("")}
      <p class="s">Ou un travail précis de ce cours</p>
      ${travaux.map((i) => puce(`i:${i.id}`, r.quoi === `i:${i.id}`, i.titre, dire(i.d), i.c)).join("")}`;
    toucher((v) => {
      r.quoi = v;
      return pourUnCours(r);
    });
  },
  jours() {
    const une = r.fin === "une";
    const jours = Array.from({ length: 7 }, (_, k) => r.d0 + k);
    zone.innerHTML = `<div class="a-sem" role="group" aria-label="Jours">${jours
      .map((d) => {
        const j = jourDe(d);
        const numero = une ? ` <b>${dire(d, { day: "numeric" })}</b>` : "";
        return `<button type="button" class="chip" data-j="${j}" aria-pressed="${r.jours.includes(j)}" aria-label="${nomDuJour(j)}${une ? ` ${dire(d)}` : ""}"${d > limite(r) ? " disabled" : ""}>${court(j)}${numero}</button>`;
      })
      .join("")}</div>${champDate("À partir du", r.d0, vue.aujourdhui)}`;
    for (const b of $$("[data-j]", zone)) {
      b.addEventListener("click", () => {
        const j = +b.dataset.j;
        const sans = r.jours.filter((x) => x !== j);
        if (!sans.length) return;
        r.jours = sans.length < r.jours.length ? sans : [...r.jours, j];
        b.setAttribute("aria-pressed", r.jours.includes(j));
        montrer(true);
      });
    }
    brancherDate(vue.aujourdhui, (d) => {
      if (r.jours.length === 1) r.jours = [jourDe(d)];
      if (typeof r.fin === "number" && r.fin < d) r.fin = "une";
      r.d0 = ui.jour = d;
      peindreLeChoix();
      montrer(true);
      zone.querySelector("input").focus();
    });
  },
  fin() {
    const possibles = cibles(r).filter((i) => (i.examen || !pourUnCours(r)) && dernierJour(i) >= r.d0);
    zone.innerHTML =
      puce("une", r.fin === "une", direLaFin({ ...r, fin: "une" })) +
      possibles.map((i) => puce(i.id, r.fin === i.id, jusqua(i), dire(i.d))).join("") +
      champDate("jusqu'au", typeof r.fin === "number" ? r.fin : null, r.d0);
    toucher((v) => {
      r.fin = v;
    });
    brancherDate(r.d0, (d) => {
      r.fin = d;
      montrer(true);
      choisir(null);
    });
  },
};

function peindreLeChoix() {
  zone.hidden = !mot;
  if (mot) CHOIX[mot]();
  else zone.innerHTML = "";
}

// `mettre` rend vrai si la liste reste ouverte.
function toucher(mettre) {
  for (const b of $$("[data-v]", zone)) {
    b.addEventListener("click", () => {
      const reste = mettre(b.dataset.v);
      montrer(true);
      choisir(reste ? mot : null);
    });
  }
}

function brancherDate(min, mettre) {
  const champ = zone.querySelector("input[type=date]");
  champ.addEventListener("change", () => {
    const d = champ.value && versJour(champ.value);
    if (d >= min && d <= limite(r)) return mettre(d);
    champ.value = champ.defaultValue;
    avertir("Cette date ne convient pas.");
  });
}
