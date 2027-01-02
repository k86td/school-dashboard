# Dashboard d'étude V2

App de bureau Rust + Tauri v2. Trois pages : « Aujourd'hui », un aperçu, dit quoi étudier
maintenant et ce qui s'en vient ; « Session » montre la vague d'effort, la semaine jour par jour,
la journée et tout le plan, que l'app propose et que tu règles comme tu veux ; « Organiser » lit tes plans de cours et PDF de
projet. L'étude se fait dans LearnHarness.
La V1 (artifact Claude) reste dans `../src/` et n'est pas touchée.

## Lancer

Il faut Rust (stable) et, sous Linux, les bibliothèques de WebKitGTK :

```sh
# Ubuntu / Debian
sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev libsoup-3.0-dev librsvg2-dev libdbus-1-dev build-essential pkg-config
```

(Sous NixOS : `webkitgtk_4_1`, `gtk3`, `libsoup_3`, `librsvg`, `dbus`, `pkg-config` dans un `nix-shell`.
Si la fenêtre reste blanche, lance avec `WEBKIT_DISABLE_DMABUF_RENDERER=1 cargo run`.
macOS et Windows n'ont besoin que de Rust.)

```sh
cd v2/src-tauri
cargo run      # ouvre l'app
cargo test     # tests
```

Pour un paquet installable : `cargo install tauri-cli --version "^2"`, puis `cargo tauri build`.

## Comment l'essayer

1. **LearnHarness** : range tes sessions dans des dossiers de la barre latérale de LearnHarness,
   comme tu veux (ex. `Automne 2026` > `Math2`). Ce ne sont pas des dossiers sur le disque :
   LearnHarness les garde dans `graph/source-organization.json`, dans son seul dossier de données.
   Si un dossier a un sigle dans son nom (`MAT-1900`, `Circuits GEL-1001`), l'app le reconnaît ;
   sinon elle te demande une seule fois son sigle (ou « Pas un cours »), et le garde dans ses
   réglages. L'app lit le dossier de données (`~/.config/LearnHarness/data` par défaut, celui
   de l'AppImage et du .deb) ; s'il est ailleurs, mets son chemin dans Réglages (onglet en
   bas de l'écran). Si tu lances LearnHarness depuis son code (`npm run dev`), c'est le dossier `data`
   du dépôt ; le dossier du dépôt lui-même marche aussi, et `~` est accepté.
   Tant que Google n'est pas connecté, l'écran montre la progression de chaque cours : si tes
   cours y sont avec leurs « X/Y vus », la lecture de LearnHarness marche.
2. **Client OAuth Google** : crée ton client « Application de bureau » une fois (marche à suivre
   plus bas), puis colle son ID et son secret dans Réglages et clique sur « Se connecter à Google ».
3. **Trousseau sous NixOS** : le jeton Google est gardé dans un service de secrets, il en faut un
   qui tourne, par ex. `services.gnome.gnome-keyring.enable = true;` dans ta config, puis une
   nouvelle session.
4. **Échéances** : ajoute la balise `[sd]` dans tes événements SchoolDashboard (format plus bas).
   Sans `poids` ni `effort`, la ligne prend une valeur par défaut et le signale.
5. Lance l'app (`cargo run` dans `src-tauri`). Elle s'ouvre sur « Aujourd'hui » : ce que
   le plan met aujourd'hui (« C'est fait » le note), avec − et +
   pour enlever ou ajouter 30 min à la journée, et les prochaines échéances.
   Dans « Session », la vague commence à la session courante (1er janvier, mai ou septembre). Ce
   que tu as noté avant reste gardé, et un travail d'avant encore à venir y est toujours.
   Si Google ou LearnHarness manque, un avis le dit dans « Session », avec le bouton pour régler ça.
6. **Organiser** : dépose un plan de cours ou un PDF de projet (glisser-déposer ou « Choisir des
   fichiers »). L'app en garde une copie (`~/.local/share/ca.k86td.dashboard-etude/organiser/`
   sous Linux) et la fait lire en arrière-plan par Claude Code (`claude -p`, lecture seule,
   compte dans ton forfait Claude). Il faut `claude` dans le PATH de l'app ; sinon mets le chemin
   de la commande dans Réglages (ex. `/run/current-system/sw/bin/claude`). Elle propose les
   échéances de toutes formes (examen, quiz, devoir, TP, labo, rapport, remise de projet, étape
   d'un projet d'équipe, présentation), avec date, heure, poids et chapitres, les chapitres et ce qui n'est pas encore vu dans
   LearnHarness. Rien n'est écrit avant ton clic sur « Confirmer » : avec Google connecté,
   l'échéance va dans SchoolDashboard (sans doublon) ; sinon elle est gardée dans l'app et
   compte quand même dans « Aujourd'hui ». « Tout confirmer » confirme d'un coup toutes les
   échéances d'un document ; une date déjà passée (plan de cours d'une session finie) est
   marquée « Passée », sans rien demander. Avant la première analyse, lance `claude` une fois
   dans un terminal pour te connecter à ton compte : sinon l'analyse échoue et la carte le dit.
   En haut de la page, tes cours sont rangés par session. L'app la trouve toute seule : le dossier
   parent dans LearnHarness (« H2027 », « Hiver 2027 », « Automne 2026 »…) ou les dates des
   échéances, la plus récente des deux. « Ajouter un cours » en range un à la main, sans
   LearnHarness ni Claude ; touche un cours pour changer sa session. Ton choix gagne toujours.
7. **Réorganiser en cours de session** : touche un travail, dans « À venir » ou dans le plan, pour
   ouvrir sa fiche : « Modifier les champs » (nom, cours, date, heure, poids, durée) ou Supprimer
   (deux touchers ; dans SchoolDashboard, l'événement va dans la corbeille de Google Agenda). Un plan de cours mis à jour : Réanalyser. Seul ce que le document a changé
   depuis sa dernière analyse est marqué « Changée : avant … », avec Mettre à jour ou Garder
   l'ancienne ; une échéance modifiée à la main ou supprimée n'est pas remise.
   Le reste (titre, chapitres, ton texte dans l'événement) ne bouge pas.
   L'app ne demande le dossier LearnHarness que d'un cours qui a des échéances, une fois.
8. **Session** : tout se fait à la main, et l'automatique remplit le reste.
   - Tire la poignée de la vague (une semaine) ou celle d'une journée ; glisse un bloc vers un
     autre jour ; vise un temps ou un % ; ajoute des heures en touchant les mots d'une
     phrase (combien, à quoi, quels jours, jusqu'à quand), et vois l'effet sur ta session. « Remettre en auto » rend la main à l'app. « Annuler »
     défait le dernier geste.
   - Chaque semaine reste sous ton maximum : le surplus va dans les autres, avant la date de chaque
     travail. Ce que tu règles à la main gagne. Si tout ne rentre pas, l'app dépasse juste assez pour
     finir à temps, et le dit sous la semaine.
   - Une journée passée se corrige : ce qui était prévu et pas noté y reste en pointillés, et
     « Ajouter ce que j'ai oublié » le note après coup. À minuit, ce qui n'est pas noté devient
     du retard, réparti de nouveau.
   - Touche un travail dans le plan pour changer ses champs, ses parties, leurs % et leur durée.
     « Estimations standard » règle la durée de départ de chaque sorte de travail.
   - Le % d'un chapitre suit LearnHarness (les notions vues) ; un % mis à la main l'emporte,
     jusqu'à « Suivre LearnHarness ».
   - « Révisions courtes » : 15 minutes, 2, 7 et 21 jours après un chapitre fini. Touche un mot de
     la phrase pour le changer. Sous la vague, tire un point pour changer les jours d'un cours ou
     d'un chapitre, touche une ligne pour ajouter un rappel, coche des cours pour les changer
     ensemble.
   - Avec Google connecté, chaque séance notée est copiée dans SchoolDashboard (`type=etude`).
9. **L'aide de Claude**, facultative : « Faire le point » traduit un texte libre en % (« Alex a
   fini le boîtier, le firmware est à 70 % »). S'il hésite, Claude pose une question à la fois, et
   tu touches la réponse, tires un % ou écris. « Vérifier LearnHarness avec Claude » estime ce
   que tu maîtrises d'après tes questions réussies et ratées. Claude propose, tu confirmes. Sans
   Claude Code installé, ou l'aide coupée au bas du plan, la page n'en parle pas.
10. **Thème** : Réglages > Apparence, Auto (suit le système), Clair ou Sombre.

## Tester l'analyse sans compte Claude

L'analyse passe par le trait `Analyseur` (`src-tauri/src/organiser/claude.rs`). En plus du vrai
Claude Code, le mode rejeu (`organiser/rejeu.rs`) relit des « cassettes » : la sortie brute de
`claude -p` pour un document, reconnu par le SHA-256 de ses octets. Le rejeu passe par le même
code de lecture et de vérification que le vrai, seule l'exécution de `claude` est remplacée.

- **Enregistrer** une cassette, sans compiler l'app : `outils/enregistrer-cassette.sh plan.pdf`
  lance `claude -p` avec la consigne de référence (`tests/donnees-organiser/consigne-plan.txt`)
  et écrit `tests/donnees-organiser/cassettes/<sha256>.json`. Le PDF n'est pas copié dans le dépôt.
  Dans l'app, `DASHBOARD_ENREGISTRER=<dossier> cargo run` garde aussi chaque réponse en cassette.
- **Rejouer** dans l'app : `DASHBOARD_ANALYSEUR=rejeu:<dossier> cargo run`, puis dépose le PDF.
- **Tests** : `cargo test` vérifie que les cassettes suivent la consigne actuelle, que celle du
  plan de cours MAT-1910 donne ses 3 examens, et que celle du plan de cours fictif GEL-9999
  (`tests/donnees-organiser/pdf/`, toutes les formes d'échéances) donne ses 10 échéances avec leur
  sorte. Les vraies réponses faites avec une consigne précédente restent dans `cassettes/anciennes/`
  et doivent toujours se lire. Avec le PDF dans
  `tests/donnees-organiser/prive/MAT-1910.pdf` (ignoré par git), le test va de bout en bout.
  Si la consigne change : `REGENERER=1 cargo test consigne_de_reference`, puis réenregistre.

## Mesurer la fluidité

```sh
node v2/outils/perf.mjs                            # le tableau, en 5 minutes environ
node v2/outils/perf.mjs 5 avant.json               # avant ton changement
node v2/outils/perf.mjs 5 apres.json avant.json    # après : le tableau, puis ce qui a changé
```

Linux seulement (WSL et NixOS compris). Il faut Node, et l'app doit déjà se lancer avec `cargo run`. Laisse la fenêtre devant. Tes réglages
et ton LearnHarness ne sont pas lus. Chaque case donne le lancement du milieu, puis le plus bas et le plus haut.

- **Réaction** : du geste au premier changement, juste avant qu'il s'affiche. Sous 100 ms, ça paraît immédiat.
- **À jour** : du geste au dernier changement, animations de la vague comprises.
- **Images/s** : 60 est parfait. Sous 30, on voit des saccades.
- **En retard** : la part des images arrivées plus de 25 ms après la précédente.
- **Éléments refaits** : ce que l'écran reconstruit pour ce geste. Pendant une animation de la vague, il monte aussi
  quand il y a plus d'images.
- **Ko** : la taille de ce que Rust envoie à l'écran.

Pour mesurer un geste de plus, ajoute une ligne `cliquer(…)` dans `outils/perf-page.js`.

## Structure

- `ui/` : l'écran, en HTML, CSS et JS simples, sans build. Style Material Design 3 : rôles de
  couleur tirés de la graine `#4C7A4E` (schéma « tonal spot » de material-color-utilities), clair
  et sombre, barre de navigation en bas (Aujourd'hui, Session, Organiser, Réglages).
  `ui/session/` : « Session » en modules (vague, semaine, journée, plan, fiches) et son
  aperçu « Aujourd'hui ». Roboto si elle est
  installée, sinon la police du système (la CSP de l'app ne charge rien d'Internet).
- `src-tauri/src/lib.rs` : point d'entrée commun au bureau et au futur mobile.
- `src-tauri/src/today.rs` : ce que « Aujourd'hui » et « Session » lisent en s'ouvrant (commande
  `session`) : échéances, LearnHarness et plan, avec un avis simple quand une source manque.
- `src-tauri/src/learnharness/` : lecture seule de LearnHarness derrière le trait `Source` ;
  `fichiers.rs` lit les sessions (`chats/*.json`) et leur cours (dossier LearnHarness nommé
  par son sigle, ex. `MAT-1900`), avec leur progression « 7/12 vus » : notions du plan
  citées par une question de théorie (quiz, explain), comme LearnHarness le calcule.
  `par_cours` en fait la somme par cours (commande `progression_learnharness`). Dossier lu : celui des réglages, sinon `LH_DATA_DIR`,
  sinon celui de l'app de bureau (`~/.config/LearnHarness/data` sous Linux).
  Une version réseau pourra remplacer `fichiers.rs` plus tard.
- `src-tauri/src/calendar/` : échéances de l'agenda Google « SchoolDashboard », derrière le
  trait `Agenda`. On garde la balise de la V1 sur la première ligne de la description ; les
  événements `type=examen` et `type=remise` (TP, labo, projet d'équipe) sont les échéances.
  `api_google.rs` trouve l'agenda par son nom et lit ses événements à partir d'hier
  (commande `echeances_schooldashboard`). Les tests passent par une réponse écrite à la main
  (`tests/donnees-agenda/`).
- `src-tauri/src/google/` : connexion à Google. `oauth.rs` fait le flux OAuth d'une app de
  bureau (le navigateur s'ouvre, Google renvoie un code à une écoute locale `127.0.0.1`, avec
  PKCE) ; `coffre.rs` garde le jeton dans le trousseau du système, jamais dans un fichier.
  `jeton_d_acces_app` donne un jeton valide (rafraîchi au besoin) aux tâches qui liront
  l'agenda. Portées demandées : liste des agendas (lecture) et événements (lecture et écriture).
  Commandes `etat_google`, `connecter_google`, `deconnecter_google` (révoque aussi le jeton).
- `src-tauri/src/vagues/` : la page « Session ». `modele.rs` est ce qui est gardé (clé `plan` de
  `reglages.json`), `calcul.rs` répartit le travail restant en semaines puis en journées,
  `suivi.rs` suit les échéances, LearnHarness et les journées qui passent, `actions.rs` applique
  les gestes, `vue.rs` prépare ce que l'écran reçoit, `aide.rs` parle à Claude. L'écran demande un
  aperçu (`essayer_action`) pendant un geste, puis `agir` ; `annuler_action` revient en arrière.
  `tests/donnees-vagues/` compare le calcul à celui de la maquette validée.
- `src-tauri/src/priorities.rs` : les heures d'école par semaine et l'urgence d'un travail, pour
  l'ordre des lignes du jour.
- `src-tauri/src/organiser/` : la page « Organiser ». `mod.rs` garde les documents, les
  propositions et les échéances gardées dans l'app (`organiser.json`), et fait tourner la file
  d'analyse dans un fil à part. `claude.rs` cache Claude Code derrière le trait `Analyseur` :
  consigne en français, `--allowedTools Read`, résultat JSON vérifié (vraies dates, poids 0–100).
  Les tests passent par un faux analyseur et un faux script `claude`.
- `src-tauri/src/settings.rs` : fichier de réglages local, `reglages.json` dans le dossier de
  config de l'app (`~/.config/ca.k86td.dashboard-etude/` sous Linux) : heures d'école par semaine,
  dossier LearnHarness et plan de la session. Un fichier d'avant se lit toujours. Fichier absent = valeurs par défaut. Panneau « Réglages » sous l'écran
  (commandes `reglages` et `enregistrer_reglages`).

## Balise des échéances dans SchoolDashboard

Comme en V1, plus trois clés facultatives :

```
[sd] type=examen cours=MAT-1900 echeance=MAT-1900/partiel2 poids=25 effort=10 chapitres=c4,c5
----
Texte libre.
```

- `poids` : % de la note (`25` ou `25%`).
- `effort` : heures estimées (`10`, `10h` ou `2,5`).
- `chapitres` : chapitres couverts par un examen ; sans liste, tout le cours.

Une échéance de la V1 sans ces clés est lue quand même, sans poids ni effort.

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
