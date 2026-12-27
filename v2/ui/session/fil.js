// Le fil d'un chapitre : du jour où il est fini jusqu'au dernier examen du
// cours, ses révisions faites et celles à venir. Les premiers jours prennent
// plus de place, c'est là que ça bouge.
import { dire, travail } from "./outils.js";
import { dernierExamen } from "./reglage.js";

const DEPART = 200;

// `marques` : [clé, balise, classe, jour, texte]. Une marque qui garde sa clé
// glisse vers son nouveau jour.
function poser(zone, marques, place) {
  const la = new Map([...zone.children].filter((z) => z.dataset.q).map((z) => [z.dataset.q, z]));
  for (const [cle, balise, classe, jour, texte] of marques) {
    let z = la.get(cle);
    la.delete(cle);
    if (!z) {
      z = document.createElement(balise);
      z.dataset.q = cle;
      zone.append(z);
    }
    z.className = classe;
    z.style.setProperty("--x", `${place(jour)}%`);
    if (texte) z.textContent = texte;
  }
  for (const z of la.values()) {
    if (z.className.includes("point")) {
      z.dataset.q = "";
      z.classList.add("parti");
      setTimeout(() => z.remove(), DEPART);
    } else z.remove();
  }
}

export function fil(zone, f, { faites, avenir }, v) {
  const i = travail(f.id, v);
  const { jour: debut, prevu } = i.parties.find((s) => s.nom === f.partie)?.chapitre ?? {};
  const fin = dernierExamen(v, i.c);
  zone.hidden = debut == null || !(fin > debut);
  if (zone.hidden) return;
  const place = (d) => +(Math.sqrt(Math.min(1, Math.max(0, (d - debut) / (fin - debut)))) * 100).toFixed(2);
  const prochaine = faites.at(-1)?.k === f.k ? avenir[0] : null;
  poser(
    zone,
    [
      ["debut", "u", "", debut],
      ["debut-mot", "span", "tete", debut, `${prevu ? "fini vers le" : "fini le"} ${dire(debut)}`],
      ["fin", "b", "fin", fin],
      ["fin-mot", "span", "bout", fin, `examen le ${dire(fin)}`],
      ["auj", "b", "auj", v.aujourdhui + 0.5],
      ...faites.map((r) => [`f${r.k}`, "i", "point fini", r.d]),
      ...faites.filter((r) => r.retenu != null).map((r) => [`p${r.k}`, "em", "", r.d, `${r.retenu} %`]),
      ...(prochaine?.sans_retour != null ? [["sans", "s", "", prochaine.sans_retour]] : []),
      ...avenir.map((r) => [r.k, "i", r === prochaine ? "point proche" : "point", r.d]),
      ...(prochaine ? [["prochaine-mot", "span", "quand", prochaine.d, dire(prochaine.d)]] : []),
    ],
    place,
  );
}
