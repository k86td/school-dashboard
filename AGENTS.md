# Règles de développement

À lire en entier avant de toucher au code. Ces règles valent pour tous les agents.

Chaque règle se vérifie par un nombre ou par un oui ou non. Si une mesure manque, la règle compte comme non respectée.

Le repo n'a encore ni code ni CI. D'ici là, l'agent prend les mesures lui-même et les écrit dans la PR.

## Classer le changement

Un changement est **petit** s'il respecte les six limites. Sinon, il est **gros**.

| Critère | Limite |
| --- | --- |
| Lignes ajoutées et supprimées | 50 ou moins |
| Fichiers touchés | 3 ou moins |
| Écrans modifiés | 0 |
| Changements à l'API du service ou au format des données enregistrées | 0 |
| Dépendances ajoutées | 0 |
| Changements à `AGENTS.md` | 0 |

Partout dans ce fichier, les lignes et les fichiers se comptent sans les tests ni les fichiers générés.

| | Petit | Gros |
| --- | --- | --- |
| Design avant le code | non | oui, 1 page (500 mots ou moins) |
| Accord de Tristan avant le code | non | oui |
| Accord de Tristan avant la fusion | oui | oui |

## Planifier

Une idée floue devient une fiche de 300 mots ou moins, en trois parties :

1. **Le vrai besoin :** au moins 1 moment vécu par Tristan, avec ce qui l'a agacé et ce qu'il aurait voulu à la place.
2. **La route :** 5 étapes ou moins. Chaque étape donne quelque chose que Tristan peut utiliser, et a 1 critère de fin qui se vérifie par oui ou non.
3. **Les besoins tangents :** deux questions les classent, dans l'ordre.
   - L'étape en cours peut-elle atteindre son critère de fin sans lui? Non : **bloquant**. Oui : on passe à la question suivante.
   - Sert-il le même vrai besoin? Oui : **plus tard**. Non : **projet à part**.

On arrête de planifier dès que la première étape est estimée à 2 heures de travail ou moins. Les détails qui surgissent ensuite vont dans une liste, et seuls les bloquants sont traités pendant l'étape.

## Coder

| Mesure | Seuil pour fusionner |
| --- | --- |
| Buts par PR | 1, qui tient dans le titre |
| Lignes ajoutées et supprimées | 200 ou moins, sinon on découpe |
| Tests qui échouent | 0 |
| Tests désactivés ou sautés | 0 |
| Lignes de code nouvelles ou modifiées couvertes par un test | 90 % ou plus |
| Test qui échoue avant la correction et passe après | 1 ou plus par bug corrigé |
| Relecture par un agent qui n'a pas écrit le code | 1 ou plus |
| Problèmes bloquants encore ouverts après la relecture | 0 |
| Matériel d'apprentissage dans la PR | 0 |

Un problème est **bloquant** s'il montre un comportement fautif avec les étapes pour le reproduire, ou s'il viole une règle de ce fichier. Tout le reste est une suggestion et ne bloque pas la fusion.

## Garder l'UI intacte

| Mesure | Seuil |
| --- | --- |
| Boutons, couleurs ou fiches définis dans le dossier d'une app | 0 |
| Formats capturés pour chaque page | 2 : ordi (1440 × 900) et cell (390 × 844) |
| Pixels différents pour dire qu'un écran a bougé | 1 ou plus |
| Écrans modifiés sans image avant et après dans la PR | 0 |

Les deux captures utilisent les mêmes données, la même date et le même navigateur, pour que seul le code puisse faire bouger un pixel. Si 0 écran a bougé, la PR ne demande rien à Tristan pour l'UI.

## Garder l'app fluide

Dans l'app d'étude, `node v2/outils/perf.mjs` joue les mêmes gestes sur les mêmes données fictives et rend les chiffres. Les mots du tableau sont expliqués dans `v2/README.md`.

| Mesure | Règle |
| --- | --- |
| PR à mesurer | toutes celles qui touchent `v2/ui` ou `v2/src-tauri/src` |
| Lancements | 5 avant et 5 après, sur la même machine, sans autre travail en cours |
| Un chiffre a changé | si les plages (min à max) ne se touchent pas et si l'écart est de 20 % ou plus, et d'au moins 2 |
| Dans la PR | le tableau d'après, puis celui des changements |

Pas encore de seuil à respecter : Tristan le choisira à partir des tableaux des PR.

## Organiser le repo

| Mesure | Seuil |
| --- | --- |
| Repos | 1, tant que Tristan n'en décide pas autrement |
| Dossiers par morceau (service, composants partagés, chaque app) | 1 |
| Imports du code du service dans une app | 0, les apps passent par son API |

## Mesurer et ajuster

Chaque PR contient ce tableau rempli :

| Mesure | Résultat |
| --- | --- |
| Classement | petit ou gros |
| Lignes / fichiers | |
| Tests réussis / échoués / sautés | |
| Couverture des lignes modifiées | |
| Problèmes bloquants trouvés / encore ouverts | |
| Écrans capturés / modifiés | |
| Chiffres de performance meilleurs / pires | |

Une mesure qui ne s'applique pas s'écrit « s. o. » avec la raison.

Les seuils de départ sont des choix, pas des vérités. On en change un par une PR qui montre les tableaux des PR précédentes.
