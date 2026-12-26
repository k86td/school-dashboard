// Régler un bloc à venir, ou ajouter des heures : en temps ou en %, ce
// jour-là, un autre jour ou chaque jour.
import { apercu, garde, ui, vue } from "./etat.js";
import {
  $,
  $$,
  esc,
  finDuPlan,
  fmt,
  jourCourtSemaine,
  journeeDe,
  nom,
  travail,
  trop_tard,
} from "./outils.js";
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

const faisables = (d) =>
  garde.travaux.filter((i) => i.actif && d < trop_tard(i) && i.reste > 0.2).sort((a, b) => a.d - b.d);

export const modifierLeBloc = (d, b) =>
  editerBloc({ source: b, d0: d, d, mode: b.mode, v: b.mode === "p" ? b.vise : b.h, chaque: false });

export function ajouterDesHeures(d) {
  const liste = faisables(d);
  if (!liste.length) return avertir("Rien à planifier ce jour-là.");
  // Un cours pas encore prévu ce jour-là, si possible.
  const deja = journeeDe(d).blocs.map((b) => travail(b.id).c);
  const i = liste.find((i) => !deja.includes(i.c)) ?? liste[0];
  editerBloc({ source: null, d0: d, d, quoi: `c:${i.cours ?? ""}`, mode: "h", v: 1, chaque: false });
}

function editerBloc(e) {
  const action = () => {
    const reglage = { mode: e.mode, v: e.v };
    if (!e.source) {
      const cible = e.quoi.startsWith("c:") ? { cours: e.quoi.slice(2) } : { id: e.quoi.slice(2) };
      return { type: "en_plus", d: e.d, ...cible, ...reglage, chaque_jour: e.chaque };
    }
    if (e.d === e.d0) return { type: "bloc", d: e.d, k: e.source.k, ...reglage };
    return { type: "deplacer", d: e.d0, k: e.source.k, vers: e.d, ...reglage };
  };
  // Le bloc que l'action donne, dans l'aperçu.
  const resultat = (v) => {
    const blocs = journeeDe(e.d, v).blocs;
    if (e.source) return blocs.filter((b) => b.id === e.source.id && b.moi).at(-1);
    const avant = journeeDe(e.d, garde).blocs.map((b) => b.k);
    return blocs.find((b) => b.ferme && !avant.includes(b.k));
  };
  const permis = (d) =>
    d >= vue.aujourdhui &&
    d <= finDuPlan() &&
    (e.source ? d < trop_tard(travail(e.source.id)) || d === vue.aujourdhui : faisables(d).length > 0);

  const peindre = () => {
    ui.jour = e.d;
    apercu(action(), (v, erreur) => {
      if (!fiche) return;
      afficher(v && resultat(v), erreur);
    });
  };
  const dire2 = (b) => {
    const el = db.querySelector(".ef");
    if (!b) el.textContent = "Plus rien à avancer dans ce cours ce jour-là.";
    else if (e.chaque) el.innerHTML = `<b>${fmt(e.v)} de plus</b> chaque jour, jusqu'à la fin de la session`;
    else el.innerHTML = `${e.source ? "" : "En plus : "}${effet(b)}`;
    db.querySelector(".qu").textContent = b
      ? `${nom(travail(b.id))} : ${b.quoi.join(", puis ")}.${e.source ? "" : " S'ajoute à ce qui est déjà prévu."}`
      : "";
  };
  const afficher = (b, erreur) => {
    const pourUnCours = !e.source && e.quoi.startsWith("c:");
    titrer(e.source ? `Modifier : ${nom(travail(e.source.id))}` : "Ajouter des heures");
    const choix = e.source
      ? ""
      : `<label class="f">À quoi<select id="eq">
          <optgroup label="Un cours, l'app choisit la suite">${vue.cours
            .map((c) => [c, `c:${c.sigle}`])
            .filter(([c]) => c.actif)
            .map(([c, q]) => `<option value="${esc(q)}"${e.quoi === q ? " selected" : ""}>${esc(c.court)} : prendre de l'avance</option>`)
            .join("")}</optgroup>
          <optgroup label="Un travail précis">${faisables(e.d)
            .map((i) => `<option value="i:${esc(i.id)}"${e.quoi === `i:${i.id}` ? " selected" : ""}>${esc(nom(i))}</option>`)
            .join("")}</optgroup></select></label>`;
    db.innerHTML = `${choix}
      <div class="cur"><p class="ef"></p>${pourUnCours || e.chaque ? "" : unite(e.mode)}${b ? curseur({ ...b, mode: e.mode, vise: e.v, h: e.mode === "p" ? b.h : e.v }, "ec") : ""}</div>
      <p class="s qu"></p>
      ${
        e.source
          ? ""
          : `<div class="f">Quand<div class="seg" role="group"><button type="button" data-t="0" aria-pressed="${!e.chaque}">Ce jour-là</button><button type="button" data-t="1" aria-pressed="${e.chaque}">Chaque jour</button></div></div>`
      }
      ${e.chaque ? "" : choixJour(e.d, permis)}
      ${boutonsDuBas()}`;
    dire2(b);
    if (erreur) db.querySelector(".ef").textContent = erreur;
    $("#es").disabled = !b;
    $("#eq")?.addEventListener("change", (q) => {
      e.quoi = q.target.value;
      if (e.mode === "p") Object.assign(e, { mode: "h", v: 1 });
      peindre();
    });
    if (!e.chaque) {
      brancherJour(e.d, permis, (d) => {
        e.d = d;
        peindre();
      });
    }
    for (const q of $$("[data-t]", db)) {
      q.addEventListener("click", () => {
        e.chaque = q.dataset.t === "1";
        if (e.mode === "p") Object.assign(e, { mode: "h", v: b?.h ?? 1 });
        peindre();
      });
    }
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
      apercu(action(), (v) => v && fiche && dire2(resultat(v)));
    });
    clic("#ea", fermer);
    clic("#es", () => {
      const quoi = b && nom(travail(b.id));
      const combien = e.mode === "p" ? `viser ${e.v} %` : `${fmt(e.v)}${e.source ? "" : " de plus"}`;
      garder(
        action(),
        e.chaque ? `${fmt(e.v)} de plus chaque jour.` : `${quoi} : ${combien}, ${jourCourtSemaine(e.d)}.`,
        e.d,
      );
    });
  };
  ouvrir(peindre, { vague: true });
}
