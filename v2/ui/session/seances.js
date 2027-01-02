// Noter une séance, la corriger, ou ajouter après coup ce qu'on a oublié.
import { apercu, garde, ui, vue } from "./etat.js";
import { $, $$, esc, fmt, jourCourtSemaine, nom, somme, travail } from "./outils.js";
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

// Avec `seance` : la corriger. Avec `bloc` ou `manque` : noter ce qui était
// prévu. Sinon : noter autre chose.
export function noterUneSeance(d, { seance, bloc, manque } = {}) {
  const base = seance ?? bloc ?? manque;
  const candidats = garde.travaux.filter((i) => !i.absent && i.d >= d).sort((a, b) => a.d - b.d);
  const premier = candidats.find((i) => i.reste > 0.2) ?? candidats[0];
  if (!base && !premier) return avertir("Aucun travail à cette date.");
  const e = {
    d,
    id: base?.id ?? premier.id,
    h: base?.h ?? 1,
    note: seance?.note ?? "",
    // Les % : null tant que l'app les déduit du temps.
    parties: null,
  };
  // Les % avant cette séance.
  const avant = () => {
    const i = travail(e.id, garde);
    return Object.fromEntries(
      i.parties.map((s) => {
        const a = seance?.id === e.id && seance.avances.find((a) => a.partie === s.nom);
        if (!a) return [s.nom, s.p];
        return [s.nom, a.lh && s.lh_p != null ? s.lh_p : Math.max(0, Math.min(100, s.p - a.v))];
      }),
    );
  };
  if (seance) {
    const a = avant();
    e.parties = Object.fromEntries(seance.avances.map((v) => [v.partie, Math.min(100, a[v.partie] + v.v)]));
  }
  const action = () => {
    const commun = { id: e.id, h: e.h, parties: e.parties, note: e.note.trim() };
    if (seance) return { type: "corriger", d, k: seance.k, vers: e.d, ...commun };
    return {
      type: "noter",
      d: e.d,
      ...commun,
      bloc: bloc && e.d === vue.aujourdhui && e.id === bloc.id ? bloc.k : null,
      manque: manque ? [d, manque.k] : null,
    };
  };
  const permis = (j) => j >= vue.debut && j <= vue.aujourdhui;
  const peindre = () => {
    ui.jour = e.d;
    apercu(action(), (v, erreur) => {
      if (!fiche) return;
      if (erreur) avertir(erreur);
      else afficher();
    });
  };
  const pourcentDe = (av) => {
    const i = travail(e.id, garde);
    return Math.round(somme(i.parties.map((s) => s.h * av[s.nom])) / (i.total || 1));
  };
  const afficher = () => {
    const av = avant();
    const i = travail(e.id);
    const montrees = i.parties.filter((s) => av[s.nom] < 100 || (e.parties && s.nom in e.parties));
    const liste = garde.travaux
      .filter((z) => !z.absent && (z.d >= e.d || z.id === e.id))
      .sort((a, b) => a.d - b.d);
    titrer(seance ? "Corriger" : e.d < vue.aujourdhui ? "Ajouter après coup" : "Compte rendu");
    db.innerHTML = `
      <label class="f">Quoi<select id="eq">${liste.map((z) => `<option value="${esc(z.id)}"${z.id === e.id ? " selected" : ""}>${esc(nom(z))}</option>`).join("")}</select></label>
      ${choixJour(e.d, permis)}
      <div class="cur"><p>Temps passé : <b id="et"></b></p><input type="range" id="eh" min="0" max="${Math.max(8, e.h)}" step="0.25" value="${e.h}" aria-label="Temps passé"></div>
      <section><p class="nom"><span>Où c'est rendu</span><span class="sp"></span><span id="ep"></span></p>
        ${
          montrees
            .map(
              (s, n) => `<div class="et"><p class="fort">${esc(s.nom)}</p><span class="s">avant : ${av[s.nom]} %</span>
                <label><input type="range" id="fp${n}" min="0" max="100" step="5" value="${s.p}" data-n="${esc(s.nom)}" aria-label="${esc(s.nom)}"><output></output></label></div>`,
            )
            .join("") || '<p class="s">Tout est déjà à 100 %.</p>'
        }
        ${montrees.some((s) => s.suit) ? '<p class="s">Une partie étudiée dans LearnHarness garde le % que LearnHarness dit, sauf si tu le changes ici.</p>' : ""}
      </section>
      <label class="f">Note, si tu veux<textarea id="ex" class="petite" placeholder="Ex. : Alex a fini le boîtier."></textarea></label>
      ${boutonsDuBas()}`;
    $("#ex").value = e.note;
    const montrer = () => {
      const i = travail(e.id);
      $("#et").textContent = fmt(e.h);
      $("#ep").textContent = `${pourcentDe(av)} % → ${i.fait} %`;
      for (const g of $$("[data-n]", db)) {
        const p = i.parties.find((s) => s.nom === g.dataset.n)?.p ?? 0;
        if (document.activeElement !== g) g.value = p;
        g.nextElementSibling.textContent = `${document.activeElement === g ? g.value : p} %`;
      }
    };
    montrer();
    const suivre = () => apercu(action(), (v) => v && fiche && montrer());
    $("#eq").addEventListener("change", (q) => {
      e.id = q.target.value;
      e.parties = null;
      peindre();
    });
    brancherJour(e.d, permis, (j) => {
      e.d = j;
      peindre();
    });
    $("#eh").addEventListener("input", (g) => {
      e.h = +g.target.value;
      $("#et").textContent = fmt(e.h);
      suivre();
    });
    for (const g of $$("[data-n]", db)) {
      g.addEventListener("input", () => {
        // Le premier curseur touché fixe tous les % montrés.
        e.parties ??= Object.fromEntries(travail(e.id).parties.map((s) => [s.nom, s.p]));
        e.parties[g.dataset.n] = +g.value;
        g.nextElementSibling.textContent = `${g.value} %`;
        suivre();
      });
    }
    $("#ex").addEventListener("input", (q) => (e.note = q.target.value));
    clic("#ea", fermer);
    clic("#es", () => {
      const p0 = pourcentDe(av);
      const { id } = e;
      const jour = e.d === vue.aujourdhui ? "aujourd'hui" : jourCourtSemaine(e.d);
      garder(
        action(),
        (_, apres) => `${nom(travail(id, apres))} : ${p0} % → ${travail(id, apres).fait} %, noté ${jour}.`,
        e.d,
      );
    });
  };
  ouvrir(peindre, { vague: true });
}
