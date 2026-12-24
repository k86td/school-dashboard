// Les courbes de la vague, en Bézier : quelques nœuds suffisent, là où une
// suite de petites droites en demande des centaines, longues à dessiner.
//
// Une courbe est une liste de morceaux, un entre chaque nœud ; un morceau est
// ses quatre hauteurs. Additionner deux courbes, c'est additionner ces nombres.

// Où changent les morceaux, en semaines : le milieu de chacune, les deux bouts,
// et `coupe`, où la largeur des semaines change.
export function noeuds(n, coupe) {
  const s = [0, ...Array.from({ length: n }, (_, i) => i + 0.5), n];
  if (coupe) s.splice(coupe + 1, 0, coupe);
  return s;
}

// Passe par les heures de chaque semaine sans dépasser (interpolation cubique
// monotone). Les demi-semaines des bouts descendent en ligne droite.
export function lisse(v, coupe) {
  const droite = (a, b) => [a, (2 * a + b) / 3, (a + 2 * b) / 3, b];
  const m = v.map((h, i) => {
    const [a, b] = [i ? h - v[i - 1] : 0, i < v.length - 1 ? v[i + 1] - h : 0];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  const morceaux = [droite(0.7 * v[0], v[0])];
  for (let i = 0; i < v.length - 1; i++) {
    const [a, b, c, d] = [v[i], v[i] + m[i] / 3, v[i + 1] - m[i + 1] / 3, v[i + 1]];
    if (i + 1 !== coupe) {
      morceaux.push([a, b, c, d]);
      continue;
    }
    // Le même morceau, coupé en son milieu.
    const [e, f, g] = [(a + b) / 2, (b + c) / 2, (c + d) / 2];
    const milieu = (e + 2 * f + g) / 4;
    morceaux.push([a, e, (e + f) / 2, milieu], [milieu, (f + g) / 2, g, d]);
  }
  return [...morceaux, droite(v.at(-1), 0.7 * v.at(-1))];
}

export const combiner = (a, b, f) => a.map((q, i) => q.map((h, j) => f(h, b[i][j])));
export const plus = (a, b) => combiner(a, b, (x, y) => x + y);

// Le tracé SVG d'une courbe ; `x` : les nœuds à l'écran, `Y` : la hauteur à
// l'écran. À l'envers, pour refermer une bande.
export function trace(courbe, x, Y, envers = false) {
  const point = (h, i, j) => `${(x[i] + ((x[i + 1] - x[i]) * j) / 3).toFixed(1)} ${Y(h).toFixed(1)}`;
  const morceaux = courbe.map((q, i) => q.map((h, j) => point(h, i, j)));
  if (envers) morceaux.reverse().forEach((q) => q.reverse());
  return morceaux[0][0] + morceaux.map((q) => `C${q.slice(1).join(" ")}`).join("");
}
