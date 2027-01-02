// Les fiches : une fenêtre par travail, par bloc, par séance. Celles qui
// changent la vague montrent un aperçu ; rien n'est gardé avant « Garder ».
import { agir, apercu, garde, leverFantome, oublierApercu, poserFantome, ui, vue } from "./etat.js";
import {
  $,
  $$,
  barre,
  dateDe,
  dire,
  esc,
  fmt,
  iso,
  jourLong,
  lundi,
  maj,
  nom,
  pluriel,
  pourcent,
  quand,
  quart,
  semaineDe,
  somme,
  travail,
  versJour,
} from "./outils.js";
import { petite } from "./vague.js";
import { brancherEffort, choixEffort } from "./plan.js";
import { noterUneSeance } from "./seances.js";

const dlg = $("#fiche");
export const db = $("#db");
export let fiche = null;

export const ficheOuverte = () => !!fiche;

// `peindre` remplit la fenêtre ; `vague` : la petite vague suit l'aperçu ;
// `pas` : la fiche avance pas à pas, en petit.
export function ouvrir(peindre, { vague = false, pas = false } = {}) {
  if (fiche?.vague) oublierApercu();
  fiche = { peindre, vague };
  dlg.dataset.vague = vague ? "oui" : "non";
  dlg.dataset.pas = pas ? "oui" : "non";
  if (vague) poserFantome();
  db.innerHTML = "";
  if (!dlg.open) dlg.showModal();
  // Pas de bouton encerclé d'office : le clavier part du haut de la fiche.
  dlg.focus();
  db.scrollTop = 0;
  peindre();
  petite();
}

export function repeindre() {
  if (!fiche || fiche.vague) return;
  const y = db.scrollTop;
  fiche.peindre();
  db.scrollTop = y;
}

export const fermer = () => dlg.close();

dlg.addEventListener("close", () => {
  const f = fiche;
  fiche = null;
  document.body.append($("#snk"), $("#mini"));
  $("#mini").hidden = true;
  if (f?.vague) {
    oublierApercu();
    leverFantome();
  }
  petite();
});
$("#dx").addEventListener("click", fermer);
dlg.addEventListener("click", (v) => v.target === dlg && fermer());

// D'un pas à l'autre, les boutons changent sous le curseur : le deuxième clic
// d'un double-clic ne compte que sur ce que le premier a touché.
let premier;
for (const nom of ["mousedown", "click"]) {
  db.addEventListener(
    nom,
    (v) => {
      if (v.detail < 2) premier = v.target;
      if (v.target === premier || dlg.dataset.pas !== "oui") return;
      v.preventDefault();
      v.stopPropagation();
    },
    true,
  );
}

export const titrer = (t) => ($("#dt").textContent = t);
export const clic = (id, f) => $(id)?.addEventListener("click", f);
export const boutonsDuBas = () =>
  `<div class="rang finir"><span class="sp"></span><button type="button" class="txt" id="ea">Annuler</button><button type="button" class="fill" id="es">Garder</button></div>`;

// Garde l'action montrée en aperçu, puis ferme.
export async function garder(action, message, jour) {
  if (jour != null) ui.jour = jour;
  // La fiche reste ouverte si le geste est refusé.
  if (await agir(action, message)) {
    if (fiche) fiche.vague = false;
    fermer();
  }
}

// ---- Petits morceaux de formulaire -------------------------------------------

const nombreDe = (texte) => {
  const x = parseFloat(String(texte).replace(",", "."));
  return Number.isFinite(x) ? x : 0;
};

export const choixJour = (d, permis) => {
  const debut = lundi(semaineDe(d));
  const jours = [0, 1, 2, 3, 4, 5, 6].map((k) => {
    const e = debut + k;
    return `<button type="button" data-j="${e}" aria-pressed="${e === d}"${permis(e) ? "" : " disabled"}><span>${dire(e, { weekday: "short" }).replace(".", "")}</span>${dateDe(e).getDate()}</button>`;
  });
  return `<div class="f">Jour<div class="jc" role="group">${jours.join("")}</div></div>
    <label class="f">Ou une autre date<input type="date" id="ej" value="${iso(d)}"></label>`;
};
export const brancherJour = (d, permis, choisir) => {
  for (const b of $$("[data-j]", db)) b.addEventListener("click", () => choisir(+b.dataset.j));
  $("#ej").addEventListener("change", (v) => {
    const e = v.target.value && versJour(v.target.value);
    if (e && permis(e)) return choisir(e);
    v.target.value = iso(d);
    avertir("Cette date ne convient pas.");
  });
};

const optionsCours = (choisi) => {
  const sigles = [...new Set([...vue.cours.map((c) => c.sigle), ...ui.sigles])].filter(Boolean);
  return [
    ...sigles.map((s) => `<option value="${esc(s)}"${s === choisi ? " selected" : ""}>${esc(s)}</option>`),
    `<option value=""${choisi ? "" : " selected"}>Aucun cours</option>`,
    '<option value="+">Nouveau cours…</option>',
  ].join("");
};
// « Nouveau cours… » ouvre un champ pour son sigle.
const champCours = (choisi) =>
  `<label class="f">Cours<select id="cc">${optionsCours(choisi)}</select></label>
   <label class="f" id="cn2" hidden>Sigle<input type="text" id="cs" placeholder="Ex. : GEL-1000" spellcheck="false"></label>`;
const lireCours = () => {
  const c = $("#cc").value;
  return (c === "+" ? $("#cs").value.trim() : c) || null;
};
const brancherCours = (change) => {
  $("#cc").addEventListener("change", () => {
    $("#cn2").hidden = $("#cc").value !== "+";
    if ($("#cc").value !== "+") change();
    else $("#cs").focus();
  });
  $("#cs").addEventListener("change", change);
};
const optionsSortes = (choisie) =>
  Object.entries(SORTES)
    .map(([k, t]) => `<option value="${k}"${k === choisie ? " selected" : ""}>${t}</option>`)
    .join("");

// ---- La fiche d'un travail --------------------------------------------------------

export const ouvrirFiche = (id) => ouvrir(() => peindreFiche(id));

function peindreFiche(id) {
  const i = travail(id);
  if (!i || i.absent) return fermer();
  const passe = i.d < vue.aujourdhui;
  titrer(nom(i));
  const seances = vue.journees
    .flatMap((j) => j.faits.filter((f) => f.id === id && !f.rappel).map((f) => [j.d, f]))
    .reverse();
  const rappel = (s) => {
    if (!s.rappel) return "";
    const [d, prevue] = s.rappel;
    return ` · révision ${d === vue.aujourdhui ? "aujourd'hui" : `${prevue ? "vers le" : "le"} ${dire(d)}`}`;
  };
  const source = (s) => {
    if (s.suit) return "lu dans LearnHarness";
    if (s.lh_p != null && s.main) return `réglé par toi, LearnHarness dit ${s.lh_p} %`;
    return s.lh ? "dans LearnHarness" : "hors LearnHarness";
  };
  db.innerHTML = `
    <div class="pilef">
      <p>${maj(jourLong(i.d))}${passe ? ", passé" : `, ${quand(i.d)}`}${i.heure ? `, ${heureFr(i.heure)}` : ""}${i.poids != null ? ` · vaut ${pourcent(i.poids)} %` : ""}${i.dans_l_app ? " · gardé dans l'app" : ""}</p>
      ${barre(i)}
      <p><b>${i.fait} %</b> · reste ${fmt(i.reste)}${i.retard >= 0.25 ? ` · <span class="late">${fmt(i.retard)} de retard</span>` : ""}</p>
    </div>
    <div class="rang"><h3>Effort</h3><span class="sp"></span>${choixEffort(i)}</div>
    <div class="rang"><button type="button" class="fill" id="fmo">Modifier les champs</button>${i.examen && !passe ? '<button type="button" class="ton" id="fpr">Le prof a publié un examen</button>' : ""}</div>
    <section><h3>${i.examen ? "À préparer" : "Les parties"}</h3>
      ${i.parties
        .map(
          (s, n) => `<div class="et" data-partie="${n}">
            <div><p class="fort">${esc(s.nom)}</p><p class="s"><button type="button" class="txt dur" data-d="${n}" aria-label="Changer la durée, ${fmt(s.h)}">${fmt(s.h)}</button> · ${source(s)}${rappel(s)}</p></div>
            ${s.p < 100 ? `<button type="button" class="${s.premier ? "ton" : "txt"}" data-p aria-pressed="${s.premier}">En premier</button>` : '<span class="s">Fait</span>'}
            <label><input type="range" id="et${n}" min="0" max="100" step="5" value="${s.p}" aria-label="${esc(s.nom)}, pourcentage fait"><output>${s.p} %</output></label>
            ${s.lh_p != null && s.main ? '<button type="button" class="txt lien" data-lh>Suivre LearnHarness</button>' : ""}
          </div>`,
        )
        .join("")}
      <form class="rang serre ajout" id="fet"><input type="text" id="etn" placeholder="${i.examen ? "Ex. : Exercices ch. 3" : "Ex. : Tests sur la carte"}" aria-label="Nouvelle partie"><button class="ton">Ajouter</button></form>
    </section>
    ${
      seances.length
        ? `<section><h3>Ce qui est noté</h3>${seances
            .map(
              ([d, f], n) =>
                `<div class="rang serre ajout"><p class="large">${maj(dire(d, { weekday: "long", day: "numeric", month: "short" }))}${f.h ? `, ${fmt(f.h)}` : ""}${f.note ? `<br><span class="s">« ${esc(f.note)} »</span>` : ""}</p><button type="button" class="txt" data-l="${n}">Corriger</button></div>`,
            )
            .join("")}</section>`
        : ""
    }
    ${
      passe
        ? ""
        : `<div class="act centre"><button type="button" class="txt" id="fx">${i.retire ? "Remettre dans le plan" : "Retirer du plan"}</button><button type="button" class="txt rouge" id="fs">Supprimer l'échéance</button></div>`
    }`;
  clic("#fmo", () => editerChamps(id));
  clic("#fpr", () => examenPublie(id));
  brancherEffort(db, id);
  for (const b of $$("[data-d]", db)) b.addEventListener("click", () => editerChamps(id, +b.dataset.d));
  for (const b of $$("[data-l]", db)) {
    const [d, f] = seances[+b.dataset.l];
    b.addEventListener("click", () => noterUneSeance(d, { seance: f }));
  }
  for (const r of $$("[data-partie]", db)) {
    const s = i.parties[+r.dataset.partie];
    const g = r.querySelector("input");
    g.addEventListener("input", () => (r.querySelector("output").textContent = `${g.value} %`));
    g.addEventListener("change", () =>
      agir({ type: "pourcent", id, partie: s.nom, p: +g.value }, `${s.nom} : ${g.value} %`),
    );
    r.querySelector("[data-p]")?.addEventListener("click", () =>
      agir(
        { type: "en_premier", id, partie: s.nom },
        s.premier ? "Retour à l'ordre normal." : `${s.nom} passe en premier.`,
      ),
    );
    r.querySelector("[data-lh]")?.addEventListener("click", () =>
      agir({ type: "suivre_learnharness", id, partie: s.nom }, `${s.nom} suit LearnHarness : ${s.lh_p} %.`),
    );
  }
  $("#fet").addEventListener("submit", (v) => {
    v.preventDefault();
    const n = $("#etn").value.trim();
    if (n) agir({ type: "ajouter_partie", id, nom: n }, `Partie ajoutée : ${n}, 1 h 30.`);
  });
  // Supprimer demande un second toucher.
  clic("#fs", async (v) => {
    const b = v.currentTarget;
    if (!b.dataset.sur) {
      b.dataset.sur = "1";
      b.textContent = "Supprimer pour vrai ?";
    } else if (await agir({ type: "supprimer", id }, `${nom(i)} est supprimé.`)) fermer();
  });
  clic("#fx", async () => {
    const message = i.retire
      ? `${nom(i)} est de retour dans le plan.`
      : `${nom(i)} est retiré du plan. Son échéance reste dans À venir.`;
    if (await agir({ type: i.retire ? "remettre" : "retirer", id }, message)) fermer();
  });
}

// ---- Tous les champs d'un travail, avec aperçu ---------------------------------------

function editerChamps(id, partie) {
  const i = travail(id, garde);
  const e = {
    titre: i.titre,
    cours: i.cours,
    sorte: i.sorte,
    d: i.d,
    heure: i.heure,
    poids: i.poids,
    parties: i.parties.map((s) => ({ avant: s.nom, nom: s.nom, h: s.h, lh: s.lh })),
  };
  const passe = i.d < vue.aujourdhui;
  const action = () => ({ type: "champs", id, ...e });
  const suivre = () => apercu(action());
  const total = () => somme(e.parties.map((s) => s.h || 0));
  const peindre = () => {
    suivre();
    titrer(`Modifier : ${nom(i)}`);
    db.innerHTML = `
      <label class="f">Nom<input type="text" id="cn"></label>
      <div class="g2">${champCours(e.cours)}
        <label class="f">Sorte<select id="ck">${optionsSortes(e.sorte)}</select></label>
        <label class="f">Date<input type="date" id="cd" value="${iso(e.d)}"${passe ? "" : ` min="${iso(vue.aujourdhui)}"`}></label>
        <label class="f">Heure, si elle est connue<input type="time" id="cq" value="${e.heure ?? ""}"></label>
        <label class="f">Vaut (% de la note)<input type="number" inputmode="decimal" id="cw" min="0" max="100" step="any" value="${e.poids ?? ""}"></label>
        <label class="f">Durée totale, en heures<input type="number" inputmode="decimal" id="ct" min="0.25" max="500" step="0.25" value="${quart(total())}"></label>
      </div>
      <section><h3>Les parties</h3>
        ${e.parties
          .map(
            (s, n) => `<div class="ptl"><input type="text" id="cp${n}" data-n="${n}" value="${esc(s.nom)}" aria-label="Nom de la partie">
              <label class="hh"><input type="number" inputmode="decimal" id="ch${n}" data-h="${n}" min="0.25" max="200" step="0.25" value="${s.h}" aria-label="Durée en heures, ${esc(s.nom)}"><span>h</span></label>
              <button type="button" class="ico" data-r="${n}" aria-label="Enlever ${esc(s.nom)}"${e.parties.length < 2 ? " disabled" : ""}>×</button>
              <label class="ck"><input type="checkbox" data-lh="${n}"${s.lh ? " checked" : ""}><span class="s">Se fait dans LearnHarness</span></label></div>`,
          )
          .join("")}
        <button type="button" class="ton ajout" id="ca">Ajouter une partie</button>
      </section>
      ${boutonsDuBas()}`;
    $("#cn").value = e.titre;
    const change = () => {
      suivre();
      if (document.activeElement !== $("#ct")) $("#ct").value = quart(total());
    };
    $("#cn").addEventListener("input", (q) => (e.titre = q.target.value));
    brancherCours(() => {
      e.cours = lireCours();
      change();
    });
    $("#ck").addEventListener("change", (q) => {
      e.sorte = q.target.value;
      change();
    });
    $("#cq").addEventListener("change", (q) => (e.heure = q.target.value.slice(0, 5) || null));
    $("#cw").addEventListener("input", (q) => {
      e.poids = q.target.value === "" ? null : Math.max(0, Math.min(100, nombreDe(q.target.value)));
    });
    $("#cd").addEventListener("change", (q) => {
      const d = q.target.value && versJour(q.target.value);
      if (d && (passe || d >= vue.aujourdhui)) {
        e.d = d;
        change();
      } else {
        q.target.value = iso(e.d);
        avertir("Cette date ne convient pas.");
      }
    });
    $("#ct").addEventListener("input", (q) => {
      const n = nombreDe(q.target.value);
      const t = total();
      if (n < 0.25 || !t) return;
      for (const s of e.parties) s.h = Math.max(0.25, quart((s.h * n) / t));
      for (const c of $$("[data-h]", db)) c.value = e.parties[+c.dataset.h].h;
      suivre();
    });
    for (const c of $$("[data-n]", db)) {
      c.addEventListener("input", () => (e.parties[+c.dataset.n].nom = c.value));
    }
    for (const c of $$("[data-h]", db)) {
      c.addEventListener("input", () => {
        const h = nombreDe(c.value);
        if (h < 0.25) return;
        e.parties[+c.dataset.h].h = Math.min(200, h);
        change();
      });
    }
    for (const c of $$("[data-lh]", db)) {
      c.addEventListener("change", () => (e.parties[+c.dataset.lh].lh = c.checked));
    }
    for (const c of $$("[data-r]", db)) {
      c.addEventListener("click", () => {
        e.parties.splice(+c.dataset.r, 1);
        peindre();
      });
    }
    clic("#ca", () => {
      e.parties.push({ avant: null, nom: "", h: 1, lh: i.examen });
      peindre();
      $(`#cp${e.parties.length - 1}`).focus();
    });
    clic("#ea", fermer);
    clic("#es", () => {
      if ($("#cc").value === "+") e.cours = lireCours();
      garder(action(), (_, apres) => {
        const z = travail(id, apres);
        return `${nom(z)} : ${fmt(z.total)} au total, ${z.fait} % fait.`;
      });
    });
  };
  ouvrir(peindre, { vague: true });
  if (partie != null) {
    $(`#ch${partie}`).focus();
    $(`#ch${partie}`).select();
  }
}

// ---- Ajouter un travail ----------------------------------------------------------------

export function ajouterUnTravail() {
  ouvrir(() => {
    if ($("#an")) return;
    const heures = (s) => vue.estimations.find((e) => e.sorte === s).h;
    const t = vue.aujourdhui;
    titrer("Ajouter au plan");
    db.innerHTML = `<form id="af" class="pilef espace">
      <label class="f">Quoi<input type="text" id="an" required placeholder="Ex. : Devoir 5"></label>
      <div class="g2">${champCours(vue.cours.find((c) => c.actif)?.sigle ?? "")}
        <label class="f">Sorte<select id="ak">${optionsSortes("devoir")}</select></label>
        <label class="f">Date<input type="date" id="ad" required min="${iso(t)}" value="${iso(t + 14)}"></label>
        <label class="f">Heures estimées<input type="number" id="ah" inputmode="decimal" min="0.25" max="500" step="0.25" value="${heures("devoir")}" required></label>
        <label class="f">Vaut (% de la note)<input type="number" id="aw" inputmode="decimal" min="0" max="100" step="any"></label>
      </div>
      <p class="s">Son échéance va aussi dans SchoolDashboard si Google est connecté, sinon elle est gardée dans l'app.</p>
      <button class="fill">Ajouter au plan</button></form>`;
    let main = false;
    brancherCours(() => {});
    $("#ah").addEventListener("input", () => (main = true));
    $("#ak").addEventListener("change", (q) => {
      if (!main) $("#ah").value = heures(q.target.value);
    });
    $("#af").addEventListener("submit", async (v) => {
      v.preventDefault();
      const titre = $("#an").value.trim();
      const d = versJour($("#ad").value);
      const poids = $("#aw").value === "" ? null : nombreDe($("#aw").value);
      const action = { type: "ajouter", titre, cours: lireCours(), sorte: $("#ak").value, d, h: nombreDe($("#ah").value), poids };
      if (await agir(action, `${titre} est dans le plan.`)) fermer();
    });
  });
}

function examenPublie(id) {
  const lignes = [
    ["Refaire les exercices", 2, "Tu les fais dans LearnHarness."],
    ["Examen blanc, chronométré", 2, "Comme le vrai, sans notes."],
    ["Cas limites et pièges", 1.5, "Ce qui fait perdre des points."],
  ];
  ouvrir(() => {
    if ($("#pn")) return;
    titrer("Examen publié par le prof");
    db.innerHTML = `<p>Ajouté à : ${esc(nom(travail(id)))}. La vague d'avant l'examen va grossir.</p>
      <label class="f">Nom du document<input type="text" id="pn" value="Examen de l'an passé"></label>
      <div>${lignes.map(([n, h, s], k) => `<label class="ck"><input type="checkbox" data-o="${k}" checked><span>${n}<br><span class="s">${s}</span></span><b>${fmt(h)}</b></label>`).join("")}</div>
      <div class="rang"><button type="button" class="txt" id="pr">Retour</button><span class="sp"></span><button type="button" class="fill" id="po">Ajouter à la préparation</button></div>`;
    clic("#pr", () => ouvrirFiche(id));
    clic("#po", async () => {
      const parties = $$("[data-o]", db)
        .filter((b) => b.checked)
        .map((b) => lignes[+b.dataset.o].slice(0, 2));
      if (!parties.length) return ouvrirFiche(id);
      const document = $("#pn").value.trim();
      const h = somme(parties.map((p) => p[1]));
      if (await agir({ type: "examen_publie", id, document, parties }, `+${fmt(h)} avant l'examen.`)) ouvrirFiche(id);
    });
  });
}

// ---- Estimations standard ------------------------------------------------------------------

export function ouvrirEstimations() {
  ouvrir(() => {
    if ($("#sg")) return;
    titrer("Estimations standard");
    db.innerHTML = `<p>La durée de départ quand tu ajoutes un travail ou que l'app en trouve un dans un plan de cours sans durée.</p>
      <div>${vue.estimations.map((e) => `<label class="std"><span>${SORTES[e.sorte]}</span><span class="hh"><input type="number" inputmode="decimal" data-s="${e.sorte}" min="0.5" max="99" step="0.5" value="${e.h}"><span>h</span></span></label>`).join("")}</div>
      <label class="ck"><input type="checkbox" id="sx"><span>Changer aussi les travaux pas commencés<br><span class="s">Ceux qui sont à 0 % prennent la nouvelle durée de leur sorte.</span></span></label>
      <div class="rang"><button type="button" class="txt" id="sr">Valeurs de départ</button><span class="sp"></span><button type="button" class="fill" id="sg">Garder</button></div>`;
    clic("#sr", () => {
      for (const c of $$("[data-s]", db)) c.value = vue.estimations.find((e) => e.sorte === c.dataset.s).depart;
    });
    clic("#sg", async () => {
      const estimations = {};
      for (const c of $$("[data-s]", db)) estimations[c.dataset.s] = Math.max(0.5, Math.min(99, nombreDe(c.value) || 0.5));
      const aussi = $("#sx").checked;
      const message = (avant, apres) => {
        const n = apres.travaux.filter((i) => Math.abs(i.total - (travail(i.id, avant)?.total ?? i.total)) > 0.01).length;
        return `Estimations gardées.${aussi ? ` ${pluriel(n, "travail changé", "travaux changés")}.` : ""}`;
      };
      if (await agir({ type: "estimations", estimations, aussi }, message)) fermer();
    });
  });
}
