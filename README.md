# Port Quiz

Quiz multijoueur pour réviser les ports réseau (TSSR, CCNA, sysadmin...).
Chaque joueur crée un compte, choisit un avatar et une couleur, puis tente de battre les meilleurs scores.

## Fonctionnalités

- **Comptes joueurs** : pseudo + mot de passe (hash scrypt), avatar et couleur personnalisables.
- **Trois modes de jeu**
  - *Classique* : 3 vies, tous les ports y passent, bonus de 250 pts par vie restante.
  - *Mort subite* : 1 seule vie.
  - *Chrono* : 2 minutes, chaque erreur retire 5 secondes.
- **Deux types de questions** : taper le numéro du port d'un service, ou retrouver le service d'un port parmi 4 propositions.
- **Score** : 100 pts par bonne réponse + bonus de vitesse (jusqu'à 100) multipliés par le combo (jusqu'à x3). Un indice divise les points de la question par deux.
- **Classement** par mode, sur 7 jours ou depuis toujours, et un panneau « score à battre » sur l'accueil.
- **Fiche de révision** de tous les ports, filtrable.
- **Gestion des ports** pour les administrateurs (ajout, modification, suppression).
- Parties arbitrées par le serveur : les scores ne peuvent pas être forgés depuis le navigateur.
- Responsive, jouable au clavier (chiffres, 1 à 4, H pour l'indice, Entrée, Échap).

## Technique

- Node.js 22.13+ sans aucune dépendance npm.
- Stockage SQLite (module `node:sqlite` intégré) dans un seul fichier : `DATA_DIR/portquiz.db`.
- Front en HTML, CSS et JavaScript natifs, sons synthétisés en direct (aucun fichier audio).
- Image Docker légère basée sur `node:24-alpine`.

### Variables d'environnement

| Variable      | Défaut   | Rôle                                                              |
|---------------|----------|-------------------------------------------------------------------|
| `PORT`        | `3000`   | Port d'écoute HTTP                                                |
| `DATA_DIR`    | `/data`  | Dossier de la base SQLite (à monter en volume persistant)         |
| `ADMIN_USERS` | *(vide)* | Pseudos administrateurs, séparés par des virgules (ex. `romain`)  |

### Lancer en local

```bash
npm start
# puis http://localhost:3000
```

## Déploiement sur Coolify

1. **New Resource** > **Public Repository** (ou *Private Repository* via ta GitHub App si le dépôt est privé) et colle l'URL du dépôt, branche `main`.
2. **Build Pack** : choisis **Dockerfile** (le Dockerfile est à la racine).
3. **Ports Exposes** : `3000`.
4. **Domains** : renseigne ton domaine, par exemple `https://portquiz.mondomaine.fr`. Coolify génère le certificat Let's Encrypt automatiquement (pense à faire pointer l'enregistrement DNS A/AAAA vers ton serveur avant).
5. **Environment Variables** : ajoute `ADMIN_USERS=tonpseudo` pour accéder à la gestion des ports avec ce compte.
6. **Persistent Storage** > **Add** > **Volume Mount** :
   - Name : `portquiz-data`
   - Destination Path : `/data`

   Sans ce volume, les comptes et les scores sont perdus à chaque redéploiement.
7. **Deploy**. Le healthcheck `/healthz` est déjà déclaré dans l'image.
8. Crée ton compte sur le site avec le pseudo indiqué dans `ADMIN_USERS` : la tuile « Gérer les ports » apparaît dans l'accueil.

Pour activer les déploiements automatiques à chaque push, active **Auto Deploy** (ou le webhook GitHub) dans l'onglet *Advanced* / *Webhooks* de la ressource.

### Sauvegarde

Toute la donnée tient dans le volume `/data`. Une copie de `portquiz.db` (avec `portquiz.db-wal` s'il existe) suffit pour sauvegarder les comptes et les scores. Coolify peut aussi planifier des sauvegardes du volume.

## Historique

La version 1.0 était une application de bureau Tkinter (modes IDI 3 vies, AIS 1 vie, chronométré, édition des ports). La liste de ports d'origine sert de base au fichier `ports.seed.json`, chargé au premier démarrage.
