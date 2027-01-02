// « Aujourd'hui » et « Session » : l'état affiché, les aperçus et les gestes.
//
// Tout le calcul est côté Rust (`vagues`). L'écran reçoit une « vue »
// complète : `garde` est la dernière gardée, `vue` celle qu'on montre
// (pendant un geste, un aperçu qui n'est pas encore gardé).
import { toutDessiner, dessinerApercu, dessinerLeGeste } from "./index.js";
import { surAujourdhui } from "./outils.js";

const { invoke } = window.__TAURI__.core;

export let garde = null;
export let vue = null;

// Ce que l'écran retient tout seul.
export const ui = {
  jour: null,
  filtre: "tout",
  onglet: "jour",
  planPlie: localStorage.getItem("session-plan-plie") === "oui",
  planTout: false,
  // Les cours rangés dans la session courante ou une suivante (« Organiser »).
  sigles: [],
  // « Ajouter des heures » est ouvert : { serie, cours, pile, doux }.
  ajout: null,
  // La révision faite dont le panneau est ouvert : la clé qu'elle avait.
  retour: null,
};

export function recevoir(v) {
  garde = vue = v;
  const [debut, fin] = [v.debut, v.debut + 7 * v.total.length - 1];
  if (ui.jour == null || ui.jour < debut || ui.jour > fin) ui.jour = v.aujourdhui;
}

// ---- Aperçus -------------------------------------------------------------

let serie = 0;
let enCours = false;
let voulu = null;

// Montre l'effet d'une action sans la garder. Pendant un geste, seule la
// dernière demandée compte.
export function apercu(action, ensuite) {
  voulu = { action, ensuite, serie };
  suivant();
}

async function suivant() {
  if (enCours || !voulu) return;
  const v = voulu;
  voulu = null;
  enCours = true;
  try {
    const recu = await invoke("essayer_action", { action: v.action });
    if (v.serie === serie) {
      vue = recu;
      dessinerApercu();
      v.ensuite?.(recu);
    }
  } catch (erreur) {
    if (v.serie === serie) v.ensuite?.(null, String(erreur));
  }
  enCours = false;
  suivant();
}

// Laisse tomber l'aperçu et revient à ce qui est gardé.
export function oublierApercu() {
  serie++;
  voulu = null;
  if (vue !== garde) {
    vue = garde;
    fantome = null;
    toutDessiner();
  }
}

// ---- Gestes gardés -------------------------------------------------------

// Fait une action et la garde. `message` : un texte, ou une fonction qui
// reçoit les vues d'avant et d'après. Rend vrai si ça a marché.
export async function agir(action, message) {
  serie++;
  voulu = null;
  const avant = garde;
  poserFantome();
  try {
    const v = await invoke("agir", { action });
    recevoir(v);
    dessinerLeGeste();
    leverFantome();
    if (message) avertir(typeof message === "function" ? message(avant, v) : message, true);
    return true;
  } catch (erreur) {
    vue = garde;
    fantome = null;
    dessinerLeGeste();
    avertir(String(erreur));
    return false;
  }
}

// ---- La vague d'avant, en pointillés -------------------------------------

export let fantome = null;
let finDuFantome;

export function poserFantome() {
  clearTimeout(finDuFantome);
  if (garde) fantome = garde;
}

export function oublierFantome() {
  clearTimeout(finDuFantome);
  fantome = null;
}

export function leverFantome() {
  clearTimeout(finDuFantome);
  finDuFantome = setTimeout(() => {
    fantome = null;
    // Pas de vague dans « Aujourd'hui » : redessiner couperait un mouvement.
    if (!surAujourdhui()) toutDessiner();
  }, 3200);
}
