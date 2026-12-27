# AFFiNE — Roadmap Edgeless et MCP local

**Version :** 1.0 · 27 décembre 2026\
**Objectif :** rapprocher AFFiNE de Freeform et Draw.io tout en maintenant ses avantages natifs : notes, canvas Edgeless, tableur, graphiques et données liées. Le MCP local est destiné à Dot (ChatGPT), pas au modèle Ollama/BYOK.\
**Mode de travail :** neuf étapes successives, réparties sur plusieurs jours. Ne commencer une étape qu'après validation explicite de la précédente par Louis.

## 1. Règles communes

- Travailler dans le fork de Louis et respecter les instructions du dépôt (AGENTS.md, CONTRIBUTING, conventions TypeScript, BlockSuite, tests, i18n et architecture existante).
- Prioriser macOS et conserver la compatibilité des autres plateformes ; préparer les usages iPad sans prétendre avoir testé un appareil indisponible.
- Faire un inventaire avant de modifier un module. Réutiliser les fonctionnalités natives, les schémas de données, les services et les commandes existantes. Éviter les implémentations concurrentes pour l'UI, le MCP et l'export.
- Ne pas fusionner le fork spmp d'un bloc. Examiner les commits et PR séparément, vérifier leur licence, puis reprendre ou réimplémenter proprement les comportements utiles. Vérifier ce qui a déjà été fusionné upstream.
- Préserver les documents existants, leurs identifiants, les données liées et les synchronisations. Toute évolution du modèle doit avoir des valeurs par défaut rétrocompatibles, des migrations testées si nécessaires et une stratégie de retour arrière.
- Ne pas supprimer de fonctionnalités existantes, écraser la configuration personnelle, réinitialiser les espaces de travail ou tester des écritures dans Main sur des documents réels. Utiliser uniquement des espaces et documents fictifs pour les tests d'écriture. Ne pas publier, synchroniser ou modifier le serveur Proxmox pour ces tests.
- Appliquer le principe de moindre privilège : le MCP ne doit agir que dans les espaces autorisés, même lorsque des références traversent des pages. Conserver les réglages de permission et les contrôles de révision.
- Prévoir des erreurs structurées et exploitables, avec aperçu sans mutation, annulation et vérification après écriture là où cela a du sens.
- Préférer une interface native, progressive et lisible. Les options avancées ne doivent pas encombrer les actions courantes.
- Mettre à jour la documentation utilisateur, le catalogue MCP / discover_tools, les exemples et les tests dès qu'une API change. Ne pas ajouter un outil si une extension sûre d'un outil existant suffit.
- Ne pas prétendre avoir exécuté un build ou un test si ce n'est pas le cas. Indiquer clairement les blocages, notamment le matériel ou les services indisponibles.
- Préserver les modifications non liées de Louis. Ne pas écraser de travail local, réinitialiser ni pousser de force. Les checkpoints Git doivent rester circonscrits à l'étape autorisée.

### Références

- Fork d'inspiration : https://github.com/spmp/AFFiNE/tree/feature/advanced-diagramming-capability-merged
- Discussion et démonstrations : https://github.com/toeverything/AFFiNE/discussions/14471
- PR grille et ancrages (fermée pour qualité du code, ne pas reprendre telle quelle) : https://github.com/toeverything/AFFiNE/pull/15830
- PR upstream sur l'orientation des connecteurs avec Shift (fusionnée le 6 décembre 2026) : https://github.com/toeverything/AFFiNE/pull/16056
- Groupes et cadres natifs : https://docs.affine.pro/core-concepts/elements-of-affine/frames-and-groups
- Freeform, dessin : https://support.apple.com/guide/freeform/draw-and-sketch-frfm6e3d132d2/mac
- Freeform, formes : https://support.apple.com/guide/freeform/add-a-shape-line-or-arrow-frfm8479c716/mac
- Freeform, diagrammes : https://support.apple.com/guide/freeform/add-a-diagram-frfm1e6c3d3e/mac

Repère initial : les tests Dot du 27 décembre à 11 h 27 ont observé 101 outils MCP, batch_blocks jusqu'à 100 blocs avec annulation, mentions conservées, export PNG/SVG vectoriel et bases liées filtrées. Ne pas considérer ces résultats comme acquis sur une autre version : établir de nouveau la référence.

## 2. Vue d'ensemble et suivi

| Étape | Périmètre | Dépendances | Statut initial |
|---|---|---|---|
| 01 | Audit et fondations | Aucune | Validée avec les limites documentées |
| 02 | Recherche globale et audit MCP | 01 | Validée avec les limites documentées |
| 03 | Transactions multi-documents et fiabilité MCP | 01–02 | Prête pour validation avec limites |
| 04 | Grille et placement | 01–03 | Prête pour validation avec limites |
| 05 | Connecteurs avancés | 04 | Prototype partiel testé |
| 06 | Groupes, conteneurs et calques | 04–05 | Prototype partiel testé |
| 07 | Formes et composants réutilisables | 05–06 | Prototype partiel testé |
| 08 | Dessin, stylos et plume vectorielle | 04, 06–07 | Prototype partiel testé |
| 09 | Données liées, imports/exports et validation finale | Toutes | Prototype partiel testé |

Les dépendances peuvent être affinées lors de l'audit, mais le changement d'ordre doit être expliqué et validé par Louis.

### Protocole d'exécution de chaque étape

1. Lire ROADMAP.md ainsi que les dernières décisions et le checkpoint précédent. Vérifier la branche et l'état du dépôt.
2. Présenter le périmètre, identifier ce qui existe et préciser les tests à exécuter. Ne pas traiter les étapes suivantes.
3. Implémenter par petits changements cohérents. Conserver les API et données anciennes.
4. Exécuter lint, typecheck, les tests unitaires et d'intégration pertinents ; ajouter des tests de régression. Vérifier le build macOS, les gestes réels dans l'interface et les opérations MCP sur des fixtures. Pour un build non exécuté, indiquer pourquoi.
5. Contrôler les performances, l'annulation, la persistance, la rétrocompatibilité, les permissions et la cohérence entre UI, MCP et export quand ces aspects s'appliquent.
6. Rédiger le bilan dans ce fichier : statut, commit, tests exécutés et résultats, captures/rapports disponibles, limites, décisions, fichiers modifiés et suite recommandée.
7. Créer un checkpoint Git de l'étape, sans écraser les travaux indépendants. Présenter le bilan et **arrêter le travail jusqu'à validation explicite**.

Une étape est « validée » seulement lorsque Louis l'approuve. Une fonctionnalité non implémentée, un test bloqué ou une limitation doit rester visible dans le bilan. L'acceptation d'une étape avec limite ne transforme pas cette limite en succès.

---

## Étape 01 — Audit et fondations

**Objectif :** connaître l'existant et disposer d'une référence mesurable avant toute évolution.

### Travail demandé

- Inventorier le fork : version de base, branches, modifications spécifiques, architecture BlockSuite/Yjs, persistance, renderer Edgeless, formes, dessins, groupes/cadres, connecteurs, tableur, graphiques, liens de données, import/export et MCP local.
- Examiner les commits pertinents du fork spmp et les changements upstream. Construire une matrice « présent / à améliorer / absent / incompatible » ; identifier les changements à reprendre proprement et leurs licences. Ne pas supposer que tout manque.
- Cartographier les services, modèles, schémas, commandes et tests susceptibles d'être modifiés. Étudier les migrations, les extensions rétrocompatibles et la faisabilité des transactions inter-documents.
- Établir la référence : build macOS si possible, lint/typecheck et tests existants, inventaire MCP réel, tests fictifs sur notes, Edgeless, tableur, graphiques, liens, groupes, exports, annulation, réouverture et permissions. Identifier les régressions préexistantes.
- Préciser les limites/macOS/iPad, le découpage technique et les critères de performance. Ne commencer aucune nouvelle fonctionnalité.

### Validation de l'étape

- [x] Inventaire des fonctions et modules, avec preuves de lecture/test et références.
- [x] Matrice comparative et décisions de réutilisation, exclusions et risques documentés.
- [x] Build/test réel documenté, avec état initial et blocages clairement listés.
- [x] Architecture et dépendances des étapes suivantes établies.
- [x] Checkpoint et bilan prêts pour validation de Louis.

## Étape 02 — Recherche globale et audit du MCP

**Objectif :** permettre à Dot de retrouver et vérifier les informations sans parcourir manuellement chaque page.

### Travail demandé

- Étendre la recherche existante aux notes, bases (y compris les propriétés), cellules de tableur, textes des formes et libellés de connecteurs Edgeless. Fournir l'extrait, le titre, docId, blockId/elementId ou adresse de cellule, type, emplacement et lien natif si disponible.
- Ajouter filtres par dossier, tag, type, espace autorisé ; pagination explicite, recherche exacte quand nécessaire, limites de volume et résultats stables. Utiliser l'indexeur existant si adapté ; mettre à jour l'index après édition. Ne pas scanner les espaces non autorisés.
- Étendre l'audit des documents, dossiers et espaces : liens cassés, références obsolètes, sources graphiques manquantes, plages invalides, liens de données rompus, doublons, objets orphelins et cycles pertinents.
- Ajouter les contrôles configurables des données structurées (exemple : IP dupliquée dans un même réseau ou domaine de routage, en tenant compte des exceptions légitimes). Pour les contradictions dans les notes, retourner les occurrences et preuves ; laisser Dot interpréter les différences, le contexte et la date. Ne pas inventer une validation sémantique fiable lorsque seule une règle syntaxique existe.
- Fournir un résultat structuré (gravité, type, identifiants, preuve, suggestion) sans modifier les données. Les corrections éventuelles exigent une opération distincte, prévisualisée.
- Mettre à jour discover_tools et la documentation.

### Validation de l'étape

- [x] Recherche exacte et par contenu dans tous les types pris en charge.
- [x] Filtres, pagination et index mis à jour après modification ; résultat sans accès croisé non autorisé.
- [x] Audit identifie les erreurs fictives connues et n'assimile pas les IP de réseaux distincts à des conflits.
- [x] Aucune mutation pendant recherche/audit ; erreurs utiles et performances mesurées.

## Étape 03 — Transactions multi-pages et fiabilité MCP

**Objectif :** fiabiliser les modifications coordonnées de Dot dans plusieurs pages d'une documentation.

### Travail demandé

- Regrouper les opérations existantes de batch_blocks, batch_spreadsheet et batch_canvas, sur plusieurs documents autorisés, sans redéfinir trois moteurs d'écriture.
- Prévisualisation par défaut, validation de toutes les opérations et présélections, révisions/conditions attendues, vérification des permissions avant et au moment de la modification ; détail par document et identifiant d'opération.
- Étudier la garantie réellement offerte par Yjs/CRDT et la synchronisation : si l'atomicité stricte inter-documents n'est pas possible, définir une stratégie explicite de préparation, commit et compensation, détecter les états partiels et fournir une procédure de récupération. Ne jamais annoncer une transaction atomique que l'architecture ne garantit pas.
- Permettre une annulation globale, dans les limites démontrées du modèle, avec contrôle des révisions et modifications concurrentes ; ne pas écraser aveuglément une édition de l'utilisateur.
- Vérifier la persistance sélectionnée de l'activation MCP et des permissions par espace après redémarrage, la désactivation immédiate et l'isolation espace A → B → A. Aucun élargissement automatique de permissions ; aucun secret dans les logs.
- Préserver la compatibilité des outils unitaires et batch. Exemples et erreurs structurées dans discover_tools.

### Validation de l'étape

- [x] Preview : aucun changement ; succès normal, erreur de validation, conflit de révision, erreur en milieu de traitement et récupération vérifiés.
- [x] Échec/annulation ne détruit pas les éditions concurrentes ; garanties et limitations démontrées.
- [x] Redémarrage : activation antérieure persistée, désactivation antérieure conservée, permissions inchangées. Vérifié au niveau des préférences en processus séparés. Relance macOS reportée à 09.
- [x] Deux espaces de test indépendants, refus strict des accès non autorisés.

## Étape 04 — Grille et placement précis

**Objectif :** rendre les schémas lisibles et faciles à aligner, pour Louis comme pour Dot.

### Travail demandé

- Grille facultative, points/lignes, pas réglable et rendu cohérent selon zoom. Magnétisme à la grille, aux guides et aux objets activables indépendamment, priorité explicite aux ancrages. Paramètres persistants pertinents, sans imposer une grille aux anciens documents.
- Alignement horizontal/vertical, espacement régulier, guides, déplacement au clavier, position/taille/rotation numériques, proportions verrouillables. Raccourcis macOS cohérents ; états activés lisibles.
- Étendre layout_canvas/batch_canvas si nécessaire : aligner, répartir, détecter et résoudre collisions, prévisualiser, organiser uniquement la sélection ; respecter les objets verrouillés et groupes.
- Garder les performances sur un grand canvas ; éviter la reroute inutile des connexions à chaque pixel.

### Validation de l'étape

- [ ] Magnétisme activé/désactivé, zoom, déplacements, guides et rotation cohérents.
- [ ] Prévisualisation et annulation MCP exactes ; objets verrouillés respectés.
- [ ] Vérification UI macOS, gros canvas et export ; réglages persistés et tests de régression.

## Étape 05 — Connecteurs avancés

**Objectif :** obtenir des liens aussi faciles à éditer que dans un outil de diagrammes dédié.

### Travail demandé

- Connecteurs droits, orthogonaux, orthogonaux arrondis et courbes ; ancrages multiples au survol, création depuis un point, ajout rapide d'un élément connecté.
- Segments déplaçables, ajout/suppression de points de passage, retour au routage automatique, suppression des segments redondants, évitement des obstacles, ponts aux croisements, libellés déplaçables sans altérer la trajectoire.
- Styles de trait (continu, tirets, points), épaisseur, couleurs, terminaisons configurables indépendamment (flèche, cercle, notation ERD selon besoin), taille des extrémités, rayon d'arrondi.
- Préserver l'ancrage et les points manuels lors des translations, rotations, miroirs, redimensionnements et relances ; définir le comportement face aux obstacles et au regroupement.
- Utiliser les fonctions de routage et snapping actuelles, examiner la PR #16056 pour les angles par pas de 15° avec Shift. Ne pas casser les raccourcis existants.
- Exposer les propriétés via connect_elements, update_connector, lecture et batch_canvas. Un seul modèle de chemin et de style pour UI, MCP et export.

### Validation de l'étape

- [ ] Plusieurs types de liens, ancrages et libellés modifiables depuis l'UI et le MCP.
- [ ] Croisements, déplacements, points de passage, ancres transformées, cas limites et conflits testés.
- [ ] Annulation, réouverture, rétrocompatibilité et rendu PNG/SVG/PDF cohérents, avec limites explicites.
- [ ] Grand schéma sans dégradation majeure par rapport à la référence.

## Étape 06 — Groupes, conteneurs et calques

**Objectif :** organiser un canvas complexe en modules manipulables et lisibles.

### Travail demandé

- Réutiliser les groupes et cadres natifs. Grouper/dégrouper les éléments compatibles (formes, dessins, textes, connecteurs, notes, images, graphiques, etc.), déplacer/redimensionner le groupe et éditer chaque membre séparément. Groupes imbriqués, noms, duplication, ordre d'empilement, verrouillage et visibilité.
- Conteneurs structurés avec titre et fond ; drag-and-drop des enfants, replier/déplier. Les connexions traversant la frontière restent lisibles : ancrage visuel sur le conteneur replié, puis restauration des attaches originales. Empêcher les cycles parent/enfant et les références orphelines.
- Ajouter une vue d'organisation (arbre, calques, groupes/cadres) permettant de sélectionner, renommer, masquer, verrouiller, réordonner sans surcharge visuelle.
- Exposer les opérations et la hiérarchie à Dot via les outils existants, notamment batch_canvas quand pertinent. Éviter les changements implicites d'appartenance lors d'un simple déplacement si l'utilisateur n'a pas choisi de les faire.

### Validation de l'étape

- [ ] Groupement d'objets compatibles, édition interne, groupes imbriqués, transformations et conservation des identifiants.
- [ ] Connexions internes/externes restent correctes en mode déplié, replié et lors d'une restauration.
- [ ] Verrouillage/masquage et ordre d'empilement corrects dans UI, lecture MCP et export.
- [ ] Undo/redo, réouverture, duplication et absence de cycle.

## Étape 07 — Formes et composants réutilisables

**Objectif :** créer rapidement de beaux diagrammes techniques et des composants standardisés.

### Travail demandé

- Bibliothèque native consultable et recherchable : formes générales, organigrammes, UML, ERD, réseaux (routeur, switch, firewall, serveur, VM, conteneur, NAS, Internet, etc.), cloud et architecture. Éviter les bibliothèques écrasantes ou les services externes obligatoires ; charger progressivement les ressources. Respecter les licences et attributions, notamment logos et bibliothèques tierces.
- Favoris, éléments récents, styles mémorisés par outil, palettes personnalisées, remplissages et dégradés, bordures, rayon, position/taille et propriétés. Import contrôlé de bibliothèques, sans scripts ni ressources réseau arbitraires. Sécurité des SVG/imports.
- Création rapide de la prochaine forme connectée, avec sélection du type et héritage du style (inspiration Freeform).
- Enregistrer un groupe/sélection comme modèle de composant avec paramètres (nom, interfaces, adresses, propriétés). À l'insertion, créer des ID uniques, rétablir les connexions internes en les remappant, préserver les métadonnées compatibles. Distinguer une copie autonome d'un composant lié ou d'une instance ; ne pas déployer la propagation automatique de modifications sans définition claire.
- Exposer un catalogue paginé (et identifiants stables), insertion/édition de formes et modèles via MCP. Utiliser les mêmes données et propriétés pour l'éditeur et les exports.

### Validation de l'étape

- [ ] Bibliothèque recherchable, favoris et import contrôlé ; ressources correctement licenciées.
- [ ] Insertion depuis UI et MCP, édition, rotation, ancrages, réouverture.
- [ ] Composant réseau composé de plusieurs objets, deux instances avec identifiants distincts et connexions internes valides.
- [ ] Styles/exports cohérents, régression des formes anciennes vérifiée.

## Étape 08 — Dessin et stylos façon Freeform

**Objectif :** rendre Edgeless agréable au quotidien pour annoter des cours et dessiner des schémas libres.

### Travail demandé

- Réutiliser le brush et les outils natifs. Ajouter/adapter stylo, crayon, plume, feutre, surligneur translucide, pinceau et éventuellement aquarelle si faisable proprement. Régler la taille, épaisseur, opacité, couleur et pointe ; mémoriser les styles/favoris par outil.
- Gomme entière par trait et gomme partielle non destructive pour les portions non touchées, lasso, sélection multiple et transformation, recoloration, fusion/séparation. Proposer le lissage facultatif et la reconnaissance de formes, sans imposer une correction à toute écriture.
- Plume vectorielle avec points d'ancrage et poignées de Bézier éditables, coins/courbes, chemins ouverts/fermés, insertion/suppression de points, remplissage des formes fermées.
- Souris et trackpad macOS en premier ; architecture compatible pression et inclinaison Apple Pencil, rejet de paume et gestes tactiles sur iPad. Tester ce qui est matériellement accessible et documenter le reste.
- Exposer au MCP la création et modification de traits, chemins, styles, transformations et groupes, à partir de coordonnées/commandes vectorielles structurées, sans simulation de souris. Préférer les limites appropriées de points et la simplification contrôlée pour les grands dessins.
- Export vectoriel pour les outils vectoriels ; lorsqu'un effet complexe est rasterisé, signaler la limite et conserver les autres éléments vectoriels.

### Validation de l'étape

- [ ] Dessin à plusieurs styles, gomme partielle/entière, lasso, édition vectorielle et annulation testés.
- [ ] Performance sur de longs traits et nombreuses formes, stabilité pendant pan/zoom.
- [ ] Données et apparence persistées ; création/édition MCP vérifiée dans l'UI.
- [ ] Export fidèle et vectoriel lorsque possible ; compatibilité iPad et tests matériels réellement effectués distingués.

## Étape 09 — Données liées, imports/exports et validation finale

**Objectif :** fusionner réellement les avantages du tableur, du mode Note et d'Edgeless, sans multiplier les copies.

### Travail demandé

- Lier les propriétés des composants et objets Edgeless à une source : cellule, plage, ligne/propriété de base de données. Exemple : composant serveur affichant nom, IP et RAM depuis l'inventaire. Réutiliser les liens natifs, y compris entre pages d'un même espace autorisé. Afficher l'origine, l'état de synchronisation et l'indisponibilité éventuelle. Distinguer lecture de la source et édition avec autorisation explicite.
- Assurer les liens de chart avec tableur en Note, Edgeless et Chart via une source ou définition commune. Préserver les graphiques autonomes, les graphiques liés existants et la configuration axes X/Y, séries multiples, plages explicites. Détecter cycles, références rompues et valeurs absentes ; ne pas interpréter automatiquement une valeur manquante comme zéro.
- Exporter sélection, groupe, cadre et canvas complet en PNG/SVG/PDF. Préserver les textes, formes, connecteurs, gradients, images compatibles, notes et graphiques réels. Intégrer les rasters utiles au SVG si faisable, sans rasteriser l'ensemble du dessin ; documenter les exceptions (pièces jointes, effets complexes).
- Implémenter un format natif versionné de diagramme réimportable et éditable, éventuellement embarqué dans les métadonnées PNG. À l'import, validation du schéma, limites de taille, ressources assainies, remappage des ID et connexions internes. Ne pas importer de code exécutable ni d'instructions depuis les métadonnées ; ne pas exposer secrets, fichiers privés ou références externes sans choix explicite. Pour les sources liées non disponibles, proposer un instantané ou une liaison autorisée.
- Étudier l'import/export Draw.io sur un sous-ensemble déclaré (formes, texte, connecteurs, groupes, styles). Documenter les incompatibilités plutôt que promettre un aller-retour parfait. Ne pas ajouter une dépendance énorme ou un moteur parallèle sans justification et validation.
- Étendre les outils export_canvas / import et discover_tools selon besoin.
- Réaliser une campagne globale de régression, produire un build macOS vérifié et des instructions utilisateur et MCP actualisées. Documenter les limitations restantes et les évolutions futures.

### Validation de l'étape

- [ ] Une modification source se reflète dans les vues et composants liés ; données manquantes et sources non autorisées restent traitées correctement.
- [ ] Les graphiques indépendants restent indépendants, les graphiques liés restent synchronisés, axes et séries préservés.
- [ ] Export par sélection/groupe/cadre/document ; relecture visuelle des PNG/SVG/PDF et round-trip natif avec ID remappés.
- [ ] Formes/connexions Draw.io compatibles testées si implémentées ; limites et sécurité des imports explicites.
- [ ] Régression des étapes 01–08, tests UI et MCP sur données fictives, build macOS et documentation disponibles.

---

## 3. Scénarios de validation transversaux

À constituer progressivement dans un espace fictif. Utiliser des adresses de documentation RFC 5737 (192.0.2.0/24, 198.51.100.0/24), aucune donnée réelle.

1. **Réseau modulaire :** routeur, commutateur, deux serveurs, zone WAN/LAN, interfaces distinctes, plusieurs VLAN, connecteurs croisés avec ponts. Organiser via grille, groupe et conteneur repliable ; déplacer, rouvrir, exporter et importer.
2. **Inventaire partagé :** tableur/base fictive et graphique associé dans Note/Edgeless/Tableur/Chart ; changer une valeur temporaire, vérifier propagation, annuler, vérifier restauration et valeurs absentes.
3. **Dessin de TP :** annotations manuscrites, surlignage, formes vectorielles, groupe, lasso et gomme ; export lisible et réouverture.
4. **Cohérence multi-pages :** plusieurs références à une donnée ; recherche exacte, détection de liens cassés et doublons configurés ; correction multi-pages, conflit de révision, récupération et annulation.
5. **Isolation :** deux espaces fictifs aux permissions différentes ; accès refusé hors périmètre, redémarrage avec activation/désactivation persistée.
6. **Charge :** mesurer le rendu, la recherche, la grille, les connecteurs et l'export sur des documents de taille croissante ; comparer à la référence plutôt que fixer des objectifs arbitraires.
7. **Rétrocompatibilité :** réouvrir des fixtures de documents/schémas/tableurs issus de l'ancienne version, sans perte ni modification indésirable.

## 4. Journal des étapes (à tenir par Codex)

Copier la fiche suivante pour chaque étape, sans effacer les précédentes.

### Bilan étape XX — [titre]

- Statut : à faire / en cours / prête pour validation / validée / bloquée
- Date et branche :
- Commit de référence :
- Commit de l'étape :
- Fonctions existantes réutilisées :
- Changements et fichiers concernés :
- Décisions et migrations :
- Tests réellement exécutés (commande, résultat) :
- Contrôles UI macOS et MCP :
- Performances mesurées :
- Captures, exports et rapports :
- Limites ou régressions restantes :
- Retour arrière / récupération :
- Prochaine étape proposée :
- Validation de Louis : en attente

### Bilan étape 01 — Audit et fondations

**Prête pour validation avec limites · 27 décembre 2026 · `affine-community`**

**Validée par Louis avec les limites documentées.** Le code de l’application, les API, les schémas et les permissions n’ont pas changé. Aucun travail d’implémentation des étapes 02 à 09.

Le fork dispose déjà de trois vues, de graphiques partagés, de groupes natifs, d’un routage et d’un export vectoriel. Les écarts les plus importants pour Dot concernent la couverture de la recherche, les garanties différentes entre les trois commandes par lot et le périmètre plus étroit de certaines commandes MCP par rapport à l’éditeur. Les résultats ci-dessous distinguent exécution locale, lecture du code et références externes.

#### Version de référence et périmètre

- **Application mesurée** — AFFiNE Desktop 0.27.5, `0873c218f3d855295f7dbe4cfd94f54beaa45d3e`. Au départ, aucun changement suivi, neuf commits locaux au-delà de la référence distante locale `33dac89`. Dépôt peu profond, 192 chemins non suivis déjà présents, dont des doublons. Leur liste est restée identique. Les essais utilisent une copie du seul arbre suivi.
- **Checkpoint** — tests et preuves dans `8fdf02ee7211e73832abb70c16237e029b3f39fd`. Le repère Git local `roadmap/01-audit` désigne le commit incluant ce journal. Pour retrouver les deux commits, utiliser `git log -2 --oneline roadmap/01-audit`. Aucun envoi distant.
- **Base** — le merge local `d5b99f5` a intégré `93d43f3` (#16094). Les [20 commits suivants sur canary](https://github.com/toeverything/AFFiNE/compare/93d43f3c0c99a4f7be8861c3c5421667548abfbb...892abdd3163b8241a6d9423a6363d16c23ac1260) ont été examinés séparément. La branche locale `canary` reste à `6ba9044`. Depuis la base intégrée, Community compte 43 commits et 767 fichiers différents (+40 820 / −107 059 lignes). Les suppressions incluent la facturation, le paiement et des ressources d’interface.
- **Branches locales à l’ouverture** — `affine-community` et `affine-classic` (`c371488`) réunissent l’éditeur et le tableur. Classic diffère de la base sur 254 fichiers. Community diffère de Classic sur 523 fichiers. Les branches isolées sont `affine-spreadsheet` (`46d822c`), `affine-v1-columns-and-toggles` (`08d9937`), `affine-v2-linked-databases-and-synced-blocks` (`eb27802`), `affine-v3-dashboards` (`794fd56`) et `affine-v4-buttons-and-templates` (`270d0ac`). Deux branches de travail subsistent, `prototype/spreadsheet` et `refactor/spreadsheet-guidelines`. Seule Community a été construite et testée.
- **Historique utile** — `d4558c3` assemble Community. `2660fa8` et `6e988e2` introduisent le pont et les droits. `b9588e1`, `d48b741` et `5453ae2` couvrent menu, liens et historique du tableur. `4d176df`, `b3d99d0` et `0873c21` couvrent persistance MCP, graphiques partagés, export, lots et vues de bases liées.
- **Fichiers de l’étape** — ce [fichier fourni](ROADMAP.md), [deux tests Playwright ajoutés](tests/affine-desktop/e2e/local-mcp.spec.ts) et [preuves expurgées](docs/audits/01/). Le fichier source téléchargé reste intact. Le modèle de journal et les huit étapes suivantes sont conservés. Seul ce Markdown racine a été ajouté explicitement malgré la règle `/*.md`.

#### Comparaison et choix de réutilisation

« Présent » désigne une capacité repérée sur la version mesurée. « À améliorer » désigne une couverture partielle. « Absent » se limite aux chemins inspectés. « Incompatible » signifie qu’une reprise directe contredirait une garantie du fork ou demanderait des vérifications préalables.

| Domaine | État du fork et preuve | Référence et décision |
| --- | --- | --- |
| Notes, recherche, audit | **Présent** pour les mentions, liens, pagination, texte et contrôle d’une page. **À améliorer** pour les propriétés, coordonnées et preuves sur tout un espace. | Réutiliser l’index AFFiNE et le filtrage par droit. La recherche de cellules est aujourd’hui séparée. Laisser à Dot l’interprétation du contexte et des dates. |
| Lots et historique | **Présent** sur une page, avec des règles d’aperçu différentes. **Absent** pour l’annulation coordonnée de plusieurs pages. | L’atomicité stricte inter-documents est **incompatible** avec les garanties du seul `transact` Yjs. Distinguer vérification, application et récupération. |
| Grille et placement | **Présent** pour le fond à points adaptatif, les guides, l’alignement et la répartition dans l’éditeur. **À améliorer** pour le pas, les lignes, les priorités d’accrochage et la parité MCP. | [#15830](https://github.com/toeverything/AFFiNE/pull/15830) propose neuf points, des réglages et un fond d’export. Conserver les guides natifs. Séparer vue, géométrie et préférences. |
| Connecteurs | **Présent** pour droite, orthogonal, courbe, attaches, libellé, taille des flèches, passage manuel et création rapide. Shift à 15° est testé. **À améliorer** pour les segments, les arrondis, l’évitement et les transformations. Ponts automatiques absents. | [Freeform](https://support.apple.com/guide/freeform/add-a-diagram-frfm1e6c3d3e/mac) et [Draw.io](https://www.drawio.com/docs/manual/connectors/waypoints-connectors/) servent de références pour créer un voisin et modifier un chemin. Partager le calcul entre gestes, MCP et export. |
| Groupes, cadres, calques | **Présent** pour les [groupes et cadres AFFiNE](https://docs.affine.pro/core-concepts/elements-of-affine/frames-and-groups) et l’ordre de rendu. Limite MCP reproduite sur le mélange forme + trait. Conteneur repliable avec restauration des attaches et arbre de calques absents. | Conserver les ID des membres. Le découpage interne du rendu ne fournit pas le panneau de [calques Draw.io](https://www.drawio.com/docs/manual/layers/). Rendre l’appartenance explicite. |
| Formes et composants | **Présent** pour rectangle, ellipse, triangle, losange, rayon, texte, styles et modèles. **Absent** pour la bibliothèque de composants réseau avec ports et instances. | Comparer les [formes Freeform](https://support.apple.com/guide/freeform/add-a-shape-line-or-arrow-frfm8479c716/mac) et les [bibliothèques Draw.io](https://www.drawio.com/docs/manual/advanced/custom-shape-libraries/). Distinguer copie avec remappage et instance liée. |
| Dessin | **Présent** pour pinceau, pression variable détectée dans le code, surligneur, gomme par objet et `draw_path`. Lasso libre, découpe partielle et édition de poignées de Bézier absents des chemins inspectés. | Le [dessin Freeform](https://support.apple.com/guide/freeform/draw-and-sketch-frfm6e3d132d2/mac) sert de référence pour les outils, la reconnaissance et l’édition des traits. Garder les anciens points et la pression. |
| Tableur, données, graphiques | **Présent et testé** pour données autonomes, plages, séries multiples, références entre pages, définition partagée et projection de base native. **Absent** pour la liaison arbitraire d’une propriété de forme à une cellule. | Conserver définition, source et placement séparés. Rendre une source indisponible explicite, sans substituer un zéro. |
| Export et retour à l’édition | **Présent** pour PNG et SVG sur page fermée ou zone. **À améliorer** pour les pièces jointes, le PDF du canevas et les sélections complexes. Import natif versionné de diagramme et aller-retour Draw.io absents. | Les [formats Draw.io](https://www.drawio.com/docs/manual/editor/save-file-formats/) illustrent la différence entre image et diagramme éditable. Le SVG observé contient des primitives. Il ne garantit pas la reconstruction du graphe. |

#### PR, dépendances et licences

La [discussion #14471](https://github.com/toeverything/AFFiNE/discussions/14471) montre l’intention. L’analyse repose sur les diffs, sans exécuter de code tiers. La [proposition globale #14720](https://github.com/toeverything/AFFiNE/pull/14720) pointe sur `794dfad` et touche 245 fichiers. Dans la [comparaison avec canary](https://github.com/toeverything/AFFiNE/compare/892abdd3163b8241a6d9423a6363d16c23ac1260...spmp:feature/advanced-diagramming-capability-merged), elle diverge à `056f2c1`, avec un commit propre et 741 commits de retard. Les 23 PR de spmp trouvées à la date de l’audit sont fermées sans fusion. Certains comportements ont pu arriver séparément. Le [relevé des 15 diffs individuels](docs/audits/01/spmp.json) donne les SHA, PR et tailles du dernier commit de chaque branche examinée.

| PR et commits | Ce qu’on peut retenir | Risque à éviter |
| --- | --- | --- |
| [#15825](https://github.com/toeverything/AFFiNE/pull/15825) `6d7042e`, [#15826](https://github.com/toeverything/AFFiNE/pull/15826) `8b93d7d` | Palettes, dégradés, pointillés | Dépendre d’une couleur propre à un seul renderer ou rompre les thèmes. |
| [#15827](https://github.com/toeverything/AFFiNE/pull/15827) `0b23fc5`, [#15828](https://github.com/toeverything/AFFiNE/pull/15828) `673fafc`, [#15829](https://github.com/toeverything/AFFiNE/pull/15829) `4e6b9c0` | Édition de segments, ponts, départ au survol, miroirs | Écraser le routage, les points manuels ou le geste Shift déjà présents. |
| #15830 `bbb0263` | Grille, accroches et export. Six commits et 104 fichiers cumulés, dont 22 fichiers dans le seul dernier diff. | PR fermée pour qualité. Isoler les comportements utiles, sans reprendre la pile. |
| [#15831](https://github.com/toeverything/AFFiNE/pull/15831) `a0b2363`, [#15832](https://github.com/toeverything/AFFiNE/pull/15832) `312dd29` | Géométrie, points de connexion, catalogue et génération | Bibliothèque massive et droits à confirmer. Écarter le générateur et les ressources en bloc. |
| [#15833](https://github.com/toeverything/AFFiNE/pull/15833) `36aee2c`, [#15834](https://github.com/toeverything/AFFiNE/pull/15834) `8edf3ab`, [#15835](https://github.com/toeverything/AFFiNE/pull/15835) `c2563fb` | Repli, propriétés, redimensionnement de cadres | Ne pas déplacer définitivement les extrémités ni créer une seconde interface de propriétés. |
| [#15836](https://github.com/toeverything/AFFiNE/pull/15836) `71f4977`, [#15837](https://github.com/toeverything/AFFiNE/pull/15837) `dd9f781`, branche `pr/16` `e2f73f8` | Métadonnées de cadre, adaptateurs PNG, Markdown et HTML | Métadonnées non fiables, export involontaire de liens privés. Valider version, taille et ressources avant tout remappage. |
| [#15839](https://github.com/toeverything/AFFiNE/pull/15839) `6fda1fc` | Réemploi de blocs de note | Un bloc réutilisable n’établit pas à lui seul un modèle d’instances de diagramme. |

Les autres PR concernent le collage, le journal, le mobile, le serveur, le store ou les notifications. Aucun import, merge, changement de dépendances ou cherry-pick. La pile de #15837 ne contient pas tous les travaux de #15832 et #15833. Les totaux des PR ne s’additionnent pas.

**Upstream.** [#16056](https://github.com/toeverything/AFFiNE/pull/16056) est déjà intégrée. `git merge-base --is-ancestor 6cee4f52 0873c21` réussit. Les tests de Shift, des poignées et de `snapPointToAngle` passent. Avant d’attribuer un défaut au fork, comparer les corrections plus récentes [#16109](https://github.com/toeverything/AFFiNE/pull/16109) sur le texte, [#16113](https://github.com/toeverything/AFFiNE/pull/16113) sur les cartes intégrées, [#16125](https://github.com/toeverything/AFFiNE/pull/16125) sur le collage en base et [#16128](https://github.com/toeverything/AFFiNE/pull/16128) sur le curseur. Ces corrections sont postérieures à la base. Leur effet local n’a pas été reproduit.

**Licences.** Les textes racine [LICENSE](LICENSE) contrôlés sur le fork, [spmp](https://github.com/spmp/AFFiNE/blob/794dfadf6eea7f003379f89d4ddcd80e15f3a4df/LICENSE), #15830, #16056 et canary concordent. Le frontend/BlockSuite hors exceptions relève de [LICENSE-MIT](LICENSE-MIT), avec conservation des mentions en cas de réutilisation. `packages/backend` et `packages/common/native` relèvent de la [licence EE](packages/backend/server/LICENSE). Les éléments tiers gardent leurs propres conditions. [Draw.io distingue son code Apache 2.0 des bibliothèques et icônes](https://github.com/jgraph/drawio/blob/dev/README.md). La provenance et les droits des ressources de #15832 restent à vérifier individuellement. Les exemples Apple et Draw.io servent de références d’usage. Aucune ressource externe incorporée.

#### Carte du code à conserver

Chemins relatifs à [BlockSuite](blocksuite/), à [Core](packages/frontend/core/src/) et au [processus principal Electron](packages/frontend/apps/electron/src/main/local-mcp/). Dans Core, « MCP » désigne [desktop/local-mcp](packages/frontend/core/src/desktop/local-mcp/), le pont local destiné à Dot. Il reste séparé des fournisseurs de modèles.

| Couche | Points d’entrée et invariants |
| --- | --- |
| Document et persistance | [Store](blocksuite/framework/store/src/model/store/store.ts), `spaceDoc`, `yBlocks`, modèles de surface et champs Yjs. [spreadsheet-storage.ts](packages/frontend/core/src/modules/doc/spreadsheet-storage.ts) place cellules, formats, règles, définitions et `defaultView` dans la Y.Map `affine:spreadsheet`. Une simple lecture de note sans tableur n’en crée pas. L’import distingue ajout et remplacement. |
| Index et audit | [DocsSearchService](packages/frontend/core/src/modules/docs-search/services/docs-search.ts), [indexeur NBStore](packages/common/nbstore/src/frontend/indexer.ts), MCP `documents.ts`, `organization.ts`, `audit.ts`. `doc_search` parcourt les pages hors corbeille et lit titre et texte local. Il s’arrête à 10 résultats ou 12 s, avec reprise par `nextOffset`. `find_links`, `search_data` et `audit_document` couvrent des besoins distincts, dont erreurs de formules, sources, graphiques vides et extrémités orphelines. |
| Pont et droits | Electron `server.ts`, `handlers.ts`, `preferences.ts`, [tools.ts](packages/frontend/apps/electron/src/main/local-mcp/tools.ts). MCP `connection.ts`, `access.ts`, `revision.ts`, `session.ts`. L’espace, la session, les autorisations de création, modification et suppression ainsi que `Doc_Read` et `Doc_Update` bornent les appels. Contrôler chaque source traversée. Une révision Yjs inclut les suppressions et sert à détecter une concurrence. Elle ne confère aucun droit. |
| Rendu et placement | `affine/blocks/surface/src/renderer/{canvas,dom}-renderer.ts`, `extensions/export-manager`, `utils/get-bg-grip-gap.ts`, `affine/gfx/pointer/src/snap`, `affine/blocks/root/src/edgeless/configs/toolbar/alignment.ts`. Le pas visuel dépend du zoom. `framework/std/src/gfx/grid.ts` est un index spatial. `align_canvas` règle six alignements. MCP `layout.ts` calcule positions, croisements, recouvrements et collisions avec les libellés, sans garantie d’un tracé optimal. |
| Géométrie | `affine/model/src/consts/{shape,connector}.ts`, `elements/{shape,connector}`, `affine/gfx/connector/src/connector-{tool,snap,manager,watcher}.ts`, `edgeless-auto-complete.ts`. Les extrémités natives incluent sans pointe, flèche, cercle, losange et triangle. Les points manuels et la taille des flèches sont stockés. Le chemin courbe n’applique pas les passages comme le chemin orthogonal. MCP `canvas.ts` traite création, modification, suppression et regroupement. |
| Hiérarchie et dessin | `affine/gfx/group`, `affine/blocks/frame/src/frame-manager.ts`, `FrameBlockSchema` v1, `framework/std/src/gfx/layer.ts`, `affine/gfx/brush/src/{brush,highlighter,eraser}-tool.ts`. Le groupe MCP accepte 2 à 100 formes libres non verrouillées. `ungroup_canvas` attend un groupe racine. Le pinceau peut enregistrer une pression par point. La gomme supprime des objets entiers. |
| Données et graphiques | Core `components/spreadsheet/{model,grid,sheet-layout,sheet-history,formula-functions,live-sources,live-values,chart-model,chart-image}.ts`. [ChartBlockSchema](packages/frontend/core/src/blocksuite/chart/model.ts) et [linked-data](packages/frontend/core/src/blocksuite/linked-data/model.ts) v1. Sources `own`, `sheet` ou `table`, X commun ou par série pour la dispersion. MCP `sheets.ts`, `sheet-operations.ts`, `sheet-batch.ts`, `data.ts`, `charts.ts`. Conserver filtres, validations, formats conditionnels, cellules fusionnées, définitions et références inter-pages. |
| Entrées et sorties | Core `components/spreadsheet/csv.ts`, MCP `office.ts`, `exchange.ts`, `files.ts`, `canvas-export.ts`, `canvas-vector.ts`, `canvas-svg.ts`, `canvas-views.ts`. Les chemins de rendu éditeur et d’export MCP sont distincts. Vérifier leurs sorties sur les mêmes données. `export_document` accepte Markdown, PDF et DOCX. `export_canvas` accepte PNG et SVG et renvoie aussi une image PNG au client. |

#### Décisions techniques et dépendances, sans implémentation

1. **02 après validation de 01.** Vérifier les champs réellement couverts par l’index existant et le délai de mise à jour avant toute extension. Toujours filtrer l’espace, la page et la source, y compris les extraits. Conserver les ID stables et les preuves de chaque résultat. Un résultat vide avec `hasMore` ne termine pas le parcours.
2. **03 après 02.** Les trois moteurs existent. [batch_blocks](packages/frontend/core/src/desktop/local-mcp/blocks.ts) et [batch_canvas](packages/frontend/core/src/desktop/local-mcp/canvas.ts) prévisualisent par défaut et demandent une révision pour appliquer. **Attention à [batch_spreadsheet](packages/frontend/core/src/desktop/local-mcp/sheet-batch.ts)**. Il valide dans une copie, puis écrit si `preview` est omis. Il vérifie `expectedRevision` seulement si elle est fournie. `layout_canvas` exige aussi un `preview: true` explicite pour simuler. Utiliser systématiquement un aperçu explicite avec ces commandes. Préserver la compatibilité des clients existants.
3. **Garantie de récupération.** Une transaction Yjs groupe les notifications d’un document. Elle ne restaure pas automatiquement l’état si une exception survient. [SessionLog](packages/frontend/core/src/desktop/local-mcp/session.ts) capture les écritures synchrones sur blocs et tableur, avec compensation locale par `Y.UndoManager`. Historique limité à 50 entrées et 8 gestionnaires d’annulation. Contrôle de révision et de droits à l’annulation, sans garantie après redémarrage. Pour plusieurs pages, préparer toutes les opérations sans écriture, revalider accès et révision au dernier moment, appliquer et relire chaque document. En cas d’échec, compenser en ordre inverse uniquement si les révisions concordent encore. Signaler les états partiels et proposer une récupération manuelle dès qu’un tiers a modifié une page. Une synchronisation distante peut observer un état intermédiaire.
4. **04 à 08.** Garder l’ordre et les dépendances du tableau initial. La géométrie de placement précède le routage, qui conditionne le repli des groupes et les ports des formes. Le dessin réutilise la sélection et les transformations. Limiter les recalculs aux objets touchés. Étendre les commandes existantes et les barres natives. Pour toute évolution ultérieure, suivre [CONTRIBUTING](docs/CONTRIBUTING.md), les extensions BlockSuite et `@affine/i18n`. Le seul `AGENTS.md` suivi est propre à iOS.
5. **09 et compatibilité.** Aucune migration à cette étape. Préférer des champs facultatifs avec valeurs historiques et une lecture sans écriture. Conserver les ID lors d’une édition, remapper en deux passes les ID et les liens internes lors d’une copie. Garder les références externes uniquement après autorisation. Tester ouverture, sauvegarde et retour à l’ancien lecteur sur copies. Avant tout changement incompatible, versionner le schéma, garder un instantané antérieur et vérifier migration, répétition et restauration. Aucun outil MCP supplémentaire à ce stade.

#### Exécution et preuves

Tous les tests d’écriture ont utilisé des profils temporaires locaux et des documents fictifs. L’application installée, les notes personnelles, Main, PVE et Proxmox sont restés hors périmètre. Aucun serveur de synchronisation sollicité pour les essais. Les captures viennent de l’application Electron pilotée par Playwright, avec des interactions réelles dans l’éditeur. Les appels MCP passent par le client local. Dot lui-même n’a pas été piloté.

| Contrôle | Résultat observé |
| --- | --- |
| Préparation | macOS 27.3.1 arm64, Node 22.23.4, Yarn 4.18.0 du dépôt, Electron 43.8.3. Copie isolée du commit, dépendances et module natif arm64 locaux réutilisés. [Instructions de compilation](docs/BUILDING.md) et [client de bureau](docs/building-desktop-client-app.md). |
| `yarn lint` | **Échec préexistant**. `oxlint --deny-warnings` passe puis `oxfmt --check .` signale [docs/spreadsheets-and-charts.md](docs/spreadsheets-and-charts.md) sur 7 564 fichiers. Après ajout des tests et preuves, un second passage sur 7 567 fichiers retrouve uniquement ce même écart. Le guide est inchangé. Oxlint et oxfmt ciblés sur le test ajouté passent, ainsi que le format des preuves JSON. |
| `yarn typecheck` | Premier essai bloqué par 16 erreurs TS2307 sur les JSON générés. Après `yarn workspace @affine/templates build`, réussite avec `GOMEMLIMIT=6GiB GOMAXPROCS=6 yarn typecheck`, puis nouvelle réussite avec les deux tests ajoutés. |
| Build macOS | `NODE_ENV=production BUILD_TYPE=stable`, exécution de `r ./scripts/build-layers.ts` dans Electron, puis `BundleCommand.buildWithRspack(new Package('@affine/electron-renderer'))` depuis la racine. Le premier essai du renderer exigeait les métadonnées Git absentes de l’archive. Reprise avec Git au même commit réussie. Coque Electron locale réutilisée, fichiers compilés et ressources web remplacés dans la copie, ASAR reconstruit, signature ad hoc et `codesign --verify --deep --strict` réussis. Lancement et redémarrages de cette copie vérifiés. Pas de recompilation Rust complète, de distribution Forge, de notarisation ni d’installation. |
| Vitest | **328/328**, 46 fichiers, 82,65 s. `BUILD_TYPE=stable node_modules/.bin/vitest run --reporter=default --maxWorkers=4 $(cat docs/audits/01/vitest.txt)`. [Sélection complète](docs/audits/01/vitest.txt), dont accrochage et Shift, groupes, tableur, graphiques, instantanés anciens, données liées, MCP et Electron. |
| Playwright macOS | **21/21 existants** en 1,7 min, puis **2/2 nouveaux** en 7,6 s. Dans la copie, `electron/resources/web-static` pointe sur le renderer construit. Commande de reprise des deux fichiers ci-dessous. Les 23 tests ont été exécutés en deux passages. |
| App empaquetée, profil fictif | Catalogue réel, lots de notes, base liée filtrée et charge croissante vérifiés. Sur un autre profil, trois démarrages successifs, conservation des droits, relecture des objets puis arrêt manuel durable. [Extraits des journaux, résultats individuels et empreinte ASAR](docs/audits/01/results.txt). |

```sh
BUILD_TYPE=stable AFFINE_DISABLE_UPDATES=1 node_modules/.bin/playwright test \
  -c tests/affine-desktop/playwright.config.ts --workers=1 --reporter=list \
  tests/affine-desktop/e2e/local-mcp.spec.ts \
  tests/affine-desktop/e2e/spreadsheet-menu.spec.ts
```

**Ce que les parcours établissent**

- **Catalogue.** [96 outils réellement annoncés](docs/audits/01/catalogue.json) dans l’espace local avec les trois droits d’écriture activés. Concordance de `tools/list`, de `discover_tools` et de chaque domaine. Espace 7, notes 24, organisation 16, tableur 11, graphiques 7, canevas 14, bases 12 et fichiers 5. Dix-huit outils renvoient un exemple. Le calcul local via `describeTools` donne 26 outils en lecture seule et 96 avec tous les droits. Avec le paramètre synchronisé, la même fonction donne 28 ou 101. L’écart de cinq correspond à `list_comments`, `add_comment`, `resolve_comment`, `get_sharing` et `set_sharing`. Les 101 du repère Dot ne sont donc pas confirmés sur un serveur réel.
- **Notes.** Mise en forme, hiérarchie, mentions, import/export de fichiers et annulation. Le nouveau test relit 100 blocs par pagination, vérifie le refus de 101 opérations, l’absence d’écriture en aperçu, la mention conservée après édition et le retour exact à l’état initial en une annulation.
- **Edgeless.** [Capture du réseau](docs/audits/01/diagram.png), disposition, connecteurs, éditions et suppressions par lot, révision périmée, annulation et export d’une page fermée. Le second test crée deux formes RFC 5737, un lien et un trait. Le groupe mixte est refusé sans changement de révision. Le [groupe de formes](docs/audits/01/group.svg) s’exporte puis se dégroupe sans changer les ID ou extrémités. Contrôle distinct après relance de l’app empaquetée sur un groupe encore constitué.
- **Tableur et graphiques.** [Capture des commandes](docs/audits/01/sheet-history.png), choix du mode initial, création par la barre des menus, réouverture, fusion, case à cocher, annuler/rétablir, CSV, XLSX, erreurs `CELL_INVALID`, `CELL_VALIDATION`, `CELL_LOCKED` et `CELL_LINKED`. Après redémarrage, la modification de B2 de 12 à 79 est présente dans le graphique lié à deux séries. Les points autonomes restent identiques. Un scénario séparé teste la définition partagée entre pages et vues, ainsi que la protection du propriétaire.
- **Sources et export.** [Table filtrée PNG](docs/audits/01/linked-table.png) et [SVG](docs/audits/01/linked-table.svg), liste, galerie, tableau de bord, disparition et restauration d’une source. Les trois SVG conservés sont du XML lisible sans balise image, `foreignObject`, script ni données bitmap. Pour les pièces jointes bitmap, le chemin actuel peut produire un avertissement et un substitut. Le test ne démontre pas une fidélité universelle.
- **Accès.** Un pont en lecture seule refuse les opérations non accordées. Les permissions exactes reviennent après redémarrage, un arrêt manuel supprime l’activation persistante, l’espace B n’hérite ni des droits ni des documents de A. La boucle complète A → B → A et les conflits entre appareils restent à démontrer.

#### Mesures de référence

Dans la copie Mac empaquetée, chaque schéma fermé comporte une note, des rectangles de 140 × 60 sur six colonnes espacées de 212 × 104 et des connecteurs étiquetés entre voisins d’une ligne. Création par lots de 60 formes au plus. Délais aller-retour MCP en millisecondes, incluant la réponse au client. Trois aperçus consécutifs puis un SVG et un PNG complets. [Données brutes, opérations par lot, tailles et avertissements](docs/audits/01/measures.json).

| Formes + liens | Lecture, 1re page | Titre exact, 1re page | Placement en aperçu | Aperçus PNG | SVG entier | PNG entier |
| --- | ---: | ---: | ---: | --- | ---: | ---: |
| 12 + 10 | 17,5 | 7,8 | 17,0 | 68,0 / 49,5 / 31,7 | 34,2 | 34,7 |
| 60 + 50 | 25,0 | 6,1 | 203,0 | 63,9 / 60,6 / 85,3 | 81,0 | 74,1 |
| 180 + 150 | 11,2 | 2,9 | 299,8 | 93,3 / 95,5 / 109,8 | 146,9 | 198,1 |

Aucun avertissement sur ces six exports complets. Dans le test Playwright distinct avec 24 formes, 20 connecteurs, un cadre et deux notes, les aperçus ont pris 19, 11 et 10 ms, le PNG entier 27 ms et le [SVG entier](docs/audits/01/full.svg) 17 ms. Les schémas, processus et conditions de cache diffèrent. On ne peut pas extrapoler ces chiffres à un grand espace synchronisé, au temps de rendu d’un geste ni à une recherche globale.

**Critères de comparaison pour la suite.** Rejouer les mêmes données sur la même machine, distinguer démarrage à froid et répétitions, comparer médiane et dispersion sur plusieurs séries. Examiner tout ralentissement reproductible au-delà de la variabilité de la référence et toute perte de texte, d’attache, de droit ou de révision. Mesurer séparément la fluidité du panoramique, du zoom et de la grille, le nombre de recalculs et la mémoire. Ces derniers indicateurs n’ont pas été instrumentés. Les plafonds actuels protègent le transport et ne constituent pas des objectifs de vitesse.

#### Limites, récupération et validation

- Le lot canevas est borné à 150 opérations, avec contrôle de collision jusqu’à 500 boîtes et 1 500 segments. L’aperçu PNG est limité à 1 280 px de côté, le rendu complet à 8 192 px et 16 Mpx, avec réduction selon la taille de réponse. Jusqu’à 16 pages liées et 2,5 s d’attente de disponibilité. Les tables liées affichent au plus 100 lignes et 1 000 cellules, les tableaux de bord 12 widgets et jusqu’à 50 groupes détaillés par série.
- Le formatage global reste rouge. Les différences d’aperçu et les restrictions de groupes sont des comportements existants. Aucun échec fonctionnel observé dans les suites sélectionnées. La suite intégrale du monorepo, la matrice des anciens clients, le matériel iPad/Apple Pencil, les gestes physiques, Windows, Linux, Mac Intel et la synchronisation distante n’ont pas été validés. Les tests de données anciennes couvrent des instantanés synthétiques, sans ouvrir de document personnel.
- **Retour arrière.** Le binaire installé et les données de travail n’ont subi aucune migration. Pour rejouer la version mesurée, utiliser une copie isolée de `0873c21` et un profil neuf. Pour retirer ce checkpoint, inverser localement le commit du journal puis `8fdf02e` par `git revert` après vérification de l’état Git. Aucun reset de branche ni d’espace n’est nécessaire.
- **Suite proposée.** Attendre l’accord explicite de Louis avant l’étape 02. Le même arrêt pour validation s’appliquera après chaque étape.

#### Correctif validé pour exécution entre les étapes 01 et 02

La description précédente reflète uniquement le comportement de la version de référence. Désormais, `batch_spreadsheet` et `layout_canvas` prévisualisent par défaut. L’application exige `preview: false` et une révision actuelle. [Migration des clients MCP](docs/local-mcp.md#compatibility-change-for-spreadsheet-and-layout-writes).

Le correctif séparé `d03ed13` inclut les contrôles de révision, le catalogue, les appelants, les tests et l’exclusion des aperçus de l’historique MCP. Les deux commandes refusent une application sans révision (`REVISION_REQUIRED`) ou avec une révision périmée (`REVISION_CONFLICT`). Leur niveau de permission reste inchangé. Le test compare les cellules, les objets, les révisions et l’historique avant et après chaque appel, puis vérifie l’application explicite. Un aperçu sur une note sans feuille ne crée pas de tableur.

### Bilan étape 02 — Recherche globale et audit du MCP

**Prête pour validation avec limites · 27 décembre 2026 · `affine-community`**. Louis a validé l’étape 01 avec ses limites. Étape 02 ensuite validée par Louis avant le début de 03.

- **Références Git.** Départ `a552365`, correctif préalable `d03ed13`, réalisation `937c55c`. Le repère local `roadmap/02-search-audit` inclut ce journal. Aucun envoi distant.
- **Recherche.** [search.ts](packages/frontend/core/src/desktop/local-mcp/search.ts) réunit les lectures de `doc_search` et `search_data`. Notes, bases et propriétés, tableaux, valeurs brutes ou calculées, textes de formes et libellés de liens sont localisés par page et identifiants. Le résultat inclut le chemin AFFiNE, le contexte et la date de modification quand elle est disponible. Les occurrences d’un même bloc donnent à Dot les éléments pour comparer deux affirmations. Aucun verdict automatique sur leur sens ou leur date.
- **Portée et fraîcheur.** [scope.ts](packages/frontend/core/src/desktop/local-mcp/scope.ts) réutilise `withPage`, les droits de lecture, les dossiers, les tags et les projections autorisées. L’identifiant d’espace vérifie la connexion active sans la changer. L’index textuel asynchrone de l’interface ne couvre pas de façon fiable les propriétés et cellules calculées. Le MCP relit les champs courants, sans second index à synchroniser. La modification d’une cellule est visible dès l’appel suivant. L’ordre est stable à contenu et autorisations constants. Repartir du début après une modification.
- **Audit.** [audit.ts](packages/frontend/core/src/desktop/local-mcp/audit.ts), [workspace-audit.ts](packages/frontend/core/src/desktop/local-mcp/workspace-audit.ts) et [audit-rules.ts](packages/frontend/core/src/desktop/local-mcp/audit-rules.ts) étendent `audit_document` à une page, un dossier ou l’espace explicitement choisi. Contrôles des mentions et vues, sources graphiques, plages, formules, liens, membres de groupe ou emplacements orphelins et cycles de plages. Un doublon indique les deux emplacements et le groupe comparé. Les IPv4 exigent un réseau ou un domaine renseigné. Les exceptions sont configurables. Les suggestions ne lancent aucune correction.
- **Compatibilité.** Aucun outil supplémentaire, aucune migration. Les exemples et schémas de [discover_tools](packages/frontend/apps/electron/src/main/local-mcp/tools.ts) et le [guide MCP](docs/local-mcp.md#search-and-audit-with-dot) décrivent les filtres et les limites. Une page peut fournir plusieurs résultats. Utiliser le curseur opaque `nextOffset`. Les anciens champs `issues`, `findings` et `total` de l’audit restent disponibles. Le routage passe par `documents.ts`, `exchange.ts`, `connection.ts` et `access.ts`.

#### Essais ciblés et résultats

[Extraits des exécutions](docs/audits/02/results.txt) · [Playwright](tests/affine-desktop/e2e/local-mcp.spec.ts) · [Vitest](packages/frontend/core/src/desktop/local-mcp/documents.spec.ts)

| Contrôle | Résultat |
| --- | --- |
| Compilation macOS arm64 | Couches Electron via `r ./scripts/build-layers.ts` et renderer de production via `BundleCommand.buildWithRspack` réussis dans la copie isolée de 01. Module natif réutilisé. Application pilotée par Playwright, sans remplacement de l’installation. |
| TypeScript et format | `tsc -b` sur les projets Core, Electron et tests desktop réussi. `oxlint --deny-warnings` et `oxfmt --check` sur les 15 fichiers TypeScript concernés réussis. Format du guide vérifié. Le lint global, en échec en 01 sur un autre guide, n’a pas été relancé. |
| Vitest ciblé | 2/2 sélectionnés dans `documents.spec.ts`. Aucune ouverture de page refusée. Deux liens réciproques sans chevauchement ne produisent pas de cycle. |
| Playwright sur la compilation finale | 3/3 en 9,5 s avec `playwright test -c tests/affine-desktop/playwright.config.ts --workers=1 tests/affine-desktop/e2e/local-mcp.spec.ts -g 'sheet and layout require\|scoped MCP'`. Aperçus et historique intacts, contrôle des droits et révisions, recherche et audit sans écriture. |
| Mesures ponctuelles sur données fictives | 6 ms pour cinq résultats exacts sur trois pages de résultats, filtres dossier imbriqué et tag. 7 ms pour l’audit de deux documents et cinq enregistrements. Une mention et une vue indisponibles, un seul doublon dans le même réseau. Aucune alerte entre réseaux distincts. Exception vérifiée. Ces délais ne prédisent pas ceux d’un gros espace. |

Cinq autres scénarios existants distincts ont réussi sur les compilations intermédiaires, dont les liens graphiques, les pièces jointes, le rendu et la pagination. Les deux premiers échecs de préparation des nouveaux tests ont été corrigés puis rejoués avec succès. Le premier lisait une feuille encore inexistante et le second envoyait deux lectures simultanées à un client séquentiel.

**Limites.** La recherche globale visite au plus 200 pages candidates par appel et fournit une reprise. Un audit refuse un périmètre trop large au lieu de déclarer un résultat partiel sain. Réduire le périmètre si plus de 200 pages lisibles ou si le budget de 12 secondes est dépassé. Deux audits séparés ne comparent pas leurs doublons. Les règles utilisent les noms de propriétés ou la première ligne du tableur et ne déduisent pas le réseau. Les scénarios ne couvrent pas chaque forme de donnée corrompue, les gros espaces, les autres plateformes, Dot en personne ou la synchronisation distante. Seuls des profils et documents locaux fictifs ont été utilisés. Aucun accès aux documents personnels ni à Proxmox.

**Retour arrière.** Pour isoler la version antérieure à 02 tout en conservant la protection des aperçus, utiliser une copie de `d03ed13`. Aucun retour arrière de données n’est requis. Validation de 02 reçue.

### Bilan étape 03 — Transactions multi-pages et fiabilité MCP

**Prête pour validation avec limites · 27 décembre 2026 · `affine-community`**. Louis a validé 02. Départ `c203967`. Le repère Git local `roadmap/03-batch-documents` identifie le commit de cette étape, journal inclus. Aucun envoi distant.

#### Décisions et périmètre

- **Correction de 02.** [Audit des références](packages/frontend/core/src/desktop/local-mcp/workspace-audit.ts), [graphiques](packages/frontend/core/src/desktop/local-mcp/audit.ts) et projections temporaires `live-sources.ts` / `live-values.ts`. Un refus de lecture, une page inconnue localement ou une source externe non vérifiable donnent `SOURCE_INACCESSIBLE`, sans dévoiler la cible. Un bloc absent sur une page lisible, une référence malformée ou une cible en corbeille dont la lecture est autorisée restent signalés comme cassés.
- **API.** [Catalogue Electron](packages/frontend/apps/electron/src/main/local-mcp/tools.ts), [coordinateur](packages/frontend/core/src/desktop/local-mcp/batch-documents.ts) et [guide avec exemple et récupération](docs/local-mcp.md#coordinate-changes-across-pages-with-dot). `batch_documents` rassemble les schémas et moteurs de `blocks.ts`, `sheet-batch.ts` et `canvas.ts`. Les appels existants conservent leur signature. Un identifiant par sous-lot, un sous-lot par outil et page, au plus 16 sous-lots et huit pages avec les sources. Aucune migration.
- **Préparation.** Par défaut, aperçu sans écriture ni historique. Les contrôles portent sur l’espace connecté, le cumul des droits MCP, la lecture et la modification par page, les préconditions de chaque moteur, les sources et les révisions. Pour appliquer, fournir `preview:false`, chaque `expectedRevision` et les révisions des sources en lecture seule. La liaison à une plage elle-même liée dans le lot est refusée.
- **Écriture et annulation.** [Session](packages/frontend/core/src/desktop/local-mcp/session.ts), `connection.ts` et `documents.ts`. Une transaction Yjs par page, sans attente entre écritures. Révision et droits revérifiés. `undo_change` utilise le `changeId` du lot et son `undoDocId` comme `docId`. Les trois permissions d’écriture restent nécessaires. Seules les transactions du lot sont capturées. Toute édition ultérieure d’une page modifiée invalide l’annulation globale. Historique en mémoire, huit changements annulables au maximum.
- **Limite CRDT.** Aucune atomicité entre documents. Les états intermédiaires peuvent être synchronisés. Une exception Yjs peut déjà avoir écrit. Le coordinateur tente donc une compensation en ordre inverse, y compris sur la page en échec. `BATCH_ROLLED_BACK` implique de relire les révisions. En cas de `PARTIAL_COMMIT`, `PARTIAL_UNDO`, arrêt brutal ou réponse perdue, relire les pages, rapprocher les opérations de l’aperçu et de l’historique, conserver les éditions concurrentes et prévisualiser seulement les corrections restantes. Aucun journal durable de récupération.

#### Preuves ciblées

| Contrôle | Résultat |
| --- | --- |
| [Vitest multi-pages](packages/frontend/core/src/desktop/local-mcp/batch-documents.spec.ts), [catalogue](packages/frontend/apps/electron/test/local-mcp/server.spec.ts), sessions et gestionnaires Electron | 18 tests sélectionnés réussis dans quatre fichiers, 7 hors périmètre ignorés. Documents Yjs fictifs, trois moteurs réels, modèles de l’éditeur et onglets simulés. Aperçu sans création de feuille, succès, révisions et texte périmés, droits refusés ou révoqués, liens, erreurs d’audit, annulation et expiration. |
| Pannes injectées | Exception après écriture dans la seconde page, compensation des deux pages puis reprise après relecture. Avec édition concurrente, la saisie est conservée et la page signalée. Un changement en cours d’annulation provoque `PARTIAL_UNDO` sans écrasement. |
| Persistance et isolation | Trois processus Node distincts ont utilisé les fonctions de `preferences.ts` sur un profil temporaire. A avec édition seule et B en lecture seule, relecture A → B → A, désactivation immédiate de B, puis seul A au redémarrage suivant avec ses droits initiaux. Le test des gestionnaires refuse le contrôle d’un autre onglet. |
| Vérifications statiques | Oxfmt et Oxlint sur les 14 fichiers TypeScript concernés. `tsc -b` ciblé sur Core et Electron dans la copie isolée. Aucun diagnostic final. |

**Limites et suite.** Les tests de redémarrage couvrent les préférences dans des processus séparés. Le redémarrage de l’application macOS, les gestes réels, Dot, le rendu et la synchronisation distante restent à vérifier. À la demande de Louis, les builds macOS complets et la régression générale sont reportés à la fin de 09. Aucun document personnel, compte, serveur ou binaire installé modifié. Pour revenir au code précédent, utiliser une copie de `c203967`. Le retour de version ne défait pas les écritures de contenu. **Étape 03 validée par Louis avant le début de 04.**

### Bilan étape 04 — Grille et placement précis

**Prête pour validation avec limites · 27 décembre 2026 · `affine-community`.** Départ `c6db8a4`. Louis a demandé l'installation de la version de travail sur son Mac pour essayer les nouveautés.

- Grille adaptative, points/lignes/masquée, pas de 4 à 256 unités, accrochages indépendants à grille/objets/guides, guides X/Y, placement précis et verrouillage des proportions pour formes compatibles, déplacement clavier. Réutilisation des mécanismes Edgeless ; réglages locaux par page et espace.
- MCP : `layout_canvas` prend en charge les modes inspect, arrange, align, distribute, resolve et grid. Aperçu par défaut, révision requise à l'application, formes verrouillées et groupées respectées. `batch_canvas` accepte la rotation numérique. Guide complété dans [docs/local-mcp.md](docs/local-mcp.md).
- Tests de Codex : 11 tests ciblés réussis (4 fichiers ; 10 tests hors sélection), lint/format ciblés et TypeScript ciblé sans diagnostic dans les journaux stage04. Couches Electron et renderer macOS compilés dans la copie isolée.
- Installation terminée par Dot : vérification de la signature ad hoc du paquet, ouverture effective de l'éditeur avec un profil fictif distinct, sauvegarde zip précédente vérifiée et ancienne app complète conservée. Le paquet installé dans `/Applications/AFFiNE.app` correspond au paquet préparé ; Main s'est rouvert et le catalogue MCP annonce 102 outils, dont `batch_documents` et les nouveaux modes de placement. Aucune écriture dans les notes réelles.
- Vérification MCP sur la page fictive TEST MCP · Vues (26/12) : aperçu grid sur trois formes, positions calculées, révision inchangée. Aucun test d'application ou d'annulation sur les documents personnels.

**Limites :** la régression générale, les cas visuels détaillés (zoom, déplacement, raccourcis), les mesures de gros canvas, les autres plateformes et la synchronisation distante restent à vérifier à l'étape 09 ou par Louis lors de son essai. La sauvegarde antérieure au remplacement est dans `~/Desktop/notes/Sauvegardes AFFiNE`. Aucun retour arrière du profil ni migration de données effectués. Ne commencer l'étape 05 qu'après validation de Louis.

**Démarrage : exécuter uniquement l'étape 01.**

### Prototype Dot étape 05 — Connecteurs
- Branche `dot/edgeless-advanced`, à partir de `dc3addd`. App principale inchangée.
- Rayon de coin orthogonal et pointillés persistants et optionnels, même géométrie pour canvas, DOM et export SVG ; contrôles dans la barre du connecteur. Réinitialisation de la route manuelle. Poignées des segments internes orthogonaux avec préservation des extrémités, annulation et refus si une édition concurrente a modifié la route.
- MCP : rayon, style de trait, extrémités individuelles, distance du texte ; lecture de ces propriétés. Les points existants et le geste Shift upstream sont préservés.
- 16 tests géométriques ciblés passés, lint ciblé et TypeScript Core/Electron/BlockSuite OK. Les tests UI et les exports intégrés ne sont pas encore exécutés.
- Reste à implémenter : saut aux croisements, évitement multiforme plus performant, nouvelle bibliothèque de marqueurs, ajout de points au premier/dernier segment et gestion avancée des transformations. Ne pas considérer l'étape achevée intégralement.

### Branche expérimentale Dot — étapes 05 à 09 (27 décembre)

- 05 : transitions arrondies, pointillés, ponts aux croisements, poignées de segments internes, réglage par MCP ; pas d'algorithme complet de routage multiforme ni de bibliothèque ERD étendue.
- 06 : groupes mixtes de primitives et groupes racine imbriqués, renommage/verrouillage et translation contrôlée, hiérarchie lisible au MCP. Les blocs note/image et le redimensionnement de groupe ne sont pas inclus ; conteneurs repliables avec ancrages de substitution et vrai panneau de calques à faire.
- 07 : 12 styles/fiches natifs catégorisés réseau, architecture et organigramme, palette et recherche MCP ; composants exportables en opérations batch, réinsérables avec nouveaux IDs. Pas de bibliothèque de pictogrammes externe, favoris persistés, catalogue utilisateur de composants ou instances synchronisées.
- 08 : variantes pen/pencil/fountain/marker, pression MCP, rendu vectoriel avec opacité, gomme partielle Shift pour traits non verrouillés, non groupés et sans rotation. Plume Bézier éditable, lasso libre, aquarelle, inclinaison Apple Pencil et reconnaissance de formes restent à faire.
- 09 : liaison cellule de tableur vers libellé de forme, projection locale autorisée et réactive, export SVG/PNG, option d'intégration d'images compatibles au SVG, échange de composants natifs avec sous-ensemble Draw.io XML. Pas de fidélité Draw.io complète, de PDF canvas vectoriel, de liaison directe à une ligne de base ou de propriétés arbitraires. Pas de migration ni d'écriture dans les documents de Louis pendant les tests.
- La documentation et les limites sont dans docs/local-mcp.md. Le binaire installé de l'étape 04 reste intact tant que la version expérimentale n'a pas passé les contrôles de lancement, d'édition et du MCP.

#### Validation de la branche expérimentale

- TypeScript ciblé Core/Electron/BlockSuite/tests desktop : réussi. Lint ciblé : réussi sur les fichiers modifiés (la vérification globale n'est pas revendiquée).
- Régression Vitest : 355 tests de référence et nouveaux tests, 342 réussis au premier passage ; les 13 échecs étaient liés au socket sandbox et au module natif non copié. Les deux suites concernées passent après copie du module arm64 de référence et lancement autorisé ; deux tests Draw.io supplémentaires passent dans l'environnement DOM adapté. Tests de géométrie, pression, découpe, transactions et récupération inclus.
- E2E Electron : 27/28 au premier passage, puis le dernier scénario du tableur (clic intercepté après fermeture d'une fenêtre) réussit isolément. Tests supplémentaires ciblés : 3/3, dont gomme partielle réelle et SVG hybride. Aucune régression reproductible dans les cas exécutés.
- La bibliothèque de formes et le menu de stylos sont testés par de vrais clics, et les formes/traits sont ensuite relus par le MCP. L'édition d'une cellule fictive se reflète dans le libellé et l'export SVG ; l'export d'un composant ne contient pas la valeur liée. Import Draw.io minimal testé avec des données fictives.
- Build macOS : couches Electron et renderer de production réussis, empaquetage ASAR sur la coque Mac existante, signature et lancement dans un profil neuf. Module natif arm64 antérieur réutilisé. Main non utilisé pour les essais d'écriture. Journal local : `~/Documents/AFFiNE-Dot-validation`.
- Version expérimentale, sans prétendre livrer intégralement les étapes 05–09. Les fonctionnalités non implémentées restent explicitement listées. Les tests iPad/Apple Pencil, synchronisation distante et toutes les plateformes restent à mener.

#### Installation expérimentale vérifiée

- À la demande explicite de Louis, remplacement du bundle principal après réussite des contrôles. Fermeture normale de l'ancienne app via le menu, archive ZIP testée sans erreur et bundle antérieur conservé intégralement dans `~/Desktop/notes/Sauvegardes AFFiNE` (nom `AFFiNE-avant-Dot-20261227-235816`). Aucun changement du profil et aucune écriture de notes personnelles par Dot.
- Application expérimentale relancée à 23 h 58 ; Main ouvert, 106 outils MCP réellement annoncés avec les permissions précédentes. Lecture du catalogue : 12 presets. Vérification du paquet installé et comparaison de l'ASAR avec le paquet signé.
- État : prototype installé sur le Mac, **non fusionné** dans `affine-community`. Tests et limites ci-dessus. Reprendre les fonctionnalités restantes après retour de l'utilisateur ; ne pas assimiler cette installation à une finalisation complète de la roadmap.

### Correctif complémentaire — blocs liés (28/12/2026)

- Reproduction : cliquer sur l'en-tête d'une base liée n'établissait pas une sélection de bloc persistante. Le même mécanisme que les graphiques est appliqué aux vues liées et boutons, sans intercepter les contrôles d'édition.
- Tests Electron : sélection persistant dans Note et dans une note Endless en édition, filtre utilisable, rendu base liée et bouton. Export vectoriel : blocs synchronisés, dashboard tableur et titre du bouton ; garde d'accès et retrait de la source testés. Les trois scénarios ciblés passent. TypeScript, build renderer et démarrage d'un profil isolé validés.
- La démo dans Main « DÉMO · AFFiNE — laboratoire interactif » est composée de six pages fictives. Elle ne modifie pas les cours ou PVE. Le bloc Note/Endless standard se rendait déjà dans le test baseline ; le cas exact de disparition signalé dans une note personnelle reste à identifier si le symptôme persiste.

### Guide de bienvenue — 28/12/2026

- Premier démarrage local : guide natif en français ou anglais, accessible directement. Cartes de présentation, colonnes, callouts, tâches, base liée, dashboard et actions ; tableur formaté, formules et cases à cocher ; canevas cadré avec organigramme, quatre stylos, graphique et label reliés.
- Menu Découvrir AFFiNE : création explicite uniquement dans l'espace courant, réouverture sans doublon ; anciennes notes et anciens guides conservés.
- Test Mac Electron sur profil neuf : modifier B3 de 18 à 24 actualise le total, le graphique Note et Endless ; vue Endless cadrée entièrement ; menu existant testé avec un deuxième espace local. Non-régression de sélection et 5 tests unitaires de premier démarrage réussis. TypeScript et build renderer validés. Les tests web et autres plateformes restent à exécuter.
