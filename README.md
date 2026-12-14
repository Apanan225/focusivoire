# FocusIvoire

Bibliothèque gratuite de sujets scolaires et universitaires. Pages statiques servies par GitHub Pages ; comptes, documents et filigrane gérés par Firebase.

## Ce qu'il y a dans le dépôt

| Dossier ou fichier | Rôle |
| --- | --- |
| `*.html`, `styles.css` | Pages du site. `bibliotheque`, `lire`, `deposer`, `moderation`, `compte`, `connexion` forment la bibliothèque. |
| `js/` | Code des pages (modules ES, sans étape de compilation). `firebase-config.js` désigne le projet Firebase utilisé. |
| `functions/` | Cloud Functions : vérification des dépôts, publication, refus, retrait, lecture filigranée, rôles, suppression de compte. |
| `firestore.rules`, `storage.rules`, `firestore.indexes.json` | Règles de sécurité et index. |
| `tests/` | Tests des règles et du parcours complet dans les émulateurs Firebase. |
| `scripts/set-admin.cjs` | Désigne l'administrateur (une seule fois par projet). |

## Fonctionnement

1. **Connexion** : Google ou lien par e-mail. Le premier passage demande nom, établissement et niveau.
2. **Dépôt** : le document est créé « en attente » et le PDF va dans `incoming/`. Une fonction vérifie que c'est un PDF lisible.
3. **Modération** : un modérateur corrige les informations, puis publie ou refuse avec une raison visible par l'auteur.
4. **Lecture** : le PDF publié n'est jamais envoyé tel quel. La fonction `openDocument` ajoute sur chaque page « Lu par {nom} · {date} » et un identifiant de lecteur, enregistre la lecture, puis la page l'affiche. Limite : 30 ouvertures par heure et par lecteur.

## Travailler en local

Prérequis : Node 22, Java 21+, `npm install -g firebase-tools`.

```
cd functions && npm install && cd ..
firebase emulators:start --project demo-focusivoire
```

Ouvrez http://127.0.0.1:5000 : sur `localhost` les pages utilisent automatiquement les émulateurs. Les e-mails de connexion apparaissent dans l'interface des émulateurs (http://127.0.0.1:4000, onglet Authentication). Pour devenir modérateur en local, ajoutez `{"role":"admin"}` comme custom claims sur votre compte dans cette même interface.

Tests :

```
cd functions && npm test          # filigrane
cd tests && npm install && npm test   # règles + parcours complet dans les émulateurs
```

## Mise en place sur Firebase (staging puis production)

1. Créez les projets `focusivoire-staging` et `focusivoire-prod` sur https://console.firebase.google.com, passez-les au forfait Blaze (obligatoire pour Storage et les Functions) et fixez une alerte de budget.
2. Dans chaque projet : activez Authentication (fournisseurs Google et « Lien par e-mail »), Firestore et Storage. Ajoutez `focusivoire.github.io` dans Authentication > Paramètres > Domaines autorisés.
3. Créez une application Web et copiez sa configuration dans `js/firebase-config.js`.
4. Déployez : `firebase deploy --project staging --only firestore,storage,functions`.
5. Connectez-vous une fois sur le site, puis `node scripts/set-admin.cjs focusivoire-staging votre@adresse` et reconnectez-vous.
6. Facultatif : une règle de cycle de vie sur le bucket pour supprimer `rejected/` après 30 jours (Google Cloud console > Cloud Storage > bucket > Lifecycle).
7. Aperçu privé : `firebase hosting:channel:deploy apercu --project staging`.

Avant de fusionner dans `main` : remplacez la configuration de staging par celle de production dans `js/firebase-config.js`, déployez sur `prod`, puis fusionnez. GitHub Pages sert alors la bibliothèque.

## Adresse du site

https://focusivoire.github.io/
