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
  return n === 0 ? "aujourd'hui" : n === 1 ? "demain" : `dans ${n} jours`;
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

function puce(texte, forte) {
  const p = document.createElement("span");
  p.className = forte ? "puce forte" : "puce";
  p.textContent = texte;
  return p;
}

function div(classe, texte) {
  const d = document.createElement("div");
  if (classe) d.className = classe;
  if (texte != null) d.textContent = texte;
  return d;
}

// Barre de progression « X/Y vus ».
function progres(p) {
  const barre = div("progres");
  const plein = document.createElement("span");
  plein.style.width = `${p.total ? Math.round((100 * p.vus) / p.total) : 0}%`;
  barre.append(plein);
  barre.setAttribute("role", "progressbar");
  barre.setAttribute("aria-valuenow", p.vus);
  barre.setAttribute("aria-valuemax", p.total);
  return barre;
}

// Une ligne : « MAT-1900 · Partiel 2 » en titre, quoi faire, puis les puces
// (« 1 h 10 », « dans 6 jours », « 7/12 vus ») et la barre du % fait.
function ligne(l) {
  const li = document.createElement("li");
  cliquable(li, l.id);
  li.append(div("titre", `${l.cours} · ${l.echeance}`), div("support", l.quoi));
  const puces = div("puces");
  puces.append(puce(duree(l.minutes), true), puce(jours(l.jours_restants)), puce(l.rappel ? "Révision courte" : nomSorte(l)));
  if (l.fait > 0 && !l.rappel) puces.append(puce(`${l.fait} % fait`));
  li.append(puces);
  if (l.fait > 0 && !l.rappel) li.append(progres({ vus: l.fait, total: 100 }));
  if (l.jour === jourNumero(dateDuJour())) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "bouton tonal fait";
    b.textContent = "C'est fait";
    b.addEventListener("click", (ev) => {
      ev.stopPropagation();
      b.disabled = true;
      cestFait(l).catch((erreur) => {
        b.disabled = false;
        avertir(String(erreur));
      });
    });
    li.append(b);
  }
  return li;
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
    if (!document.getElementById("page-aujourdhui").hidden) afficher();
  } catch (erreur) {
    avertir(String(erreur));
  }
});

// Un geste sur le plan de la session, gardé tout de suite.
async function agirSurLePlan(action, message) {
  const vue = await invoke("agir", { action });
  document.dispatchEvent(new CustomEvent("plan-change", { detail: vue }));
  if (message) avertir(message, true);
  return vue;
}

// « C'est fait » : la séance est notée dans le plan de la session.
async function cestFait(l) {
  await agirSurLePlan(
    l.rappel
      ? { type: "revision_faite", d: l.jour, k: l.bloc }
      : { type: "noter", d: l.jour, id: l.id, h: l.minutes / 60, bloc: l.bloc },
    `${l.echeance} : ${duree(l.minutes)} notées.`,
  );
  await afficher();
}

// Numéro du jour (jours depuis le 1970-01-01) d'une date AAAA-MM-JJ, comme
// côté Rust.
function jourNumero(date) {
  const [a, m, j] = date.split("-").map(Number);
  return Math.round(Date.UTC(a, m - 1, j) / 864e5);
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

// Une échéance de la bande « À venir » : jours restants en grand, la date,
// le titre et l'heure et le poids.
function aVenir(e) {
  const li = document.createElement("li");
  if (e.genre === "examen") li.className = "examen";
  cliquable(li, e.id);
  const quand = e.jours_restants === 0 ? "Aujourd'hui" : e.jours_restants === 1 ? "Demain" : `Dans ${e.jours_restants} jours`;
  li.append(div("quand", `${jourCourt(e.date)} · ${nomSorte(e)}`), div("jours", quand), div("titre", e.cours ? `${e.cours} · ${e.titre}` : e.titre));
  const morceaux = [];
  if (e.heure) morceaux.push(heureFr(e.heure));
  if (e.poids != null) morceaux.push(`${nombre(e.poids)}\u00a0%`);
  if (e.dans_l_app) morceaux.push("gardée dans l'app");
  if (morceaux.length) li.append(div("discret", morceaux.join(" · ")));
  return li;
}

// Un cours lu dans LearnHarness : « GEL-1001 · Circuits », sa progression.
function cours(c) {
  const li = document.createElement("li");
  li.append(div("titre", c.nom ? `${c.sigle} · ${c.nom}` : c.sigle));
  const vus = c.progression ? `${c.progression.vus}/${c.progression.total} vus` : "pas encore de plan";
  li.append(div("support", `${vus} · ${c.sessions} session${c.sessions > 1 ? "s" : ""}`));
  if (c.progression) li.append(progres(c.progression));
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
    b.className = "texte";
    b.addEventListener("click", ouvrirReglages);
    li.append(b);
  } else if (a.action === "connecter_google") {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = "Se connecter à Google";
    b.className = "texte";
    b.addEventListener("click", () => connecterGoogle(b));
    li.append(b);
  }
  return li;
}

// Un dossier LearnHarness sans sigle : on demande une seule fois son cours.
// Un cours qui a des échéances sans dossier LearnHarness connu : « Dans
// quel dossier LearnHarness étudies-tu GEL-9999 ? », avec les dossiers sans
// sigle (le plus récent d'abord), OK ou « Pas dans LearnHarness ».
function aRelier(c) {
  const li = document.createElement("li");
  const form = document.createElement("form");
  const question = document.createElement("label");
  question.textContent = `Dans quel dossier LearnHarness étudies-tu ${c.sigle} ?`;
  const choix = document.createElement("select");
  for (const d of c.dossiers) choix.append(new Option(d.chemin, d.id));
  question.append(choix);
  const ok = document.createElement("button");
  ok.type = "submit";
  ok.textContent = "OK";
  ok.className = "texte";
  const aucun = document.createElement("button");
  aucun.type = "button";
  aucun.textContent = "Pas dans LearnHarness";
  aucun.className = "texte";
  const info = document.createElement("p");
  info.className = "discret";
  const agir = async (action) => {
    try {
      remplirReglages(await action());
      afficher();
    } catch (erreur) {
      info.textContent = String(erreur);
    }
  };
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const d = c.dossiers.find((x) => x.id === choix.value);
    agir(() => invoke("nommer_dossier", { id: d.id, nom: d.nom, sigle: c.sigle }));
  });
  aucun.addEventListener("click", () => agir(() => invoke("cours_hors_learnharness", { sigle: c.sigle })));
  form.append(question, ok, aucun, info);
  li.append(form);
  return li;
}

function ouvrirReglages() {
  montrerPage("reglages");
}

// Navigation : Aujourd'hui, Session, Organiser, Réglages (barre du bas).
function montrerPage(page) {
  for (const b of document.querySelectorAll("#onglets button")) {
    if (b.dataset.page === page) {
      b.setAttribute("aria-current", "page");
      document.getElementById("titre-page").textContent = b.dataset.titre;
    } else b.removeAttribute("aria-current");
  }
  document.body.dataset.page = page;
  for (const p of ["aujourdhui", "session", "organiser", "reglages"]) {
    document.getElementById(`page-${p}`).hidden = p !== page;
  }
  document.getElementById("dispo").hidden = page !== "aujourdhui" || !document.getElementById("dispo").textContent;
  window.scrollTo(0, 0);
  if (page === "organiser") afficherOrganiser();
  else if (page === "session") document.dispatchEvent(new Event("ouvrir-session"));
  else if (page === "aujourdhui") afficher();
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
  afficher();
}

// ---- Modifier une échéance -------------------------------------------------
// Un toucher sur une carte d'« À venir » ou une ligne du jour ouvre la fenêtre
// « Modifier » : date, heure, poids, ou Supprimer.

let echeancesParId = new Map();
let enModification = null;

function cliquable(li, id) {
  if (!id) return;
  li.classList.add("cliquable");
  li.tabIndex = 0;
  li.setAttribute("role", "button");
  li.addEventListener("click", () => ouvrirModifier(id));
  li.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" || ev.key === " ") {
      ev.preventDefault();
      ouvrirModifier(id);
    }
  });
}

function erreurModifier(texte) {
  const p = document.getElementById("modifier-erreur");
  p.textContent = texte;
  p.hidden = !texte;
}

function ouvrirModifier(id) {
  const e = echeancesParId.get(id);
  if (!e) return;
  enModification = e;
  document.getElementById("modifier-quoi").textContent =
    `${e.cours ? `${e.cours} · ` : ""}${e.titre} · ${nomSorte(e)}` +
    (e.evenement ? "" : " · gardée dans l'app");
  document.getElementById("modifier-date").value = e.date;
  document.getElementById("modifier-heure").value = e.heure ?? "";
  document.getElementById("modifier-poids").value = e.poids ?? "";
  document.getElementById("modifier-effort").value = e.effort ?? "";
  const supprimer = document.getElementById("modifier-supprimer");
  supprimer.textContent = "Supprimer";
  delete supprimer.dataset.confirmer;
  erreurModifier("");
  document.querySelectorAll("#modifier button").forEach((b) => (b.disabled = false));
  document.getElementById("modifier").showModal();
}

async function agirModifier(action) {
  const boutons = document.querySelectorAll("#modifier button");
  boutons.forEach((b) => (b.disabled = true));
  try {
    await action();
    document.getElementById("modifier").close();
    afficher();
  } catch (erreur) {
    erreurModifier(String(erreur));
    boutons.forEach((b) => (b.disabled = false));
  }
}

document.getElementById("modifier-form").addEventListener("submit", (ev) => {
  ev.preventDefault();
  const e = enModification;
  const date = document.getElementById("modifier-date").value;
  const heure = document.getElementById("modifier-heure").value.slice(0, 5) || null;
  const texte = document.getElementById("modifier-poids").value.trim().replace(",", ".");
  const poids = texte === "" ? null : Number(texte);
  const texteEffort = document.getElementById("modifier-effort").value.trim().replace(",", ".");
  const effort = texteEffort === "" ? null : Number(texteEffort);
  if (!date) return erreurModifier("Choisis une date.");
  if (poids != null && !(poids >= 0 && poids <= 100)) return erreurModifier("Le poids doit être entre 0 et 100 %.");
  if (effort != null && !(effort > 0 && effort <= 500)) return erreurModifier("L'effort doit être entre 0 et 500 heures.");
  agirModifier(() =>
    invoke("modifier_echeance", { id: e.id, evenement: e.evenement, changement: { date, heure, poids, effort } }),
  );
});

document.getElementById("modifier-annuler").addEventListener("click", () => document.getElementById("modifier").close());

// Supprimer demande un second toucher.
document.getElementById("modifier-supprimer").addEventListener("click", (ev) => {
  const b = ev.currentTarget;
  const e = enModification;
  if (!b.dataset.confirmer) {
    b.dataset.confirmer = "1";
    b.textContent = "Supprimer pour vrai ?";
    erreurModifier(e.evenement ? "Elle ira dans la corbeille de Google Agenda." : "");
    return;
  }
  agirModifier(() => invoke("supprimer_echeance", { id: e.id, evenement: e.evenement }));
});

// L'écran : temps prévu, liste du jour, « Si j'ai le temps », avis.
async function afficher() {
  let a;
  try {
    a = await invoke("today", { aujourdhui: dateDuJour() });
  } catch (erreur) {
    a = { minutes_prevues: 0, minutes_faites: 0, lignes: [], si_jai_le_temps: [], vide: null, cours: [], a_venir: [], avis: [{ texte: String(erreur), action: null }] };
  }
  // Une échéance dans SchoolDashboard passe avant la même gardée dans l'app.
  echeancesParId = new Map();
  for (const e of a.echeances ?? []) {
    if (!echeancesParId.has(e.id) || e.evenement) echeancesParId.set(e.id, e);
  }
  const prochaines = a.a_venir ?? [];
  document.getElementById("a-venir").replaceChildren(...prochaines.map(aVenir));
  document.getElementById("bande-a-venir").hidden = prochaines.length === 0;
  const dispo = document.getElementById("dispo");
  const temps = [];
  if (a.minutes_faites > 0) temps.push(`${duree(a.minutes_faites)} fait`);
  if (a.minutes_prevues > 0) temps.push(`${duree(a.minutes_prevues)} ${a.minutes_faites > 0 ? "à faire" : "prévu"}`);
  dispo.textContent = temps.join(" · ");
  dispo.hidden = !dispo.textContent || document.getElementById("page-aujourdhui").hidden;
  document.getElementById("avis").replaceChildren(...a.avis.map(avis));
  document.getElementById("a-nommer").replaceChildren(...(a.a_relier ?? []).map(aRelier));
  document.getElementById("lignes").replaceChildren(...a.lignes.map(ligne));
  document.getElementById("bloc-lignes").hidden = a.lignes.length === 0;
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
      texte.className = "texte";
      texte.textContent = `${d.nom} : ${d.sigle || "pas un cours"}`;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "texte";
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
