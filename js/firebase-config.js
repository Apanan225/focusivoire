// Web app config for the Firebase project the pages talk to.
// Firebase web config is not secret: access is controlled by the security rules.
// Staging values go here on the branch; swap to the prod project before merging to main.
export const firebaseConfig = {
  apiKey: "REMPLACER-PAR-LA-CLE-WEB",
  authDomain: "focusivoire-staging.firebaseapp.com",
  projectId: "focusivoire-staging",
  storageBucket: "focusivoire-staging.firebasestorage.app",
  appId: "REMPLACER-PAR-L-APP-ID",
};

// Must match setGlobalOptions({ region }) in functions/index.js.
export const FUNCTIONS_REGION = "europe-west1";
