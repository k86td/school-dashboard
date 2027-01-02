# Données LearnHarness « réelles »

Dossier de données fait par le code de LearnHarness 0.9.2 lui-même (dépôt
amosblomqvist/learnharness, commit 89760d7), pas écrit à la main : actions de la
barre latérale (`create-folder`, `move`) et écriture de `source-organization.json`
par son store, plans tirés du mermaid par `parseMermaidPlan` et `createTree`,
fichiers de session écrits par son écriture atomique au format version 2. Les
messages imitent ceux de l'agent (appels `plan_init`, `quiz`, `explain`, `problem`,
`conclude` et leurs résultats).

Rangement, comme chez Tristan :

```
Automne 2026
  Math2     : 2 sessions de théorie (dont une au plan réécrit), 1 d'exercices
  Circuits  : 2 de théorie, 1 d'exercices
  Mesures   : 1 de théorie, 1 sans plan
  OSA       : 1 de théorie, rien vu
  Logique   : 1 de théorie
Hiver 2027  (vide)
1 session hors dossier
```

Pour le refaire (le code de LearnHarness tourne avec Node 22, sans `npm install`) :

```sh
git clone https://github.com/amosblomqvist/learnharness /tmp/lh
LH_DATA_DIR=/tmp/donnees node generer.mjs /tmp/lh
```
