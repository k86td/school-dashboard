// Mesure la fluidité de l'app avec des données fictives (Linux, WSL, NixOS) :
//   node v2/outils/perf.mjs [lancements, 5 par défaut] [fichier JSON à garder]
// Laisse la fenêtre devant et ne touche à rien pendant la mesure (environ 4 minutes).
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const RUST = fileURLToPath(new URL("../src-tauri/", import.meta.url));
const MESURES = ["reaction", "a_jour", "images", "retard", "elements", "ko"];
const TETE = ["Geste", "Réaction (ms)", "À jour (ms)", "Images/s", "En retard (%)", "Éléments refaits", "Ko"];

export function mediane(liste) {
  const l = [...liste].sort((a, b) => a - b);
  return (l[(l.length - 1) >> 1] + l[l.length >> 1]) / 2;
}

// Par geste et par mesure : la médiane de chaque lancement, puis leur médiane et leur plage.
export function resumer(lancements) {
  const resume = structuredClone(lancements[0]);
  for (const geste in resume) {
    for (const mesure in resume[geste]) {
      const l = lancements.map((x) => mediane(x[geste][mesure]));
      resume[geste][mesure] = { valeur: mediane(l), min: Math.min(...l), max: Math.max(...l) };
    }
  }
  return resume;
}

export function tableau(resume) {
  const n = (v) => v.toFixed(v < 10 ? 1 : 0).replace(/\.0$/, "").replace(".", ",");
  const cellule = (c) => (c ? `${n(c.valeur)} (${n(c.min)} à ${n(c.max)})`.replace(/ \((.*) à \1\)$/, "") : "");
  const lignes = Object.entries(resume).map(([geste, m]) => [geste, ...MESURES.map((k) => cellule(m[k]))]);
  return [TETE, TETE.map(() => "---"), ...lignes].map((l) => `| ${l.join(" | ")} |`).join("\n");
}

// Ouvre l'app dans un dossier jetable : tes réglages et ton LearnHarness ne sont ni lus ni changés.
export function lancer(app = join(RUST, "target/debug/dashboard-etude")) {
  if (process.platform !== "linux") throw Error("Linux seulement : ailleurs, l'app ouvrirait tes vraies données.");
  const d = mkdtempSync(join(tmpdir(), "perf-"));
  cpSync(join(RUST, "tests/donnees-perf"), d, { recursive: true });
  const env = { ...process.env, DASHBOARD_PERF: "oui", XDG_CONFIG_HOME: d, XDG_DATA_HOME: d, XDG_CACHE_HOME: d };
  env.LH_DATA_DIR = join(RUST, "tests/donnees-learnharness-reelles");
  const debut = Date.now();
  const r = spawnSync(app, { env, encoding: "utf8", timeout: 120_000 });
  rmSync(d, { recursive: true, force: true });
  const m = JSON.parse(/^PERF (.*)$/m.exec(r.stdout)?.[1] ?? '{"erreur":"aucun chiffre reçu"}');
  if (m.erreur) throw Error(`${m.erreur}\n${r.stderr}`);
  m["Ouvrir l'app"].a_jour[0] -= debut;
  return m;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , nombre = 5, fichier] = process.argv;
  execFileSync("cargo", ["build", "--features", "perf"], { cwd: RUST, stdio: "inherit" });
  const resume = resumer(Array.from({ length: nombre }, () => lancer()));
  if (fichier) writeFileSync(fichier, JSON.stringify(resume, null, 1));
  console.log(tableau(resume));
}
