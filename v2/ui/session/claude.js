// L'aide de Claude, facultative : la page est complète sans elle. Claude
// propose des %, et rien ne change avant « Mettre à jour ».
import { entrer } from "../mouvement.js";
import { agir, vue } from "./etat.js";
import { $, $$, couleur, dire, esc, fmt, jourLong, maj, nom, travail } from "./outils.js";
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

// Le % de départ : celui que Claude vient de comprendre, sinon celui du plan.
const pareil = (c) => (x) => x.id === c.id && x.partie === c.partie;
const dejaCompris = (compris, c) => compris.parties.find((x) => pareil(c)(x) && !x.ote);
const actuel = (compris, c) => (dejaCompris(compris, c) ?? partieDe(c)).p;

// Le % après une réponse : celui qu'il a dit, sinon estimé avec le temps
// passé. `null` : il faut le demander.
export function estimer(q, c, p = partieDe(c).p) {
  if (q.p != null) return q.p;
  const { h } = partieDe(c);
  return q.h && h ? Math.min(100, Math.round(p + (100 * q.h) / h)) : null;
}

// Les choix d'une question, sans le début que tous les titres répètent.
export function etiquettes(choix) {
  const travaux = choix.map((c) => travail(c.id));
  if (travaux.every((i) => i === travaux[0])) return choix.map((c) => c.partie);
  const debut = `${travaux[0].titre.split(" : ")[0]} : `;
  const commun = travaux.every((i) => i.titre.startsWith(debut));
  return travaux.map((i, k) => {
    const court = commun ? { ...i, titre: maj(i.titre.slice(debut.length)) } : i;
    // Deux cours : `nom` ajoute le sien à chacun.
    const titre = commun && travaux.every((x) => x.c === i.c) ? court.titre : nom(court);
    return i.parties.length > 1 ? `${titre}, ${choix[k].partie}` : titre;
  });
}

// Ajoute une réponse à ce que Claude a compris, sans rien modifier sur place.
function retenir(compris, q, c, p) {
  const autres = compris.parties.filter((x) => !pareil(c)(x));
  const estime = !!q.h && q.p == null && p === estimer(q, c, actuel(compris, c));
  const h = q.h ? q.h + (compris.temps.find(([id]) => id === c.id)?.[1] ?? 0) : 0;
  return {
    parties: [...autres, { ...c, p, note: dejaCompris(compris, c)?.note, estime }],
    temps: h ? [...compris.temps.filter(([id]) => id !== c.id), [c.id, h]] : compris.temps,
  };
}

export function raconter(d) {
  // `pas` : ce que la fiche montre. `avant` : les pas où « Retour » revient.
  let e = { pas: "ecrire", texte: localStorage.getItem(CLE) ?? "", erreur: "", passe: "" };
  let avant = [];
  const quand = d === vue.aujourdhui ? "aujourd'hui" : jourLong(d);
  const aller = (suite) => {
    avant.push(e);
    e = { ...e, erreur: "", ...suite };
    changer(1);
  };
  const retour = () => {
    e = { ...avant.pop(), texte: e.texte, erreur: "" };
    changer(-1);
  };
  const lire = async (dit, montre) => {
    const ici = fiche;
    aller({ pas: "lire", dit, montre });
    try {
      const { parties, temps, questions } = await invoke("raconter", { texte: dit, d });
      let compris = { parties, temps };
      const reste = [];
      for (const q of questions) {
        const choix = q.choix.filter(partieDe);
        // Une seule partie possible et son % se calcule : rien à demander.
        const p = choix.length === 1 ? estimer(q, choix[0], actuel(compris, choix[0])) : null;
        if (p == null) reste.push({ ...q, choix });
        else compris = retenir(compris, q, choix[0], p);
      }
      if (fiche !== ici) return;
      // « Retour » saute l'attente et ramène à ce qu'on a écrit.
      e = { ...e, compris, reste, passe: "" };
      suivre();
    } catch (erreur) {
      if (fiche !== ici) return;
      retour();
      e.erreur = String(erreur);
      fiche.peindre();
    }
  };
  // La prochaine question, sinon le bilan.
  const suivre = () => {
    e = { ...e, pas: e.reste.length ? "question" : "bilan", erreur: "", vise: null, valeur: null, libre: false, reponse: "" };
    changer(1);
  };
  const repondre = (reponse, suite) => {
    const [q, ...reste] = e.reste;
    avant.push(e);
    e = { ...e, reste, dit: `${e.dit.trim()}\nTa question : ${q.texte}\nMa réponse : ${reponse}`, ...suite };
    suivre();
  };
  const choisir = (c, p) =>
    p == null
      ? aller({ vise: c })
      : repondre(`${nom(travail(c.id))}, ${c.partie} : ${p} %`, { compris: retenir(e.compris, e.reste[0], c, p) });

  const pas = {
    ecrire() {
      db.innerHTML = `${question(`Qu'est-ce qui a avancé ${quand} ?`)}
        <textarea id="rt" class="nu" aria-labelledby="dq" placeholder="Écris comme tu parles. Ce que tes collègues ont fait compte aussi.">${esc(e.texte)}</textarea>
        ${erreur(e)}${bas("", CONTINUER)}`;
      const champ = $("#rt");
      champ.focus();
      champ.addEventListener("input", () => {
        e.texte = champ.value;
        localStorage.setItem(CLE, e.texte);
      });
      clic("#es", () => (e.texte.trim() ? lire(e.texte, e.texte) : champ.focus()));
    },
    lire: () => patienter("Claude lit ton texte…", e.montre),
    question() {
      const [q] = e.reste;
      const c = e.vise ?? (q.choix.length === 1 ? q.choix[0] : null);
      if (c) combien(q, c);
      else lequel(q);
      clic("#rr", retour);
      clic("#rp", () => {
        const reste = c ? `${nomDe(c)} reste à ${actuel(e.compris, c)} %.` : q.h ? `${fmt(q.h)} pas comptées.` : "";
        repondre("je passe cette question", { passe: `${e.passe} ${reste}`.trim() });
      });
    },
    bilan() {
      const { parties, temps } = e.compris;
      const vide = !parties.length;
      // Un temps dit pour un travail dont aucune partie n'est là.
      const perdus = temps.filter(([id]) => travail(id) && !parties.some((c) => c.id === id));
      const fin = [e.passe, ...perdus.map(([id, h]) => `${nom(travail(id))} : ${fmt(h)} pas comptées.`)];
      proposition(e.compris, {
        titre: !vide ? "Voici ce qui change" : e.passe ? "Rien ne change" : "Claude n'a reconnu aucune partie",
        intro: !vide ? "Tire une barre pour corriger." : e.passe ? "" : "Nomme-la comme dans ton plan.",
        fin: fin.join(" ").trim(),
        retour,
        garder: async () => {
          if (await rendre(e.compris, d, e.texte.trim())) localStorage.removeItem(CLE);
        },
      });
    },
  };

  // Choisir une partie en la touchant, ou répondre en mots.
  function lequel(q) {
    const libre = e.libre || !q.choix.length;
    const noms = etiquettes(q.choix);
    const meme = new Set(q.choix.map((c) => c.id)).size === 1;
    db.innerHTML = `${question(q.texte)}<div class="reps">${q.choix
      .map((c, k) => {
        const cote = meme ? `${actuel(e.compris, c)} %` : dire(travail(c.id).d);
        return `<button type="button" data-r="${k}"><span>${esc(noms[k])}</span><span class="s">${cote}</span></button>`;
      })
      .join("")}${
      libre
        ? `<textarea id="rq" class="nu" rows="2" aria-label="Ta réponse" placeholder="Écris ta réponse"></textarea>`
        : '<button type="button" class="txt" id="rl">Écrire ma réponse</button>'
    }</div>${erreur(e)}${deja()}${bas(RETOUR, PASSER + (libre ? CONTINUER : ""))}`;
    for (const b of $$("[data-r]", db)) {
      const c = q.choix[+b.dataset.r];
      b.addEventListener("click", () => choisir(c, estimer(q, c, actuel(e.compris, c))));
    }
    clic("#rl", () => {
      e.libre = true;
      fiche.peindre();
    });
    if (!libre) return;
    const champ = $("#rq");
    champ.value = e.reponse;
    champ.focus();
    champ.addEventListener("input", () => (e.reponse = champ.value));
    const envoyer = () => {
      const reponse = champ.value.trim();
      if (!reponse) return champ.focus();
      lire(`${e.dit.trim()}\nTa question : ${q.texte}\nMa réponse : ${reponse}`, reponse);
    };
    clic("#es", envoyer);
    champ.addEventListener("keydown", (v) => {
      if (v.key !== "Enter" || v.shiftKey) return;
      v.preventDefault();
      envoyer();
    });
  }

  function combien(q, c) {
    const p = actuel(e.compris, c);
    e.valeur ??= p;
    db.innerHTML = `${question(e.vise ? "À combien es-tu rendu ?" : q.texte)}
      <p class="s">${e.vise ? `${esc(nomDe(c))} · avant` : "Avant"} : ${p} %</p>
      <div class="avec">${glissiere(nomDe(c), e.valeur, p, couleur(travail(c.id).c))}<output aria-live="off">${e.valeur} %</output></div>
      ${deja()}${bas(RETOUR, PASSER + CONTINUER)}`;
    brancherGlissiere($("#db .gli"), (v) => {
      e.valeur = v;
      $("#db output").textContent = `${v} %`;
    });
    clic("#es", () => choisir(c, e.valeur));
  }

  const deja = () => {
    const l = e.compris.parties.filter((c) => !c.ote).map((c) => `${esc(nomDe(c))} à ${c.p} %`);
    return l.length ? `<p class="s deja">${CROCHET}<span>${l.join("<br>")}</span></p>` : "";
  };

  ouvrir(() => pas[e.pas](), { pas: true });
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

const CROCHET = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10.5l4 4 8-9"/></svg>';
const RETOUR = '<button type="button" class="txt" id="rr">Retour</button>';
const PASSER = '<button type="button" class="txt" id="rp">Passer</button>';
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

// Les % proposés, une barre chacun.
function proposition(compris, { titre, intro, fin = "", retour, garder }) {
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
          <div class="rang serre"><p class="s large">${esc(notes.filter(Boolean).join(" · "))}${c.estime ? "<span> · % estimé</span>" : ""}</p><button type="button" class="lien s" data-o="${k}" aria-label="${c.ote ? "Remettre" : "Enlever"} ${esc(nomDe(c))}">${c.ote ? "Remettre" : "Enlever"}</button></div>
          ${c.ote ? "" : glissiere(nomDe(c), c.p, partieDe(c).p, couleur(i.c))}</section>`;
      })
      .join("")}
    ${fin ? `<p class="s">${esc(fin)}</p>` : ""}
    ${bas(retour ? RETOUR : "", parties.length ? '<button type="button" class="fill" id="ro">Mettre à jour</button>' : retour ? "" : '<button type="button" class="ton" id="ea">Fermer</button>')}`;
  $$(".gli", db).forEach((g, n) => {
    const c = parties.filter((x) => !x.ote)[n];
    brancherGlissiere(g, (p) => {
      Object.assign(c, { p, estime: false });
      g.parentElement.querySelector(".s span")?.remove();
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
  clic("#ro", () => {
    // Une seule fois ; un refus redessine la fiche, avec le bouton.
    $("#ro").disabled = true;
    garder();
  });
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
