# Anime Tracker (PWA + Supabase)

Application web progressive (PWA) pour consulter, filtrer et suivre mes **406 animés** depuis n'importe quel appareil (PC, mobile, tablette), avec synchronisation temps réel via **Supabase**.

## Fonctionnalités
- Recherche instantanée (titre FR/EN, titre japonais en rōmaji, genres).
- Filtres par statut (`Pas vu`, `En cours`, `Vu`, `Abandonné`), priorité, format et diffusion.
- Tri par ordre du tableur, note AniList, ma note, titre ou priorité.
- Édition directe de votre suivi (`+1 épisode`, statut, ma note, priorité, à jour).
- Installable sur mobile/desktop (PWA) et utilisable en mode local dès l'ouverture.

## Mise en place (5 minutes)

### 1. Base de données Supabase (gratuit)
1. Créez un projet sur [supabase.com](https://supabase.com).
2. Dans **SQL Editor**, exécutez d'abord [`supabase/schema.sql`](./supabase/schema.sql), puis [`supabase/seed.sql`](./supabase/seed.sql) (importe les 406 animés).
3. Dans **Authentication → Users**, cliquez sur **Add user** pour créer votre compte (e-mail + mot de passe) afin d'être le seul à pouvoir modifier votre suivi.

### 2. Hébergement sur GitHub Pages (via SSH)
1. Créez un dépôt vide sur GitHub (ex. `anime-tracker`).
2. Poussez ce dépôt :
   ```bash
   git remote add origin git@github.com:VOTRE_PSEUDO/anime-tracker.git
   git push -u origin main
   ```
3. Dans **Settings → Pages** du dépôt GitHub, sélectionnez la branche `main` (`/ (root)`).

### 3. Connexion de l'application
- Ouvrez votre site GitHub Pages, cliquez sur **⚙️** en haut à droite, collez votre **Supabase URL** et **Anon Key** (disponibles dans *Project Settings → API*), puis cliquez sur **Appliquer**.
- Cliquez sur **Connexion** avec votre e-mail et mot de passe Supabase : toutes vos modifications seront synchronisées sur tous vos appareils.
