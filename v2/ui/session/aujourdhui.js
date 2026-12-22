// « Aujourd'hui » : un aperçu de la session. Quoi étudier maintenant, et ce qui
// s'en vient ; tout le reste se règle dans « Session ». Les avis sont ici aussi.
import { agir, ui, vue } from "./etat.js";
import { $, $$, esc, fmt, jourLong, journeeDe, maj, nom, pastille, pluriel, quand, somme, titreRevision, travail, trop_tard } from "./outils.js";
import { avancement } from "./journee.js";
import { noterUneSeance } from "./seances.js";

const { invoke } = window.__TAURI__.core;

const PROCHAINS = 3;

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

// ---- L'aperçu ------------------------------------------------------------------

const CROCHET = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M8 12.3l2.8 2.8L16.2 9.5"/></svg>';

const PLUS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5.5v13M5.5 12h13"/></svg>';

// Le travail dont « Continuer » est ouvert.
let ouvert = null;

// « Continuer » : du temps de plus aujourd'hui pour ce travail.
const choixContinuer = (id) =>
  ouvert === id
    ? `<div class="cont" role="group" aria-label="Continuer"><button type="button" class="chip" data-plus="0.5">30 min de plus</button><button type="button" class="chip" data-plus="1">1 h de plus</button></div>`
    : "";

const continuer = (id, h) => {
  ouvert = null;
  agir({ type: "continuer", id, h }, (avant, apres) => {
    const [a, b] = [travail(id, avant).total, travail(id, apres).total];
    const estime = b - a > 0.1 ? ` Son estimation passe à ${fmt(b)}.` : "";
    return `${maj(nom(travail(id)))} : ${fmt(h)} de plus aujourd'hui.${estime}`;
  });
};

const allerA = (d) => {
  ui.jour = d;
  montrerPage("session");
};

// Ce qui reste à faire aujourd'hui, le plus pressé en premier, puis les
// révisions courtes.
function aFaire(t) {
  const j = journeeDe(t);
  const blocs = [...j.blocs].sort((a, b) => travail(b.id).urgence - travail(a.id).urgence);
  return [
    ...blocs.map((b) => {
      const i = travail(b.id);
      return {
        i,
        h: b.h,
        titre: nom(i),
        quoi: b.quoi.join(", puis "),
        echeance: `${i.examen ? "Examen" : "Remise"} ${quand(i.d)}`,
        bloc: b,
        fait: () => agir({ type: "noter", d: t, id: b.id, h: b.h, bloc: b.k }, avancement(b.id)),
      };
    }),
    ...j.rappels.map((r) => ({
      i: travail(r.id),
      h: r.h,
      titre: titreRevision(r.partie),
      quoi: `Révision courte, ${vue.cours[travail(r.id).c].court}`,
      fait: () => agir({ type: "revision_faite", d: t, k: r.k }, `${titreRevision(r.partie)} : fait.`),
    })),
  ];
}

// Ce qui est fait aujourd'hui et qui n'est plus prévu : on peut continuer.
function dejaFait(t) {
  const j = journeeDe(t);
  const heures = new Map();
  for (const f of j.faits.filter((f) => !f.rappel)) heures.set(f.id, (heures.get(f.id) ?? 0) + f.h);
  return [...heures]
    .filter(([id]) => !j.blocs.some((b) => b.id === id))
    .map(([id, h]) => ({ i: travail(id), h }));
}

export function aujourdhui() {
  const t = vue.aujourdhui;
  const [un, ...autres] = aFaire(t);
  const fait = somme(journeeDe(t).faits.map((f) => f.h));
  const reste = somme([un, ...autres].map((x) => x?.h ?? 0));
  const hier = t > vue.debut ? journeeDe(t - 1).manques : [];
  const venir = vue.travaux
    .filter((i) => i.actif && i !== un?.i)
    .sort((a, b) => a.d - b.d)
    .slice(0, PROCHAINS);
  // Tout est fait : de quoi s'avancer, si le cœur y est.
  const [avance] = un ? [] : vue.si_temps;
  const plus = avance && journeeDe(avance[0]).blocs.find((b) => b.k === avance[1]);

  const faits = dejaFait(t);
  // Pas pour une révision courte, ni le jour d'un examen.
  const peut = ({ i, bloc }) => bloc && i.actif && t < trop_tard(i);
  const bouton = (i, classe, texte) =>
    `<button type="button" class="${classe}" data-cont="${esc(i.id)}" aria-expanded="${ouvert === i.id}" aria-label="Continuer ${esc(nom(i))}" title="Ajouter du temps">${texte}</button>`;

  const etat = un
    ? `${fmt(reste)} à faire${fait ? `, ${fmt(fait)} de fait` : ""}`
    : fait
      ? `C'est tout pour aujourd'hui, ${fmt(fait)} de fait.`
      : "Rien de prévu aujourd'hui.";
  const el = $("#page-aujourdhui");
  el.innerHTML = `
    <div class="auj-tete"><h2>${maj(jourLong(t))}</h2><p>${etat}</p>
      ${hier.length ? `<button type="button" class="txt lien" data-a="hier">Hier, il reste ${fmt(somme(hier.map((m) => m.h)))} à noter</button>` : ""}</div>
    ${
      un
        ? `<section class="card auj-un">
      <p class="nom">${pastille(un.i)}<span>${esc(un.titre)}</span><span class="sp"></span><span>${fmt(un.h)}</span></p>
      <p>${esc(un.quoi)}</p>
      ${un.echeance ? `<p class="s">${un.echeance}</p>` : ""}
      <div class="act"><button type="button" class="fill" data-fait="0">C'est fait</button>${un.bloc ? '<button type="button" class="ton" data-a="cr">Compte rendu</button>' : ""}${peut(un) ? bouton(un.i, "txt", "Continuer") : ""}</div>
      ${peut(un) ? choixContinuer(un.i.id) : ""}
    </section>`
        : ""
    }
    <div class="lignes">${autres
      .map(
        (x, n) =>
          `<div>${pastille(x.i)}<p>${esc(x.titre)}<span class="s">${esc(x.quoi)}</span></p><span class="s">${fmt(x.h)}</span>${peut(x) ? bouton(x.i, "ico rond", PLUS) : ""}<button type="button" class="ico rond" data-fait="${n + 1}" aria-label="${esc(x.titre)} : c'est fait" title="C'est fait">${CROCHET}</button>${peut(x) ? choixContinuer(x.i.id) : ""}</div>`,
      )
      .join("")}${faits
      .map(
        ({ i, h }) =>
          `<div class="fini">${pastille(i)}<p>${esc(nom(i))}<span class="s">${h ? `${fmt(h)} de fait` : "Fait"}</span></p>${peut({ i, bloc: true }) ? bouton(i, "txt", "Continuer") + choixContinuer(i.id) : ""}</div>`,
      )
      .join("")}</div>
    ${
      plus
        ? `<section class="card ok auj-un"><p class="s">Si tu as encore du temps</p>
      <p class="nom">${pastille(travail(plus.id))}<span>${esc(nom(travail(plus.id)))}</span><span class="sp"></span><span>${fmt(plus.h)}</span></p>
      <p>${esc(plus.quoi.join(", puis "))}</p>
      <div class="act"><button type="button" class="ton" data-a="avance">Faire aujourd'hui</button></div></section>`
        : ""
    }
    <section class="auj-suite"><h3>À venir</h3>
      <div class="lignes">${venir.map((i) => `<div>${pastille(i)}<p>${esc(nom(i))}</p><span class="s">${quand(i.d)}</span></div>`).join("") || "<div><p>Rien à venir.</p></div>"}</div>
      <button type="button" class="txt" data-a="session">Voir la session</button>
    </section>`;

  const taches = [un, ...autres];
  for (const b of $$("[data-fait]", el)) b.addEventListener("click", () => taches[+b.dataset.fait].fait());
  for (const b of $$("[data-cont]", el)) {
    b.addEventListener("click", () => {
      const { cont } = b.dataset;
      ouvert = ouvert === cont ? null : cont;
      aujourdhui();
      $(`[data-cont="${CSS.escape(cont)}"]`).focus({ focusVisible: false, preventScroll: true });
    });
  }
  for (const b of $$("[data-plus]", el)) b.addEventListener("click", () => continuer(ouvert, +b.dataset.plus));
  const clic = (a, f) => el.querySelector(`[data-a=${a}]`)?.addEventListener("click", f);
  clic("cr", () => noterUneSeance(t, { bloc: un.bloc }));
  clic("hier", () => allerA(t - 1));
  clic("session", () => allerA(t));
  clic("avance", () =>
    agir(
      { type: "deplacer", d: avance[0], k: plus.k, vers: t },
      `${maj(nom(travail(plus.id)))} : ajouté à aujourd'hui.`,
    ),
  );
}
