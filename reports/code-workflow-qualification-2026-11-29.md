# StratInfer Code Workflow — Qualification sur 1 000 cas

**29 novembre 2026 · RTX 5090 · StratInfer `51f355f` ·
`qwen3.8-flash-next-iq3_s`**

**Résultat : 1 000/1 000 sorties exactes** sur 25 familles d'usage et 40 jeux
de données par famille. Le catalogue local en lecture seule compte 33 opérations
et 12 recettes. Le moteur compose des workflows à partir de demandes en français
ou en anglais sans changer les poids du modèle ni exiger MCP.

## Ce qui est livré

| Composant | Fonction |
|---|---|
| Compileur Qwen | Transforme une demande en recette ou en étapes typées. Valide les références, types, opérations et champs. Au plus une correction automatique. |
| Exécution locale | Garde les intermédiaires hors du contexte du modèle. Renvoie uniquement la projection finale. La commande directe n'appelle pas le modèle si l'agent connaît déjà la recette. |
| Contrôle | Comparaisons, combinaisons booléennes, branche conditionnelle et délai annulable. Une étape ignorée ne déclenche pas son temporisateur. |
| Planification | Propositions ponctuelles ou récurrentes. Date UTC et ID peuvent être liés aux données. Un processus hôte doit approuver le planning avant de le démarrer. Le registre SQLite empêche de rejouer un créneau déjà revendiqué. |
| Réutilisation | Cache facultatif propre à une instance, indexé par demande exacte et forme des entrées. La liaison à de nouvelles données est revérifiée. Aucun résultat métier n'est mis en cache. |
| Intégration | SDK et CLI sans MCP ; un outil de compatibilité unique est disponible pour les clients qui exigent MCP. L'écriture n'est disponible que si l'hôte l'autorise dans le SDK. |

## Gains mesurés

| Mesure, sur les 1 000 paires exactes | Exécution séparée | Code Workflow | Écart |
|---|---:|---:|---:|
| Appels d'outils / exécutions locales | 1 741 | 1 000 | −42,6 % |
| Octets UTF-8 des échanges d'outils ou résultats finaux | 7 264 003 | 120 549 | −98,34 % |
| Tokens BPE de ces mêmes échanges | 2 695 703 | 51 222 | −98,10 % |
| Tokens après ajout du coût de compilation réellement consommé | 2 695 703 | 140 659 | −94,78 % sur ce scénario |
| Exécution locale médiane, hors compilation | 0,294 ms | 0,302 ms | Pas d'accélération CPU démontrée |
| Exécution locale p95, hors compilation | 5,837 ms | 6,297 ms | Pas d'accélération CPU démontrée |

Le coût réel de compilation est de **86 668 tokens d'entrée et 2 769 tokens
de sortie**. Le lot contient **60 compilations sans cache**, dont 9 ont eu besoin
d'une correction, et **940 réutilisations sans appel au modèle**. Cela représente
69 appels au moteur. Le lot d'exécution à huit clients a duré **186,6 s**, hors
création des fixtures et comptage BPE hors ligne.

| Phase | n | Médiane | p95 |
|---|---:|---:|---:|
| Compilation sans cache, appels et attente compris | 60 | 23,024 s | 43,325 s |
| Réutilisation avec reprise des données et validation | 940 | 0,035 ms | 0,093 ms |

**Conséquence pratique :** composer est rentable sur des tableaux, JSON,
documents et artefacts qu'il n'est pas nécessaire d'injecter dans le contexte.
Pour une petite conversion, une empreinte ou un simple temporisateur déjà
identifié, appeler le code directement est souvent préférable : solliciter
Qwen peut coûter plus que les échanges évités. Le cas médian à froid ne
bénéficie pas de la latence à chaud.

### Vérification supplémentaire : neuf étapes et planning

Hors des 1 000 cas, Qwen a compilé un planning récurrent d'une minute en
**neuf étapes** : lire le README, extraire ses titres, compter les mots,
calculer SHA-256, contrôler les deux seuils, combiner les conditions, attendre
2 ms et valider. Avec le bon SHA-256, la validation a eu lieu ; avec une
empreinte incorrecte, l'attente et la validation ont été sautées.
Les deux branches ont été rejouées au créneau suivant, sans doublon au même
créneau. La compilation réussie a consommé **1 589 tokens** et pris **7,13 s**.
Des formulations précédentes qui plaçaient le délai dans le mauvais champ
ont été refusées par le validateur ; le test réussi nomme explicitement
l'opération `time.wait`. Il ne garantit pas la réussite de toute formulation.

## Résultats par famille

La colonne « gain avec Qwen » ajoute les tokens de toutes les compilations
de la famille à ceux des résultats finaux. Un signe négatif signale un surcoût.

| Famille | Exact | Tokens outils séparés | Tokens résultats | Gain avec Qwen |
|---|---:|---:|---:|---:|
| Attente puis condition ET | 40/40 | 1 800 | 360 | −134,11 % |
| Durée WAV | 40/40 | 2 954 | 474 | −0,64 % |
| Routage booléen | 40/40 | 1 800 | 600 | −75,50 % |
| Fréquences CSV | 40/40 | 332 404 | 3 400 | +98,22 % |
| Statistiques CSV | 40/40 | 331 033 | 2 883 | +98,37 % |
| Filtrage et projection de données | 40/40 | 258 363 | 11 982 | +94,35 % |
| Dépendances de tâches | 40/40 | 2 620 | 790 | −26,15 % |
| Évaluation binaire | 40/40 | 6 240 | 2 760 | +15,45 % |
| Métadonnées PNG | 40/40 | 2 000 | 1 280 | −89,45 % |
| Contrôle d'intégrité d'un fichier | 40/40 | 10 249 | 3 323 | −130,16 % |
| Statistiques sur colonne JSON | 40/40 | 620 098 | 2 883 | +99,12 % |
| Fenêtre de lignes | 40/40 | 86 516 | 3 398 | +93,12 % |
| Revue Markdown | 40/40 | 252 705 | 3 090 | +97,78 % |
| Références dans les notes | 40/40 | 83 825 | 1 020 | +95,79 % |
| Planning ponctuel | 40/40 | 1 251 | 400 | −246,28 % |
| Planning récurrent | 40/40 | 83 885 | 1 080 | +94,03 % |
| Inventaire de dépôt | 40/40 | 5 600 | 1 480 | +28,54 % |
| Recherche dans un dépôt | 40/40 | 2 940 | 1 870 | −50,10 % |
| Revue du code source | 40/40 | 108 396 | 1 230 | +96,54 % |
| Empreinte de texte | 40/40 | 85 576 | 2 611 | +92,46 % |
| Comparaison de texte | 40/40 | 166 450 | 1 200 | +97,76 % |
| Transformation de texte | 40/40 | 240 135 | 1 080 | +98,48 % |
| Calcul puis conversion d'intervalle | 40/40 | 3 910 | 390 | +23,89 % |
| Branche avec temporisation | 40/40 | 3 049 | 798 | −60,81 % |
| Conversion d'unités | 40/40 | 1 904 | 840 | −146,01 % |

## Protocole et limites

- **Corpus synthétique reproductible :** 25 familles, chacune appliquée à 40
  fixtures, soit 500 cas en français et 500 en anglais. Les workflows de
  référence couvrent les 33 opérations publiques en lecture seule. Ce ne sont
  pas 1 000 intentions indépendantes ni 1 000 générations à froid.
- **Critère d'exactitude :** égalité structurelle du résultat avec le workflow
  de référence. Les cas temporisés exigent la présence du délai et de la
  condition prévus. Les 80 plannings sont exécutés en SQLite avec une horloge
  virtuelle : vérification avant échéance, au créneau et, pour les récurrents,
  au créneau suivant. Aucune tâche système n'a été installée.
- **Baseline :** exécution des mêmes primitives séparément, avec appels et
  retours visibles. Ce n'est pas un second agent ou une seconde série
  d'inférences. Le chiffre de −94,78 % compare donc les échanges de cette
  référence au résultat final plus le coût réel du compileur ; il ne prédit
  pas la facture d'un agent déployé dans un autre contexte.
- **Comptage :** mêmes vocabulaire, merges et pré-tokenizer Qwen que l'instance
  testée pour les échanges JSON ; les tokens des appels Qwen sont issus du
  champ `usage` retourné par StratInfer. Les mesures d'échanges n'incluent pas
  l'habillage d'un transport MCP ou d'un autre moteur.
- **Périmètre :** les poids n'ont pas été réentraînés. La bibliothèque ne
  remplace ni l'autorisation des services externes, ni le rendu multimédia,
  ni l'exécution de code arbitraire. La consommation d'énergie et le débit de
  décodage GPU n'ont pas fait l'objet d'une comparaison appariée.
- **Tests de régression :** 24 tests passent, dont compilation et réparation,
  garde de publication des plannings, lecture et édition contrôlées, cache,
  temporisation, déduplication et persistance au redémarrage de l'ordonnanceur.

## Données et reproduction

- [Synthèse structurée et latences par famille](data/code-workflow-qualification-2026-11-29/summary.json)
- [1 000 décisions issues de l'exécution](data/code-workflow-qualification-2026-11-29/cases.jsonl)
- [Comptages BPE par cas](data/code-workflow-qualification-2026-11-29/token-counts.jsonl)
- [Reçu du planning conditionnel en neuf étapes](data/code-workflow-qualification-2026-11-29/compound-schedule.json)
- [Reproduire le protocole](../docs/code-workflow.md#re-run-the-model-qualification)
