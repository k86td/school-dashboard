// Une révision est faite : dire ce qui en est resté, et voir la prochaine se
// rapprocher ou s'éloigner. Rien n'est obligé, « C'est fait » compte déjà.
import { agir, apercu, garde, leverFantome, oublierApercu, poserFantome, ui, vue } from "./etat.js";
import { dessinerLeGeste, toutDessiner } from "./index.js";
import { $, $$, couleur, dire, esc, petitNom, titreRevision, travail } from "./outils.js";
import { fil } from "./fil.js";
import { brancherGlissiere, glissiere } from "./glissiere.js";

// À ce %, la prochaine révision reste où elle était.
const COMME_PREVU = 75;
const REPERES = [
  ["Presque rien", 10],
  ["La moitié", 50],
  ["Presque tout", 95],
];
const PLI = 300;
// La note attend un peu : le bouton touché juste après reste sous le doigt.
const NOTE = 200;

const calme = matchMedia("(prefers-reduced-motion: reduce)");
const duCh = (partie) => (petitNom(partie) === "rév." ? "" : ` du ${petitNom(partie)}`);

// Ce qui touche un chapitre dans une vue : les révisions faites et à venir.
export function duChapitre({ id, partie }, v = vue) {
  const toutes = (liste, nom) =>
    v.journees.flatMap((j) => j[liste].filter((r) => r.id === id && r[nom] === partie).map((r) => ({ ...r, d: j.d })));
  return { faites: toutes("faits", "rappel"), avenir: toutes("rappels", "partie") };
}

// La séance d'une révision faite, par la clé qu'elle avait avant.
function trouver(rev, v) {
  const j = v.journees.findLast((j) => j.faits.some((f) => f.rev === rev));
  const f = j?.faits.findLast((f) => f.rev === rev);
  return f && { ...f, d: j.d, partie: f.rappel };
}

const dans = (d) => {
  const n = d - vue.aujourdhui;
  const jour = dire(d, { weekday: "long", day: "numeric", month: "short" });
  return n === 0 ? "aujourd'hui" : `${n === 1 ? "demain" : `dans ${n} jours`}, ${jour}`;
};

// Ce que ça change, en une phrase.
function suite(f, v) {
  const { faites, avenir } = duChapitre(f, v);
  if (faites.at(-1).k !== f.k) return "Tu l'as révisé de nouveau depuis.";
  const [r] = avenir;
  if (!r) return `Plus de révision${duCh(f.partie)} d'ici l'examen.`;
  const debut = `Prochaine révision${duCh(f.partie)} <b>${dans(r.d)}</b>`;
  if (r.ajoutee) return `${debut}, en plus de ce qui était prévu.`;
  if (r.sans_retour != null) return `${debut}, au lieu du ${dire(r.sans_retour).replace(/\.$/, "")}.`;
  return `${debut}, ${r.deplacee ? "le jour que tu as choisi" : "comme prévu"}.`;
}

// La même chose sous le nom, le panneau fermé.
export function resume(f) {
  const { faites, avenir } = duChapitre({ id: f.id, partie: f.rappel });
  const fait = f.retenu == null ? "fait" : `fait, ${f.retenu} %`;
  return avenir[0] && faites.at(-1).k === f.k ? `${fait}, prochaine le ${dire(avenir[0].d)}` : fait;
}

// À la révision suivante du chapitre : ce qu'il en avait dit.
export function laDerniereFois(r) {
  const f = duChapitre(r).faites.at(-1);
  if (!f || (f.retenu == null && !f.note)) return "";
  const note = f.note && ` : <q>${esc(f.note)}</q>`;
  return `<br><span class="s fois">La dernière fois${f.retenu == null ? "" : `, ${f.retenu} %`}${note}</span>`;
}

// ---- Le panneau ouvert -------------------------------------------------------

// Un seul à la fois, et le même élément quand la page se redessine : la barre
// glisse de son ancienne place à la nouvelle, et la note garde son texte.
let panneau = null;

function neuf(f) {
  const el = document.createElement("div");
  el.className = "retro";
  el.style.setProperty("--c", couleur(travail(f.id).c));
  el.innerHTML = `<div class="dedans">
      <p class="quest"><span></span><output></output></p>
      ${glissiere("Ce qui t'est resté", f.retenu ?? COMME_PREVU, 100, "var(--c)")}
      <div class="reperes">${REPERES.map(([nom, p]) => `<button type="button" data-p="${p}">${nom}</button>`).join("")}</div>
      <div class="fil" aria-hidden="true"></div>
      <p class="suite" role="status"></p>
      <div class="bas"><button type="button" class="txt" data-a="note">+ note</button><input type="text" class="note" maxlength="140" placeholder="Ce qui bloque encore, pour la prochaine fois" aria-label="Note pour la prochaine révision" value="${esc(f.note)}"><button type="button" class="txt" data-a="defaire">Remettre à faire</button><span class="sp"></span><button type="button" class="txt" data-a="fermer">Fermer</button></div>
    </div>`;
  const un = (q) => el.querySelector(q);
  const [barre, curseur, note] = [un(".gli"), un("[type=range]"), un(".note")];
  const laSeance = () => trouver(f.rev, garde);
  // Elle a pu changer de jour depuis.
  const action = (retenu) => ({ type: "retour_revision", d: laSeance().d, k: laSeance().k, retenu, note: note.value });
  let p = f.retenu;
  let aGarder = false; // la note a changé

  function montrer(v) {
    const x = trouver(f.rev, v);
    un("output").textContent = p == null ? "" : `${p} %`;
    un(".quest span").textContent = p == null ? "Qu'est-ce qui t'est resté ? Tire la barre, si tu veux." : "Ce qui t'est resté";
    barre.classList.toggle("libre", p == null);
    if (!x) return;
    un(".suite").innerHTML = suite(x, v);
    fil(un(".fil"), x, duChapitre(x, v), v);
  }
  // Tirée et ramenée à son départ, la barre ne dit pas « change » : on garde au
  // lâcher, et « change » ne sert plus qu'au clavier.
  let tiree = false;
  const poser = brancherGlissiere(barre, (n) => {
    p = n;
    tiree = true;
    montrer(vue);
    poserFantome();
    apercu(action(p), (v) => v && montrer(v));
  });
  const garder = async (retenu, message) => {
    // Refusée, la note reste dans sa case.
    const oui = await agir(action(retenu), message);
    if (oui) aGarder = note.value.trim() !== laSeance()?.note;
    return oui;
  };
  const garderLe = async (n) => {
    tiree = false;
    await garder(n, `${n} % gardé${petitNom(f.partie) === "rév." ? "" : ` pour le ${petitNom(f.partie)}`}.`);
    leverFantome();
  };
  const garderLaNote = () => {
    const x = laSeance();
    if (!aGarder || !x || x.note === note.value.trim() || el.classList.contains("tire")) return true;
    return garder(p, note.value.trim() ? "Note gardée. Tu la reverras à la prochaine révision." : "Note enlevée.");
  };
  curseur.addEventListener("pointerdown", () => el.classList.add("tire"));
  curseur.addEventListener("pointerup", () => {
    el.classList.remove("tire");
    if (tiree || p == null) garderLe(p ?? COMME_PREVU);
    else garderLaNote();
  });
  curseur.addEventListener("pointercancel", () => {
    el.classList.remove("tire");
    tiree = false;
    oublierApercu();
    suivre();
  });
  curseur.addEventListener("change", () => tiree && garderLe(p));
  for (const b of $$("[data-p]", el)) b.addEventListener("click", () => garderLe(+b.dataset.p));
  const clic = (a, geste) => un(`[data-a=${a}]`).addEventListener("click", geste);
  clic("note", () => {
    el.classList.add("notee");
    note.focus();
  });
  // Pas « change » : la case perd son texte de départ quand la page se redessine.
  note.addEventListener("input", () => (aGarder = true));
  note.addEventListener("blur", () => setTimeout(() => document.activeElement !== note && garderLaNote(), NOTE));
  note.addEventListener("keydown", (q) => q.key === "Enter" && note.blur());
  clic("defaire", () => {
    const { d, k } = laSeance();
    ui.retour = null;
    agir({ type: "retirer_seance", d, k }, "Révision remise à faire.");
  });
  // Refusée, la note reste, et le panneau aussi.
  clic("fermer", async () => (await garderLaNote()) && fermer());

  // Ce qui est gardé, après un geste ou une annulation.
  const suivre = () => {
    const x = laSeance();
    p = x.retenu;
    curseur.value = p ?? COMME_PREVU;
    poser(p ?? COMME_PREVU);
    if (!aGarder) note.value = x.note;
    el.classList.toggle("notee", !!note.value || document.activeElement === note);
    montrer(garde);
  };
  return { rev: f.rev, el, suivre };
}

// À appeler avant de refaire une page : retient où était le clavier, et rend
// de quoi remettre le panneau à sa place, `[data-retour]`.
export function tenirLeRetour() {
  const tenu = document.activeElement;
  return (zone) => {
    const place = zone.querySelector("[data-retour]");
    const f = ui.retour && trouver(ui.retour, garde);
    if (!f) panneau = null;
    if (!f || !place) return;
    const neuve = panneau?.rev !== f.rev;
    if (neuve) panneau = neuf(f);
    const { el } = panneau;
    place.append(el);
    if (el.contains(tenu)) tenu.focus({ preventScroll: true });
    el.offsetWidth; // pour que ce qui bouge parte de son ancienne place
    panneau.suivre();
    if (!neuve) return;
    el.classList.add("ouvert");
    // Déplié, il se voit au complet, au-dessus du message du bas.
    const voir = () => el.scrollIntoView({ block: "nearest", behavior: calme.matches ? "auto" : "smooth" });
    if (calme.matches) voir();
    else setTimeout(voir, PLI);
  };
}

// « C'est fait » : la révision est cochée, et son panneau s'ouvre.
export async function faireLaRevision(d, r) {
  ui.retour = r.k;
  const fait = await agir({ type: "revision_faite", d, k: r.k }, `${titreRevision(r.partie)} : fait.`);
  if (fait) prendreLaBarre();
  else ui.retour = null;
}

export function ouvrirLeRetour(rev) {
  ui.retour = rev;
  toutDessiner();
  prendreLaBarre();
}

const prendreLaBarre = () =>
  panneau?.el.querySelector("input").focus({ focusVisible: false, preventScroll: true });

function fermer() {
  if (!panneau) return;
  const { rev, el } = panneau;
  el.classList.remove("ouvert");
  const finir = () => {
    if (ui.retour !== rev) return;
    const k = trouver(rev, garde)?.k;
    ui.retour = null;
    dessinerLeGeste();
    $(`[data-v="${k}"] [data-a=dire]`)?.focus({ focusVisible: false, preventScroll: true });
  };
  if (calme.matches) finir();
  else setTimeout(finir, PLI);
}
