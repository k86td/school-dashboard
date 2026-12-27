// Les révisions courtes d'un jour : en déplacer une, ou la sauter.
import { agir, ui, vue } from "./etat.js";
import { esc, finDuPlan, fmt, jourCourtSemaine, titreRevision, travail } from "./outils.js";
import { quandRevision } from "./journee.js";
import { ouvrirRetention } from "./retention.js";
import { brancherJour, choixJour, clic, db, fermer, ouvrir, titrer } from "./fiches.js";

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
    clic("#rg", () => {
      fermer();
      montrerPage("session");
      ouvrirRetention();
    });
  });
}
