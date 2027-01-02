// Page « Organiser » : dépôt des plans de cours, analyse en arrière-plan,
// propositions à confirmer d'un toucher. Utilise invoke, dateDuJour et
// jourCourt, heureFr de main.js.

const ETATS = {
  en_attente: "En attente d'analyse",
  en_cours: "Analyse en cours…",
  erreur: "L'analyse a échoué",
  fini: "Analysé",
};

const CHOIX = {
  dans_school_dashboard: "Ajoutée dans SchoolDashboard",
  gardee_dans_l_app: "Gardée dans l'app",
  deja_la: "Déjà confirmée",
  ignoree: "Ignorée",
  passee: "Passée",
  mise_a_jour: "Mise à jour",
};

const ICONE_EVENEMENT =
  "M17 12h-5v5h5v-5zM16 1v2H8V1H6v2H5c-1.11 0-2 .9-2 2v14c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2h-1V1h-2zm3 18H5V8h14v11z";
const ICONE_FAIT = "M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z";

function icone(chemin) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "icone");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", chemin);
  svg.append(path);
  return svg;
}

// Chapitres d'un examen : « c1…c5 » → « chap. 1 à 5 », « c8, c10 » → « chap. 8, 10 ».
function chapitresCourts(ids) {
  const n = ids.map((c) => /^c(\d+)$/i.exec(c)?.[1]).map(Number);
  if (!ids.length) return "";
  if (n.some((x) => !x)) return ids.join(", ");
  const suite = n.every((x, i) => i === 0 || x === n[i - 1] + 1);
  if (suite && n.length > 2) return `chap. ${n[0]} à ${n[n.length - 1]}`;
  return `chap. ${n.join(", ")}`;
}

let suivi = null;

function bouton(texte, action, style = "texte") {
  const b = document.createElement("button");
  b.type = "button";
  b.className = style;
  b.textContent = texte;
  b.addEventListener("click", async () => {
    b.disabled = true;
    try {
      montrerOrganiser(await action());
    } catch (erreur) {
      b.disabled = false;
      montrerErreur(String(erreur));
    }
  });
  return b;
}

function sousTitre(texte) {
  const p = document.createElement("p");
  p.className = "sous-titre";
  p.textContent = texte;
  return p;
}

function montrerErreur(texte) {
  const info = document.getElementById("depot-info");
  info.textContent = texte;
  info.hidden = !texte;
}

// Une échéance proposée : « Examen 1 », puis « 2 oct. 18 h 30 · 33,33 % ·
// chap. 1 à 5 », et Confirmer / Ignorer (ou ce qui en a été fait).
function proposition(doc, p, index) {
  const li = document.createElement("li");
  const e = p.echeance;
  const fait = ["dans_school_dashboard", "gardee_dans_l_app", "deja_la", "mise_a_jour"].includes(p.choix);
  if (p.choix === "passee") li.className = "passee";
  else if (fait) li.className = "fait";
  li.append(icone(fait ? ICONE_FAIT : ICONE_EVENEMENT));
  const texte = document.createElement("div");
  texte.className = "texte";
  const titre = document.createElement("div");
  titre.className = "titre-ligne";
  titre.textContent = e.titre;
  const details = document.createElement("div");
  details.className = "support";
  const morceaux = [nomSorte(e), jourCourt(e.date) + (e.heure ? ` ${heureFr(e.heure)}` : "")];
  if (e.poids != null) morceaux.push(`${nombre(e.poids)}\u00a0%`);
  if (e.chapitres.length) morceaux.push(chapitresCourts(e.chapitres));
  details.textContent = morceaux.join(" · ");
  texte.append(titre, details);
  // Changée depuis la dernière fois : ce qu'il y a maintenant dans l'agenda.
  if (p.choix === "changee" && p.avant) {
    const a = p.avant;
    const avant = [jourCourt(a.date) + (a.heure ? ` ${heureFr(a.heure)}` : "")];
    if (a.poids != null) avant.push(`${nombre(a.poids)}\u00a0%`);
    texte.append(div("changement", `Changée : avant ${avant.join(" · ")}`));
  }
  li.append(texte);
  if (p.choix === "changee") {
    const boutons = document.createElement("span");
    boutons.className = "boutons";
    boutons.append(
      bouton("Garder l'ancienne", () => invoke("ignorer_echeance", { id: doc.id, index })),
      bouton("Mettre à jour", () => invoke("mettre_a_jour", { id: doc.id, index }), "tonal"),
    );
    li.append(boutons);
  } else if (p.choix === "a_confirmer") {
    const boutons = document.createElement("span");
    boutons.className = "boutons";
    boutons.append(
      bouton("Ignorer", () => invoke("ignorer_echeance", { id: doc.id, index })),
      bouton("Confirmer", () => invoke("confirmer_echeance", { id: doc.id, index }), "tonal"),
    );
    li.append(boutons);
  } else {
    const etat = document.createElement("span");
    etat.className = "etiquette-choix";
    etat.textContent = p.choix === "ignoree" && p.avant ? "Ancienne gardée" : CHOIX[p.choix] ?? p.choix;
    li.append(etat);
  }
  return li;
}

function liste(elements) {
  const ul = document.createElement("ul");
  ul.replaceChildren(...elements);
  return ul;
}

function item(texte) {
  const li = document.createElement("li");
  li.textContent = texte;
  return li;
}

function documentCarte(doc) {
  const li = document.createElement("li");
  li.className = "doc";
  const entete = document.createElement("div");
  entete.className = "entete";
  const titre = document.createElement("div");
  titre.className = "titre";
  const cours = doc.resultat?.cours ?? doc.cours_choisi;
  titre.textContent = cours ? `${cours} · ${doc.nom}` : doc.nom;
  const etat = document.createElement("span");
  etat.className = `etat ${doc.etat}`;
  etat.textContent = ETATS[doc.etat];
  entete.append(titre, etat);
  li.append(entete);
  if (doc.etat === "erreur" && doc.erreur) {
    const p = document.createElement("p");
    p.className = "message-erreur";
    p.textContent = doc.erreur;
    li.append(p);
  }

  const r = doc.resultat;
  if (doc.etat === "fini" && r) {
    if (r.resume) {
      const p = document.createElement("p");
      p.className = "resume";
      p.textContent = r.resume;
      li.append(p);
    }
    if (doc.propositions.length) {
      li.append(sousTitre("Échéances trouvées"));
      const ul = liste(doc.propositions.map((p, i) => proposition(doc, p, i)));
      ul.className = "propositions";
      li.append(ul);
      const reste = doc.propositions.filter((p) => p.choix === "a_confirmer").length;
      if (reste >= 2) {
        const tout = document.createElement("div");
        tout.className = "tout";
        tout.append(bouton(`Tout confirmer (${reste})`, () => invoke("confirmer_tout", { id: doc.id }), "plein"));
        li.append(tout);
      } else if (doc.propositions.every((p) => p.choix === "passee")) {
        const p = document.createElement("p");
        p.className = "support petit";
        p.textContent = "Ces dates sont passées : rien à confirmer.";
        li.append(p);
      }
    } else {
      li.append(sousTitre("Aucune échéance datée trouvée."));
    }
    if (r.manque.length) {
      const ul = liste(r.manque.map(item));
      ul.className = "manque";
      li.append(sousTitre("Pas encore vu dans LearnHarness"), ul);
    }
    if (r.chapitres.length) {
      const details = document.createElement("details");
      const resume = document.createElement("summary");
      resume.textContent = `Chapitres (${r.chapitres.length})`;
      const items = r.chapitres.map((c) => {
        const it = document.createElement("li");
        const id = document.createElement("span");
        id.className = "id";
        id.textContent = c.id;
        it.append(id, ` ${c.titre}`);
        return it;
      });
      details.append(resume, liste(items));
      li.append(details);
    }
  }

  const actions = document.createElement("div");
  actions.className = "actions";
  if (doc.etat === "fini" && r?.chapitres.length) {
    if (doc.chapitres_confirmes) {
      const ok = document.createElement("span");
      ok.className = "etiquette-choix";
      ok.textContent = "Chapitres gardés";
      ok.style.alignSelf = "center";
      ok.style.marginRight = "auto";
      actions.append(ok);
    } else if (cours) {
      actions.append(bouton("Garder les chapitres", () => invoke("garder_chapitres", { id: doc.id })));
    }
  }
  if (doc.etat === "fini" || doc.etat === "erreur") {
    actions.append(bouton("Réanalyser", () => invoke("relancer_analyse", { id: doc.id, aujourdhui: dateDuJour() })));
  }
  if (doc.etat !== "en_cours") {
    actions.append(bouton("Retirer", () => invoke("retirer_document", { id: doc.id })));
  }
  li.append(actions);
  return li;
}

// Ce que la page montre, pour ne pas la refaire quand rien n'a changé.
let montre = "";

function montrerOrganiser(v) {
  montrerLesCours(v.trimestres);
  montre = JSON.stringify(v);
  const select = document.getElementById("depot-cours");
  const choisi = select.value;
  const options = [new Option("Trouver tout seul", "")].concat(v.cours.map((c) => new Option(c, c)));
  select.replaceChildren(...options);
  select.value = v.cours.includes(choisi) ? choisi : "";
  document.getElementById("documents").replaceChildren(...v.documents.map(documentCarte));
  document.getElementById("depot").classList.toggle("compacte", v.documents.length > 0);
  const aConfirmer = v.documents.some((d) => d.propositions.some((p) => p.choix === "a_confirmer"));
  document.getElementById("sans-google").hidden = v.google_connecte || !aConfirmer;
  suivre(v);
}

// Une analyse tourne : on relit la page toutes les 3 secondes.
function suivre(v) {
  clearTimeout(suivi);
  const enCours = v.documents.some((d) => d.etat === "en_attente" || d.etat === "en_cours");
  if (enCours && !document.getElementById("page-organiser").hidden) {
    suivi = setTimeout(afficherOrganiser, 3000);
  }
}

async function afficherOrganiser() {
  try {
    const v = await invoke("organiser", { aujourdhui: dateDuJour() });
    if (JSON.stringify(v) !== montre) montrerOrganiser(v);
    else suivre(v);
  } catch (erreur) {
    montrerErreur(String(erreur));
  }
}

// Lit un fichier en base64 (sans l'en-tête « data:…; base64, »).
function enBase64(fichier) {
  return new Promise((ok, echec) => {
    const lecteur = new FileReader();
    lecteur.onload = () => ok(String(lecteur.result).split(",", 2)[1] ?? "");
    lecteur.onerror = () => echec(lecteur.error);
    lecteur.readAsDataURL(fichier);
  });
}

async function deposer(fichiers) {
  const cours = document.getElementById("depot-cours").value || null;
  for (const f of fichiers) {
    try {
      montrerOrganiser(
        await invoke("deposer_document", { nom: f.name, contenu: await enBase64(f), cours, aujourdhui: dateDuJour() }),
      );
      montrerErreur("");
    } catch (erreur) {
      montrerErreur(String(erreur));
      return;
    }
  }
}

document.getElementById("depot-fichiers").addEventListener("change", (e) => {
  deposer([...e.target.files]);
  e.target.value = "";
});

const zone = document.getElementById("page-organiser");
zone.addEventListener("dragover", (e) => {
  e.preventDefault();
  zone.classList.add("survol");
});
zone.addEventListener("dragleave", () => zone.classList.remove("survol"));
zone.addEventListener("drop", (e) => {
  e.preventDefault();
  zone.classList.remove("survol");
  deposer([...e.dataTransfer.files]);
});
