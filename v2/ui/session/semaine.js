// La semaine en sept colonnes : on tire une journée, on glisse un bloc vers
// un autre jour.
import { agir, apercu, garde, poserFantome, ui, vue } from "./etat.js";
import {
  $,
  $$,
  couleur,
  dateDe,
  dire,
  ecart,
  esc,
  finDuPlan,
  fmt,
  fmtCourt,
  jourCourtSemaine,
  jourLong,
  journeeDe,
  lundi,
  maj,
  nom,
  nomRevision,
  petitNom,
  quand,
  quart,
  semaineChoisie,
  semaineDe,
  somme,
  travail,
  trop_tard,
} from "./outils.js";
import { bougerLaSemaine, dessiner, poignee, poserTire, tire } from "./vague.js";
import { journee } from "./journee.js";
import { bouger } from "../mouvement.js";

// Le mouvement des blocs, posés sur le bas de leur jour. Quand on passe à une
// autre semaine, rien ne vient de celle d'avant.
export const glisserLesBlocs = (dessiner) =>
  +$(".cj")?.dataset.d === lundi(semaineChoisie()) ? bouger($("#s7"), dessiner, { bas: true, cote: 0 }) : dessiner();

// Hauteur d'une révision courte, pour qu'elle se lise.
const REVISION = 18;
let maximum = 3.5;
let parHeure = 40;

export function choisirJour(d) {
  ui.jour = Math.max(vue.debut, Math.min(finDuPlan(), d));
  dessiner();
  semaine();
  journee();
}

export function semaine() {
  const w = semaineChoisie();
  const futur = w >= vue.w0;
  const tiree = vue.tirees.includes(w) && futur;
  const total = vue.total[w];
  const etat = !futur ? "Heures faites" : w === vue.w0 ? "Faite et proposée" : "Proposée par l'app";
  const avant = garde.total[w];
  const revisions = somme(vue.journees.slice(7 * w, 7 * w + 7).flatMap((j) => j.rappels.map((r) => r.h)));
  const dit = ui.ajout?.revisions && revisions ? `Dont ${fmt(revisions)} de révisions` : etat;
  const heures = ui.ajout && quart(avant) !== quart(total) ? `${fmt(avant)} → ${fmt(total)}` : fmt(total);
  const tete = `<div class="rang serre">
      <button type="button" class="ico" id="s-av" aria-label="Semaine d'avant"${w ? "" : " disabled"}>‹</button>
      <div><b>Semaine du ${dire(lundi(w))}</b>${
        tiree
          ? '<button type="button" class="txt lien" id="auto">Remettre en auto</button>'
          : `<p class="s">${dit}</p>`
      }</div>
      <button type="button" class="ico" id="s-ap" aria-label="Semaine d'après"${w < vue.total.length - 1 ? "" : " disabled"}>›</button>
      <span class="sp"></span>
      ${
        futur && !ui.ajout
          ? `<span class="step"><button type="button" class="ico" id="hm" aria-label="Une heure de moins dans la semaine">−</button><b>${fmt(total)}</b><button type="button" class="ico" id="hp" aria-label="Une heure de plus dans la semaine">+</button></span>`
          : `<b>${heures}</b>`
      }
    </div>`;
  const aide = vue.vu
    ? ""
    : `<p class="s aide">Tire la poignée de la vague pour la semaine, celle du jour pour la journée. Glisse un bloc vers un autre jour. Les pointillés montrent la vague d'avant.</p>`;
  // Pendant un geste sur un jour, l'en-tête reste en place.
  $("#sem").innerHTML = tete + aide;
  const clic = (id, f) => $(id)?.addEventListener("click", f);
  clic("#hm", () => bougerLaSemaine(-1));
  clic("#hp", () => bougerLaSemaine(1));
  clic("#s-av", () => choisirJour(ui.jour - 7));
  clic("#s-ap", () => choisirJour(ui.jour + 7));
  clic("#auto", () => agir({ type: "semaine_auto", d: lundi(w) }, "Semaine remise en automatique."));

  const jours = [0, 1, 2, 3, 4, 5, 6].map((k) => journeeDe(lundi(w) + k));
  const pile = ui.ajout?.pile ?? (innerWidth >= 900 ? 190 : 150);
  // Pendant qu'on tire une journée, l'échelle ne bouge pas.
  if (!tire || tire.vague) {
    maximum = Math.max(3.5, Math.ceil(Math.max(...jours.map((j) => j.h + somme(j.manques.map((m) => m.h)))) + 0.75));
  }
  parHeure = pile / maximum;
  const boite = $("#s7");
  boite.innerHTML = jours.map((j) => colonne(j, pile)).join("");
  for (const c of $$(".cj", boite)) {
    c.addEventListener("click", () => {
      if (!vientDeGlisser) choisirJour(+c.dataset.d);
      vientDeGlisser = false;
    });
  }
  for (const b of $$(".bl", boite)) b.addEventListener("pointerdown", porter);
  poserLaPoignee(boite);
}

// Le contour en tirets d'un bloc proposé ou pas noté (voir session.css).
const TIRETS = '<svg class="tirets" aria-hidden="true"><rect/></svg>';

function colonne(j, pile) {
  const blocs = [
    ...j.faits.filter((f) => !f.rappel).map((f) => [f, "fait", f.h]),
    ...j.faits.filter((f) => f.rappel).map((f) => [f, "rv fait", f.h, f.rappel]),
    ...j.rappels.map((r) => [r, `rv${r.deplacee ? " moi" : ""}`, r.h, r.partie]),
    ...j.blocs.map((b) => [b, b.moi ? "moi" : "auto", b.h]),
    ...j.manques.map((m) => [m, "rate", m.h]),
  ].filter(([, , h]) => h > 0);
  const dedans = blocs.map(([b, classe, h, revision]) => {
    const i = travail(b.id);
    // Le `k` d'un bloc proposé change quand on le règle ou le déplace.
    const cle = /^(moi|auto)/.test(classe) && !b.ferme ? `${j.d}|${b.id}` : b.k;
    const famille = `${revision ? "r" : "t"}|${b.id}`;
    const attributs = `type="button" data-k="${esc(b.k)}" data-c="${classe}" data-m="${esc(cle)}" data-famille="${esc(famille)}"`;
    const c = `--c:${couleur(i.c)}`;
    const haut = Math.max(8, h * parHeure - 2);
    if (revision) {
      return `<button ${attributs} class="bl ${classe}" style="height:${Math.max(REVISION, haut)}px;${c}" aria-label="Révision, ${esc(nomRevision(revision))}, ${fmt(h)}">${esc(petitNom(revision))}</button>`;
    }
    const texte =
      haut >= 16 ? `<span class="bn">${esc(nom(i))}</span><span>${b.ferme ? "+" : ""}${fmtCourt(h)}</span>` : "";
    return `<button ${attributs} class="bl ${classe}${haut < 36 ? " ligne" : ""}" style="height:${haut}px;${c}" aria-label="${esc(nom(i))}, ${fmt(h)}">${/auto|rate/.test(classe) ? TIRETS : ""}${texte}</button>`;
  });
  const classes = `cj${j.d === ui.jour ? " sel" : ""}${j.d < vue.aujourdhui ? " pas" : ""}`;
  const de_plus = ui.ajout ? quart(j.h - journeeDe(j.d, garde).h) : 0;
  const auj = j.d === vue.aujourdhui ? ' class="auj"' : "";
  return `<div class="${classes}" data-d="${j.d}">
    <button type="button" class="hd" aria-pressed="${j.d === ui.jour}" aria-label="${jourLong(j.d)}, ${fmt(j.h)}">
      <span${auj}>${dire(j.d, { weekday: "short" }).replace(".", "")} ${dateDe(j.d).getDate()}</span><b>${j.h ? fmt(j.h) : "–"}</b>${ui.ajout ? `<em>${de_plus ? ecart(de_plus, fmtCourt) : ""}</em>` : ""}
    </button>
    <div class="pile" style="height:${pile + 26}px">${dedans.join("")}</div>
  </div>`;
}

const pj = $("#pj");
function poserLaPoignee(boite) {
  const c = boite.querySelector(".sel .pile");
  pj.hidden = ui.jour < vue.aujourdhui || !c;
  if (pj.hidden) return;
  const j = journeeDe(ui.jour);
  const a = $("#sj").getBoundingClientRect();
  const q = c.getBoundingClientRect();
  // Les révisions courtes sont dessinées plus hautes que leur durée.
  const h = vue.retention.h;
  const revisions = j.rappels.length + j.faits.filter((f) => f.rappel).length;
  const deTrop = h * parHeure - 2 < REVISION ? revisions * (REVISION + 2 - h * parHeure) : 0;
  pj.style.left = `${q.left - a.left + q.width / 2}px`;
  pj.style.top = `${q.bottom - a.top - j.h * parHeure - deTrop}px`;
  pj.firstElementChild.textContent = fmt(j.h);
  pj.setAttribute("aria-valuenow", j.h);
  pj.setAttribute("aria-valuemax", maximum);
  pj.setAttribute("aria-valuetext", `${jourCourtSemaine(j.d)}, ${fmt(j.h)}`);
  pj.classList.toggle("go", !!(tire && !tire.vague));
}

// ---- Tirer une journée -----------------------------------------------------

function messageJournee(d) {
  return (avant, apres) => {
    const w = semaineDe(d);
    return `${maj(dire(d, { weekday: "long" }))} : ${fmt(journeeDe(d, apres).h)}. Semaine : ${fmt(avant.total[w])} → ${fmt(apres.total[w])}.`;
  };
}

function tirerLaJournee(ev) {
  const d = ui.jour;
  const y0 = ev.clientY;
  const v0 = journeeDe(d).h;
  const { min } = journeeDe(d, garde);
  const k = parHeure;
  let action = null;
  poserTire({
    vague: false,
    bouger(q) {
      const dy = q.clientY - y0;
      if (!action && Math.abs(dy) < 4) return;
      if (!action) poserFantome();
      action = { type: "journee", d, h: Math.max(min, Math.min(maximum, v0 - dy / k)) };
      apercu(action);
    },
    lacher() {
      if (action) agir(action, messageJournee(d));
      else semaine();
    },
  });
}

export function bougerLaJournee(h) {
  const j = journeeDe(ui.jour, garde);
  if (j.d < vue.aujourdhui) return;
  agir({ type: "journee", d: j.d, h: Math.max(j.min, Math.min(16, j.h + h)) });
}

poignee(pj, tirerLaJournee, (haut, cote) => (haut ? bougerLaJournee(haut * 0.25) : choisirJour(ui.jour + cote)));

// ---- Glisser un bloc vers un autre jour --------------------------------------

let vientDeGlisser = false;

function porter(v) {
  const el = v.currentTarget;
  const d = +el.closest(".cj").dataset.d;
  const { k, c: classe } = el.dataset;
  if (classe === "rate" || v.button || ui.ajout) return;
  if (v.pointerType === "mouse") v.preventDefault();
  const [largeur, hauteur] = [el.offsetWidth, el.offsetHeight];
  let image = null;
  let vise = null;
  // La semaine peut se redessiner pendant le geste, et `el` disparaître : on
  // suit le pointeur depuis la fenêtre, et on retrouve le bloc par sa clé.
  const bloc = () => $$(".bl").find((b) => b.dataset.k === k);
  const bouger = (q) => {
    // Relâché sans qu'on le sache.
    if (q.pointerType === "mouse" && !q.buttons) return lacher(true);
    if (!image) {
      const dx = Math.abs(q.clientX - v.clientX);
      const dy = Math.abs(q.clientY - v.clientY);
      if (dx < 7 && (v.pointerType !== "mouse" || dy < 7)) return;
      image = el.cloneNode(true);
      image.classList.add("vol");
      image.style.width = `${largeur}px`;
      // Repris avant la réponse du geste d'avant, le bloc est encore décalé.
      image.style.transform = image.style.zIndex = "";
      $("#s7").setPointerCapture(v.pointerId);
      $("#page-session").append(image);
    }
    bloc()?.style.setProperty("opacity", 0.3);
    image.style.left = `${q.clientX - largeur / 2}px`;
    image.style.top = `${q.clientY - hauteur / 2}px`;
    const sous = $$(".cj").find((z) => {
      const r = z.getBoundingClientRect();
      return q.clientX >= r.left && q.clientX < r.right;
    });
    vise = sous ? +sous.dataset.d : null;
    for (const z of $$(".cj")) z.classList.toggle("vise", z === sous && vise !== d);
  };
  const lacher = (annule) => {
    fin.abort();
    if (!image) return;
    const r = image.getBoundingClientRect();
    image.remove();
    const encore = bloc();
    for (const z of $$(".vise")) z.classList.remove("vise");
    vientDeGlisser = true;
    setTimeout(() => (vientDeGlisser = false), 60);
    if (!encore) return;
    // Le vrai bloc prend la place de l'image, et glisse à partir de là.
    const { style } = encore;
    for (const s of ["opacity", "transform"]) style.removeProperty(s);
    const q = encore.getBoundingClientRect();
    style.transform = `translate(${r.left - q.left}px, ${r.bottom - q.bottom}px)`;
    style.zIndex = 1;
    const suite = !annule && vise != null && vise !== d && deplacer(classe, k, d, vise);
    // Pas de promesse : rien n'est parti, le bloc retourne à sa place.
    if (!(suite instanceof Promise)) {
      return glisserLesBlocs(() => ["transform", "z-index"].forEach((s) => style.removeProperty(s)));
    }
    // Le jour a peut-être déjà ce travail : on suit le bloc lâché, pas l'autre.
    const cle = (encore.dataset.m ?? "").replace(RegExp(`^${d}\\|`), `${vise}|`);
    for (const b of $$(".bl")) if (b.dataset.m === cle) delete b.dataset.m;
    encore.dataset.m = cle;
  };
  const fin = new AbortController();
  const suivre = (type, f) =>
    addEventListener(type, (q) => q.pointerId === v.pointerId && f(q), { signal: fin.signal });
  suivre("pointermove", bouger);
  suivre("pointerup", () => lacher(false));
  suivre("pointercancel", () => lacher(true));
  addEventListener("keydown", (q) => q.key === "Escape" && lacher(true), { signal: fin.signal });
}

function deplacer(classe, k, d, vers) {
  const t = vue.aujourdhui;
  const j = journeeDe(d);
  const jour = jourCourtSemaine(vers);
  const aller = async (action, message) => {
    ui.jour = vers;
    await agir(action, message);
  };
  if (classe.includes("fait")) {
    if (vers > t) return avertir("Ce qui est fait reste dans le passé.");
    const f = j.faits.find((f) => f.k === k);
    return aller(
      { type: "deplacer_seance", d, k, vers },
      `${f.rappel ? "Révision" : nom(travail(f.id))} : noté ${jour}.`,
    );
  }
  if (classe.startsWith("rv")) {
    if (vers < t) return avertir("Cette journée est passée.");
    return aller({ type: "deplacer_revision", k, vers }, `Révision déplacée à ${jour}.`);
  }
  const i = travail(j.blocs.find((b) => b.k === k).id);
  if (vers < t) return avertir("Cette journée est passée. Ouvre-la pour ajouter ce que tu as fait.");
  if (vers >= trop_tard(i) && vers > t) return avertir(`${nom(i)} est ${i.examen ? "" : "dû "}${quand(i.d)} : trop tard ce jour-là.`);
  return aller({ type: "deplacer", d, k, vers }, `${nom(i)} : déplacé à ${jour}.`);
}
