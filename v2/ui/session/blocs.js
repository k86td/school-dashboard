// Régler un bloc à venir, en temps ou en %, ce jour-là ou un autre jour.
import { apercu, ui, vue } from "./etat.js";
import { $, $$, finDuPlan, fmt, jourCourtSemaine, journeeDe, nom, travail, trop_tard } from "./outils.js";
import { curseur, effet, unite } from "./journee.js";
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

export function modifierLeBloc(d0, source) {
  const e = { d: d0, mode: source.mode, v: source.mode === "p" ? source.vise : source.h };
  const { id, k } = source;
  const action = () => {
    const reglage = { mode: e.mode, v: e.v };
    if (e.d === d0) return { type: "bloc", d: d0, k, ...reglage };
    return { type: "deplacer", d: d0, k, vers: e.d, ...reglage };
  };
  // Le bloc que l'action donne, dans l'aperçu.
  const resultat = (v) => journeeDe(e.d, v).blocs.filter((b) => b.id === id && b.moi).at(-1);
  const permis = (d) =>
    d >= vue.aujourdhui && d <= finDuPlan() && (d < trop_tard(travail(id)) || d === vue.aujourdhui);

  const peindre = () => {
    ui.jour = e.d;
    apercu(action(), (v, erreur) => {
      if (!fiche) return;
      afficher(v && resultat(v), erreur);
    });
  };
  const direLEffet = (b) => {
    const el = db.querySelector(".ef");
    if (!b) el.textContent = "Plus rien à avancer dans ce cours ce jour-là.";
    else el.innerHTML = effet(b);
    db.querySelector(".qu").textContent = b ? `${nom(travail(id))} : ${b.quoi.join(", puis ")}.` : "";
  };
  const afficher = (b, erreur) => {
    titrer(`Modifier : ${nom(travail(id))}`);
    db.innerHTML = `<div class="cur"><p class="ef"></p>${unite(e.mode)}${b ? curseur({ ...b, mode: e.mode, vise: e.v, h: e.mode === "p" ? b.h : e.v }, "ec") : ""}</div>
      <p class="s qu"></p>
      ${choixJour(e.d, permis)}
      ${boutonsDuBas()}`;
    direLEffet(b);
    if (erreur) db.querySelector(".ef").textContent = erreur;
    $("#es").disabled = !b;
    brancherJour(e.d, permis, (d) => {
      e.d = d;
      peindre();
    });
    for (const q of $$("[data-mode]", db)) {
      q.addEventListener("click", () => {
        if (q.dataset.mode === e.mode || !b) return;
        e.mode = q.dataset.mode;
        e.v = e.mode === "p" ? b.a : b.h;
        peindre();
      });
    }
    $("#ec")?.addEventListener("input", (g) => {
      e.v = +g.target.value;
      apercu(action(), (v) => v && fiche && direLEffet(resultat(v)));
    });
    clic("#ea", fermer);
    clic("#es", () => {
      const combien = e.mode === "p" ? `viser ${e.v} %` : fmt(e.v);
      garder(action(), `${nom(travail(id))} : ${combien}, ${jourCourtSemaine(e.d)}.`, e.d);
    });
  };
  ouvrir(peindre, { vague: true });
}
