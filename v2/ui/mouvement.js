// Le mouvement : ce qui change de place glisse de l'ancienne à la nouvelle.
// Rien ici ne connaît l'app. On marque les éléments :
//   data-m="clé"      l'élément garde sa clé d'un dessin à l'autre, jamais l'un
//                     dans l'autre ;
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

// Ce qui part : une copie sans vie, là où l'élément était, qui s'efface.
function faireSortir(zone, el, r) {
  const copie = el.cloneNode(true);
  delete copie.dataset.m;
  copie.inert = true;
  copie.style.cssText = `position:fixed;top:${r.top}px;left:${r.left}px;width:${r.width}px;height:${r.height}px;margin:0;pointer-events:none`;
  // Dans les mêmes parents, vides, pour garder son style. En premier : ce qui
  // glisse passe par-dessus.
  let sortie = copie;
  for (let p = el.parentElement; p && p !== zone; p = p.parentElement) {
    const boite = p.cloneNode(false);
    boite.style.display = "contents";
    boite.append(sortie);
    sortie = boite;
  }
  zone.prepend(sortie);
  const fin = glisser(copie, { opacity: 1, transform: "none" }, { opacity: 0, transform: "translateX(28px)" }, EFFET, SORTIE);
  fin.onfinish = () => sortie.remove();
}

// `dessiner` refait `zone` au complet ; on mesure avant et après. Un geste
// pendant un mouvement repart de la place affichée.
export function bouger(zone, dessiner) {
  if (reduit.matches || !zone.getClientRects().length) return dessiner();
  const marques = () => [...zone.querySelectorAll("[data-m]")];
  const avant = new Map(marques().map((el) => [el.dataset.m, { el, r: el.getBoundingClientRect() }]));
  dessiner();
  const apres = marques().map((el) => ({ el, vieux: avant.get(el.dataset.m), r: el.getBoundingClientRect() }));
  for (const { el, vieux, r } of apres) {
    if (!vieux) {
      glisser(el, { opacity: 0 }, { opacity: 1 }, EFFET, "linear", { delay: 100 });
      continue;
    }
    avant.delete(el.dataset.m);
    const dy = vieux.r.top - r.top;
    if (Math.abs(dy) > 1) glisser(el, { transform: `translateY(${dy}px)` }, { transform: "none" }, PLACE, COURBE);
    const { roule, eclat } = el.dataset;
    if (roule !== vieux.el.dataset.roule) {
      const sens = Number(roule) > Number(vieux.el.dataset.roule) ? 10 : -10;
      glisser(el, { transform: `translateY(${sens}px)`, opacity: 0 }, { transform: "none", opacity: 1 }, TEXTE, ENTREE);
    }
    if (eclat !== vieux.el.dataset.eclat) glisser(el, { opacity: 1 }, { opacity: 0 }, ECLAT, "ease-out", { pseudoElement: "::after" });
  }
  for (const { el, r } of avant.values()) faireSortir(zone, el, r);
}
