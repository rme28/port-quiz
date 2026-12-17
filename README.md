# Port Quiz

Quiz multijoueur pour réviser les ports réseau et leurs protocoles de transport.

## Fonctionnalités

### Jeu

- Comptes joueurs avec pseudo, mot de passe, avatar et couleur.
- Mode invité sans compte : parties jouables, rien n'est enregistré et le classement n'est pas visible.
- Trois modes : Classique (3 vies), Mort subite (1 vie) et Chrono (durée et pénalité réglables).
- Trois paliers de difficulté : Débutant (ports incontournables), Confirmé (ports courants en plus, points x1,5) et Expert (tous les ports, points x2).
- Trois types de questions : retrouver le numéro d'un port, retrouver le service d'un port, retrouver le protocole (TCP, UDP ou les deux).
- Points bonus selon la rapidité, multiplicateur de série jusqu'à x3, aide qui divise les points par deux.
- Défi du jour : la même série de questions pour tout le monde, une seule tentative par jour, classement du jour, de la semaine et série de jours consécutifs.
- Chaque erreur est expliquée : le bon port, son protocole et à quoi il sert, en une ou deux phrases. On passe à la suite avec Entrée ou un clic, quand on a fini de lire : en Chrono le temps est figé pendant toute la lecture et le temps de réponse de la question suivante ne part qu'à son affichage, en duel les autres joueurs continuent. Dans ses réglages, chacun peut choisir à la place une suite automatique après 5 secondes, avec un décompte sur le bouton. Le bilan de fin de partie reprend toutes les erreurs avec leur explication.
- Révision ciblée : les ports ratés ou jamais vus reviennent en priorité, une erreur remet le port un peu plus loin dans la série.
- Duels en direct de 2 à 20 joueurs : on coche un ou plusieurs joueurs connectés, chacun accepte ou refuse. L'invitation reste affichée en bas à droite sur tous les écrans pendant 45 secondes. On peut inviter un joueur en pleine partie solo : s'il accepte, il abandonne sa partie. Seuls les joueurs en plein duel ne peuvent pas être invités. La partie démarre seule quand tout le monde a accepté. Si quelqu'un refuse ou ne répond pas, rien ne part sans l'hôte : il lance sans les absents (avec confirmation), les relance ou annule. L'hôte choisit le palier du duel (Débutant, Confirmé ou Expert, avec le multiplicateur de points du palier), parmi ceux ouverts à tous les joueurs invités. Mêmes questions au même moment, classement en direct pendant la partie, podium à la fin. Un abandon classe le joueur dernier. On ne peut défier que les joueurs avec qui l'on partage un groupe, et seulement si chacun a choisi d'apparaître dans ce groupe.
- Succès : 24 badges bronze, argent et or à débloquer, plus ceux créés depuis l'application. Sur la page Succès, le mode édition (droit « Créer et modifier des succès », accordé aux admins) permet d'en ajouter, d'en modifier ou d'en supprimer : nom, déclencheur choisi dans une liste (série de bonnes réponses ou d'erreurs, bonnes réponses, score ou réponses éclair dans une partie, partie sans erreur, nombre de parties, duels gagnés, ports maîtrisés, défis du jour d'affilée), seuil, mode de jeu, palier minimum, rang et icône. La description s'écrit toute seule d'après la condition et reste modifiable.
- Progression port par port : taux de réussite, série en cours, ports maîtrisés, en cours, à revoir ou jamais vus.
- Classement par mode sur 7 jours ou depuis toujours, général ou limité à l'un de ses groupes, par palier (Débutant, Confirmé, Expert) ou tous paliers confondus. Le classement, le record à battre et les records des modes à l'accueil suivent le palier choisi. Les records personnels sont comptés par palier et le profil les présente dans un tableau mode par palier.
- Classement des duels : nombre de victoires, puis taux de victoire à égalité, avec le nombre de duels joués. Mêmes filtres que les autres modes (7 jours ou toujours, groupe, palier du duel ; les duels joués avant cette version ne comptent que dans « Tous »).
- Profil des joueurs : records, duels, défis et succès.
- Réglages personnels, derrière l'engrenage de « Mon profil » : suite après une erreur (Entrée ou automatique après 5 secondes), sons, animations réduites (propre à l'appareil), visibilité (apparaître ou non dans le classement de tout le monde et, groupe par groupe, dans le classement et les duels de chacun de ses groupes, avec « Partout » et « Nulle part » pour tout changer d'un coup), changement de son mot de passe (l'actuel est demandé, les autres appareils sont déconnectés) et déconnexion des autres appareils.

### Groupes et droits

- Les joueurs peuvent être rangés dans un ou plusieurs groupes (une classe, une équipe, des formateurs).
- Chaque groupe a ses propres droits, activables un par un : modes de jeu, paliers, aides, duels (entre membres d'un même groupe), classement général et de groupe, apparition dans le classement général, consultation des profils, suivi de la progression du groupe, modification de la liste des ports.
- Groupe par défaut : les nouveaux joueurs y entrent à l'inscription ou à la création de leur compte, puis on peut les déplacer ou leur ajouter d'autres groupes. Au démarrage, s'il n'existe pas, le groupe « Général » est repris (ou créé) et choisi par défaut. Le groupe par défaut se change depuis l'éditeur de chaque groupe et ne peut pas être supprimé.
- Chaque joueur (hors `root`) appartient toujours à au moins un groupe : celui qui perd son dernier groupe, par retrait ou suppression du groupe, revient dans le groupe par défaut. Les joueurs restés sans groupe y sont rangés au démarrage.
- Un joueur membre de plusieurs groupes cumule leurs droits : un droit est accordé dès qu'un de ses groupes l'accorde.
- Le modèle des nouveaux groupes fixe les droits de départ d'un groupe créé, sans toucher aux groupes existants.
- Le suivi de progression et le classement de groupe restent propres à chaque groupe : un formateur ne suit que les groupes qui lui donnent ce droit.

### Statuts

- Joueur : droits cumulés de ses groupes.
- Joueur isolé : ne voit que ses propres scores, n'apparaît nulle part, pas de duel.
- Administrateur : droits de ses groupes, plus la modification de la liste des ports.
- Super admin : tous les droits et accès à l'administration. Seul `root` peut nommer ou retirer un super admin.
- `root` : compte d'administration, ne joue pas, ne fait partie d'aucun groupe et ne peut pas être supprimé.

### Administration

- Joueurs : création, statut, groupes, mot de passe, effacement des scores, succès ou progression d'un joueur, suppression.
- Groupes : création, nom, couleur, membres et droits détaillés, enregistrés immédiatement.
- Réglages : inscriptions, mode invité, défi du jour, révision, duels, durée et pénalité du Chrono, aides, succès, séries sur plusieurs parties (désactivé par défaut : pour les succès de série, les bonnes réponses d'affilée continuent d'une partie à l'autre jusqu'à la prochaine erreur), affichage des statuts sur les profils et affichage des groupes sous les pseudos (tous deux désactivés par défaut : statuts visibles seulement dans l'administration, et chacun ne voit que ses propres groupes).
- Données : sauvegardes de la base (liste des copies quotidiennes, téléchargement d'une copie à l'instant), remise à zéro des scores par mode, des succès, de la progression, des duels, restauration de la liste de ports.
- Les parties sont arbitrées par le serveur, les scores ne peuvent pas être envoyés directement.

## Stack

- Node.js 22.13 ou plus récent, sans dépendance npm.
- SQLite via le module intégré `node:sqlite`, base unique dans `DATA_DIR/portquiz.db`.
- HTML, CSS et JavaScript natifs côté client.
- Mises à jour en direct par Server-Sent Events.
- Installable sur l'écran d'accueil (manifeste et service worker). Le service worker garde les fichiers versionnés et affiche une page claire hors connexion ; il ne met jamais l'API en cache.

## Configuration

| Variable        | Défaut  | Rôle                                               |
|-----------------|---------|----------------------------------------------------|
| `PORT`          | `3000`  | Port HTTP                                          |
| `DATA_DIR`      | `/data` | Dossier de la base SQLite, à rendre persistant     |
| `ROOT_PASSWORD` |         | Mot de passe du compte `root`, appliqué au démarrage |
| `BACKUP_KEEP`   | `7`     | Copies quotidiennes gardées, `0` pour les désactiver |

Sans `ROOT_PASSWORD`, le compte `root` n'est pas créé.

## Lancement

```bash
ROOT_PASSWORD=motdepasse npm start
```

Avec Docker :

```bash
docker build -t port-quiz .
docker run -d -p 3000:3000 -v portquiz-data:/data -e ROOT_PASSWORD=motdepasse port-quiz
```

Le point de contrôle de santé est `/healthz`.

## Tests

```bash
npm test
```

Chaque scénario de `test/suites` démarre un serveur neuf sur un port libre, avec une base temporaire et un mot de passe root tiré au hasard. On peut n'en lancer qu'une partie : `npm test -- duel`. GitHub lance la même suite sous Node 22 et 24 à chaque envoi sur `main`.

## Organisation du code

| Fichier | Rôle |
|---|---|
| `server.js` | Serveur HTTP : en-têtes de sécurité, flux temps réel, aiguillage des routes, arrêt propre |
| `src/config.js` | Variables d'environnement et constantes du jeu |
| `src/db.js` | Schéma SQLite, migrations et requêtes préparées |
| `src/access.js` | Réglages, droits, groupes et appartenances |
| `src/accounts.js` | Comptes, mots de passe et sessions |
| `src/realtime.js` | Server-Sent Events et présence en ligne |
| `src/dates.js`, `src/boards.js`, `src/mastery.js` | Jours du défi, classements, maîtrise des ports |
| `src/achievements.js` | Succès, attribution et rattrapage |
| `src/game/` | Règles, moteur de partie, duels et parties en mémoire |
| `src/http.js` | Réponses JSON, lecture des requêtes, contrôles d'accès |
| `src/routes/` | Routes de l'API, une par domaine |
| `src/static.js` | Fichiers du site avec empreinte de version |
| `public/js/` | Client, un fichier par rôle : outils communs, connexion, accueil, réglages, partie, ports, duels, progression, administration, démarrage |
| `public/css/` | Styles par écran : socle commun, connexion, accueil, partie, duels, profil et progression, administration |
| `public/sw.js` | Service worker : fichiers versionnés et page hors connexion |

Les scripts de `public/js` sont des scripts classiques qui partagent la portée globale : leur ordre de chargement est celui de `index.html`. Le serveur calcule l'empreinte de version à partir des fichiers listés dans `index.html`, sans autre liste à tenir à jour.

## Données

La liste de ports initiale, avec le palier et l'explication de chaque port, est dans `ports.seed.json`. Elle est chargée au premier démarrage et peut être restaurée depuis l'administration.
### Sauvegardes

Le serveur copie la base au démarrage puis une fois par jour dans `DATA_DIR/backups` (`portquiz-AAAA-MM-JJ-HHMM.db`, heure UTC) et garde les `BACKUP_KEEP` copies les plus récentes. La copie se fait avec `VACUUM INTO` : elle est cohérente même pendant des parties en cours.

Un super administrateur peut aussi télécharger une copie faite à l'instant depuis Administration, onglet Données.

Pour restaurer une copie :

1. arrêter le serveur ;
2. supprimer `portquiz.db-wal` et `portquiz.db-shm` s'ils existent ;
3. remplacer `DATA_DIR/portquiz.db` par la copie ;
4. redémarrer.

Les copies restent dans le même volume que la base : pour se protéger d'une perte du disque, il faut aussi en garder une ailleurs (téléchargement régulier ou copie du dossier `backups`).
