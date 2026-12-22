// Ce que toutes les pages partagent : dates, noms, navigation, message en
// bas, Réglages. « Aujourd'hui » et « Session » sont dans session/.
const { invoke } = window.__TAURI__.core;

// Date du jour à l'heure locale, AAAA-MM-JJ.
function dateDuJour() {
  const d = new Date();
  const deux = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`;
}

// Nom affiché de chaque sorte d'échéance.
const SORTES = {
  examen: "Examen",
  quiz: "Quiz",
  devoir: "Devoir",
  tp: "TP",
  labo: "Labo",
  rapport: "Rapport",
  projet: "Projet",
  etape: "Étape de projet",
  presentation: "Présentation",
  autre: "Remise",
};

function nomSorte(e) {
  return e.sorte ? SORTES[e.sorte] ?? e.sorte : e.genre === "examen" ? "Examen" : "Remise";
}

// « 33,33 » : nombre à la française, deux décimales au plus.
function nombre(n) {
  return new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 2 }).format(n);
}

function div(classe, texte) {
  const d = document.createElement("div");
  if (classe) d.className = classe;
  if (texte != null) d.textContent = texte;
  return d;
}

// Message court en bas de l'écran, avec « Annuler » après un geste.
let finDuMessage;
function avertir(texte, annulable = false) {
  const snk = document.getElementById("snk");
  snk.querySelector("p").textContent = texte;
  snk.querySelector("button").hidden = !annulable;
  snk.hidden = false;
  // Par-dessus la fenêtre ouverte, s'il y en a une.
  (document.querySelector("dialog[open]") ?? document.body).append(snk);
  clearTimeout(finDuMessage);
  finDuMessage = setTimeout(() => (snk.hidden = true), 6500);
}

document.querySelector("#snk button").addEventListener("click", async () => {
  document.getElementById("snk").hidden = true;
  try {
    const vue = await invoke("annuler_action");
    document.dispatchEvent(new CustomEvent("plan-change", { detail: vue }));
    avertir("C'est annulé.");
  } catch (erreur) {
    avertir(String(erreur));
  }
});

// « 26 févr. », à partir de AAAA-MM-JJ, sans décalage de fuseau.
function jourCourt(date) {
  const [a, m, j] = date.split("-").map(Number);
  return new Intl.DateTimeFormat("fr-CA", { day: "numeric", month: "short" }).format(new Date(a, m - 1, j));
}

// « 09:30 » → « 9 h 30 ».
function heureFr(h) {
  return `${Number(h.slice(0, 2))}\u00a0h\u00a0${h.slice(3)}`;
}

// Relit le plan, si « Aujourd'hui » ou « Session » est ouverte.
const relireLePlan = () => document.dispatchEvent(new Event("ouvrir-session"));

// Navigation : Aujourd'hui, Session, Organiser, Réglages (barre du bas).
function montrerPage(page) {
  for (const b of document.querySelectorAll("#onglets button")) {
    if (b.dataset.page === page) {
      b.setAttribute("aria-current", "page");
      document.getElementById("titre-page").textContent = b.dataset.titre;
    } else b.removeAttribute("aria-current");
  }
  document.body.dataset.page = page;
  // « Aujourd'hui » et « Session » partagent la même page.
  const montree = page === "aujourdhui" ? "session" : page;
  for (const p of ["session", "organiser", "reglages"]) {
    document.getElementById(`page-${p}`).hidden = p !== montree;
  }
  window.scrollTo(0, 0);
  if (page === "organiser") afficherOrganiser();
  else if (montree === "session") relireLePlan();
}

for (const b of document.querySelectorAll("#onglets button")) {
  b.addEventListener("click", () => montrerPage(b.dataset.page));
}

// Thème : Auto (système), Clair ou Sombre, gardé dans localStorage.
for (const r of document.querySelectorAll('#theme input[name="theme"]')) {
  r.checked = r.value === (localStorage.getItem("theme") || "auto");
  r.addEventListener("change", () => {
    localStorage.setItem("theme", r.value);
    if (r.value === "auto") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = r.value;
  });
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
  relireLePlan();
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
      texte.className = "texte";
      texte.textContent = `${d.nom} : ${d.sigle || "pas un cours"}`;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "texte";
      b.textContent = "Changer";
      b.addEventListener("click", async () => {
        try {
          remplirReglages(await invoke("oublier_dossier", { id }));
          relireLePlan();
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
    relireLePlan();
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
    relireLePlan();
  } catch (erreur) {
    bouton.disabled = false;
    texte.textContent = String(erreur);
  }
});

chargerReglages();
afficherGoogle();
