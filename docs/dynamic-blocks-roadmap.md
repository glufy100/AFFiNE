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

## Étapes

1. Contrat commun des sources et champs typés, identifiants stables, graphe acyclique et projections autorisées. Réutiliser les mécanismes existants ; éviter un deuxième moteur de formules. Aucune fuite des données dans les pages partagées.
2. Gantt natif sur Endless, compatible tableur et bases ; mode autonome ou lié. Calcul des dates en jours calendaires puis ouvrés, dépendance fin-début, invalidité/cycles, chemin critique et jalons. L'édition ordinaire d'un bloc lié modifie directement la donnée commune si les droits et le mode d'édition le permettent ; une source exclusive verrouille les autres représentations. Ne pas convertir silencieusement les anciennes formes ; offrir une migration volontaire.
3. Calendrier/Kanban et dashboard sur la même source de tâches et avancées.
4. Primitives diagrammes : liaisons des propriétés, modèles réutilisables, liens entre objets, mises en page stables ; conserver images et traits statiques et autoriser l'option autonome.
5. Présentations interactives (frames natifs, navigation et données en direct), templates intelligents (ex. TP réseau).
6. MCP : description des sources/cibles, inspections et prévisualisation d'impact, opérations typées et annulation ; historique des modifications accessibles depuis un curseur de révision, sans exposer de contenu d'une page dont la lecture est révoquée. Ne pas confondre historique d'édition et journal des appels MCP.
7. Tests ciblés à chaque étape, régression complète avant release. Desktop/Mac/Windows/Linux, web mobile et tablette, native lorsque disponible, permissions locales/serveur, sync Yjs, export/import, undo, accessibilité, i18n, stabilité hors ligne et gros documents. Développer isolément, sans modifier les deux branches de publication avant validation.

Exemple : changer une date dans un tableur ou en déplaçant une barre Gantt met à jour toutes les vues ; cocher Source de vérité sur le tableur rend les autres vues non modifiables pour ces dates ; une source indisponible affiche un état explicite, jamais des données privées mises en cache dans la destination.
