# Dashboard d'étude V2

App de bureau Rust + Tauri v2. Un seul écran, « Aujourd'hui », qui dit quoi étudier,
dans quel ordre et combien de temps. L'étude se fait dans LearnHarness.
La V1 (artifact Claude) reste dans `../src/` et n'est pas touchée.

## Lancer

Il faut Rust (stable) et, sous Linux, les bibliothèques de WebKitGTK :

```sh
# Ubuntu / Debian
sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev libsoup-3.0-dev librsvg2-dev libdbus-1-dev build-essential pkg-config
```

(Sous NixOS : `webkitgtk_4_1`, `gtk3`, `libsoup_3`, `librsvg`, `dbus`, `pkg-config` dans un `nix-shell`.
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
- `src-tauri/src/google/` : connexion à Google. `oauth.rs` fait le flux OAuth d'une app de
  bureau (le navigateur s'ouvre, Google renvoie un code à une écoute locale `127.0.0.1`, avec
  PKCE) ; `coffre.rs` garde le jeton dans le trousseau du système, jamais dans un fichier.
  `jeton_d_acces_app` donne un jeton valide (rafraîchi au besoin) aux tâches qui liront
  l'agenda. Portées demandées : liste des agendas (lecture) et événements (lecture et écriture).
  Commandes `etat_google`, `connecter_google`, `deconnecter_google` (révoque aussi le jeton).
- `src-tauri/src/settings.rs` : fichier de réglages local, `reglages.json` dans le dossier de
  config de l'app (`~/.config/ca.k86td.dashboard-etude/` sous Linux) : heures d'école par semaine
  et dossier LearnHarness. Fichier absent = valeurs par défaut. Panneau « Réglages » sous l'écran
  (commandes `reglages` et `enregistrer_reglages`).

## Connexion Google : créer ton client OAuth

L'app n'a pas de client Google intégré : tu crées le tien une fois, dans ton compte, puis tu
colles son ID et son secret dans Réglages. Rien ne sort de ton ordinateur à part les appels à
Google.

1. Ouvre la console Google Cloud (console.cloud.google.com) et crée un projet,
   par ex. « Dashboard d'étude ».
2. Menu « API et services » > « Bibliothèque » : active **Google Calendar API**.
3. Menu « Google Auth Platform » (écran de consentement OAuth) : donne un nom à l'app et ton
   adresse, type d'utilisateurs **Externe**.
4. Dans « Audience », publie l'app (**En production**). En mode « Test », Google fait expirer
   la connexion au bout de 7 jours. Comme l'app n'est pas validée par Google, la page de
   connexion affiche un avertissement : « Paramètres avancés », puis « Accéder à … ».
5. « Clients » > « Créer un client » > type **Application de bureau**. Copie l'ID client
   (finit par `.apps.googleusercontent.com`) et le secret.
6. Dans l'app : Réglages > colle l'ID et le secret > Enregistrer > « Se connecter à Google ».
   Le navigateur s'ouvre ; accepte l'accès à tes agendas.

Le jeton est gardé dans le trousseau du système : Trousseau (macOS), Gestionnaire
d'identification (Windows), Secret Service sous Linux. Sous Linux, il faut donc un service
de secrets qui tourne (GNOME Keyring, KWallet ou KeePassXC) ; sous NixOS, par ex.
`services.gnome.gnome-keyring.enable = true;`. « Se déconnecter » efface le jeton et le révoque
chez Google. La connexion n'est pas encore faite pour le mobile.

Conception : le Claude Doc « Dashboard d'étude V2 : conception ».
