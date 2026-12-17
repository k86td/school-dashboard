// Écran « Aujourd'hui » : demande la liste au côté Rust et l'affiche.
const { invoke } = window.__TAURI__.core;

async function afficher() {
  const a = await invoke("today");
  const lignes = document.getElementById("lignes");
  lignes.replaceChildren(
    ...a.lignes.map((l) => {
      const li = document.createElement("li");
      li.textContent = `${l.cours} · ${l.echeance} · ${l.quoi}, ${l.minutes} min`;
      return li;
    }),
  );
  document.getElementById("dispo").textContent =
    a.minutes_dispo > 0 ? `${a.minutes_dispo} min dispo` : "";
  document.getElementById("vide").hidden = a.lignes.length > 0;
}

// « 7/12 vus », ou pourquoi il n'y a pas de chiffre.
function texteProgression(p, genre) {
  if (p) return `${p.vus}/${p.total} vus`;
  return genre === "pratique" ? "exercices" : "pas de plan";
}

// Progression par cours, puis par session, lue dans LearnHarness.
async function afficherProgression() {
  const liste = document.getElementById("cours");
  const info = document.getElementById("progression-info");
  let cours;
  try {
    cours = await invoke("progression_learnharness");
  } catch (erreur) {
    liste.replaceChildren();
    info.textContent = String(erreur);
    return;
  }
  liste.replaceChildren(
    ...cours.map((c) => {
      const li = document.createElement("li");
      li.textContent = `${c.sigle} · ${texteProgression(c.progression)}`;
      const sessions = document.createElement("ul");
      sessions.replaceChildren(
        ...c.sessions.map((s) => {
          const ls = document.createElement("li");
          ls.textContent = `${s.titre} · ${texteProgression(s.progression, s.genre)}`;
          return ls;
        }),
      );
      li.append(sessions);
      return li;
    }),
  );
  info.textContent =
    cours.length > 0 ? "" : "Aucune session dans un dossier de cours LearnHarness.";
}

// « 25 % · 10 h », ou ce qui manque à la balise.
function texteEcheance(e) {
  const quand = e.heure ? `${e.date} ${e.heure}` : e.date;
  const poids = e.poids != null ? `${e.poids} %` : "poids ?";
  const effort = e.effort != null ? `${e.effort} h` : "effort ?";
  return `${quand} · ${e.cours ?? "sans cours"} · ${e.titre} · ${poids} · ${effort}`;
}

// Échéances à venir, lues dans l'agenda Google « SchoolDashboard ».
async function afficherEcheances() {
  const liste = document.getElementById("echeances");
  const info = document.getElementById("echeances-info");
  let echeances;
  try {
    echeances = await invoke("echeances_schooldashboard");
  } catch (erreur) {
    liste.replaceChildren();
    info.textContent = String(erreur);
    return;
  }
  liste.replaceChildren(
    ...echeances.map((e) => {
      const li = document.createElement("li");
      li.textContent = texteEcheance(e);
      return li;
    }),
  );
  info.textContent = echeances.length > 0 ? "" : "Aucune échéance à venir dans SchoolDashboard.";
}

// Panneau « Réglages » : heures d'école par semaine et dossier LearnHarness.
// Vide = valeur par défaut (pas de plafond ; dossier montré en indice).
function remplirReglages(p) {
  document.getElementById("heures").value = p.reglages.heures_par_semaine ?? "";
  const dossier = document.getElementById("dossier");
  dossier.value = p.reglages.dossier_learnharness ?? "";
  dossier.placeholder = p.dossier_par_defaut ?? "";
  document.getElementById("google-id").value = p.reglages.google_client_id ?? "";
  document.getElementById("google-secret").value = p.reglages.google_client_secret ?? "";
}

async function chargerReglages() {
  try {
    remplirReglages(await invoke("reglages"));
  } catch (erreur) {
    document.getElementById("reglages-info").textContent = String(erreur);
  }
}

document.getElementById("form-reglages").addEventListener("submit", async (e) => {
  e.preventDefault();
  const info = document.getElementById("reglages-info");
  const heures = document.getElementById("heures").value.trim();
  const dossier = document.getElementById("dossier").value.trim();
  const googleId = document.getElementById("google-id").value.trim();
  const googleSecret = document.getElementById("google-secret").value.trim();
  try {
    remplirReglages(
      await invoke("enregistrer_reglages", {
        reglages: {
          heures_par_semaine: heures === "" ? null : Number(heures),
          dossier_learnharness: dossier === "" ? null : dossier,
          google_client_id: googleId === "" ? null : googleId,
          google_client_secret: googleSecret === "" ? null : googleSecret,
        },
      }),
    );
    info.textContent = "Enregistré.";
    afficherProgression();
    afficherGoogle();
  } catch (erreur) {
    info.textContent = String(erreur);
  }
});

// Connexion Google : un texte d'état et un seul bouton (connecter ou déconnecter).
function montrerGoogle(etat) {
  const texte = document.getElementById("google-etat");
  const bouton = document.getElementById("google-bouton");
  bouton.disabled = false;
  if (!etat.configure) {
    texte.textContent = "Google : ajoute l'ID client ci-dessus (voir le README).";
    bouton.hidden = true;
  } else if (etat.connecte) {
    texte.textContent = "Google : connecté.";
    bouton.textContent = "Se déconnecter de Google";
    bouton.hidden = false;
  } else {
    texte.textContent = "Google : pas connecté.";
    bouton.textContent = "Se connecter à Google";
    bouton.hidden = false;
  }
  bouton.dataset.connecte = etat.connecte ? "oui" : "non";
}

async function afficherGoogle() {
  try {
    montrerGoogle(await invoke("etat_google"));
  } catch (erreur) {
    document.getElementById("google-etat").textContent = String(erreur);
  }
}

document.getElementById("google-bouton").addEventListener("click", async (e) => {
  const bouton = e.currentTarget;
  const texte = document.getElementById("google-etat");
  const connecte = bouton.dataset.connecte === "oui";
  bouton.disabled = true;
  texte.textContent = connecte ? "Déconnexion…" : "Termine la connexion dans ton navigateur…";
  try {
    montrerGoogle(await invoke(connecte ? "deconnecter_google" : "connecter_google"));
    afficherEcheances();
  } catch (erreur) {
    bouton.disabled = false;
    texte.textContent = String(erreur);
  }
});

afficher();
afficherProgression();
afficherEcheances();
chargerReglages();
afficherGoogle();
