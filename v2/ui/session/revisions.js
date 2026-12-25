// Les révisions courtes : déplacer un rappel, le sauter, régler les écarts.
import { agir, apercu, garde, ui, vue } from "./etat.js";
import {
  $,
  $$,
  dire,
  esc,
  finDuPlan,
  fmt,
  jourCourtSemaine,
  nomRevision,
  pastille,
  pluriel,
  somme,
  titreRevision,
  travail,
} from "./outils.js";
import { quandRevision } from "./journee.js";
import {
  boutonsDuBas,
  brancherJour,
  choixJour,
  clic,
  db,
  fermer,
  fiche,
  garder,
  ouvrir,
  titrer,
} from "./fiches.js";

export function ouvrirRevision(d, r) {
  ouvrir(() => {
    titrer(titreRevision(r.partie));
    const permis = (e) => e >= vue.aujourdhui && e <= finDuPlan();
    db.innerHTML = `<p>${esc(vue.cours[travail(r.id).c].court)} · ${fmt(r.h)} · ${quandRevision(r)}.</p>
      ${choixJour(d, permis)}
      <div class="rang"><button type="button" class="txt rouge" id="rx">Sauter ce rappel</button><span class="sp"></span><button type="button" class="ton" id="rg">Régler toutes les révisions</button></div>`;
    brancherJour(d, permis, async (e) => {
      fermer();
      if (e === d) return;
      ui.jour = e;
      agir({ type: "deplacer_revision", k: r.k, vers: e }, `Révision déplacée à ${jourCourtSemaine(e)}.`);
    });
    clic("#rx", () => {
      fermer();
      agir({ type: "sauter_revision", k: r.k }, "Rappel sauté.");
    });
    clic("#rg", ouvrirRetention);
  });
}

export function ouvrirRetention() {
  const r = structuredClone(garde.retention);
  while (r.ecarts.length < 3) r.ecarts.push(30);
  const action = () => ({
    type: "retention",
    retention: { ...r, ecarts: r.ecarts.map((n) => Math.max(1, Math.min(90, Math.round(n) || 1))) },
  });
  const montrer = () => {
    const liste = vue.journees.flatMap((j) => j.rappels.map((q) => [j.d, q]));
    const N = 6;
    $("#rn").textContent = liste.length
      ? `${liste.length} à venir, ${fmt(somme(liste.map(([, q]) => q.h)))} en tout`
      : "Aucune révision prévue";
    $("#rl").innerHTML =
      liste
        .slice(0, N)
        .map(([d, q]) => {
          const i = travail(q.id);
          return `<p class="ajout">${pastille(i)} <b>${dire(d)}</b> ${esc(nomRevision(q.partie))}<span class="s"> · ${esc(vue.cours[i.c].court)}</span></p>`;
        })
        .join("") +
      (liste.length > N ? `<p class="s ajout">Puis ${pluriel(liste.length - N, "autre", "autres")}. Les dates suivent ton plan.</p>` : "");
  };
  const suivre = () => apercu(action(), (v) => v && fiche && montrer());
  ouvrir(
    () => {
      titrer("Révisions courtes");
      db.innerHTML = `<p>Quand un chapitre est fini, l'app prévoit de courts rappels pour ne pas l'oublier, jusqu'au dernier examen du cours.</p>
        <label class="ck"><input type="checkbox" id="ro"${r.active ? " checked" : ""}><span>Planifier ces révisions</span></label>
        <div class="f">Durée de chacune<div class="seg" role="group">${[0.25, 0.5, 0.75].map((h) => `<button type="button" data-h="${h}" aria-pressed="${r.h === h}">${fmt(h)}</button>`).join("")}</div></div>
        <div class="f">Jours après la fin du chapitre<div class="g3">${r.ecarts.map((n, k) => `<input type="number" inputmode="numeric" min="1" max="90" data-n="${k}" value="${n}" aria-label="Rappel ${k + 1}, en jours">`).join("")}</div></div>
        <section><h3 id="rn"></h3><div id="rl"></div></section>${boutonsDuBas()}`;
      montrer();
      $("#ro").addEventListener("change", (q) => {
        r.active = q.target.checked;
        suivre();
      });
      for (const b of $$("[data-h]", db)) {
        b.addEventListener("click", () => {
          r.h = +b.dataset.h;
          for (const z of $$("[data-h]", db)) z.setAttribute("aria-pressed", z === b);
          suivre();
        });
      }
      for (const c of $$("[data-n]", db)) {
        c.addEventListener("input", () => {
          const n = parseInt(c.value, 10);
          if (n > 0) {
            r.ecarts[+c.dataset.n] = n;
            suivre();
          }
        });
      }
      clic("#ea", fermer);
      clic("#es", () => garder(action(), r.active ? "Révisions courtes gardées." : "Révisions courtes coupées."));
    },
    { vague: true },
  );
}
