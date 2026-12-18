// Écran « Aujourd'hui » : demande la liste au côté Rust et l'affiche.
const { invoke } = window.__TAURI__.core;

// Date du jour à l'heure locale, AAAA-MM-JJ.
function dateDuJour() {
  const d = new Date();
  const deux = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`;
}

// « 1 h 10 », « 45 min », « 2 h ».
function duree(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${String(m).padStart(2, "0")}`;
}

function jours(n) {
  return n === 0 ? "aujourd'hui" : `J-${n}`;
}

// Une ligne : « MAT-1900 · Partiel 2 » en titre, puis quoi faire et les
// chiffres (« 1 h 10 · J-6 · 7/12 vus »).
function ligne(l) {
  const li = document.createElement("li");
  const titre = document.createElement("div");
  titre.className = "titre";
  titre.textContent = `${l.cours} · ${l.echeance}`;
  const quoi = document.createElement("div");
  quoi.textContent = l.quoi;
  const details = document.createElement("div");
  details.className = "discret";
  const morceaux = [duree(l.minutes), jours(l.jours_restants)];
  if (l.progression) morceaux.push(`${l.progression.vus}/${l.progression.total} vus`);
  details.textContent = morceaux.join(" · ");
  li.append(titre, quoi, details);
  if (l.estimation_par_defaut) {
    const note = document.createElement("div");
    note.className = "note";
    note.textContent = "Poids ou effort absent : valeur par défaut.";
    li.append(note);
  }
  return li;
}

// « 26 févr. », à partir de AAAA-MM-JJ, sans décalage de fuseau.
function jourCourt(date) {
  const [a, m, j] = date.split("-").map(Number);
  return new Intl.DateTimeFormat("fr-CA", { day: "numeric", month: "short" }).format(new Date(a, m - 1, j));
}

// « 09:30 » → « 9 h 30 ».
function heureFr(h) {
  return `${Number(h.slice(0, 2))}\u00a0h\u00a0${h.slice(3)}`;
}

// Une échéance de la bande « À venir ».
function aVenir(e) {
  const li = document.createElement("li");
  if (e.genre === "examen") li.className = "examen";
  const quand = document.createElement("div");
  quand.className = "quand";
  quand.textContent = `${jourCourt(e.date)} · ${jours(e.jours_restants)}`;
  const titre = document.createElement("div");
  titre.className = "titre";
  titre.textContent = e.cours ? `${e.cours} · ${e.titre}` : e.titre;
  const details = document.createElement("div");
  details.className = "discret";
  const morceaux = [];
  if (e.heure) morceaux.push(heureFr(e.heure));
  if (e.poids != null) morceaux.push(`${e.poids}\u00a0%`);
  if (e.dans_l_app) morceaux.push("gardée dans l'app");
  details.textContent = morceaux.join(" · ");
  li.append(quand, titre, details);
  return li;
}

// Un cours lu dans LearnHarness : « GEL-1001 · Circuits », puis « 7/11 vus · 3 sessions ».
function cours(c) {
  const li = document.createElement("li");
  const titre = document.createElement("div");
  titre.className = "titre";
  titre.textContent = c.nom ? `${c.sigle} · ${c.nom}` : c.sigle;
  const details = document.createElement("div");
  details.className = "discret";
  const vus = c.progression ? `${c.progression.vus}/${c.progression.total} vus` : "pas encore de plan";
  details.textContent = `${vus} · ${c.sessions} session${c.sessions > 1 ? "s" : ""}`;
  li.append(titre, details);
  return li;
}

// Un avis (Google ou LearnHarness manquant), avec son bouton s'il en a un.
function avis(a) {
  const li = document.createElement("li");
  const texte = document.createElement("span");
  texte.textContent = a.texte;
  li.append(texte);
  if (a.action === "ouvrir_reglages") {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = "Réglages";
    b.addEventListener("click", ouvrirReglages);
    li.append(b);
  } else if (a.action === "connecter_google") {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = "Se connecter à Google";
    b.addEventListener("click", () => connecterGoogle(b));
    li.append(b);
  }
  return li;
}

// Un dossier LearnHarness sans sigle : on demande une seule fois son cours.
function aNommer(d) {
  const li = document.createElement("li");
  const form = document.createElement("form");
  const question = document.createElement("label");
  question.textContent = `Quel cours est le dossier « ${d.chemin} » ?`;
  const champ = document.createElement("input");
  champ.type = "text";
  champ.placeholder = "MAT-1900";
  champ.spellcheck = false;
  champ.autocapitalize = "characters";
  question.append(champ);
  const ok = document.createElement("button");
  ok.type = "submit";
  ok.textContent = "OK";
  const pasUnCours = document.createElement("button");
  pasUnCours.type = "button";
  pasUnCours.textContent = "Pas un cours";
  const info = document.createElement("p");
  info.className = "discret";
  const nommer = async (sigle) => {
    try {
      remplirReglages(await invoke("nommer_dossier", { id: d.id, nom: d.nom, sigle }));
      afficher();
    } catch (erreur) {
      info.textContent = String(erreur);
    }
  };
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    nommer(champ.value);
  });
  pasUnCours.addEventListener("click", () => nommer(null));
  form.append(question, ok, pasUnCours, info);
  li.append(form);
  return li;
}

function ouvrirReglages() {
  const panneau = document.getElementById("reglages");
  panneau.open = true;
  panneau.scrollIntoView({ behavior: "smooth" });
}

async function connecterGoogle(bouton) {
  bouton.disabled = true;
  bouton.textContent = "Termine la connexion dans ton navigateur…";
  try {
    montrerGoogle(await invoke("connecter_google"));
  } catch (erreur) {
    bouton.textContent = String(erreur);
    return;
  }
  afficher();
}

// L'écran : temps dispo, liste du jour, « Si j'ai le temps », avis.
async function afficher() {
  let a;
  try {
    a = await invoke("today", { aujourdhui: dateDuJour() });
  } catch (erreur) {
    a = { minutes_dispo: 0, lignes: [], si_jai_le_temps: [], vide: null, cours: [], a_venir: [], avis: [{ texte: String(erreur), action: null }] };
  }
  const prochaines = a.a_venir ?? [];
  document.getElementById("a-venir").replaceChildren(...prochaines.map(aVenir));
  document.getElementById("bande-a-venir").hidden = prochaines.length === 0;
  document.getElementById("dispo").textContent =
    a.minutes_dispo > 0 ? `${duree(a.minutes_dispo)} dispo` : "";
  document.getElementById("avis").replaceChildren(...a.avis.map(avis));
  document.getElementById("a-nommer").replaceChildren(...(a.a_nommer ?? []).map(aNommer));
  document.getElementById("lignes").replaceChildren(...a.lignes.map(ligne));
  document.getElementById("si-temps").replaceChildren(...a.si_jai_le_temps.map(ligne));
  document.getElementById("plus-tard").hidden = a.si_jai_le_temps.length === 0;
  const lesCours = a.cours ?? [];
  document.getElementById("cours").replaceChildren(...lesCours.map(cours));
  document.getElementById("mes-cours").hidden = lesCours.length === 0;
  const vide = document.getElementById("vide");
  vide.textContent = a.vide ?? "";
  vide.hidden = !a.vide;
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
  document.getElementById("claude").value = p.reglages.commande_claude ?? "";
  // Sigles donnés aux dossiers : « Changer » les oublie, l'écran les redemande.
  const sigles = Object.entries(p.reglages.sigles_dossiers ?? {});
  document.getElementById("sigles").hidden = sigles.length === 0;
  document.getElementById("sigles-liste").replaceChildren(
    ...sigles.map(([id, d]) => {
      const li = document.createElement("li");
      const texte = document.createElement("span");
      texte.textContent = `${d.nom} : ${d.sigle || "pas un cours"}`;
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = "Changer";
      b.addEventListener("click", async () => {
        try {
          remplirReglages(await invoke("oublier_dossier", { id }));
          afficher();
        } catch (erreur) {
          texte.textContent = String(erreur);
        }
      });
      li.append(texte, b);
      return li;
    }),
  );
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
  const claude = document.getElementById("claude").value.trim();
  try {
    remplirReglages(
      await invoke("enregistrer_reglages", {
        reglages: {
          heures_par_semaine: heures === "" ? null : Number(heures),
          dossier_learnharness: dossier === "" ? null : dossier,
          google_client_id: googleId === "" ? null : googleId,
          google_client_secret: googleSecret === "" ? null : googleSecret,
          commande_claude: claude === "" ? null : claude,
        },
      }),
    );
    info.textContent = "Enregistré.";
    afficherGoogle();
    afficher();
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
    afficher();
  } catch (erreur) {
    bouton.disabled = false;
    texte.textContent = String(erreur);
  }
});

afficher();
chargerReglages();
afficherGoogle();

// Relit LearnHarness quand on revient sur l'app (ex. après avoir rangé une
// session), sauf si on est en train d'écrire un sigle.
window.addEventListener("focus", () => {
  if (document.getElementById("page-aujourdhui").hidden) return;
  if (!document.querySelector("#a-nommer input:focus, #a-nommer input:not(:placeholder-shown)")) afficher();
});
