// « Aujourd'hui » : un aperçu de la session. Quoi étudier maintenant, et ce qui
// s'en vient ; tout le reste se règle dans « Session ». Les avis sont ici aussi.
import { agir, ui, vue } from "./etat.js";
import { $, $$, esc, fmt, jourLong, journeeDe, maj, nom, pastille, pluriel, quand, somme, titreRevision, travail, trop_tard } from "./outils.js";
import { avancement } from "./journee.js";
import { faireLaRevision, tenirLeRetour } from "./retour.js";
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
        // Le `k` d'un bloc proposé change quand on le règle, pas son travail.
        // Un travail peut avoir en plus un bloc ferme, qui garde son `k`.
        cle: b.ferme ? b.k : b.id,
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
      cle: r.k,
      h: r.h,
      titre: titreRevision(r.partie),
      quoi: `Révision courte, ${vue.cours[travail(r.id).c].court}`,
      fait: () => faireLaRevision(t, r),
    })),
  ];
}

// Le + et le − : l'app choisit ce qui s'ajoute, ou ce qui peut attendre.
async function changerLaJournee(h) {
  const parTravail = (v) => {
    const heures = new Map();
    for (const b of journeeDe(v.aujourdhui, v).blocs) heures.set(b.id, (heures.get(b.id) ?? 0) + b.h);
    return heures;
  };
  const bouton = h > 0 ? "plus" : "moins";
  await agir({ type: "plus_ou_moins", h }, (avant, apres) => {
    const [a, b] = [parTravail(avant), parTravail(apres)];
    const bouge = [...new Set([...a.keys(), ...b.keys()])]
      .filter((id) => ((b.get(id) ?? 0) - (a.get(id) ?? 0)) * h > 0)
      .map((id) => nom(travail(id)));
    return `${fmt(Math.abs(h))} de ${bouton} aujourd'hui : ${bouge.join(", ")}.`;
  });
  $(`#page-aujourdhui [data-a=${bouton}]`)?.focus({ focusVisible: false, preventScroll: true });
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
  // « − » garde ce qui est dû aujourd'hui ou demain.
  const attend = journeeDe(t).blocs.some((b) => trop_tard(travail(b.id)) > t + 1);

  const etat = un
    ? `${fmt(reste)} à faire${fait ? `, ${fmt(fait)} de fait` : ""}`
    : fait
      ? `C'est tout pour aujourd'hui, ${fmt(fait)} de fait.`
      : "Rien de prévu aujourd'hui.";
  const el = $("#page-aujourdhui");
  // Celle qu'on vient de cocher reste, le temps de dire ce qui t'est resté.
  const faite = journeeDe(t).faits.find((f) => f.rev && f.rev === ui.retour);
  const remettre = tenirLeRetour();
  const cle = (x) => `data-m="${esc(x.cle)}" data-eclat="${x.h}"`;
  el.innerHTML = `
    <div class="auj-tete"><h2>${maj(jourLong(t))}</h2><div class="auj-h"><p data-m="heures" data-roule="${reste}">${etat}</p>
        <button type="button" class="ico" data-a="moins" aria-label="30 minutes de moins aujourd'hui" title="30 min de moins"${attend ? "" : " disabled"}>−</button><button type="button" class="ico" data-a="plus" aria-label="30 minutes de plus aujourd'hui" title="30 min de plus">+</button></div>
      ${hier.length ? `<button type="button" class="txt lien" data-a="hier">Hier, il reste ${fmt(somme(hier.map((m) => m.h)))} à noter</button>` : ""}</div>
    ${
      faite
        ? `<section class="card auj-retour" ${cle({ cle: faite.rev, h: faite.h })}><p class="nom">${pastille(travail(faite.id))}<span>${esc(titreRevision(faite.rappel))}</span><span class="sp"></span><span class="s">fait</span></p><div data-retour></div></section>`
        : ""
    }
    ${
      un
        ? `<section class="card auj-un" ${cle(un)}>
      <p class="nom">${pastille(un.i)}<span>${esc(un.titre)}</span><span class="sp"></span><span>${fmt(un.h)}</span></p>
      <p>${esc(un.quoi)}</p>
      ${un.echeance ? `<p class="s">${un.echeance}</p>` : ""}
      <div class="act"><button type="button" class="fill" data-fait="0">C'est fait</button>${un.bloc ? '<button type="button" class="ton" data-a="cr">Compte rendu</button>' : ""}</div>
    </section>`
        : ""
    }
    <div class="lignes">${autres
      .map(
        (x, n) =>
          `<div ${cle(x)}>${pastille(x.i)}<p>${esc(x.titre)}<span class="s">${esc(x.quoi)}</span></p><span class="s">${fmt(x.h)}</span><button type="button" class="ico rond" data-fait="${n + 1}" aria-label="${esc(x.titre)} : c'est fait" title="C'est fait">${CROCHET}</button></div>`,
      )
      .join("")}</div>
    <section class="auj-suite" data-m="suite"><h3>À venir</h3>
      <div class="lignes">${venir.map((i) => `<div>${pastille(i)}<p>${esc(nom(i))}</p><span class="s">${quand(i.d)}</span></div>`).join("") || "<div><p>Rien à venir.</p></div>"}</div>
      <button type="button" class="txt" data-a="session">Voir la session</button>
    </section>`;

  const taches = [un, ...autres];
  for (const b of $$("[data-fait]", el)) b.addEventListener("click", () => taches[+b.dataset.fait].fait());
  const clic = (a, f) => el.querySelector(`[data-a=${a}]`)?.addEventListener("click", f);
  clic("cr", () => noterUneSeance(t, { bloc: un.bloc }));
  clic("plus", () => changerLaJournee(0.5));
  clic("moins", () => changerLaJournee(-0.5));
  clic("hier", () => allerA(t - 1));
  clic("session", () => allerA(t));
  remettre(el);
}
