# AFFiNE — Blocs dynamiques (prochaine phase)

État au 28/12/2026 : première implémentation sur la branche de développement isolée; validation en cours. Base Community 3fff809f ; aucune modification des branches de release Community et Classic. Priorité : ne pas déstabiliser la release.

## État initial vérifié dans le dépôt

- Le modèle Gantt Chart.zip est un snapshot composé de 17 formes, 2 groupes, 9 notes et 9 paragraphes. Les modèles Monthly Calendar, Project Tracking Kanban, Project Planning et autres existent dans la bibliothèque Edgeless.
- Les graphiques autonomes, liens interdocuments, projections de cellules, références de graphiques, données liées (table/list/gallery/dashboard), boutons et étiquettes de formes liées à une cellule existent déjà.
- Le MCP a un historique de session, une révision optimiste et des lots avec aperçu ; l'historique n'est pas celui de toutes les modifications utilisateur depuis la dernière visite.
- Sources : docs/local-mcp.md, docs/spreadsheets-and-charts.md, packages/frontend/core/src/blocksuite/linked-data/model.ts et components/spreadsheet/live-values.ts.

## Règle centrale — décision de Louis, 28/12/2026

- Par défaut, une valeur ou propriété liée est modifiable depuis toutes ses représentations autorisées (Note, Endless, Tableur, Gantt, vues et composants). Modifier une instance modifie le même objet logique et toutes les vues reflètent cette valeur.
- Une option facultative **Source de vérité** désigne une représentation unique comme point de modification ; les autres sont en lecture seule pour la valeur concernée. Transférer ou désactiver cette option exige une action explicite et les droits nécessaires. Pas de sources exclusives concurrentes.
- Les permissions de lecture et d'écriture sur la donnée commune restent obligatoires quel que soit le point d'entrée. Ne jamais rendre un document source modifiable simplement parce qu'une vue est éditable. Une valeur issue d'une formule reste calculée ; on modifie ses entrées, pas le résultat sans déliaison explicite.
- Ne pas créer de copies indépendantes pour simuler une synchronisation. Utiliser des identifiants stables et un modèle partagé, gérer les modifications simultanées, undo, retrait des droits, suppression, perte de connexion et réouverture. La source exclusive est une restriction de l'édition, pas une deuxième copie des données.
- Toutes les représentations doivent afficher leur état (indépendant, synchronisé/modifiable, source exclusive, synchronisé/lecture seule, source indisponible). Afficher les impacts avant les changements structurants.

## Inventaire des évolutions

| Objet                    | Données ou calculs dynamiques                                                                                                                      |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gantt                    | tâches, début/fin, durée, dépendances, jalons, retards, chemin critique, avancement                                                                |
| Calendrier               | dates, échéances, événements, vue du même planning                                                                                                 |
| Kanban                   | statut, priorité, responsables, dates, groupes, vues filtrées                                                                                      |
| Graphiques               | séries, agrégats, filtres et références déjà existants à généraliser                                                                               |
| Tableurs et bases        | relations stables entre lignes, formules et agrégations croisées                                                                                   |
| Dashboards               | indicateurs, alertes et filtres partagés                                                                                                           |
| Schémas/organigrammes    | inventaire, IP, noms, capacités, états                                                                                                             |
| Connecteurs              | étiquette, couleur, épaisseur liées à une métrique                                                                                                 |
| Mind maps/arbres         | relations et structure, avec disposition stable                                                                                                    |
| Textes/listes            | variables, tâches et blocs synchronisés                                                                                                            |
| Groupes/composants       | référence de définition, propriétés d'instance, substitutions explicites                                                                           |
| Boutons                  | actions calculées, aperçu, annulation et contrôle des permissions                                                                                  |
| Autres modèles Endless   | SWOT, cartes conceptuelles, SMART, storyboard, 5W2H, fishbone, flowchart, etc. réutilisent les primitives dynamiques lorsqu'elles sont pertinentes |
| Images et pièces jointes | références autorisées, légendes et états liés ; fichiers statiques par défaut                                                                      |

## Avancement de la première phase

- Cellules littérales : édition bidirectionnelle (tableur original, vues liées, tableur Endless, onglets Data des graphiques, étiquettes liées des formes et références de cellules dans les tables de notes) et source de vérité facultative transférable; [détails et limites](dynamic-sheet-authority.md).
- Gantt, agenda calendrier et Kanban natifs : même jeu de tâches issu d'une base, d'un tableau ou du tableur. Le verrou exclusif est implémenté sur les cellules du tableur, pas encore sur les champs natifs des bases/tableaux. [Guide](dynamic-schedules.md).
- Présentation : navigation directe, clavier et fondu facultatif respectant la réduction de mouvement; les données des graphiques restent actives. Pas d'animation par élément ni de lecture automatique à ce stade.
- MCP : inspection/modification explicite des représentations de cellules et de leur autorité avec aperçu et révisions, checkpoint de révision des documents accessibles, génération d'un modèle de TP natif avec noms des équipements liés à la feuille, copie indépendante et conservation des autorisations.
- À poursuivre : autorité des blocs texte et bases natives (premiers adaptateurs typés et partagés implémentés, verrou non exposé), relations entre champs, propriétés/liaisons de diagrammes autres que l'étiquette, groupes synchronisés et paramètres d'instance, modèles dynamiques restants, opérations d'écriture MCP à travers les références, annulation ciblée et validation multiplateforme complète. Ne pas annoncer que tous les blocs sont synchronisés tant que ces adaptations ne sont pas réalisées.

## Deuxième lot : connecteurs et cohérence des copies

- Étiquettes des connecteurs liées à des cellules : modification depuis le connecteur, synchronisation des valeurs, transfert d'autorité, repli statique et géométrie stable. MCP sait inspecter/modifier, lier/délier et exporter ces projections avec contrôle de source. [Contrat et étapes restantes](dynamic-canvas-components.md). Les styles et groupes synchronisés ne sont pas encore implémentés.
- Bases natives : premières protections de mutation, de l'historique et des vues réactives pour les valeurs scalaires. L'option de source exclusive n'est **pas encore exposée**, faute d'identités distinctes des représentations et de couverture complète du cycle de vie et collaboration. L'édition bidirectionnelle ordinaire reste disponible. [Contrat](dynamic-database-authority.md).
- Les copies de pages remappent leurs références internes (bases, lignes, formes, connecteurs, tableurs) sans modifier les sources externes ni hériter des verrous exclusifs. Les scénarios réels de copie Gantt et budget/forme ont passé sous Chromium et WebKit (validation clavier Tab pour la cellule de budget).
- L'import de snapshot sous WebKit a été corrigé et vérifié ; les labels connecteurs passent sous Chromium et WebKit. Full TypeScript et build web stable réussis. Pas de validation native ou publication.

## Troisième lot : styles, écriture native et composants

- Épaisseur et couleur des connecteurs liées à une cellule (validation 1–16 et couleur hexadécimale), avec modifications canoniques et protections de suppression/annulation. Les deux moteurs web ont validé les parcours d'interface. Les autres propriétés de diagramme restent à adapter.
- Textes, listes, cases à cocher et tableaux natifs : édition bidirectionnelle des valeurs existantes avec contrôles après chaque autorisation, conservation de la mise en forme et de l'identité des lignes, traitement des conflits. L'autorité exclusive n'est pas exposée pour le texte riche et les tableaux simples.
- Bases natives : choix de la source de vérité sur propriétés scalaires dans les espaces **locaux**, transfert entre placements, récupération depuis la base même après suppression d'une représentation, protection de la suppression de la source. Les espaces synchronisés gardent le comportement précédent tant qu'une garantie compatible serveur/clients n'est pas définie.
- Composants : instances natives de référence (formes et connecteurs internes d'un groupe borné), géométrie propre à l'instance, projection locale autorisée, libellés simples modifiables depuis l'instance. Deux instances validées à travers Chromium et WebKit ; retrait de la source efface les projections. Aucun instantané de données privées dans les instances. Les liaisons de niveau inférieur utilisent le style/libellé statique dans cet aperçu et les propriétés avancées, groupes non pris en charge et autorité exclusive de groupe restent à développer.
- MCP : propriété de connecteur typée, inspection et placement de groupes référencés, aperçu de mutation et révisions. Les exports portables n'incluent pas les valeurs privées projetées. [Détails des groupes](dynamic-group-instances.md), [textes synchronisés](dynamic-synced-text.md).
- Build et TypeScript réussis. Deux régressions de saisie/tri résolues dans Chromium et WebKit ; une confirmation visible de sauvegarde locale a été ajoutée, puis la persistance du titre sur iPad simulé a été vérifiée dans Chromium (2 fois) et WebKit. Le comportement natif, réseau distant et compilation de release ne sont pas validés par les tests web.

## Quatrième lot : formes et autorité des tâches

- Formes : remplissage, couleur et épaisseur du contour liés au tableur via la même autorité optionnelle que les connecteurs. Les résultats de formules peuvent être affichés mais pas écrasés. Les dimensions et coordonnées restent indépendantes afin de préserver la géométrie et les connexions.
- Les instances de composants peuvent désormais modifier les libellés et styles natifs simples de leur groupe, avec vérification des conflits, des droits et des bindings déjà existants. Les valeurs liées à d'autres cellules ne sont pas recopiées, la position de l'instance est locale et l'édition exclusive de groupe avancée reste à faire.
- Pour une tâche native, l'état coché possède une autorité exclusive optionnelle dans les espaces locaux, transférable entre la tâche et ses références, récupérable depuis la tâche source. Le texte de la tâche reste modifiable ; le verrou ne s'étend pas encore au texte enrichi ni aux tableaux simples.
- MCP : inspection/modification des représentations scalaires de base native locale (identité de vue réelle, droits, révisions, récupération d'une autorité orpheline) et propriétés graphiques de formes. Gantt vérifie les types/colonnes effectivement utilisés ; les champs calculés sont protégés.
- Build stable et TypeScript passent. Les tests de groupe et de tâche passent sous Chromium et WebKit; les tests de styles de formes et connecteurs passent sous Chromium et WebKit. Les scénarios historiques de listes, paragraphes, Gantt et autorité de base continuent de passer.
- Restent les verrous de texte enrichi/table natifs (pas d'exposition prématurée), la synchronisation native des espaces réseau avec modèle de conflit, les autres types de diagrammes et propriétés avancées, puis les builds et contrôles physiques multi-plateformes.

## Cinquième lot : relations stables et autres propriétés natives

- Textes et cellules de tableau natif : nouvelle restriction facultative **source originale seule** en espace local. L'original reste éditable, les projections liées deviennent en lecture seule (texte, tableau, Gantt, graphique Data). Récupération depuis la source. Ce n'est pas encore une autorité exclusive choisissable depuis n'importe quelle représentation pour le texte riche.
- Graphiques liés à un tableau : l'édition passe désormais par le même adaptateur typé, contrôle des autorisations et de l'identité de cellule, sans réécrire aveuglément le contenu.
- Les instances de groupes permettent de modifier la géométrie des formes source dans une portée bornée. Le moteur natif recalcule les connecteurs et les autres instances, et le placement de l'instance reste indépendant. Les dépendances externes non prises en charge et les connecteurs verrouillés bloquent cette action.
- Titres de groupe dynamiques et édition via la cellule canonique. Protection structurelle des cartes mentales : suppression atomique d'une branche et de ses connecteurs, refuse les liaisons non libérées.
- Relation base native → tableur épinglée par identifiants de lignes et propriétés, et non par position dans la base : le tri ne change pas la source logique. Lecture autorisée et calculs sans copie, références manquantes explicites. Première version créée via MCP, utilisée dans les différents modes ; écriture bidirectionnelle typée et sélecteur natif restent à ajouter.
- MCP : inspection et modification d'autorité des tâches locales, récupération, outils de relation épinglée et titres de groupe, découverte adaptée aux droits. Les anciens liens positionnels restent compatibles.
- TypeScript, build web stable et scénarios réels validés : source native de texte/tableau, géométrie et titre des groupes, projection épinglée et actualisation du dashboard sur Chromium et WebKit. Les limites de création MCP, écriture épinglée en lecture seule et source exclusive native seulement pour texte/tableau restent explicites.

## Sixième lot : création et édition des relations

- Relation base native → tableur : sélecteur d'interface pour choisir une page/base autorisée, l'ordre des lignes et propriétés scalaires, la plage exacte, l'aperçu et la confirmation. Aucun écrasement, aucune copie. Les anciens liens positionnels restent en lecture seule.
- Edition scalaire depuis le tableur ou sa vue intégrée : types nombre, progress, case et date ; écriture canonique dans la base avec contrôle des droits, de la valeur attendue et de la liaison réelle. Possibilité de choisir une source de vérité locale entre représentations stables ; l'écriture de formules, les en-têtes, les plages dérivées en cascade et le collage massif restent protégés. Les autres types et la synchronisation distante exigent des évolutions spécifiques.
- Instances de groupes : leurs descendants liés au tableur affichent les valeurs actuelles uniquement si les sources nommées sont autorisées. Aucun cache d'un autre éditeur ; aperçu éphémère, fallback si source absente. Pour cette verticale, modifier la cellule liée se fait dans sa représentation canonique, pas depuis l'instance.
- Titres des cadres liés à des cellules dans Endless, panneau des cadres et présentation. Propriétés/ordre/positions originaux conservés et protections de suppression.
- MCP : inspection/écriture typée des cellules épinglées et gestion des verrous de source native, titres de cadres, permissions et révisions.
- Compilation TypeScript et build web stable passés. Le sélecteur, édition scalaire Tableur/Endless, titres de cadres et valeurs liées dans deux instances sont validés sur Chromium et WebKit. Les cinq scénarios historiques accueil EN/FR, mobile/tablette et présentation passent sur le dernier build.

## Septième lot : édition depuis les représentations et contrôle précis

- Les graphes directs en Note, Tableur et Endless peuvent modifier une cellule épinglée scalaire de leur plage réelle, avec contrôle du mode, de l'identité du graphique et de la valeur attendue. L'autorité exclusive locale est distincte par placement ; les agrégats calculés et références transitives arbitraires restent non modifiables.
- Les instances d'un groupe peuvent modifier une cellule littérale directement liée à l'un de ses membres, sous réserve des droits sur l'instance, la définition et le tableur canonique. Les cellules calculées, verrouillées, fusionnées, déjà liées et à source exclusive demeurent non modifiables depuis cette représentation. Pas de copie ni appropriation de l'autorité.
- Les paragraphes simples sans marques ni structure complexe disposent d'une autorité exclusive localement depuis un alias, avec contrôle d'identité Y.Text et préflight des chemins d'écriture natifs. Le parcours réel est vérifié dans Chromium et WebKit ; le texte riche, code, listes et cellules de tableaux conservent les garanties plus limitées de source originale.
- Les contrôles de style natifs restent disponibles pour les propriétés non liées, tandis que le champ lié affiche sa valeur effective en lecture seule. Aucun changement transitoire de palette ne doit écraser une liaison arrivée simultanément.
- MCP : inspection/édition de membres de groupes et cellules partagées avec révisions appariées/triples, adaptateur de placement graphique pour les cellules épinglées, récupération et protection des propriétaires de sources. Les exports ne matérialisent pas les projections privées.
- TypeScript et build web stable validés. Toutes les verticales du lot passent les scénarios réels Chromium et WebKit après correction de la saisie clavier sur les graphiques flottants dans Endless. Les régressions de texte natif et de graphiques habituels passent.

## Huitième lot : planification et compatibilité

- Gantt, Calendrier et Kanban de la même feuille peuvent modifier les propriétés scalaires épinglées réellement mappées : dates de début/échéance, durée entière et avancement. Le lien est validé par identifiants stables et la valeur native demeure canonique ; transfert local d'autorité explicite, même si le verrou appartient actuellement à une autre représentation. Les valeurs calculées, titres non compatibles, lignes filtrées, valeurs invalides et chaînes transitives restent hors de ce contrat.
- MCP : édition de ces propriétés via une représentation de planning réelle et ses révisions, sans s'appuyer sur le cache d'interface. Pour les paragraphes simples compatibles, sélection explicite d'une représentation locale et récupération autorisée sans révéler les identifiants de propriétaires.
- Compatibilité des instances de groupe : inscription du schéma dans le transformateur global, aller-retour JSON natif sans données projetées et remappage des références locales, conservation des sources externes, sélecteur paginé, référence invalide affichée indisponible au lieu d'un chargement continu.
- TypeScript, build web stable, tests de modèle ciblés et scénarios navigateur Chromium/WebKit passés. Le test real Gantt→Calendrier→Kanban modifie la durée native, transfère et libère l’autorité, préserve la donnée et la géométrie des instances après duplication/rechargement.

## Étapes

1. Contrat commun des sources et champs typés, identifiants stables, graphe acyclique et projections autorisées. Réutiliser les mécanismes existants ; éviter un deuxième moteur de formules. Aucune fuite des données dans les pages partagées.
2. Gantt natif sur Endless, compatible tableur et bases ; mode autonome ou lié. Calcul des dates en jours calendaires puis ouvrés, dépendance fin-début, invalidité/cycles, chemin critique et jalons. L'édition ordinaire d'un bloc lié modifie directement la donnée commune si les droits et le mode d'édition le permettent ; une source exclusive verrouille les autres représentations. Ne pas convertir silencieusement les anciennes formes ; offrir une migration volontaire.
3. Calendrier/Kanban et dashboard sur la même source de tâches et avancées.
4. Primitives diagrammes : liaisons des propriétés, modèles réutilisables, liens entre objets, mises en page stables ; conserver images et traits statiques et autoriser l'option autonome.
5. Présentations interactives (frames natifs, navigation et données en direct), templates intelligents (ex. TP réseau).
6. MCP : description des sources/cibles, inspections et prévisualisation d'impact, opérations typées et annulation ; historique des modifications accessibles depuis un curseur de révision, sans exposer de contenu d'une page dont la lecture est révoquée. Ne pas confondre historique d'édition et journal des appels MCP.
7. Tests ciblés à chaque étape, régression complète avant release. Desktop/Mac/Windows/Linux, web mobile et tablette, native lorsque disponible, permissions locales/serveur, sync Yjs, export/import, undo, accessibilité, i18n, stabilité hors ligne et gros documents. Développer isolément, sans modifier les deux branches de publication avant validation.

Exemple : changer une date dans un tableur ou en déplaçant une barre Gantt met à jour toutes les vues ; cocher Source de vérité sur le tableur rend les autres vues non modifiables pour ces dates ; une source indisponible affiche un état explicite, jamais des données privées mises en cache dans la destination.
