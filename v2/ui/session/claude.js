// L'aide de Claude, facultative : la page est complète sans elle. Claude
// propose des %, et rien ne change avant « Mettre à jour ».
import { entrer } from "../mouvement.js";
import { agir, vue } from "./etat.js";
import { $, $$, couleur, esc, fmt, jourLong, nom, travail } from "./outils.js";
import { clic, db, fermer, fiche, ouvrir, titrer } from "./fiches.js";
import { brancherGlissiere, glissiere } from "./glissiere.js";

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

const partieDe = (c) => travail(c.id)?.parties.find((s) => s.nom === c.partie);
// « Boîtier » ne dit rien tout seul, « Faire le labo » n'ajoute rien.
const nomDe = (c) => (travail(c.id).parties.length > 1 ? c.partie : nom(travail(c.id)));

export function raconter(d) {
  const e = { texte: localStorage.getItem(CLE) ?? "", dit: "", compris: null, attend: false, erreur: "" };
  const quand = d === vue.aujourdhui ? "aujourd'hui" : jourLong(d);
  const lire = async (texte) => {
    e.dit = texte;
    await demander(e, "raconter", { texte, d });
  };
  ouvrir(() => {
    if (e.attend) return patienter("Claude lit ton texte…", e.dit);
    if (!e.compris) {
      db.innerHTML = `${question(`Qu'est-ce qui a avancé ${quand} ?`)}
        <textarea id="rt" class="nu" aria-labelledby="dq" placeholder="Écris comme tu parles. Ce que tes collègues ont fait compte aussi.">${esc(e.texte)}</textarea>
        ${erreur(e)}${bas("", CONTINUER)}`;
      const champ = $("#rt");
      champ.focus();
      champ.addEventListener("input", () => {
        e.texte = champ.value;
        localStorage.setItem(CLE, e.texte);
      });
      clic("#es", () => (e.texte.trim() ? lire(e.texte) : champ.focus()));
      return;
    }
    const { questions } = e.compris;
    proposition(e.compris, {
      titre: e.compris.parties.length ? "Voici ce qui change" : "Rien de clair encore",
      intro: e.compris.parties.length
        ? "Tire une barre pour corriger."
        : questions.length
          ? "Claude a besoin d'une précision."
          : "Claude n'a reconnu aucune partie de ton plan. Nomme-la comme dans le plan.",
      suite: questions.length
        ? `<section><h3>Claude demande</h3><ul>${questions.map((q) => `<li>${esc(q.texte)}</li>`).join("")}</ul>
            <label class="f ajout">Ta réponse<textarea id="rq" class="petite"></textarea></label>
            <button type="button" class="ton ajout" id="rp">Répondre</button></section>`
        : "",
      retour: () => {
        e.compris = null;
        fiche.peindre();
      },
      garder: async () => {
        if (await rendre(e.compris, d, e.texte.trim())) localStorage.removeItem(CLE);
      },
    });
    clic("#rp", () => {
      const reponse = $("#rq").value.trim();
      if (!reponse) return $("#rq").focus();
      lire(`${e.dit.trim()}\nTa question : ${questions.map((q) => q.texte).join(" ")}\nMa réponse : ${reponse}`);
    });
  }, { pas: true });
  titrer("Faire le point");
}

export function verifier() {
  const e = { compris: null, attend: true, erreur: "" };
  const lire = async () => {
    const ici = fiche;
    Object.assign(e, { attend: true, erreur: "" });
    fiche.peindre();
    try {
      e.compris = await invoke("verifier_learnharness", {});
    } catch (erreur) {
      e.erreur = String(erreur);
    }
    e.attend = false;
    if (fiche === ici) changer(1);
  };
  ouvrir(
    () => {
      if (e.attend) return patienter("Claude regarde tes questions réussies et ratées…");
      if (!e.compris) {
        db.innerHTML = `${question("Claude n'a pas pu vérifier")}${erreur(e)}${bas("", '<button type="button" class="fill" id="es">Réessayer</button>')}`;
        return clic("#es", lire);
      }
      const vide = !e.compris.parties.length;
      proposition(e.compris, {
        titre: vide ? "Rien à changer" : "Ce que tu maîtrises",
        intro: vide
          ? "Les % de ton plan vont avec tes réponses."
          : "D'après tes réponses. Un % gardé ici ne suit plus LearnHarness ; la fiche du travail permet d'y revenir.",
        garder: () => rendre(e.compris, vue.aujourdhui, "Vérifié avec Claude."),
      });
    },
    { pas: true },
  );
  titrer("Vérifier LearnHarness avec Claude");
  lire();
}

// ---- Les morceaux d'un pas -----------------------------------------------------

const RETOUR = '<button type="button" class="txt" id="rr">Retour</button>';
const CONTINUER = '<button type="button" class="fill" id="es">Continuer</button>';
const question = (texte) => `<h2 id="dq" tabindex="-1">${esc(texte)}</h2>`;
const bas = (gauche, droite) => `<div class="rang serre finir">${gauche}<span class="sp"></span>${droite}</div>`;
const erreur = (e) => (e.erreur ? `<p class="late" role="alert">${esc(e.erreur)}</p>` : "");

// Dessine le nouveau pas, qui arrive de la droite, ou de la gauche au retour.
function changer(sens) {
  fiche.peindre();
  db.scrollTop = 0;
  if (!db.contains(document.activeElement)) $("#dq").focus();
  entrer(db, 24 * sens);
}

const patienter = (titre, texte = "") => {
  const points = Array.from({ length: 29 }, (_, k) => `<i style="animation-delay:${-160 * k}ms"></i>`);
  db.innerHTML = `<div role="status">${question(titre)}</div><p class="cite">${esc(texte)}</p>
    <div class="points" aria-hidden="true">${points.join("")}</div>${bas("", '<p class="s">Rien ne change sans toi.</p>')}`;
};

// Pose la question à Claude, puis repeint la fiche si elle est encore là.
async function demander(e, commande, args) {
  const ici = fiche;
  Object.assign(e, { attend: true, erreur: "" });
  changer(1);
  try {
    e.compris = await invoke(commande, args);
  } catch (erreur) {
    e.erreur = String(erreur);
  }
  e.attend = false;
  if (fiche === ici) changer(1);
}

// Les % proposés, une barre chacun.
function proposition(compris, { titre, intro, suite = "", retour, garder }) {
  // Un travail retiré ou une partie renommée entre-temps.
  compris.parties = compris.parties.filter(partieDe);
  const { parties, temps } = compris;
  const ecart = (c) => {
    const { p } = partieDe(c);
    return c.ote ? "" : c.p === p ? `${p} %, inchangé` : `${p} → ${c.p} %`;
  };
  db.innerHTML = `${question(titre)}<p class="s">${intro}</p>
    ${parties
      .map((c, k) => {
        const i = travail(c.id);
        // Le temps va au travail : une fois, sur sa première partie.
        const h = parties.findIndex((x) => x.id === c.id && !x.ote) === k && temps.find(([id]) => id === c.id)?.[1];
        const notes = [i.parties.length > 1 ? nom(i) : c.partie, c.note, h && `${fmt(h)} notées`];
        return `<section class="bil${c.ote ? " ote" : ""}"><p class="rang serre"><span class="large">${esc(nomDe(c))}</span><b data-e="${k}">${ecart(c)}</b></p>
          <div class="rang serre"><p class="s large">${esc(notes.filter(Boolean).join(" · "))}</p><button type="button" class="lien s" data-o="${k}" aria-label="${c.ote ? "Remettre" : "Enlever"} ${esc(nomDe(c))}">${c.ote ? "Remettre" : "Enlever"}</button></div>
          ${c.ote ? "" : glissiere(nomDe(c), c.p, partieDe(c).p, couleur(i.c))}</section>`;
      })
      .join("")}
    ${suite}
    ${bas(retour ? RETOUR : "", parties.length ? '<button type="button" class="fill" id="ro">Mettre à jour</button>' : retour ? "" : '<button type="button" class="ton" id="ea">Fermer</button>')}`;
  $$(".gli", db).forEach((g, n) => {
    const c = parties.filter((x) => !x.ote)[n];
    brancherGlissiere(g, (p) => {
      c.p = p;
      $(`#db [data-e="${parties.indexOf(c)}"]`).textContent = ecart(c);
    });
  });
  for (const b of $$("[data-o]", db)) {
    b.addEventListener("click", () => {
      const c = parties[+b.dataset.o];
      c.ote = !c.ote;
      fiche.peindre();
      $(`#db [data-o="${b.dataset.o}"]`).focus();
    });
  }
  if (parties.length) $("#ro").disabled = parties.every((c) => c.ote);
  clic("#rr", retour);
  clic("#ea", fermer);
  clic("#ro", garder);
}

async function rendre(compris, d, note) {
  const gardees = compris.parties.filter((p) => !p.ote);
  const ids = [...new Set(gardees.map((p) => p.id))];
  const rendus = ids.map((id) => ({
    id,
    parties: Object.fromEntries(gardees.filter((p) => p.id === id).map((p) => [p.partie, p.p])),
    h: compris.temps.find(([z]) => z === id)?.[1] ?? 0,
  }));
  const message = (avant, apres) =>
    `${ids.map((id) => `${nom(travail(id, apres))} : ${travail(id, avant).fait} % → ${travail(id, apres).fait} %`).join(". ")}.`;
  const fait = await agir({ type: "rendre", d, rendus, note }, message);
  if (fait) fermer();
  return fait;
}
