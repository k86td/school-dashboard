// Le mouvement : ce qui change de place glisse de l'ancienne à la nouvelle.
// Rien ici ne connaît l'app. On marque les éléments :
//   data-m="clé"      l'élément garde sa clé d'un dessin à l'autre, jamais l'un
//                     dans l'autre ;
//   data-famille="x"  s'il perd sa clé, il vient du plus proche de la même
//                     famille qui a perdu la sienne ;
//   data-roule="3.5"  son texte roule quand ce nombre change ;
//   data-eclat="1.5"  il s'éclaire (::after) quand ce nombre change.

// Durées et courbes de Material 3. Seulement `transform` et `opacity`.
const EFFET = 150;
const TEXTE = 200;
const PLACE = 300;
const ECLAT = 700;
const COURBE = "cubic-bezier(0.2, 0, 0, 1)";
const ENTREE = "cubic-bezier(0, 0, 0, 1)";
const SORTIE = "cubic-bezier(0.3, 0, 1, 1)";

const reduit = matchMedia("(prefers-reduced-motion: reduce)");

const glisser = (el, de, vers, duration, easing, plus) =>
  el.animate([de, vers], { duration, easing, fill: "backwards", ...plus });

// Un contenu qui en remplace un autre : il arrive de côté.
export function entrer(el, cote) {
  if (!reduit.matches) glisser(el, { transform: `translateX(${cote}px)`, opacity: 0 }, { transform: "none", opacity: 1 }, TEXTE, ENTREE);
}

// Une copie sans données, pour que l'app ne la prenne pas pour l'élément.
function copier(el, profond) {
  const copie = el.cloneNode(profond);
  for (const k of Object.keys(copie.dataset)) delete copie.dataset[k];
  return copie;
}

// Ce qui part : une copie sans vie, là où l'élément était, qui s'efface.
function faireSortir(zone, el, r, cote) {
  const copie = copier(el, true);
  copie.inert = true;
  copie.style.cssText = `position:fixed;top:${r.top}px;left:${r.left}px;width:${r.width}px;height:${r.height}px;margin:0;pointer-events:none`;
  // Dans les mêmes parents, vides, pour garder son style. En premier : ce qui
  // glisse passe par-dessus.
  let sortie = copie;
  for (let p = el.parentElement; p && p !== zone; p = p.parentElement) {
    const boite = copier(p, false);
    boite.style.display = "contents";
    boite.append(sortie);
    sortie = boite;
  }
  zone.prepend(sortie);
  const fin = glisser(copie, { opacity: 1, transform: "none" }, { opacity: 0, transform: `translateX(${cote}px)` }, EFFET, SORTIE);
  fin.onfinish = () => sortie.remove();
}

// `dessiner` refait `zone` au complet ; on mesure avant et après. Un geste
// pendant un mouvement repart de la place affichée. `bas` : ce qui change de
// hauteur garde son bas en place ; `cote` : ce qui part s'écarte d'autant.
export function bouger(zone, dessiner, { bas = false, cote = 28 } = {}) {
  if (reduit.matches || !zone.getClientRects().length) return dessiner();
  const marques = () => [...zone.querySelectorAll("[data-m]")];
  const avant = new Map(marques().map((el) => [el.dataset.m, { el, r: el.getBoundingClientRect() }]));
  dessiner();
  const prendre = (cle) => {
    const vieux = avant.get(cle);
    avant.delete(cle);
    return vieux;
  };
  const apres = marques().map((el) => ({ el, vieux: prendre(el.dataset.m), r: el.getBoundingClientRect() }));
  for (const a of apres) {
    const { famille } = a.el.dataset;
    if (a.vieux || !famille) continue;
    const loin = ([, v]) => Math.abs(v.r.left - a.r.left);
    const parents = [...avant].filter(([, v]) => v.el.dataset.famille === famille);
    a.vieux = prendre(parents.sort((x, y) => loin(x) - loin(y))[0]?.[0]);
  }
  for (const { el, vieux, r } of apres) {
    if (!vieux) {
      glisser(el, { opacity: 0 }, { opacity: 1 }, EFFET, "linear", { delay: 100 });
      continue;
    }
    const dx = vieux.r.left - r.left;
    const dy = vieux.r.top - r.top + (bas ? vieux.r.height - r.height : 0);
    if (Math.hypot(dx, dy) > 1) glisser(el, { transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }, PLACE, COURBE);
    const { roule, eclat } = el.dataset;
    if (roule !== vieux.el.dataset.roule) {
      const sens = Number(roule) > Number(vieux.el.dataset.roule) ? 10 : -10;
      glisser(el, { transform: `translateY(${sens}px)`, opacity: 0 }, { transform: "none", opacity: 1 }, TEXTE, ENTREE);
    }
    if (eclat !== vieux.el.dataset.eclat) glisser(el, { opacity: 1 }, { opacity: 0 }, ECLAT, "ease-out", { pseudoElement: "::after" });
  }
  for (const { el, r } of avant.values()) faireSortir(zone, el, r, cote);
}
