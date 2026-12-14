# FocusIvoire

Bibliothèque gratuite de sujets scolaires et universitaires. Pages statiques servies par GitHub Pages ; comptes, documents et filigrane gérés par Supabase (offre gratuite, sans carte bancaire).

## Ce qu'il y a dans le dépôt

| Dossier ou fichier | Rôle |
| --- | --- |
| `*.html`, `styles.css` | Pages du site. `bibliotheque`, `lire`, `deposer`, `moderation`, `compte`, `connexion` forment la bibliothèque. |
| `js/` | Code des pages (modules ES, sans étape de compilation). `supabase-config.js` désigne le projet Supabase utilisé. |
| `supabase/migrations/` | Tables, règles de sécurité (RLS) et dossiers de fichiers. |
| `supabase/functions/bibliotheque/` | Fonction serveur : vérification des dépôts, publication, refus, retrait, lecture filigranée, rôles, suppression de compte. |
| `tests/` | Tests du parcours complet et des règles sur un Supabase local. |
| `.github/workflows/keep-alive.yml` | Interroge la base chaque jour pour éviter la mise en pause d'un projet gratuit. |

## Fonctionnement

1. **Connexion** : Google ou lien par e-mail. Le premier passage demande nom, établissement et niveau.
2. **Dépôt** : le document est créé « en attente », le PDF va dans le dossier `incoming`, puis la fonction vérifie que c'est un PDF lisible (10 Mo maximum).
3. **Modération** : un modérateur corrige les informations, puis publie ou refuse avec une raison visible par l'auteur.
4. **Lecture** : le PDF publié n'est jamais envoyé tel quel. La fonction ajoute sur chaque page « Lu par {nom} · {date} » et un identifiant de lecteur, enregistre la lecture, puis la page l'affiche. Limite : 30 ouvertures par heure et par lecteur.

## Travailler en local

Prérequis : Node 22, Docker, le CLI Supabase (`npx supabase`).

```
npx supabase start
python3 -m http.server 5000
```

Ouvrez http://127.0.0.1:5000 : sur `localhost` les pages utilisent automatiquement le Supabase local. Les e-mails de connexion arrivent dans Mailpit (http://127.0.0.1:54324). Pour devenir administrateur en local : `update public.profiles set role = 'admin' where email = '…';` dans la base (port 54322).

Tests : `cd tests && npm install && npm test`.

## Mise en place sur supabase.com

1. Créez un compte et un projet gratuit (région Europe). Aucune carte n'est demandée pour l'offre gratuite.
2. **SQL Editor** : collez et exécutez `supabase/migrations/20261214150000_bibliotheque.sql`.
3. **Edge Functions** : créez une fonction `bibliotheque` avec les fichiers `index.ts` et `stamp.ts` (ou `npx supabase functions deploy bibliotheque`).
4. **Authentication > URL Configuration** : Site URL `https://focusivoire.github.io`, et ajoutez `https://focusivoire.github.io/**` aux Redirect URLs.
5. **Authentication > Providers** : activez Google (identifiants OAuth créés dans Google Cloud Console, gratuit) ; le lien par e-mail est actif par défaut.
6. Copiez l'URL du projet et la clé publique (publishable / anon) dans `js/supabase-config.js`.
7. Dans le SQL Editor : `insert into public.admin_emails values ('votre@adresse');`. Ce compte devient administrateur à sa première connexion (pour un compte déjà créé : `update public.profiles set role = 'admin' where email = 'votre@adresse';`).

Limites de l'offre gratuite : 1 Go de fichiers, 5 Go téléchargés par mois, mise en pause après 1 semaine sans activité (évitée par `keep-alive.yml`). L'envoi d'e-mails de connexion intégré est limité à quelques messages par heure : la connexion Google est la voie principale.

## Adresse du site

https://focusivoire.github.io/
