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

afficher();
afficherProgression();
