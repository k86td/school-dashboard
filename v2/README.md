# Dashboard d'étude V2

App de bureau Rust + Tauri v2. Un seul écran, « Aujourd'hui », qui dit quoi étudier,
dans quel ordre et combien de temps. L'étude se fait dans LearnHarness.
La V1 (artifact Claude) reste dans `../src/` et n'est pas touchée.

## Lancer

Il faut Rust (stable) et, sous Linux, les bibliothèques de WebKitGTK :

```sh
# Ubuntu / Debian
sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev libsoup-3.0-dev librsvg2-dev build-essential pkg-config
```

(Sous NixOS : `webkitgtk_4_1`, `gtk3`, `libsoup_3`, `librsvg`, `pkg-config` dans un `nix-shell`.
macOS et Windows n'ont besoin que de Rust.)

```sh
cd v2/src-tauri
cargo run      # ouvre l'app
cargo test     # tests
```

Pour un paquet installable : `cargo install tauri-cli --version "^2"`, puis `cargo tauri build`.

## Structure

- `ui/` : l'écran, en HTML, CSS et JS simples, sans build.
- `src-tauri/src/lib.rs` : point d'entrée commun au bureau et au futur mobile.
- `src-tauri/src/today.rs` : la liste « Aujourd'hui » envoyée à l'écran (commande `today`).
- `src-tauri/src/learnharness/` : lecture seule de LearnHarness derrière le trait `Source` ;
  `fichiers.rs` lit les sessions (`chats/*.json`) et leur cours (dossier LearnHarness nommé
  par son sigle, ex. `MAT-1900`), avec leur progression « 7/12 vus » : notions du plan
  citées par une question de théorie (quiz, explain), comme LearnHarness le calcule.
  `par_cours` en fait la somme par cours (commande `progression_learnharness`). Dossier lu : celui des réglages, sinon `LH_DATA_DIR`,
  sinon celui de l'app de bureau (`~/.config/LearnHarness/data` sous Linux).
  Une version réseau pourra remplacer `fichiers.rs` plus tard.
- `src-tauri/src/calendar.rs` : agenda Google « SchoolDashboard » (à venir).
- `src-tauri/src/settings.rs` : fichier de réglages local, `reglages.json` dans le dossier de
  config de l'app (`~/.config/ca.k86td.dashboard-etude/` sous Linux) : heures d'école par semaine
  et dossier LearnHarness. Fichier absent = valeurs par défaut. Panneau « Réglages » sous l'écran
  (commandes `reglages` et `enregistrer_reglages`).

Conception : le Claude Doc « Dashboard d'étude V2 : conception ».
