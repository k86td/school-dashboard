// La journée choisie : ce qui est fait, ce qui est prévu, ce qui a été
// oublié. Tout se règle et se note ici, à la main.
import { agir, apercu, poserFantome, leverFantome, ui, vue } from "./etat.js";
import {
  $,
  $$,
  dire,
  esc,
  fmt,
  jourLong,
  journeeDe,
  maj,
  nom,
  pastille,
  quand,
  semaineDe,
  somme,
  titreRevision,
  travail,
} from "./outils.js";
import { bouger } from "../mouvement.js";
import { bougerLaJournee } from "./semaine.js";
import { ajouterDesHeures, modifierLaSerie } from "./ajout.js";
import { modifierLeBloc } from "./blocs.js";
import { direLaSerie } from "./regle.js";
import { ouvrirRevision } from "./revisions.js";
import { faireLaRevision, laDerniereFois, ouvrirLeRetour, resume, tenirLeRetour } from "./retour.js";
import { noterUneSeance } from "./seances.js";
import { claudePret, raconter } from "./claude.js";

const bouton = (a, classe, texte) => `<button type="button" class="${classe}" data-a="${a}">${texte}</button>`;

// Après un geste, les cartes glissent vers leur nouvelle place. Un autre jour
// s'affiche : rien ne vient de celui d'avant.
export const glisserLaJournee = (dessiner) =>
  +$("#jour").dataset.d === ui.jour ? bouger($("#gauche"), dessiner) : dessiner();

// Une carte garde son travail quand elle passe de « prévu » à « fait ».
const marque = (cle, x) => `data-m="${esc(cle)}" data-famille="t|${esc(x.id)}" data-eclat="${x.h}"`;

export function journee() {
  const d = ui.jour;
  const j = journeeDe(d);
  const t = vue.aujourdhui;
  const passe = d < t;
  const auj = d === t;
  const seances = j.faits.filter((f) => !f.rappel);
  const el = $("#jour");
  el.dataset.d = d;
  const rien = !j.faits.length && !j.manques.length && !j.blocs.length && !j.rappels.length;
  // Le plus pressé en haut.
  const blocs = [...j.blocs].sort((a, b) => travail(b.id).urgence - travail(a.id).urgence);
  const fait = somme(j.faits.map((f) => f.h));
  const reste = somme([...j.blocs, ...j.rappels].map((b) => b.h));
  const avance = auj && fait ? `<p class="s" data-m="avance" data-roule="${reste}">${fmt(fait)} de fait${reste ? `, ${fmt(reste)} à faire` : ". C'est tout pour aujourd'hui."}</p>` : "";
  const remettre = tenirLeRetour();
  el.innerHTML = `
    <div class="rang serre">
      <div><h2 data-m="titre">${auj ? "Aujourd'hui" : maj(jourLong(d))}</h2>${avance}${j.reglee ? '<button type="button" class="txt lien" id="ja" data-m="auto">Remettre la journée en auto</button>' : ""}</div>
      <span class="sp"></span>
      ${
        passe
          ? `<b data-m="h" data-roule="${j.h}">${fmt(j.h)}</b>`
          : `<span class="step gris" data-m="pas"><button type="button" class="ico" id="dm" aria-label="15 minutes de moins">−</button><b data-m="h" data-roule="${j.h}">${fmt(j.h)}</b><button type="button" class="ico" id="dp" aria-label="15 minutes de plus">+</button></span>`
      }
    </div>
    ${seances.map(carteFaite).join("")}
    ${j.manques.map(carteOubliee).join("")}
    ${blocs.map((b, n) => carteBloc(b, n, auj)).join("")}
    ${carteRevisions(j, auj)}
    ${j.lus.map(ligneLue).join("")}
    ${rien ? `<p class="card" data-m="rien">${passe ? "Rien de noté cette journée-là." : "Rien de prévu cette journée-là."}</p>` : ""}
    <div class="act" data-m="act">
      ${
        passe
          ? `<button type="button" class="fill" id="ret">Ajouter ce que j'ai oublié</button>`
          : `<button type="button" class="ton" id="plu">Ajouter des heures</button>${auj ? '<button type="button" class="ton" id="ret">Noter autre chose de fait</button>' : ""}`
      }
      ${claudePret() && d <= t ? '<button type="button" class="txt" id="rac">Faire le point</button>' : ""}
    </div>
    ${auj ? "<p class=\"s\" data-m=\"note\">Ce qui n'est pas noté ce soir devient du retard, réparti de nouveau. Tu peux toujours revenir le corriger.</p>" : ""}`;
  const clic = (id, f) => $(id)?.addEventListener("click", f);
  clic("#dm", () => bougerLaJournee(-0.25));
  clic("#dp", () => bougerLaJournee(0.25));
  clic("#ja", () => agir({ type: "journee_auto", d }, "Journée remise en automatique."));
  clic("#ret", () => noterUneSeance(d));
  clic("#plu", () => ajouterDesHeures(d));
  clic("#rac", () => raconter(d));
  for (const c of $$("[data-f]", el)) brancherFaite(c, d, seances.find((f) => f.k === c.dataset.f));
  for (const c of $$("[data-r]", el)) brancherOubliee(c, d, j.manques.find((m) => m.k === c.dataset.r));
  for (const c of $$("[data-b]", el)) brancherBloc(c, d, blocs[+c.dataset.b], auj);
  brancherRevisions(el, d, j);
  remettre(el);
}

const titre = (i, droite) =>
  `<p class="nom">${pastille(i)}<span>${esc(nom(i))}</span><span class="sp"></span><span>${droite}</span></p>`;

// Le message « TP 2 : 34 % → 47 % ».
export const avancement = (id) => (avant, apres) => {
  const [a, b] = [travail(id, avant).fait, travail(id, apres).fait];
  const suit = travail(id, apres).parties.some((s) => s.suit && s.p < 100);
  if (a === b && suit) return `${nom(travail(id))} : noté. Le % suit LearnHarness.`;
  return `${nom(travail(id))} : ${a} % → ${b} %`;
};

// ---- Fait --------------------------------------------------------------------

function carteFaite(f) {
  const i = travail(f.id);
  const gagne = Math.round(
    somme(f.avances.map((a) => (i.parties.find((s) => s.nom === a.partie)?.h ?? 0) * a.v)) / (i.total || 1),
  );
  const quoi = f.avances.length
    ? `${esc(f.avances.map((a) => a.partie).join(", "))} · ${gagne >= 0 ? "+" : ""}${gagne} %`
    : "Fait";
  return `<div class="card ok" data-f="${esc(f.k)}" ${marque(f.k, f)}>
    ${titre(i, f.h ? fmt(f.h) : "")}
    <p class="s">${quoi}${f.apres ? " · ajouté après coup" : ""}</p>
    ${f.note ? `<p>« ${esc(f.note)} »</p>` : ""}
    <div class="act">${bouton("cor", "ton", "Corriger")}${bouton("enl", "txt", "Enlever")}</div>
  </div>`;
}

function brancherFaite(c, d, f) {
  c.querySelector("[data-a=cor]").addEventListener("click", () => noterUneSeance(d, { seance: f }));
  c.querySelector("[data-a=enl]").addEventListener("click", () =>
    agir({ type: "retirer_seance", d, k: f.k }, `${nom(travail(f.id))} : séance enlevée.`),
  );
}

// Ce que LearnHarness a fait monter tout seul ce jour-là.
function ligneLue(l) {
  const i = travail(l.id);
  if (!i) return "";
  return `<p class="s lue" data-m="${esc(`lu|${l.id}|${l.partie}`)}">${pastille(i)} Vu dans LearnHarness : ${esc(l.partie)}, ${l.de} % → ${l.a} %</p>`;
}

// ---- Prévu, pas noté -----------------------------------------------------------

function carteOubliee(m) {
  const i = travail(m.id);
  return `<div class="card rat" data-r="${esc(m.k)}" ${marque(m.k, m)}>
    ${titre(i, fmt(m.h))}
    <p class="s">Prévu, mais pas noté.</p>
    <div class="act">${bouton("oui", "fill", "Je l'avais fait")}${bouton("cr", "ton", "Préciser")}${bouton("non", "txt", "Pas fait")}</div>
  </div>`;
}

function brancherOubliee(c, d, m) {
  const clic = (a, f) => c.querySelector(`[data-a=${a}]`).addEventListener("click", f);
  clic("oui", () => agir({ type: "noter", d, id: m.id, h: m.h, manque: [d, m.k] }, avancement(m.id)));
  clic("cr", () => noterUneSeance(d, { manque: m }));
  clic("non", () => agir({ type: "oublier_manque", d, k: m.k }, "Laissé comme pas fait."));
}

// ---- Prévu -------------------------------------------------------------------

export const unite = (mode, temps = "Temps") =>
  `<span class="seg" role="group" aria-label="Viser un temps ou un pourcentage"><button type="button" data-mode="h" aria-pressed="${mode !== "p"}">${temps}</button><button type="button" data-mode="p" aria-pressed="${mode === "p"}">%</button></span>`;

export const curseur = (b, id) => {
  const quoi = esc(nom(travail(b.id)));
  return b.mode === "p"
    ? `<input type="range" id="${id}" min="${Math.min(b.de + 1, 100)}" max="100" step="1" value="${b.vise || b.a}" aria-label="Pourcentage visé, ${quoi}">`
    : `<input type="range" id="${id}" min="0.25" max="${Math.max(b.max, b.h)}" step="0.25" value="${b.h}" aria-label="Temps prévu, ${quoi}">`;
};

export const effet = (b) =>
  b.mode === "p"
    ? `Viser <b>${b.vise} %</b> (de ${b.de} %), environ ${fmt(b.h)}`
    : `<b>${fmt(b.h)}</b>, de ${b.de} % à ${b.a} %`;

// Des heures en plus qui reviennent d'autres jours.
const plusieurs = (b) =>
  vue.journees.some((j) => j.blocs.some((x) => x !== b && x.serie && x.serie === b.serie));

function carteBloc(b, n, auj) {
  const i = travail(b.id);
  const origine = b.ferme ? "en plus" : b.moi ? "réglé par toi" : "proposé";
  return `<div class="card${b.moi ? " moi" : ""}" data-b="${n}" ${marque(b.ferme ? b.k : b.id, b)}>
    <p class="nom">${pastille(i)}<span>${esc(nom(i))}</span><span class="sp"></span><span class="s">${origine}</span></p>
    <p>${esc(b.quoi.join(", puis "))}</p>
    ${b.serie ? `<p class="s">${esc(direLaSerie(b.serie))}</p>` : ""}
    <p class="s">${i.examen ? "Examen" : "Remise"} ${quand(i.d)} · ${b.lh ? "dans LearnHarness" : "hors LearnHarness"}</p>
    <div class="cur"><p class="ef">${effet(b)}</p>${b.ferme && b.cours != null ? "" : unite(b.mode)}${curseur(b, `cu${n}`)}</div>
    <div class="act">
      ${auj ? bouton("fait", "fill", "C'est fait") + bouton("cr", "ton", "Compte rendu") : ""}
      ${auj && !b.serie ? "" : bouton("mod", "ton", "Modifier")}
      ${bouton("non", "txt", b.ferme && !plusieurs(b) ? "Enlever" : auj ? "Plus tard" : "Pas ce jour-là")}
    </div>
  </div>`;
}

function brancherBloc(c, d, b, auj) {
  const i = travail(b.id);
  const clic = (a, f) => c.querySelector(`[data-a=${a}]`)?.addEventListener("click", f);
  clic("fait", () => agir({ type: "noter", d, id: b.id, h: b.h, bloc: b.k }, avancement(b.id)));
  clic("cr", () => noterUneSeance(d, { bloc: b }));
  clic("mod", () => (vue.series[b.serie] ? modifierLaSerie(b.serie) : modifierLeBloc(d, b)));
  clic("non", () =>
    agir(
      { type: "enlever", d, k: b.k },
      `${nom(i)} : ${b.ferme && !plusieurs(b) ? "heures en plus enlevées" : auj ? "pas aujourd'hui" : "pas ce jour-là"}.`,
    ),
  );
  for (const s of $$("[data-mode]", c)) {
    s.addEventListener("click", () => {
      const mode = s.dataset.mode;
      if (mode !== b.mode) agir({ type: "bloc", d, k: b.k, mode, v: mode === "p" ? b.a : b.h });
    });
  }
  // Le curseur montre son effet sur la vague pendant qu'on le glisse.
  const g = c.querySelector("input");
  const action = () => ({ type: "bloc", d, k: b.k, mode: b.mode, v: +g.value });
  g.addEventListener("input", () => {
    poserFantome();
    apercu(action(), (v) => {
      const neuf = v && journeeDe(d, v).blocs.find((x) => x.id === b.id && x.moi && x.ferme === b.ferme);
      if (neuf) c.querySelector(".ef").innerHTML = effet(neuf);
    });
  });
  g.addEventListener("change", async () => {
    const w = semaineDe(d);
    await agir(action(), (avant, apres) => `Semaine : ${fmt(avant.total[w])} → ${fmt(apres.total[w])}.`);
    leverFantome();
  });
}

// ---- Révisions courtes -----------------------------------------------------------

export const quandRevision = (r) => {
  if (r.prevue) return `${r.ecart} jours après la fin prévue du chapitre`;
  if (r.due < vue.aujourdhui) return `prévue ${vue.aujourdhui - r.due === 1 ? "hier" : `le ${dire(r.due)}`}`;
  if (r.deplacee) return "déplacée par toi";
  if (r.ajoutee || r.sans_retour != null) return `${r.ajoutee ? "ajoutée" : "déplacée"} après ton retour`;
  return `${r.ecart} jours après la fin du chapitre`;
};

function carteRevisions(j, auj) {
  const faites = j.faits.filter((f) => f.rappel);
  if (!faites.length && !j.rappels.length) return "";
  const cours = (r) => vue.cours[travail(r.id).c].court;
  const total = somme([...faites, ...j.rappels].map((r) => r.h));
  const ligne = (r, partie) => `<div class="rvl" data-v="${esc(r.k)}" data-m="${esc(r.k)}" data-famille="${esc(`r|${r.id}|${partie}`)}">`;
  return `<div class="card" data-m="revisions">
    <p class="nom"><span>Révisions courtes</span><span class="sp"></span><span>${fmt(total)}</span></p>
    ${faites
      .map(
        (f) =>
          `${ligne(f, f.rappel)}<p>${pastille(travail(f.id))} <b>${esc(titreRevision(f.rappel))}</b><br><span class="s">${esc(cours(f))} · ${f.rev === ui.retour ? "fait" : resume(f)}</span></p>${
            f.rev === ui.retour ? "<div data-retour></div>" : bouton("dire", "txt", f.retenu == null ? "Dire ce qui est resté" : "Changer")
          }</div>`,
      )
      .join("")}
    ${j.rappels
      .map(
        (r) =>
          `${ligne(r, r.partie)}<p>${pastille(travail(r.id))} <b>${esc(titreRevision(r.partie))}</b><br><span class="s">${esc(cours(r))} · ${quandRevision(r)}</span>${laDerniereFois(r)}</p>${auj && !r.prevue ? bouton("fait", "ton", "C'est fait") : ""}${bouton("mod", "txt", "Modifier")}</div>`,
      )
      .join("")}
  </div>`;
}

function brancherRevisions(el, d, j) {
  for (const c of $$(".rvl", el)) {
    const k = c.dataset.v;
    const clic = (a, f) => c.querySelector(`[data-a=${a}]`)?.addEventListener("click", f);
    const r = j.rappels.find((r) => r.k === k);
    clic("dire", () => ouvrirLeRetour(j.faits.find((f) => f.k === k).rev));
    clic("fait", () => faireLaRevision(d, r));
    clic("mod", () => ouvrirRevision(d, r));
  }
}
