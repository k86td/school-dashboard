# Dashboard scolaire — document de conception

> Statut : v1 (1er décembre 2026), méthode de révision ajoutée (§5.3), projets et tâches construits (§10). Conception validée par Tristan ; la V1 est construite dans `src/`.
> Les points marqués **[HYPOTHÈSE]** sont des choix par défaut qui n'ont pas été confirmés.

## 1. But

Un dashboard personnel, publié comme **artifact Claude**, pour organiser la session :
cours, dates d'examen, plan d'étude, time-blocks d'étude et de TP/projet, remises.
Claude planifie les blocs d'étude et les **replanifie** selon l'avancement réel.

Hors portée :

- Les examens de pratique (restent dans LearnHarness). Ici, un examen n'est qu'une date et une liste de chapitres.
- L'ancien artifact d'étude (V1 test) : aucun code réutilisé. Seul son flow de « décorticage » des objectifs d'un chapitre sert d’inspiration (§3.6, généralisé à toute source).

## 2. Vue d'ensemble

```
┌──────────────────────── Claude (conversations) ────────────────────────┐
│  Revue quotidienne planifiée (tâche récurrente)                        │
│  • lit l'agenda + la base de l'artifact • propose un diff • l'applique │
└───────────┬───────────────────────────────────────────┬────────────────┘
            │ connecteur Google Calendar                │ ArtifactData (read/write)
            ▼                                           ▼
┌──────────────────────────┐              ┌──────────────────────────────┐
│ Google Agenda dédié       │◄── mcp ─────│ Artifact « Études »           │
│ « SchoolDashboard »    │   (lecture, │ • vue semaine (principale)    │
│ événements datés + balise │   écriture  │ • cours / chapitres / objectifs│
└──────────────────────────┘   légère)   │ • base db : cours, objectifs  │
                                          └──────────────▲───────────────┘
                                                         │ publication manuelle après merge
                                          ┌──────────────┴───────────────┐
                                          │ GitHub k86td/school-dashboard │
                                          │ (source de vérité du code)    │
                                          └──────────────────────────────┘
```

Deux magasins, chacun avec un rôle clair :

| Donnée | Où | Pourquoi |
|---|---|---|
| Événements datés : examens, remises, labos, blocs d'étude, blocs TP/projet | Google Agenda dédié | Visible sur le téléphone, rappels natifs, Claude le lit et l'écrit via le connecteur |
| Cours, chapitres, objectifs, statut de maîtrise, journal des revues | Base `db` de l'artifact | Données structurées, pas de sens dans un agenda |

Le lien entre les deux passe par des identifiants (`cours=MAT-1900`, `obj=MAT-1900/c5/o3`) écrits dans la balise de l'événement.

## 3. Interface

Le style reproduit l'interface sombre de Claude : fond `#1f1e1d`, barre latérale plus foncée,
cartes `#262624`, accent terre cuite `#d97757`, titres en serif, corps en sans-serif, identifiants en mono.
Les maquettes sont des pages HTML statiques dans [`docs/maquettes/`](maquettes/)
(`python3 docs/maquettes/build.py` régénère les pages à partir des `*.src.html`).

Mise en page : toutes les pages occupent toute la largeur disponible (pas de colonne centrée à largeur fixe), sauf la conversation de revue qui suit la mise en page de Claude.

Couleur par **type** d'événement (le cours est une étiquette mono) :

| Type | Couleur |
|---|---|
| Examen | rouge `#e06c63` |
| Remise | ambre `#e3a645` |
| Labo | vert `#4fb39c` |
| Étude | terre cuite `#d97757` (accent Claude) |
| TP / projet | violet `#8b84e6` |

### 3.1 Vue semaine (principale)

![Vue semaine](captures/semaine.png)

- Grille lundi → dimanche, 8 h → minuit (la grille défile), ligne « maintenant » sur la journée en cours.
- Rangée « journée » en haut pour les remises (échéance à 23 h 59).
- Bloc sélectionné : contour accent.
- **États d'un bloc d'étude** (les autres types restent pleins) :

  | État | Rendu |
  |---|---|
  | Planifié | « vide » : fond transparent, contour pointillé |
  | Complété | rempli, bordure gauche pleine, ✓ |
  | Partiel | rempli jusqu'à la proportion faite (ex. 67 %), le reste reste pointillé |
  | Dépassé | rempli, et le bloc s'allonge jusqu'à l'heure de fin réelle avec une zone hachurée « +30 min » |

- **Clic sur un bloc d'étude** : un popover « Comment ça s'est passé ? » avec trois choix (Complété, Partiel, Dépassé), l'heure de fin réelle (pour Partiel et Dépassé), **une note pour toute la séance** (Raté, Difficile, Correct, Facile) et un commentaire libre facultatif. Les objectifs de la séance sont listés pour rappel, sans case à cocher : on ne note jamais un objectif seul (trop précis pour s'en souvenir après coup). « Enregistrer » met à jour l'événement (balise `statut`, `fin`, `note`), écrit la séance dans la base (`seances`) et la dernière pratique des objectifs visés. C'est optionnel : si rien n'est saisi, la revue avec Claude le demande. La méthode qui exploite ces notes est au §5.3.
- Panneau de droite (comme le panneau « Threads » de Claude) : détails du bloc, objectifs visés et progression du chapitre. La balise technique de l'événement n'est jamais affichée.
- Onglets Semaine / Jour / Liste : seule la semaine est prévue en V1 **[HYPOTHÈSE]**. Remplacé par la vue Calendrier (Jour / Semaine / Mois / Agenda), voir §11.

### 3.2 Cours et objectifs

#### Aperçu de tous les cours

![Aperçu des cours](captures/apercu.png)

- Entrée « Cours et objectifs » de la barre latérale : une colonne par cours de la session, en pleine largeur.
- Pour chaque cours : progression globale, prochaines échéances (en rouge si moins de 3 jours), heures planifiées et faites cette semaine, chapitres avec leur dernière pratique, et « À revoir » : les objectifs au plus grand risque d'oubli × poids (§5.3).
- « Ouvrir le cours » (ou clic sur un sigle dans la barre latérale) mène à la page du cours.

#### Page d'un cours

![Page d'un cours](captures/cours.png)

- Une page par cours : ses échéances (date, type, progression), puis chapitres dépliables.
- **Échéance** = tout jalon daté d'un cours : examen, remise de TP, de projet ou de labo. Un examen couvre des chapitres (progression = objectifs maîtrisés) ; une remise a un effort estimé (progression = heures de TP/projet faites).
- Chaque objectif a un statut (À faire / En cours / Maîtrisé) et le prochain bloc qui le vise.
- **Dernière pratique** : chaque objectif affiche depuis quand il n'a pas été travaillé (« hier », « il y a 5 j », « jamais »), et chaque chapitre affiche sa pratique la plus récente. Au-delà de 14 jours, la date passe en ambre pour signaler un sujet qui risque d'être oublié **[HYPOTHÈSE : seuil]**.
- Source de la date : la fin du dernier bloc d'étude marqué complété, partiel ou dépassé dont la balise vise l'objectif. Une pratique faite ailleurs (ex. LearnHarness) compte seulement si Tristan la mentionne en revue **[HYPOTHÈSE]**.
- Un seul bouton « + Connaissances » : on y importe un PDF ou du texte, Claude le découpe en chapitres et en tire les objectifs (§3.6).
- « + Échéance » ajoute une échéance de n'importe quel type : type, titre, date, puis chapitres couverts (examen) ou effort estimé (remise).

### 3.3 Revue avec Claude (dans Claude, pas dans l'artifact)

![Revue quotidienne](captures/revue.png)

La mise à jour se fait dans une **conversation récurrente** avec Claude, chaque jour ou aux deux jours
(pas de check-in après chaque session). Déroulement :

1. Claude résume les blocs **déjà marqués** dans le dashboard (complet, partiel, dépassé) sans les redemander.
2. Il pose la question seulement pour les blocs non marqués, et demande les indisponibilités à venir.
3. Il fait le point sur ce qui pèse : échéance la plus proche, objectifs restants, connaissances ajoutées depuis la dernière revue, sujets « À revoir ».
4. Il propose un **diff** (MAJ / AJOUT / DÉPLACE / RETIRE) : blocs d'étude pour les examens, blocs TP/projet pour les remises, courts rappels pour les sujets « À revoir ».
5. Il l'applique à l'agenda `SchoolDashboard` et à la base après accord.

Fonctionnement technique :

- C'est une **tâche planifiée** (déclencheur récurrent) qui ouvre chaque soir un thread Claude normal dans ce projet. Ce n'est pas un composant : aucun style ni code personnalisé.
- Claude lit l'agenda avec le connecteur Google Calendar et la base du dashboard avec `ArtifactData`, puis écrit avec les mêmes outils.
- Le rendu est du Markdown standard (texte, listes, tableau du diff) et l'accord se donne par une carte de décision du thread ou par une réponse écrite. La maquette montre ce rendu réel.
- Heure et fréquence de la tâche : à choisir (voir §9).

### 3.4 Échéances

![Échéances](captures/echeances.png)

- Toutes les échéances de tous les cours, en ordre chronologique, groupées par période (cette semaine, semaine prochaine, fin de session). Les passées sont masquées par défaut.
- Filtres par type (examen, remise TP, projet, labo) et par cours.
- Chaque ligne : date, type (couleur), titre, cours, préparation (objectifs maîtrisés pour un examen, heures faites sur l'effort estimé pour une remise) et un indicateur calculé :

  | Indicateur | Règle **[HYPOTHÈSE : seuils]** |
  |---|---|
  | En bonne voie | travail planifié ≥ travail restant |
  | Serré | planifié couvre 75 à 100 % du restant |
  | À risque | planifié < 75 % du restant, à moins de 7 jours |
  | À planifier | aucun bloc planifié encore |

- Clic sur une ligne : panneau de droite avec la préparation détaillée, les chapitres couverts, les blocs prévus, et les liens « Voir la semaine » et « Ouvrir le cours ».
- « + Échéance » : type, cours, titre, date et heure, puis chapitres couverts (examen) ou effort estimé (remise). L'échéance est écrite dans l'agenda et dans la base.

### 3.5 Navigation

```mermaid
flowchart LR
  S[Semaine] -- clic sur un bloc --> D[Panneau détails]
  D -- « Voir le chapitre » --> C[Page d'un cours]
  N[Barre latérale] --> S & O[Cours et objectifs] & E[Échéances]
  O -- « Ouvrir le cours » --> C
  N -- clic sur un sigle --> C
  O -- « + Connaissances » --> A
  C -- « + Connaissances » --> A[Ajout de connaissances]
  C -- « + Échéance » --> X[Ajout d'échéance]
  E -- clic sur une échéance --> S
```

| Écran | Rôle | Ce qu'on y fait |
|---|---|---|
| Semaine | Écran d'accueil, « quoi faire quand » | Naviguer entre les semaines, ouvrir un bloc |
| Panneau détails | Contexte d'un bloc | Voir les objectifs visés, aller au chapitre |
| Cours et objectifs | Aperçu de tous les cours | Repérer l'échéance la plus proche et les sujets à revoir, ouvrir un cours |
| Page d'un cours | Contenu d'un cours | Voir échéances et chapitres, cocher un objectif maîtrisé, ajouter des connaissances ou une échéance |
| Échéances | Liste chronologique de toutes les échéances, tous cours confondus | Ajouter une échéance, sauter à la semaine ou au cours concerné |
| Revue (dans Claude) | Mise à jour et replanification | Raconter l'avancement, valider le diff |

Principe de partage des rôles **[HYPOTHÈSE]** : le dashboard sert à **consulter** et à saisir des faits (chapitres, objectifs, échéances, état d'un bloc d'étude) ; la **planification** (placer, déplacer, retirer des blocs) passe uniquement par la revue avec Claude, qui part des états déjà saisis. Aucun bouton « déplacer un bloc » dans la page en V1.

Exception demandée par Tristan (1er décembre 2026) : la vue semaine a une zone « Demander à Claude… » pour les modifications rapides. Claude propose des changements (AJOUT, DÉPLACE, RENOMME, RETIRE) sur la semaine affichée, la page les affiche et ne les écrit dans l'agenda qu'après un clic sur « Appliquer ». Seuls les événements portant une balise `[sd]` peuvent être déplacés, renommés ou retirés.

### 3.6 Flow « Ajouter des connaissances »

![Ajout de connaissances](captures/connaissances.png)

Un seul point d'entrée pour ajouter de la matière à étudier. **V1 : PDF et texte collé seulement.** Site web et livre viendront plus tard (ils passeraient par une conversation avec Claude, car la page ne peut pas lire un site).

1. **Source** : un PDF (notes, diapos, énoncé) ou du texte collé.
2. **Découpage** : Claude repère les chapitres couverts par la source, avec leurs pages. Un PDF peut donc alimenter **plusieurs chapitres**, existants ou nouveaux. Chaque section a un bouton « Changer » pour la rattacher ailleurs.
3. **Objectifs** : pour chaque chapitre, Claude propose des objectifs pondérés (1 ≈ 30 min) et marque les doublons d'objectifs déjà présents (décochés). Tristan coche, retire, modifie, ou demande un ajustement en texte libre.
4. **Échéances** : choisir les échéances qui couvrent ces chapitres (pré-coché selon la date).
5. Enregistrement : chapitres et objectifs dans la base, chaque objectif lié à sa source et à ses pages. Les blocs d'étude seront placés à la prochaine revue.

Traitement technique :

| Source | Traitement |
|---|---|
| Texte collé | Envoyé tel quel à Claude via `sample` |
| PDF | Texte extrait dans la page avec pdf.js (cdnjs), page par page. Un premier appel `sample` reçoit la table des matières ou les titres pour proposer le découpage ; puis un appel par chapitre pour les objectifs, afin de rester dans les limites d'un appel. Le fichier est gardé avec `assets` pour pouvoir le rouvrir. |

PDF scanné (sans texte) : non pris en charge en V1 **[HYPOTHÈSE]** ; la page le signale et propose le texte collé.

## 4. Modèle de données

### 4.1 Événement Google Agenda

Le titre reste lisible pour un humain ; la **première ligne de la description** porte une balise machine,
séparée du texte libre par `----` :

```
Titre       : Ch. 5 Séries de Fourier
Description :
[sd] type=etude cours=MAT-1900 obj=MAT-1900/c5/o3,o4 statut=planifie
----
Séries de Fourier : coefficients, Parseval.
```

| Clé | Valeurs | Requis |
|---|---|---|
| `type` | `examen`, `remise`, `labo`, `etude`, `tp` | oui |
| `cours` | sigle, ex. `MAT-1900` | oui |
| `obj` | ids d'objectifs visés (blocs d'étude) | non |
| `echeance` | id de l'échéance préparée, ex. `MAT-1900/partiel2` | non |
| `statut` | `planifie`, `complet`, `partiel`, `depasse`, `manque` | blocs seulement |
| `fin` | heure de fin réelle, ex. `fin=19:30` (partiel, dépassé, ou complété plus tôt que prévu) | non |
| `note` | note de la séance : `rate`, `difficile`, `correct`, `facile` (blocs d'étude marqués) | non |
| `projet`, `tache` | bloc de tâche (`type=tp`) : id du projet et partie locale de l'id de la tâche (`projet=tp2 tache=lexer` → document `taches/tp2__lexer`) | non |
| `tag` | id du tag, pour un bloc de tâche d'un projet sans cours (`cours` est alors absent) | non |

Règles :

- Un événement **sans** balise `[sd]` est affiché en gris « autre » et n'est jamais modifié par Claude.
- La balise est en texte brut (la description accepte du HTML, mais on l'évite pour que l'analyse reste simple).
- `colorId` de Google est réglé selon le type, pour que l'agenda reste lisible hors du dashboard **[HYPOTHÈSE]**.

### 4.2 Base de l'artifact (`db`)

Collections plates (une requête par collection, simple à lire pour Claude avec `ArtifactData`) :

```
cours/{sigle}                 { nom, couleur, session, debutSession?, ordre }
chapitres/{sigle__c5}         { cours, num, titre, ordre }
objectifs/{sigle__c5__o3}     { cours, chapitre: "c5", texte, statut: afaire|encours|maitrise,
                                poids, dernierePratique, source, pages?, maj }
echeances/{sigle__id}         { cours, type: examen|tp|projet|labo, titre, date: "AAAA-MM-JJ",
                                heure?, chapitres?: ["c4","c5"], effortHeures?, eventId? }
sources/{id}                  { cours, type: pdf|texte, titre, assetId?, pages?, chapitres }
seances/{eventId}             { cours, obj: [ids de document], echeance?, statut, date (fin réelle),
                                minutes, note: rate|difficile|correct|facile|null, commentaire?, titre }
revues/{date}                 { resume, diff: [...], appliquee: bool }
```

- Les ids de balise s'écrivent avec `/` (`MAT-1900/c5/o3`), les ids de document avec `__` (`MAT-1900__c5__o3`), car `/` sépare les segments d'un chemin de la base.
- Une échéance d'examen sans `chapitres` couvre tout le cours.
- `seances` garde l'historique des blocs marqués avec leur note, pour estimer chaque objectif sans relire l'agenda (§5.3). Le document porte l'id de l'événement ; « Effacer l'état » le supprime.
- `dernierePratique` est mise à jour quand un bloc est marqué (popover ou revue), pour éviter de relire tout l'historique de l'agenda.
- Les documents sont écrits par Claude (via `ArtifactData`) et par la page (changement de statut d'un objectif).
- Accès : seul Tristan utilise l'artifact ; règles par défaut (`write: owner`) **[HYPOTHÈSE]**.
- Pas de données de seed codées dans la page : la base est remplie après publication.

## 5. Planification

### 5.1 Placement initial

Entrées : échéances à venir, objectifs non maîtrisés des chapitres couverts, créneaux libres de l'agenda principal
et de l'agenda dédié, préférences (heures d'étude, durée max d'un bloc).

Heuristique proposée **[HYPOTHÈSE, à ajuster]** :

1. Pour chaque échéance, estimer la charge restante : pour un examen, Σ poids des objectifs non maîtrisés (1 poids ≈ 30 min) ; pour une remise, effort estimé moins les heures de TP/projet déjà faites.
2. Répartir la charge à rebours depuis l'échéance (blocs d'étude pour un examen, blocs TP/projet pour une remise), en gardant la veille d'un examen pour une révision globale.
3. Blocs de 60 à 120 min, au plus 2 blocs d'étude par jour, pas d'étude par-dessus un labo ou un TP.
4. Intercaler les cours pour éviter 3 blocs du même cours d'affilée.

### 5.2 Replanification dynamique

À chaque revue, Claude compare le plan à ce que Tristan raconte :

| Situation | Action |
|---|---|
| Bloc fini tôt | `statut=complet`, `fin=…`, temps libéré disponible pour un objectif en retard |
| Bloc dépassé | `statut=depasse`, `fin=…` ; Claude ajuste l'estimation des poids de ce cours à la hausse |
| Bloc incomplet ou coupé | `statut=partiel`, objectifs restants reportés dans un nouveau bloc |
| Bloc manqué | `statut=manque`, charge remise dans le pool, replacée avant l'échéance |
| Indisponibilité annoncée | blocs du créneau déplacés (`DÉPLACE`) |
| Échéance trop proche pour la charge | Claude le signale et propose de prioriser par poids |

Claude **propose** toujours le diff avant de l'appliquer.

### 5.3 Méthode de révision : prioriser quand on ne peut pas tout revoir

Décidée avec Tristan le 1er décembre 2026. Il n'y a jamais assez de temps pour tout repratiquer avant un examen ; la méthode choisit quoi revoir, dans l'esprit de la répétition espacée. Code : `src/app/revision.js`.

**Signal : une note par séance.** Après un bloc d'étude, Tristan donne une note à la séance entière (Raté, Difficile, Correct, Facile = 0, ⅓, ⅔, 1) et, s'il veut, un commentaire. Pas de note par objectif, pas d'étiquette « le prof a insisté » : un besoin particulier se règle en modifiant le chapitre ou ses objectifs.

**Maîtrise estimée d'un objectif** (0 à 1) : moyenne pondérée des notes des séances qui le couvrent.

- Poids d'une note = récence × ciblage = 0,5^(âge en jours / 14) × 1 / (nombre d'objectifs de la séance).
- Exemple : séance A (objectifs 1, 2, 3) notée Difficile, puis séance B (objectif 2 seul) notée Facile. Les trois objectifs partent « difficiles » ; l'objectif 2 remonte nettement, car B est plus récente et trois fois plus ciblée.
- Le statut coché dans la page sert d'a priori léger (maîtrisé 0,8, en cours 0,4, poids 0,25).
- Affichage : fragile (< 0,25), à consolider, correcte, solide (≥ 0,75), seulement s'il existe au moins une séance notée.

**Risque d'oubli** = 1 − maîtrise × e^(−t / S), où t = jours depuis la dernière pratique et S (stabilité, jours) = 2 × (1 + 9 × maîtrise) × (1 + 0,3 × (séances − 1)). Jamais pratiqué : 1. Un objectif raté hier reste à risque élevé ; un objectif su il y a un mois remonte doucement.

**Priorité** = poids de l'objectif × risque d'oubli, pour les objectifs des chapitres couverts par l'examen (tout le cours si aucun chapitre n'est indiqué).

![Note de séance](captures/revision/note-seance.png)

![Plan de révision](captures/revision/plan.png)

**Plan d'un examen** (panneau d'une échéance, carte « Plan de révision ») :

1. Temps disponible = durée des blocs d'étude planifiés du cours avant l'examen (qui préparent cet examen ou aucune échéance).
2. Besoin d'un objectif = poids × 30 min, divisé par deux s'il est maîtrisé (coché ou estimé solide) : le revoir coûte moins que l'apprendre.
3. Si le besoin dépasse le disponible, on coupe dans cet ordre, choisi par Tristan : **d'abord les objectifs maîtrisés** (le moins prioritaire en premier), **puis ceux des chapitres les plus anciens**. **[HYPOTHÈSE : « plus anciens » = chapitres les plus tôt dans le cours]**
4. Le reste est listé par priorité décroissante ; les objectifs coupés restent visibles sous « Laissés de côté faute de temps », avec la raison.
5. « Répartir dans les blocs » propose de remplir les blocs planifiés, du plus prioritaire vers le premier bloc ; rien n'est écrit dans l'agenda avant « Appliquer ».

Usage par Claude : la zone « Demander à Claude » reçoit la priorité de chaque objectif et le drapeau « laissé de côté », et choisit les objectifs d'un bloc par priorité. La revue planifiée lit `seances` et applique la même méthode pour placer les blocs.

Hors portée pour l'instant : un arbre de dépendances entre objectifs et concepts (but éventuel).

**[HYPOTHÈSE : constantes]** demi-vie 14 j, seuil « solide » 0,75, stabilité de base 2 j : à ajuster à l'usage.

## 6. Capacités réelles vérifiées (contrat d'artifact 0.2.99)

| Besoin | Capacité | Constat |
|---|---|---|
| Lire/écrire Google Agenda depuis la page | `mcp` avec `server: "Google Calendar"` | Possible. Outils déclarés : `list_calendars`, `list_events`, `create_event`, `update_event`, `delete_event` (ce dernier seulement pour « Demander à Claude »). Appels faits avec les identifiants du visiteur, après son consentement. |
| Afficher la semaine | `mcp.watchTool("Google Calendar","list_events",{calendarId, startTime, endTime})` | Cache rejoué puis rafraîchi ; `list_events` filtre par agenda et par texte (`fullText`). |
| Marquer l'état d'un bloc | `mcp.callTool("Google Calendar","update_event",{calendarId, eventId, description})` | Réécrit seulement la ligne `[sd]` de la description ; l'heure de fin planifiée ne change pas. |
| Cours / objectifs | `db` (+ `user`) | Documents partagés, lus et écrits par Claude via `ArtifactData`. |
| Demander à Claude depuis la page | `sample` | Possible mais sans mémoire ; utilisé seulement dans l'ajout de connaissances (§3.6). |
| Revue récurrente | tâche planifiée Claude | Hors artifact : conversation planifiée chaque jour ou aux deux jours. |

Contraintes à retenir :

- **Pas de création d'agenda par le connecteur** : aucun outil `create_calendar`. Tristan crée l'agenda « SchoolDashboard » une fois dans Google Agenda, puis le masque ; l'artifact le retrouve par son nom via `list_calendars`.
- **Agenda masqué** : vérifié le 1er décembre 2026, l'agenda `SchoolDashboard` (fuseau America/Toronto) est bien retourné par `list_calendars`. L'artifact le retrouve par son nom, puis utilise son id.
- **Fuseau horaire** : les outils prennent des heures locales sans décalage ; le serveur résout le fuseau de l'utilisateur.
- **Consentement** : le premier appel au connecteur depuis la page affiche une demande d'autorisation ; la page doit s'afficher (vide, avec un message) si elle est refusée.
- **Valeurs externes** : titres et descriptions d'événements sont insérés via `textContent`, jamais comme HTML.
- **Pas de synchro GitHub → artifact** : après un merge, Claude publie les fichiers du dépôt comme nouvelle version du **même** artifact (même URL), en conservant les capacités déclarées.

## 7. Structure du dépôt (proposée)

```
docs/                DESIGN.md, maquettes/, captures/
src/index.html       page de l'artifact
src/style.css        styles
src/app/*.js         modules ES : balise, dates, calculs, agenda (mcp), base (db)
src/app/views/*.js   Semaine, Cours, Échéances, formulaires, Connaissances
tests/               tests Node (balise, calculs, dates)
dev/                 aperçu local avec données d'exemple (simulation de window.claude)
```

Pas d'étape de build : `src/` est publié tel quel (page + fichiers `style.css` et `app/**`).

## 8. Étapes proposées

1. Valider ce document (et les hypothèses).
2. Tristan crée l'agenda dédié et le masque.
3. V1 : vue semaine en lecture seule depuis l'agenda + panneau de détails.
4. Base `db` : cours, chapitres, objectifs ; page Cours.
5. Première revue planifiée : placement initial des blocs, puis replanification.

## 9. Questions ouvertes

- Heures d'étude préférées et durée max d'un bloc ?
- Revue chaque jour ou aux deux jours, et à quelle heure ?
- Les séances de cours magistral doivent-elles apparaître dans la vue semaine (actuellement non) ?
- Les cours, sigles et événements des maquettes sont des **exemples** : quelle est la vraie liste de cours de la session ?

## 10. Projets et tâches

Maquettes validées par Tristan le 1er décembre 2026 : [`projets`](maquettes/projets.html), [`projet`](maquettes/projet.html), [`planifier`](maquettes/planifier.html), [`estimations`](maquettes/estimations.html) (captures dans [`captures/projets/`](captures/projets/)).
Principe : simple et convivial ; tout se fait à la main, Claude a les mêmes outils.

### 10.1 Projets

![Liste des projets](captures/projets/liste-projets.png)

- Un projet est **soit lié à un cours** (il est alors scolaire et prend la couleur du cours), **soit classé par un tag libre** créé par l'utilisateur (Perso, Maison…). Rien n'est codé en dur.
- La page « Projets » groupe les cartes par cours / tag ; les filtres se construisent à partir des tags existants (« + Tag » en ajoute un).
- Une carte montre : cours ou tag, échéance (optionnelle), progression, temps restant, puce grise « N en attente », prochain bloc, membres. Les projets terminés sont repliés en bas.

### 10.2 Page d'un projet et tâches

![Page d'un projet](captures/projets/projet.png)

- En-tête : échéance, barre de progression, tâches faites / total, réel et restant, membres.
- Liste des tâches : état, nom, responsable, estimé, réel, prochain bloc. Les sous-tâches (cases à cocher) s'affichent sous la tâche.
- **Responsable** : moi par défaut, ou un simple nom libre (Julie, Marc). C'est Tristan qui coche l'avancement des autres. Une tâche d'une autre personne affiche « pas à toi » dans la colonne Planifié.
- **Dépendances** : une tâche reste en attente tant qu'une dépendance n'est pas terminée. Affichage **discret** : cercle pointillé gris et ligne grise « ↳ Lexer · toi » (tâche attendue · personne). Pas d'encadré « ce qui bloque », pas de cadenas.
- Panneau droit (titre simple, sans look de bouton quand il n'y a qu'un onglet) : responsable, catégorie, durée estimée / réelle avec la durée corrigée par l'écart (§10.4), sous-tâches, dépendances (attend / débloque), blocs (fait / planifié ; une tâche peut avoir plusieurs blocs).
- « Marquer terminée » ferme la tâche au complet (sous-tâches comprises) et libère celles qui l'attendaient.

### 10.3 Planifier un bloc de tâche

![Planifier un bloc](captures/projets/planifier-bloc.png)

- « Planifier un bloc » ouvre la semaine en mode placement : une bande en haut rappelle la tâche et la durée, avec « Annuler » (Échap).
- Un **bloc fantôme** pointillé violet, avec une ombre (il « flotte »), suit la souris ; il est dimensionné au temps restant corrigé par l'écart. Un clic le pose, puis on l'étire ou le déplace comme les autres blocs (glisser existe déjà).
- Panneau « Nouveau bloc » : durée (− / +), sous-tâches visées (optionnel), blocs déjà planifiés.
- Le bloc reste lié à la tâche ; une fois fait, on indique la fin réelle et son temps s'ajoute au réel de la tâche.
- Le sélecteur de vues est conçu au §11 (Calendrier : Jour / Semaine / Mois / Agenda).

### 10.4 Estimations : écart prévu / réel

![Estimations](captures/projets/estimations.png)

- Un écart par **catégorie** = cours ou tag, calculé sur tous les blocs terminés (étude et tâches) : ratio réel / prévu.
- Les blocs récents pèsent plus (moyenne pondérée exponentielle **[HYPOTHÈSE : demi-vie de 5 blocs, sur les 14 derniers]**), pour refléter l'amélioration.
- Sous 4 blocs, pas d'écart (0 %), affiché « Pas encore assez de blocs ».
- Page « Estimations » : écart par catégorie avec barre centrée (orange = plus long, vert = plus court) ; détail à droite : effet (« 2 h prévues → 2 h 30 planifiées »), derniers blocs, **ajustement manuel** qui remplace le calcul jusqu'au retour au calcul.
- L'écart sert à proposer la durée d'un nouveau bloc (placement manuel ou par Claude).

### 10.5 Données (proposées)

Balise des blocs de tâche dans l'agenda : `[sd] type=tp projet=… tache=… statut=… fin=…` (`cours` seulement si le projet est lié à un cours, sinon `tag=…`).

```
projets/{id}          { titre, cours? | tag?, echeance?: "AAAA-MM-JJ", membres: [noms], statut: actif|termine, ordre }
tags/{id}             { nom }
taches/{projet__id}   { projet, titre, responsable: "moi" | nom, estimeMin, statut: afaire|encours|terminee,
                        sousTaches: [{ texte, fait }], dependances: [ids de tâches], ordre }
seances/{eventId}     (existant) + prevuMin, tache?, projet?, tag? — sert aussi au calcul de l'écart
ecarts/{categorie}    { manuel?: nombre en % }  // seule la valeur manuelle est stockée ; le calcul se refait
```

Construit tel quel (1er décembre 2026), avec ces précisions :

- Ids : projet = titre en slug (`tp2-parseur-json`), tâche = `{projet}__{slug}`, tag = nom en slug. Catégorie d'écart = sigle du cours, ou `tag__{id}` pour un tag. `manuel: 25` veut dire +25 %.
- `taches` a aussi `horsBlocsMin?` : temps fait sans bloc dans l'agenda (ex. le travail de Julie), saisi dans le tiroir de la tâche.
- « En attente » se déduit des dépendances (pas stocké). « En cours » s'affiche aussi dès qu'il y a du réel ou une sous-tâche cochée.
- Réel d'une tâche = minutes de ses séances + `horsBlocsMin`. Restant = estimé − réel (jamais sous 0).
- Écart : seuls les blocs **complétés** ou **dépassés** avec `prevuMin` comptent ; un bloc partiel (arrêté avant la fin) n'est pas un signal de vitesse. Le popover permet maintenant d'indiquer « Fini à » plus tôt sur un bloc complété, ce qui donne les écarts négatifs. Les séances enregistrées avant cette version n'ont pas `prevuMin` et ne comptent pas.
- Placer un bloc crée un événement `[sd] type=tp statut=planifie projet=… tache=…` (+ `cours=` ou `tag=`) ; les sous-tâches visées vont dans la note de l'événement.
- Claude fait les mêmes opérations avec `ArtifactData` (collections ci-dessus) et le connecteur Google Calendar (balise ci-dessus).

### 10.6 Questions ouvertes

- Les tâches perso sans cours ni échéance doivent-elles apparaître dans la revue avec Claude ?
- Demi-vie et seuil de l'écart (5 blocs, 4 minimum) : à confirmer à l'usage.

## 11. Vue Calendrier et barre latérale

Maquettes validées par Tristan le 1er décembre 2026 (soir) : [`calendrier-semaine`](maquettes/calendrier-semaine.html), [`calendrier-semaine-planifier`](maquettes/calendrier-semaine-planifier.html), [`calendrier-jour`](maquettes/calendrier-jour.html), [`calendrier-mois`](maquettes/calendrier-mois.html), [`calendrier-agenda`](maquettes/calendrier-agenda.html) (captures dans [`captures/calendrier/`](captures/calendrier/)). La barre latérale de toutes les maquettes suit maintenant le §11.7.

### 11.1 Nom et sélecteur

- L'écran « Semaine » devient **Calendrier** (barre latérale et route).
- Sélecteur en haut à droite : **Jour / Semaine / Mois / Agenda**, avec ‹ Aujourd'hui › pour naviguer dans l'échelle choisie. Le dernier choix est mémorisé (préférence locale) **[HYPOTHÈSE]**.
- Mêmes couleurs et mêmes états de blocs partout : étude en terre cuite (pointillé = planifié), tâche en violet (pointillé = planifié), examens, remises, labos pleins. La légende dit « Tâche / projet ».
- Clic sur un bloc = panneau Détails à droite, dans toutes les vues.

### 11.2 Semaine

![Calendrier, semaine](captures/calendrier/semaine.png)

Identique à la vue semaine actuelle (§3.1), avec le nouveau sélecteur.

![Cette semaine : à planifier](captures/calendrier/semaine-a-planifier.png)

L'onglet **Cette semaine** du panneau droit devient l'aide à la planification (même composant que la colonne de la vue Jour, §11.3) : total de la semaine (étude planifiée, faite, tâches), prochaines échéances avec l'étude à planifier, tâches à planifier. « Planifier » ouvre le mode placement du §10.3.

### 11.3 Jour

![Calendrier, jour](captures/calendrier/jour.png)

- La journée occupe la partie gauche ; les blocs y prennent toute la largeur (pas de grand vide, pas de très longs rectangles). Une heure = 54 px au lieu de 46.
- Chaque bloc montre en plus ses objectifs (étude) ou sous-tâches (tâche) : ● fait, ○ à faire ; un bloc d'étude fait affiche sa note.
- En haut à droite de la légende : total du jour (prévu, fait).
- **Colonne droite** : 
  - *Prochaines échéances* (7 jours). Un examen se déplie : barre de préparation et **étude à planifier par chapitre** (temps restant, déjà planifié, dernière pratique), chaque ligne avec « Planifier ». Un chapitre entièrement planifié reste en gris.
  - *Tâches à planifier* : tâches avec du temps restant non planifié, avec « Planifier ».

### 11.4 Mois

![Calendrier, mois](captures/calendrier/mois.png)

- Grille 7 colonnes × 5 ou 6 semaines. Une case ne liste pas les blocs : seulement examens et remises (pastilles), labos (une ligne avec un point), et une **barre de charge** (orange = étude, violet = tâches) avec le total d'heures.
- Jour courant : numéro dans une pastille accent. Après la fin de session : cases hachurées (« hors session »).
- Clic sur une case : le panneau droit liste les blocs du jour, avec « Ouvrir la journée » (vue Jour).

### 11.5 Agenda

![Calendrier, agenda](captures/calendrier/agenda.png)

- Liste continue à partir d'aujourd'hui, groupée par jour : heure, type (carré plein ou pointillé = planifié), titre, sigle, état à droite (✓ fini, « planifié », local, « avec Julie »).
- Examens et remises en gras ; ligne orange à l'heure actuelle.
- Filtre Tout / Échéances / Blocs.

### 11.6 « À planifier » : calculs et ordre

- **Tâche** : à planifier = estimé corrigé par l'écart (§10.4) − réel − durée des blocs planifiés à venir (jamais sous 0). Un bloc plus court que le reste laisse la tâche dans la liste avec le solde. Une tâche marquée terminée sort de la liste, même s'il restait du budget (l'écart enregistre « plus court que prévu »).
- **Étude** : pour chaque échéance, les chapitres couverts sont triés par la priorité du §5.3 (poids × risque d'oubli) : jamais pratiqué d'abord, puis pratiqué il y a longtemps ou mal noté. Le temps à planifier vient du même calcul (§5.1) moins les blocs déjà planifiés.
- **Ordre manuel** : on peut glisser un chapitre plus haut ou plus bas ; cet ordre l'emporte sur le calcul (Claude le respecte aussi en revue) jusqu'à l'échéance. Une mention « ordre manuel · réinitialiser » apparaît alors. Stockage proposé : `echeances/{id}.ordreManuel: [ids de chapitres]`.

### 11.7 Barre latérale

![Barre latérale](captures/calendrier/barre-laterale.png)

Dans l'esprit de la barre latérale de claude.ai :

- Titre « Études » en serif, sans le carré orange.
- Icônes au trait fin (1,5 px), bouts et angles arrondis, 18 px, gris ; l'élément actif a un fond doux et une icône plus claire. Calendrier (calendrier), Cours (livre ouvert ; « Cours et objectifs » raccourci en « Cours »), Échéances (drapeau), Projets (dossier), Estimations (minuteur).
- Plus d'espace entre les éléments, coins de 10 px.
- « Session A2026 ⌄ » repliable ; chaque cours : point de couleur, nom, sigle discret à droite. « + Ajouter un cours » en gris.
- En bas : avatar neutre et prénom, sans séparateur.


### 11.8 Construit (2 décembre 2026)

Captures de la version construite dans [`captures/calendrier/construit/`](captures/calendrier/construit/). Précisions :

- Route `#calendrier` (`#semaine` reste acceptée). Vue mémorisée dans le navigateur (`sd.vue`), comme le repli de la liste des cours (`sd.coursReplies`).
- ‹ › avancent d'un jour, d'une semaine ou d'un mois selon la vue ; l'Agenda n'a que « Aujourd'hui ». Une seule date d'ancrage relie les vues (passer de Mois à Jour ouvre le jour choisi).
- La vue Mois charge sa grille complète séparément ; Jour réutilise la semaine chargée ; l'Agenda lit l'horizon déjà chargé (60 prochains jours).
- Mois : clic sur une case = journée dans le panneau, double-clic = vue Jour. Sur téléphone, les pastilles deviennent de petites barres de couleur.
- « À planifier » (`src/app/aplanifier.js`, testé) : une tâche n'apparaît que si elle est à moi, ni terminée ni en attente, et qu'il reste au moins 15 min. Les chapitres entièrement planifiés passent en bas (sauf ordre manuel).
- « Planifier » sur un chapitre ouvre le mode placement avec un fantôme terre cuite : bloc d'étude de 30 min à 2 h (le reste à planifier, borné), lié à l'échéance et aux objectifs non maîtrisés du chapitre. Sur une tâche : le temps à planifier, borné à 3 h.
- Ordre manuel : glisser une ligne (ou ↑ ↓ au survol, pour le clavier) ; stocké dans `echeances/{id}.ordreManuel`, « réinitialiser » le retire.

## 12. Horaire des cours

Maquettes validées par Tristan le 1er décembre 2026 (soir) : [`horaire-semaine`](maquettes/horaire-semaine.html), [`horaire-cours`](maquettes/horaire-cours.html) (captures dans [`captures/horaire/`](captures/horaire/)).

Principe : le cours lui-même n'est pas l'important. Ce qui compte, ce sont les remises et les examens, préparés par les objectifs (extraits puis pratiqués dans LearnHarness). L'horaire sert à savoir **quand** ont lieu les cours si on décide d'y aller, et **où en est la matière** selon le plan de cours.

### 12.1 Séances dans le Calendrier

![Horaire dans la semaine](captures/horaire/semaine.png)

- Chaque séance de l'horaire s'affiche **en fond**, teintée de la couleur du cours : « Théorie · MAT-1900 », puis l'état et le chapitre prévu.
- **J'y vais** : cadre plein, plus contrasté. **Pas cette fois** : hachuré pâle.
- Une séance ne compte pas dans la charge (totaux, barre de charge du Mois) et **rien n'est ajouté à planifier** si on n'y va pas.
- Un bloc qui chevauche une séance est décalé vers la droite pour que les deux restent visibles. Une séance « J'y vais » qui chevauche un bloc est un conflit à régler à la main (ou par Claude en revue) **[HYPOTHÈSE]**.
- Clic sur une séance = panneau Détails : J'y vais / Pas cette fois, mention « Exception : d'habitude… · Revenir à l'habitude », chapitre prévu selon le plan de cours avec l'état de ses objectifs et « + Connaissances », habitude du cours et lien « Modifier l'horaire ».
- Jour : même rendu que la semaine. Mois : rien (les séances ne sont pas des échéances). Agenda : une ligne grise par séance « J'y vais » seulement **[HYPOTHÈSE]**.

### 12.2 Page du cours : « Horaire et plan de cours »

![Horaire et plan de cours](captures/horaire/cours.png)

La page d'un cours a deux onglets : **Objectifs** (l'écran actuel) et **Horaire et plan de cours**.

- **Horaire de la session** : créneaux (jour, heures, local, théorie ou labo), dates de la session, dates sans cours (semaine de lecture, congés). « + Ajouter un créneau ».
- **Est-ce que j'y vais ?** : habitude du cours, *J'y vais*, *Je n'y vais pas* ou *Je décide chaque semaine* (les séances restent alors « à décider », en pointillé gris). Chaque séance peut faire exception depuis le Calendrier.
- **Plan de cours** : une ligne par séance, groupée par semaine : date, matière prévue (chapitre), présence (allé / pas allé / j'y vais / je n'y vais pas), objectifs du chapitre (« N extraits » ou « à extraire »). La prochaine séance est mise en évidence ; l'en-tête dit « rendu au ch. N ».
- « Importer le plan de cours (PDF) » : Claude lit le PDF et propose les lignes (chapitre par séance), que Tristan corrige au besoin. Claude peut aussi remplir l'horaire et le plan via `ArtifactData`.
- « à extraire » signale qu'un chapitre arrive (ou est passé) sans objectifs : c'est le rappel d'extraire les objectifs avant de les pratiquer.

### 12.3 Données (proposées)

Les séances sont générées par la page à partir de l'horaire ; elles ne sont **pas** créées dans Google Agenda (pas de bruit dans l'agenda, rien à synchroniser) **[HYPOTHÈSE]**. Seules les exceptions et le plan sont stockés.

```
cours/{sigle}                 (existant) + horaire: [{ jour: 1..7, debut: "08:30", fin: "11:20", local?, type: theorie|labo }],
                              finSession?: "AAAA-MM-JJ", sansCours: ["AAAA-MM-JJ" | "AAAA-MM-JJ..AAAA-MM-JJ"],
                              presence: oui|non|decide
plansCours/{sigle__AAAA-MM-JJ__HHMM}  { cours, date, debut, chapitre?: "c7", matiere?: texte libre,
                                        presence?: oui|non }   // exception à l'habitude
```

- `seances` est déjà pris par l'historique des blocs d'étude (§4.2) : d'où `plansCours`.
- Une séance sans document suit l'habitude du cours ; « Revenir à l'habitude » retire `presence`.
- « Allé / pas allé » d'une séance passée = sa présence (on ne demande pas de confirmation après coup) **[HYPOTHÈSE]**.
- « Rendu au ch. N » = chapitre de la dernière séance passée qui en a un.

### 12.4 Questions ouvertes

- Les labos récurrents de l'horaire remplacent-ils les événements `type=labo` actuels, ou ces derniers restent-ils pour les labos à remise ?
- Claude doit-il, en revue, proposer d'extraire les objectifs d'un chapitre « à extraire » dont la séance approche ?

### 12.5 Construit (2 décembre 2026)

Captures de la version construite dans [`captures/horaire/construit/`](captures/horaire/construit/). Précisions :

- Calculs dans `src/app/horaire.js` (testé) ; affichage et écriture dans `src/app/views/horaire.js`. Nouvelle collection `plansCours`.
- Habitude par défaut d'un cours sans `presence` : **J'y vais**. « Je décide chaque semaine » affiche la séance en gris pointillé, « à décider ».
- Fin de session : `cours.finSession`, sinon la date de la dernière échéance du cours.
- Semaine et Jour : séances en fond ; un bloc qui chevauche une séance est décalé de 22 px et reçoit un fond opaque. La légende montre « Cours : j'y vais / pas cette fois » dès qu'un cours a un horaire. Agenda (filtre « Tout ») : une ligne par séance où l'on va. Mois : rien.
- Page du cours : onglets **Objectifs** / **Horaire et plan de cours**. Créneaux modifiables en ligne, dates de session et jours sans cours (date ou plage). Plan : chapitre choisi dans la liste des chapitres du cours, ou matière libre ; clic sur la présence pour la changer (aussi pour une séance passée) ; les semaines passées sont repliées sauf la précédente.
- « Importer le plan de cours (PDF) » : texte extrait du PDF, Claude associe chaque séance à un chapitre existant ou à une matière libre ; les lignes sont écrites directement, à corriger au besoin.

## 13. Jauge « où j'en suis » et plan de la semaine

Conception du 6 décembre 2026 (Tristan) : le calendrier à l'heure demande trop de micro-planification. La vue principale devient **Aujourd'hui** (jauges + liste du jour), appuyée par **Ma semaine** (plan sans heures). Maquettes : [`aujourdhui`](maquettes/aujourdhui.html), [`semaine-plan`](maquettes/semaine-plan.html), [`plan-etude`](maquettes/plan-etude.html) (captures dans [`captures/jauge/`](captures/jauge/)). Construit le 9 décembre 2026 (§13.8).

### 13.1 Navigation

Barre latérale : **Aujourd'hui** (accueil), **Ma semaine**, Calendrier, Cours, Échéances, Projets, Estimations. Le Calendrier (§11) et l'horaire des cours (§12) restent tels quels : c'est le backend d'événements et la vue des cours. Rien n'est retiré.

### 13.2 Phases et jauge

![Aujourd'hui](captures/jauge/aujourdhui.png)

- Chaque échéance (examen, remise, projet) a des **phases** séquentielles : nom, **part** du travail (somme = 100 %), **date limite**. Modèles proposés par Claude, modifiables à la main : examen = Comprendre → Pratiquer → Réviser les fragiles ; remise = Concevoir → Réaliser → Vérifier et rendre ; projet = pas de phases, la progression vient des tâches (§10).
- La jauge est une barre segmentée par phase. Remplissage = **où j'en suis** ; trait blanc = **où je devrais être aujourd'hui** ; à droite « 46 % / 55 % », l'écart en temps (≈ 1 h 05) et un état.
- **Cible du jour** = somme des parts des phases dont la date limite est passée + part de la phase en cours × temps écoulé depuis son début (début = limite de la phase précédente), linéaire en jours **[HYPOTHÈSE]**.
- **Progression d'une phase** **[HYPOTHÈSE]** : Comprendre = objectifs vus (statut ≠ À faire ou au moins une séance) / objectifs couverts ; Pratiquer et Réaliser = temps fait des éléments du plan liés à la phase / temps prévu ; Réviser = objectifs fragiles (§5.3) revus. Une phase peut aussi se régler à la main en %.
- **État** : écart = cible − progression. Dans les temps (≤ 3 pts), En retard (3 à 15), À risque (> 15 ou limite à moins de 2 jours avec retard), En avance (progression > cible + 10). Les examens éloignés sont repliés sous « plus tard ».
- Clic sur une jauge : elle se déplie avec ses phases (progression, limite, part) et « Modifier les phases ».

### 13.3 Liste du jour liée à la jauge

- Colonne « À faire aujourd'hui » = les éléments du plan de la semaine datés d'aujourd'hui, plus « Si j'ai le temps » (rappels §5.3, dans l'ordre de priorité).
- Chaque ligne affiche son lien (phase · échéance) et ce qu'elle fait gagner (« +9 % ») ; cocher l'élément avance la jauge. Sélectionner une jauge surligne ses lignes.
- Résumé sous la liste : où seront les jauges si tout est fait ce soir.

### 13.4 Ma semaine : un plan sans heures

![Ma semaine](captures/jauge/semaine-plan.png)

- Sept colonnes lundi → dimanche, chacune avec sa charge (« 5 h / 5 h », en rouge si dépassée ; la capacité se règle par jour, ex. jeudi soir indisponible). **Aucune heure** : un élément a un titre, une durée, un lien phase/échéance (ou tâche de projet). Remises et examens apparaissent en bandeau.
- Tristan bâtit sa semaine à la main : « À placer » (éléments des jauges et tâches sans jour) se glisse sur un jour ; « + Ajouter » crée un élément libre. Claude utilise les mêmes opérations.
- Carte « Avec ce plan, à la fin de la semaine » : la jauge de chaque échéance si le plan est suivi, avec un avertissement sur les jours surchargés.
- **Blocs d'étude (option retenue)** : par défaut, pas de bloc dans l'agenda. Un élément peut recevoir une heure (⏱) seulement pour protéger un moment ; il devient alors un événement `[sd]` lié à l'élément (§4.1), visible dans Calendrier. Les blocs existants (§3.1, §10.3) continuent de fonctionner et comptent pour l'élément qui les référence.
- **Note de séance (décidé avec Tristan)** : en cochant un élément d'étude, un petit popover facultatif propose Raté / Difficile / Correct / Facile et la durée réelle (« Passer » ignore). La note alimente la maîtrise estimée (§5.3), donc « Réviser les fragiles » et les rappels ; sans note, la mise à jour avec Claude la redemande. Les éléments visant des objectifs (`obj`) mettent à jour leur dernière pratique et alimentent la phase Comprendre.
- Tâches et projets restent minimaux : une tâche de projet est un élément du plan comme un autre (durée, jour) ; le détail reste dans Projets (§10).

### 13.5 Flow « je dépose mes plans de cours »

![Plan d'étude](captures/jauge/plan-etude.png)

Conversation avec Claude (pas de composant) : Tristan dépose les plans ; Claude liste les échéances trouvées, pose deux questions (heures disponibles par jour, indisponibilités), propose les phases, la charge totale vs le temps disponible et les éléments de la première semaine, puis applique après accord (carte de décision). Ensuite Tristan suit son plan ; la mise à jour récurrente (§3.3) remplace « replanifier des blocs » par « ajuster phases et éléments selon les jauges ».

### 13.6 Données (proposées)

```
echeances/{id}   + phases: [{ nom, part: 0-100, limite: "AAAA-MM-JJ", mode: objectifs|temps|reviser|manuel, pct? }]
plan/{id}        { titre, jour?: "AAAA-MM-JJ", dureeMin, echeance?, phase?, projet?, tache?, obj?: [ids],
                   fait, faitLe?, minutesReelles?, eventId?, ordre }   // sans jour = « À placer »
capacite/{jour}  { minutes }                                           // défauts par jour de semaine + exceptions
```

Les temps réels des éléments cochés alimentent l'écart prévu/réel (§10.4) comme les blocs.

### 13.7 Questions ouvertes

- Les formules de cible et d'état (§13.2) : à calibrer à l'usage.
- Une phase peut-elle être parallèle (ex. Pratiquer commence avant la fin de Comprendre) ?

### 13.8 Construit (9 décembre 2026)

Code : `src/app/jauge.js` (calculs, testés dans `tests/jauge.test.mjs`), `src/app/views/aujourdhui.js`, `masemaine.js`, `plan.js` (actions, tiroirs « élément » et « phases », note de séance). Routes `#aujourdhui` (accueil, au lieu du calendrier) et `#ma-semaine` ; `#calendrier` reste. Collections `plan` et `capacite` ; `echeances` gagne `phases` et `debut`. Captures : [`captures/jauge-construit/`](captures/jauge-construit/).

Précisions par rapport à §13.2 à §13.6 :

- Phase : `id` (slug du nom, stable) ; l'élément du plan la désigne par cet id. Modes de progression : `objectifs`, `temps`, `manuel` (la phase « Réviser » est en mode `temps` : ses éléments sont des rappels ou des révisions du plan).
- Sans phases, une remise liée à un projet (même cours, même date) prend la progression de ses tâches (réel ou tout l'estimé si terminée, sur le total estimé) ; sinon la ligne propose « Définir les phases » (modèle par défaut étalé d'ici la date).
- Début du travail : `debut` de l'échéance, sinon 7 jours avant la première limite. La cible est linéaire par jour.
- Capacité : 4 h en semaine, 5 h la fin de semaine ; un clic sur « 4 h / 5 h » d'une colonne la change (document `capacite/{jour}`).
- Cocher un élément d'étude (lié à un examen ou à des objectifs) écrit `seances/p-{id}` et la dernière pratique des objectifs, puis ouvre la note facultative ; décocher supprime la séance. Un élément de tâche de projet écrit sa séance sans note, pour le réel de la tâche et l'écart.
- « Si j'ai le temps » : jusqu'à 2 objectifs à revoir (§5.3) des cours à échéance dans 21 jours, sans élément planifié ; « + Aujourd'hui » crée le rappel de 20 min.
- Heure facultative : un élément daté peut recevoir une heure ; un bloc `[sd]` (`etude` pour un examen, sinon `tp`) est créé dans l'agenda et son id est gardé dans `eventId`.
- Pas fait : suggestion automatique des éléments « À placer » depuis les jauges (Claude les crée avec les mêmes opérations).
- Écran étroit (≤ 900 px) : « À faire aujourd'hui » passe avant les jauges ; dans Ma semaine, les colonnes s'empilent et les jours passés se replient sur leur en-tête ; cases à cocher agrandies. Le glisser-déposer n'existe pas au toucher : on ouvre l'élément et on change sa date. Captures : `captures/jauge-construit/mobile-*.png`.
