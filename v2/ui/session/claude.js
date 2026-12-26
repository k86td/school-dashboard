// L'aide de Claude, facultative : la page est complète sans elle. Claude
// propose des %, et rien ne change avant « Mettre à jour ».
import { agir, vue } from "./etat.js";
import { $, $$, esc, fmt, jourLong, nom, pastille, somme, travail } from "./outils.js";
import { boutonsDuBas, clic, db, fermer, fiche, ouvrir, titrer } from "./fiches.js";

const { invoke } = window.__TAURI__.core;

// Claude Code est-il installé ? Sinon, la page n'en parle nulle part.
let installe = false;
export async function chercherClaude() {
  const avant = installe;
  installe = await invoke("aide_disponible").catch(() => false);
  return installe !== avant;
}

export const claudePret = () => installe && vue.aide_claude;

export const reglageClaude = () =>
  installe
    ? `<label class="ck"><input type="checkbox" id="cla"${vue.aide_claude ? " checked" : ""}><span>Aide de Claude<br><span class="s">Facultative. Tout se fait aussi à la main.</span></span></label>`
    : "";

// Le texte en cours, gardé si la fiche se ferme.
const CLE = "session-raconte";

export function raconter(d) {
  const e = { texte: localStorage.getItem(CLE) ?? "", dit: "", compris: null, attend: false, erreur: "" };
  const quand = d === vue.aujourdhui ? "aujourd'hui" : jourLong(d);
  const lire = async (texte) => {
    e.dit = texte;
    await demander(e, "raconter", { texte, d });
  };
  ouvrir(() => {
    titrer("Faire le point");
    if (e.attend) return patienter("Claude lit ton texte…");
    if (!e.compris) {
      db.innerHTML = `<label class="f">Ce qui est fait ${quand}, par toi ou tes collègues<textarea id="rt" placeholder="Écris comme tu parles. Ex. : Alex a terminé le boîtier et le firmware est à 70 %."></textarea></label>
        ${erreur(e)}${boutonsDuBas("Lire")}`;
      $("#rt").value = e.texte;
      $("#rt").focus();
      $("#rt").addEventListener("input", (v) => {
        e.texte = v.target.value;
        localStorage.setItem(CLE, e.texte);
      });
      clic("#ea", fermer);
      clic("#es", () => (e.texte.trim() ? lire(e.texte) : $("#rt").focus()));
      return;
    }
    const { questions } = e.compris;
    proposition(e, {
      intro: e.compris.parties.length
        ? "Voici ce que Claude a compris. Corrige au besoin."
        : questions.length
          ? "Claude a besoin d'une précision."
          : "Claude n'a reconnu aucune partie de ton plan. Nomme-la comme dans le plan.",
      suite: questions.length
        ? `<section><h3>Claude demande</h3><ul>${questions.map((q) => `<li>${esc(q.texte)}</li>`).join("")}</ul>
            <label class="f ajout">Ta réponse<textarea id="rq" class="petite"></textarea></label>
            <button type="button" class="ton ajout" id="rp">Répondre</button></section>`
        : "",
      retour: "Modifier le texte",
      garder: async () => {
        if (await rendre(e, d, e.texte.trim())) localStorage.removeItem(CLE);
      },
    });
    clic("#rp", () => {
      const reponse = $("#rq").value.trim();
      if (!reponse) return $("#rq").focus();
      lire(`${e.dit.trim()}\nTa question : ${questions.map((q) => q.texte).join(" ")}\nMa réponse : ${reponse}`);
    });
  });
}

export function verifier() {
  const e = { compris: null, attend: true, erreur: "" };
  const lire = () => demander(e, "verifier_learnharness", {});
  ouvrir(() => {
    titrer("Vérifier LearnHarness avec Claude");
    if (e.attend) return patienter("Claude regarde tes questions réussies et ratées…");
    if (!e.compris) {
      db.innerHTML = `${erreur(e)}${boutonsDuBas("Réessayer")}`;
      clic("#ea", fermer);
      clic("#es", lire);
      return;
    }
    proposition(e, {
      intro: e.compris.parties.length
        ? "Le % que tu maîtrises, d'après tes réponses. Un % gardé ici ne suit plus LearnHarness ; la fiche du travail permet d'y revenir."
        : "Claude ne changerait rien : les % de ton plan vont avec tes réponses.",
      garder: () => rendre(e, vue.aujourdhui, "Vérifié avec Claude."),
    });
  });
  lire();
}

const erreur = (e) => (e.erreur ? `<p class="late" role="alert">${esc(e.erreur)}</p>` : "");

const patienter = (texte) => {
  db.innerHTML = `<p class="attente" role="status">${texte}</p><p class="s">Tu peux fermer : rien ne change sans toi.</p>`;
};

// Pose la question à Claude, puis repeint la fiche si elle est encore là.
async function demander(e, commande, args) {
  const ici = fiche;
  Object.assign(e, { attend: true, erreur: "" });
  ici.peindre();
  try {
    e.compris = await invoke(commande, args);
  } catch (erreur) {
    e.erreur = String(erreur);
  }
  e.attend = false;
  if (fiche === ici) ici.peindre();
}

// Les % proposés, avec un curseur chacun.
function proposition(e, { intro, suite = "", retour, garder }) {
  const { parties, temps } = e.compris;
  const partie = (p) => travail(p.id).parties.find((s) => s.nom === p.partie);
  // Un travail retiré ou une partie renommée entre-temps.
  e.compris.parties = parties.filter((p) => travail(p.id) && partie(p));
  const ids = [...new Set(e.compris.parties.map((p) => p.id))];
  const apres = (i) =>
    Math.round(
      somme(
        i.parties.map((s) => s.h * (e.compris.parties.find((p) => p.id === i.id && p.partie === s.nom)?.p ?? s.p)),
      ) / (i.total || 1),
    );
  const total = (i) => `${i.fait} % → ${apres(i)} %`;
  db.innerHTML = `<p>${intro}</p>
    ${ids
      .map((id) => {
        const i = travail(id);
        const h = temps.find(([z]) => z === id)?.[1];
        return `<section><p class="nom">${pastille(i)}<span>${esc(nom(i))}</span><span class="sp"></span><span data-tot="${esc(id)}">${total(i)}</span></p>
          ${h ? `<p class="s">${fmt(h)} notées</p>` : ""}
          ${e.compris.parties
            .map((p, k) =>
              p.id === id
                ? `<div class="et"><div><p class="fort">${esc(p.partie)}</p><p class="s">avant : ${partie(p).p} %${p.note ? ` · ${esc(p.note)}` : ""}</p></div>
                    <button type="button" class="txt" data-x="${k}">Enlever</button>
                    <label><input type="range" min="0" max="100" step="5" value="${p.p}" data-q="${k}" aria-label="${esc(p.partie)}"><output>${p.p} %</output></label></div>`
                : "",
            )
            .join("")}</section>`;
      })
      .join("")}
    ${suite}
    <div class="rang finir">${retour ? `<button type="button" class="txt" id="rr">${retour}</button>` : ""}<span class="sp"></span>${
      ids.length
        ? '<button type="button" class="fill" id="ro">Mettre à jour</button>'
        : retour
          ? ""
          : '<button type="button" class="ton" id="ea">Fermer</button>'
    }</div>`;
  for (const g of $$("[data-q]", db)) {
    g.addEventListener("input", () => {
      const p = e.compris.parties[+g.dataset.q];
      p.p = +g.value;
      g.nextElementSibling.textContent = `${g.value} %`;
      for (const t of $$("[data-tot]", db)) t.textContent = total(travail(t.dataset.tot));
    });
  }
  for (const b of $$("[data-x]", db)) {
    b.addEventListener("click", () => {
      e.compris.parties.splice(+b.dataset.x, 1);
      fiche.peindre();
    });
  }
  clic("#rr", () => {
    e.compris = null;
    fiche.peindre();
  });
  clic("#ea", fermer);
  clic("#ro", garder);
}

async function rendre(e, d, note) {
  const ids = [...new Set(e.compris.parties.map((p) => p.id))];
  const rendus = ids.map((id) => ({
    id,
    parties: Object.fromEntries(e.compris.parties.filter((p) => p.id === id).map((p) => [p.partie, p.p])),
    h: e.compris.temps.find(([z]) => z === id)?.[1] ?? 0,
  }));
  const message = (avant, apres) =>
    `${ids.map((id) => `${nom(travail(id, apres))} : ${travail(id, avant).fait} % → ${travail(id, apres).fait} %`).join(". ")}.`;
  const fait = await agir({ type: "rendre", d, rendus, note }, message);
  if (fait) fermer();
  return fait;
}
