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

// Panneau « Réglages » : heures d'école par semaine et dossier LearnHarness.
// Vide = valeur par défaut (pas de plafond ; dossier montré en indice).
function remplirReglages(p) {
  document.getElementById("heures").value = p.reglages.heures_par_semaine ?? "";
  const dossier = document.getElementById("dossier");
  dossier.value = p.reglages.dossier_learnharness ?? "";
  dossier.placeholder = p.dossier_par_defaut ?? "";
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
  try {
    remplirReglages(
      await invoke("enregistrer_reglages", {
        reglages: {
          heures_par_semaine: heures === "" ? null : Number(heures),
          dossier_learnharness: dossier === "" ? null : dossier,
        },
      }),
    );
    info.textContent = "Enregistré.";
    afficherProgression();
  } catch (erreur) {
    info.textContent = String(erreur);
  }
});

afficher();
afficherProgression();
chargerReglages();
