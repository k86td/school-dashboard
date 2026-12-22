// Le plan de la session : tous les travaux, dans une liste repliable.
import { agir, ui, vue } from "./etat.js";
import { $, $$, barre, dire, esc, fmt, maj, nom, pastille, pourcent, quand, travail } from "./outils.js";
import { ajouterUnTravail, ouvrirEstimations, ouvrirFiche } from "./fiches.js";
import { ouvrirRetention } from "./revisions.js";
import { claudePret, reglageClaude, verifier } from "./claude.js";

const FILTRES = [
  ["tout", "Tout"],
  ["etude", "Étude"],
  ["travaux", "Travaux"],
  ["passe", "Passé"],
];
const AU_DEBUT = 5;

export const choixEffort = (i) =>
  `<span class="seg" role="group" aria-label="Effort">${[
    ["moins", "Moins"],
    ["normal", "Normal"],
    ["plus", "Plus"],
  ]
    .map(([k, t]) => `<button type="button" data-e="${k}" aria-pressed="${i.effort === k}">${t}</button>`)
    .join("")}</span>`;

export function brancherEffort(el, id) {
  for (const b of $$("[data-e]", el)) {
    b.addEventListener("click", () => {
      const i = travail(id);
      if (i.effort === b.dataset.e) return;
      agir({ type: "effort", id, effort: b.dataset.e }, (avant, apres) => {
        const h = travail(id, apres).reste - travail(id, avant).reste;
        return `${nom(i)} : ${h < 0 ? "−" : "+"}${fmt(Math.abs(h))} dans le plan.`;
      });
    });
  }
}

export function plan() {
  const el = $("#plan");
  const passe = ui.filtre === "passe";
  const garder = (i) => {
    if (i.absent) return false;
    if (passe) return i.d < vue.aujourdhui || i.retire;
    return i.actif && (ui.filtre === "tout" || (ui.filtre === "etude") === i.examen);
  };
  const liste = vue.travaux.filter(garder).sort((a, b) => (passe ? b.d - a.d : a.d - b.d));
  const tete = `<div class="rang serre">
    <h2><button type="button" class="pli" id="pli" aria-expanded="${!ui.planPlie}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>Plan de la session</button></h2>
    <span class="sp"></span><button type="button" class="ton" id="aj">Ajouter</button>
  </div>`;
  if (ui.planPlie) {
    const venir = vue.travaux.filter((i) => i.actif).sort((a, b) => a.d - b.d);
    el.innerHTML = `${tete}<p class="s">${venir.length} à venir${venir[0] ? `. Prochain : ${esc(nom(venir[0]))}, ${dire(venir[0].d)}` : ""}</p>`;
  } else {
    const montres = ui.planTout ? liste : liste.slice(0, AU_DEBUT);
    el.innerHTML = `${tete}
      <div class="rang">${FILTRES.map(([k, t]) => `<button type="button" class="chip" data-g="${k}" aria-pressed="${ui.filtre === k}">${t}</button>`).join("")}</div>
      ${montres.map((i) => carte(i)).join("") || '<p class="card">Rien ici.</p>'}
      ${liste.length > AU_DEBUT ? `<button type="button" class="ton" id="vt">${ui.planTout ? "Voir moins" : `Voir les ${liste.length - AU_DEBUT} autres`}</button>` : ""}
      <div class="rang"><button type="button" class="txt" id="es0">Estimations standard</button><button type="button" class="txt" id="rt0">Révisions courtes</button>${claudePret() ? '<button type="button" class="txt" id="vf0">Vérifier LearnHarness avec Claude</button>' : ""}</div>
      ${reglageClaude()}`;
  }
  const clic = (id, f) => $(id)?.addEventListener("click", f);
  clic("#aj", ajouterUnTravail);
  clic("#pli", () => {
    ui.planPlie = !ui.planPlie;
    localStorage.setItem("session-plan-plie", ui.planPlie ? "oui" : "non");
    plan();
    $("#pli").focus({ focusVisible: false, preventScroll: true });
  });
  clic("#vt", () => {
    ui.planTout = !ui.planTout;
    plan();
    if (!ui.planTout && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: "start" });
  });
  clic("#es0", ouvrirEstimations);
  clic("#rt0", ouvrirRetention);
  clic("#vf0", verifier);
  $("#cla")?.addEventListener("change", (e) =>
    agir(
      { type: "aide_claude", active: e.target.checked },
      e.target.checked ? "Aide de Claude activée." : "Aide de Claude coupée. Tout se fait à la main.",
    ),
  );
  for (const b of $$("[data-g]", el)) {
    b.addEventListener("click", () => {
      ui.filtre = b.dataset.g;
      plan();
    });
  }
  brancherCartes(el);
}

export function brancherCartes(el) {
  for (const c of $$("[data-id]", el)) {
    const { id } = c.dataset;
    c.querySelector(".nom").addEventListener("click", () => ouvrirFiche(id));
    brancherEffort(c, id);
    c.querySelector("[data-remettre]")?.addEventListener("click", () =>
      agir({ type: "remettre", id }, `${nom(travail(id))} est de retour dans le plan.`),
    );
  }
}

// La carte d'un travail ; `courte` : sans le réglage d'effort.
export function carte(i, { courte = false } = {}) {
  const details = [`<b>${i.fait} %</b>`];
  if (i.actif && i.reste >= 0.1) details.push(`reste ${fmt(i.reste)}`);
  if (i.poids != null) details.push(`vaut ${pourcent(i.poids)} %`);
  if (courte) details.unshift(`${maj(quand(i.d))}${i.heure ? `, ${heureFr(i.heure)}` : ""}`);
  const retard = i.actif && i.retard >= 0.25 ? `<br><span class="late">${fmt(i.retard)} de retard</span>` : "";
  const droite = courte
    ? ""
    : i.actif
    ? choixEffort(i)
    : i.retire && i.d >= vue.aujourdhui
      ? '<button type="button" class="ton" data-remettre>Remettre dans le plan</button>'
      : "";
  return `<div class="card" data-id="${esc(i.id)}">
    <button type="button" class="nom">${pastille(i)}<span>${esc(nom(i))}</span><span class="j">${dire(i.d)}</span></button>
    ${barre(i)}
    <div class="rang"><p class="s">${details.join(" · ")}${retard}</p><span class="sp"></span>${droite}</div>
  </div>`;
}
