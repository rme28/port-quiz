# Port Quiz

Quiz multijoueur pour réviser les ports réseau et leurs protocoles de transport.

## Fonctionnalités

- Comptes joueurs avec pseudo, mot de passe, avatar et couleur.
- Mode invité sans compte : parties jouables, rien n'est enregistré et le classement n'est pas visible.
- Trois modes : Classique (3 vies), Mort subite (1 vie) et Chrono (2 minutes, 5 secondes de pénalité par erreur).
- Trois types de questions : retrouver le numéro d'un port, retrouver le service d'un port, retrouver le protocole (TCP, UDP ou les deux).
- Points bonus selon la rapidité, multiplicateur de série jusqu'à x3, aide qui divise les points par deux.
- Classement par mode sur 7 jours ou depuis toujours, score à battre en page d'accueil.
- Liste des ports consultable par tous. Mode édition réservé aux administrateurs, mis à jour en direct chez tous les joueurs connectés.
- Compte super administrateur `root` : création et suppression de comptes, attribution du statut (joueur, joueur isolé, administrateur), changement de mot de passe, remise à zéro du classement, restauration de la liste de ports.
- Joueur isolé : ses scores sont enregistrés mais il ne voit que les siens et n'apparaît pas dans le classement des autres.
- Les parties sont arbitrées par le serveur, les scores ne peuvent pas être envoyés directement.

## Stack

- Node.js 22.13 ou plus récent, sans dépendance npm.
- SQLite via le module intégré `node:sqlite`, base unique dans `DATA_DIR/portquiz.db`.
- HTML, CSS et JavaScript natifs côté client.
- Mises à jour en direct par Server-Sent Events.

## Configuration

| Variable        | Défaut  | Rôle                                               |
|-----------------|---------|----------------------------------------------------|
| `PORT`          | `3000`  | Port HTTP                                          |
| `DATA_DIR`      | `/data` | Dossier de la base SQLite, à rendre persistant     |
| `ROOT_PASSWORD` |         | Mot de passe du compte `root`, appliqué au démarrage |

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

## Données

La liste de ports initiale est dans `ports.seed.json`. Elle est chargée au premier démarrage et peut être restaurée depuis l'administration.
Une copie du dossier `DATA_DIR` suffit pour sauvegarder comptes, scores et ports.
