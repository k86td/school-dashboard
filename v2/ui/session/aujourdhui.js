// Ce que « Aujourd'hui » montre autour de la vague et de la journée : les
// avis, ce qui arrive bientôt et de quoi s'avancer.
import { agir, vue } from "./etat.js";
import { $, $$, esc, fmt, jourCourtSemaine, journeeDe, maj, nom, pastille, pluriel, quand, travail } from "./outils.js";
import { brancherCartes, carte } from "./plan.js";
import { ajouterUnTravail } from "./fiches.js";

const { invoke } = window.__TAURI__.core;

const PROCHAINS = 5;

// ---- Les avis, et le dossier LearnHarness d'un cours ---------------------------

export function autour({ avis, a_relier }) {
  const el = $("#autour");
  el.innerHTML =
    avis
      .map((a, n) => {
        const bouton = { ouvrir_reglages: "Réglages", connecter_google: "Se connecter à Google" }[a.action];
        return `<div class="al info"><p>${esc(a.texte)}</p>${bouton ? `<button type="button" data-avis="${n}">${bouton}</button>` : ""}</div>`;
      })
      .join("") +
    a_relier
      .map(
        (c, n) => `<form class="al info" data-relier="${n}">
          <label class="f">Dans quel dossier LearnHarness étudies-tu ${esc(c.sigle)} ?<select>${c.dossiers.map((d) => `<option value="${esc(d.id)}">${esc(d.chemin)}</option>`).join("")}</select></label>
          <div class="act"><button class="fill">Choisir ce dossier</button><button type="button" class="txt" data-hors>Pas dans LearnHarness</button></div></form>`,
      )
      .join("");
  for (const b of $$("[data-avis]", el)) {
    const { action } = avis[+b.dataset.avis];
    b.addEventListener("click", () => (action === "ouvrir_reglages" ? montrerPage("reglages") : connecterGoogle(b)));
  }
  for (const f of $$("[data-relier]", el)) {
    const c = a_relier[+f.dataset.relier];
    const regler = async (commande, args) => {
      try {
        remplirReglages(await invoke(commande, args));
        relireLePlan();
      } catch (erreur) {
        avertir(String(erreur));
      }
    };
    f.addEventListener("submit", (v) => {
      v.preventDefault();
      const d = c.dossiers.find((d) => d.id === f.querySelector("select").value);
      regler("nommer_dossier", { id: d.id, nom: d.nom, sigle: c.sigle });
    });
    f.querySelector("[data-hors]").addEventListener("click", () => regler("cours_hors_learnharness", { sigle: c.sigle }));
  }
}

// Tant que le plan est vide : ce qui est lu dans LearnHarness.
export const coursLus = (cours) =>
  cours.length
    ? `<section class="col"><h2>Tes cours dans LearnHarness</h2>${cours
        .map((c) => {
          const p = c.progression;
          const fait = p?.total ? Math.round((100 * p.vus) / p.total) : 0;
          return `<div class="card"><p class="nom"><span>${esc(c.nom ?? c.sigle)}</span><span class="j">${esc(c.sigle)}</span></p>
            <div class="bar" role="img" aria-label="${fait} % vu"><i style="width:${fait}%;background:var(--pri)"></i></div>
            <p class="s">${p ? `${p.vus} notions vues sur ${p.total}` : "Pas encore de plan"} · ${pluriel(c.sessions, "session", "sessions")}</p></div>`;
        })
        .join("")}</section>`
    : "";

// ---- À venir, et « Si j'ai le temps » --------------------------------------------

export function suite() {
  const venir = vue.travaux.filter((i) => i.actif).sort((a, b) => a.d - b.d);
  const el = $("#a-venir");
  el.innerHTML = `<div class="rang serre"><h2>À venir</h2><span class="sp"></span><button type="button" class="ton" data-a="aj">Ajouter</button></div>
    ${venir.slice(0, PROCHAINS).map((i) => carte(i, { courte: true })).join("") || '<p class="card">Rien à venir.</p>'}
    <button type="button" class="ton" data-a="plan">Voir tout le plan</button>`;
  el.querySelector("[data-a=aj]").addEventListener("click", ajouterUnTravail);
  el.querySelector("[data-a=plan]").addEventListener("click", () => {
    $("#tp").click();
    montrerPage("session");
    $("#plan").scrollIntoView({ block: "start" });
  });
  brancherCartes(el);

  const blocs = vue.si_temps.map(([d, k]) => [d, journeeDe(d).blocs.find((b) => b.k === k)]);
  const plus = $("#si-temps");
  plus.hidden = !blocs.length;
  plus.innerHTML = `<h2>Si j'ai le temps</h2>${blocs
    .map(([d, b], n) => {
      const i = travail(b.id);
      return `<div class="card ok">
        <p class="nom">${pastille(i)}<span>${esc(nom(i))}</span><span class="sp"></span><span>${fmt(b.h)}</span></p>
        <p>${esc(b.quoi.join(", puis "))}</p>
        <div class="rang"><p class="s">Prévu ${jourCourtSemaine(d)} · ${i.examen ? "examen" : "remise"} ${quand(i.d)}</p><span class="sp"></span><button type="button" class="ton" data-n="${n}">Faire aujourd'hui</button></div>
      </div>`;
    })
    .join("")}`;
  for (const q of $$("[data-n]", plus)) {
    const [d, b] = blocs[+q.dataset.n];
    q.addEventListener("click", () =>
      agir({ type: "deplacer", d, k: b.k, vers: vue.aujourdhui }, `${maj(nom(travail(b.id)))} : ajouté à aujourd'hui.`),
    );
  }
}
