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
  deja_la: "Déjà dans SchoolDashboard",
  ignoree: "Ignorée",
};

let suivi = null;

function bouton(texte, action) {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = texte;
  b.addEventListener("click", async () => {
    b.disabled = true;
    try {
      montrerOrganiser(await action());
    } catch (erreur) {
      b.disabled = false;
      document.getElementById("depot-info").textContent = String(erreur);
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

// « Examen partiel 1 · 26 févr. 9 h 30 · 30 % », puis Confirmer / Ignorer.
function proposition(doc, p, index) {
  const li = document.createElement("li");
  const e = p.echeance;
  const texte = document.createElement("span");
  const morceaux = [e.titre, jourCourt(e.date) + (e.heure ? ` ${heureFr(e.heure)}` : "")];
  if (e.poids != null) morceaux.push(`${e.poids}\u00a0%`);
  if (e.chapitres.length) morceaux.push(e.chapitres.join(", "));
  texte.textContent = morceaux.join(" · ");
  li.append(texte);
  if (p.choix === "a_confirmer") {
    const boutons = document.createElement("span");
    boutons.className = "boutons";
    boutons.append(
      bouton("Confirmer", () => invoke("confirmer_echeance", { id: doc.id, index })),
      bouton("Ignorer", () => invoke("ignorer_echeance", { id: doc.id, index })),
    );
    li.append(boutons);
  } else {
    const etat = document.createElement("span");
    etat.className = "discret";
    etat.textContent = CHOIX[p.choix] ?? p.choix;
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
  li.className = `doc ${doc.etat}`;
  const titre = document.createElement("div");
  titre.className = "titre";
  const cours = doc.resultat?.cours ?? doc.cours_choisi;
  titre.textContent = cours ? `${cours} · ${doc.nom}` : doc.nom;
  const etat = document.createElement("div");
  etat.className = "discret";
  etat.textContent = doc.etat === "erreur" && doc.erreur ? `${ETATS.erreur} : ${doc.erreur}` : ETATS[doc.etat];
  li.append(titre, etat);

  const r = doc.resultat;
  if (doc.etat === "fini" && r) {
    if (r.resume) {
      const p = document.createElement("p");
      p.textContent = r.resume;
      li.append(p);
    }
    if (doc.propositions.length) {
      li.append(sousTitre("Échéances trouvées"));
      const ul = liste(doc.propositions.map((p, i) => proposition(doc, p, i)));
      ul.className = "propositions";
      li.append(ul);
    } else {
      li.append(sousTitre("Aucune échéance datée trouvée."));
    }
    if (r.manque.length) {
      li.append(sousTitre("Pas encore vu dans LearnHarness"), liste(r.manque.map(item)));
    }
    if (r.chapitres.length) {
      const details = document.createElement("details");
      const resume = document.createElement("summary");
      resume.textContent = `Chapitres (${r.chapitres.length})`;
      details.append(resume, liste(r.chapitres.map((c) => item(`${c.id} · ${c.titre}`))));
      li.append(details);
      if (doc.chapitres_confirmes) {
        const ok = document.createElement("p");
        ok.className = "discret";
        ok.textContent = "Chapitres gardés pour ce cours.";
        li.append(ok);
      } else if (cours) {
        li.append(bouton("Garder ces chapitres", () => invoke("garder_chapitres", { id: doc.id })));
      }
    }
  }

  const actions = document.createElement("div");
  actions.className = "actions";
  if (doc.etat === "fini" || doc.etat === "erreur") {
    actions.append(bouton("Réanalyser", () => invoke("relancer_analyse", { id: doc.id, aujourdhui: dateDuJour() })));
  }
  if (doc.etat !== "en_cours") {
    actions.append(bouton("Retirer", () => invoke("retirer_document", { id: doc.id })));
  }
  li.append(actions);
  return li;
}

function montrerOrganiser(v) {
  const select = document.getElementById("depot-cours");
  const choisi = select.value;
  const options = [new Option("Trouver tout seul", "")].concat(v.cours.map((c) => new Option(c, c)));
  select.replaceChildren(...options);
  select.value = v.cours.includes(choisi) ? choisi : "";
  document.getElementById("documents").replaceChildren(...v.documents.map(documentCarte));
  const aConfirmer = v.documents.some((d) => d.propositions.some((p) => p.choix === "a_confirmer"));
  document.getElementById("sans-google").hidden = v.google_connecte || !aConfirmer;
  // Une analyse tourne : on relit la page toutes les 3 secondes.
  clearTimeout(suivi);
  const enCours = v.documents.some((d) => d.etat === "en_attente" || d.etat === "en_cours");
  if (enCours && !document.getElementById("page-organiser").hidden) {
    suivi = setTimeout(afficherOrganiser, 3000);
  }
}

async function afficherOrganiser() {
  try {
    montrerOrganiser(await invoke("organiser", { aujourdhui: dateDuJour() }));
  } catch (erreur) {
    document.getElementById("depot-info").textContent = String(erreur);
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
  const info = document.getElementById("depot-info");
  const cours = document.getElementById("depot-cours").value || null;
  for (const f of fichiers) {
    info.textContent = `Copie de « ${f.name} »…`;
    try {
      montrerOrganiser(
        await invoke("deposer_document", { nom: f.name, contenu: await enBase64(f), cours, aujourdhui: dateDuJour() }),
      );
      info.textContent = "";
    } catch (erreur) {
      info.textContent = String(erreur);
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

// Onglets : Aujourd'hui / Organiser.
for (const b of document.querySelectorAll("#onglets button")) {
  b.addEventListener("click", () => {
    const page = b.dataset.page;
    for (const autre of document.querySelectorAll("#onglets button")) {
      if (autre === b) autre.setAttribute("aria-current", "page");
      else autre.removeAttribute("aria-current");
    }
    document.getElementById("page-aujourdhui").hidden = page !== "aujourdhui";
    document.getElementById("page-organiser").hidden = page !== "organiser";
    if (page === "organiser") afficherOrganiser();
    else afficher();
  });
}
