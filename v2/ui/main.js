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

afficher();
