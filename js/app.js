// Shared setup for the library pages: Firebase, emulators, sign-in guards, small helpers.
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-app.js";
import {
  getAuth, connectAuthEmulator, onAuthStateChanged, signOut,
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-auth.js";
import {
  getFirestore, connectFirestoreEmulator, doc, getDoc,
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";
import { getStorage, connectStorageEmulator } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-storage.js";
import {
  getFunctions, connectFunctionsEmulator, httpsCallable,
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-functions.js";
import { firebaseConfig, FUNCTIONS_REGION } from "./firebase-config.js";

// On localhost the pages talk to the Firebase Emulator Suite
// (firebase emulators:start --project demo-focusivoire).
export const EMULATED = ["localhost", "127.0.0.1"].includes(location.hostname);
const config = EMULATED
  ? { apiKey: "demo-key", authDomain: "localhost", projectId: "demo-focusivoire", storageBucket: "demo-focusivoire.appspot.com", appId: "demo" }
  : firebaseConfig;

export const app = initializeApp(config);
export const auth = getAuth(app);
export const db = getFirestore(app);
export const storage = getStorage(app);
export const functions = getFunctions(app, FUNCTIONS_REGION);
auth.languageCode = "fr";

if (EMULATED) {
  const host = location.hostname;
  connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
  connectFirestoreEmulator(db, host, 8080);
  connectStorageEmulator(storage, host, 9199);
  connectFunctionsEmulator(functions, host, 5001);
}

export const call = (name) => httpsCallable(functions, name, { timeout: 120_000 });

/** Resolves once with the signed-in user, or null. */
export function currentUser() {
  return new Promise((resolve) => {
    const stop = onAuthStateChanged(auth, (u) => { stop(); resolve(u); });
  });
}

export async function roleOf(user) {
  if (!user) return "";
  const t = await user.getIdTokenResult();
  return t.claims.role || "";
}

const here = () => location.pathname.split("/").pop() + location.search;

/** Sends signed-out visitors to the sign-in page, then back here. */
export async function requireUser() {
  const user = await currentUser();
  if (!user) {
    location.replace(`connexion.html?next=${encodeURIComponent(here())}`);
    return new Promise(() => {}); // page is navigating away
  }
  return user;
}

/** Same, and also makes sure the profile the privacy page describes exists. */
export async function requireProfile() {
  const user = await requireUser();
  const snap = await getDoc(doc(db, "users", user.uid));
  if (!snap.exists()) {
    location.replace(`compte.html?next=${encodeURIComponent(here())}`);
    return new Promise(() => {}); // page is navigating away
  }
  const role = await roleOf(user);
  return { user, profile: snap.data(), role, isMod: role === "moderator" || role === "admin" };
}

export function safeNext(raw, fallback = "bibliotheque.html") {
  // Only same-site relative pages, never another host.
  return raw && /^[a-z-]+\.html(\?[^#]*)?$/.test(raw) ? raw : fallback;
}

export async function logout() {
  await signOut(auth);
  location.href = "index.html";
}

/** Fills the nav links that depend on sign-in state. */
export async function setupNav() {
  const user = await currentUser();
  const account = document.getElementById("nav-account");
  const mod = document.getElementById("nav-moderation");
  if (account) account.textContent = user ? "Mon compte" : "Connexion";
  if (account) account.href = user ? "compte.html" : "connexion.html";
  if (mod) mod.hidden = !["moderator", "admin"].includes(await roleOf(user));
}

export function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]);
}

export function formatDate(ts) {
  if (!ts) return "";
  const d = typeof ts.toDate === "function" ? ts.toDate() : new Date(ts);
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
}

/** Turns a Firebase error into a sentence a reader understands. */
export function errorText(err) {
  if (err?.code?.startsWith("functions/") && err.message) return err.message;
  const map = {
    "permission-denied": "Action non autorisée.",
    "unavailable": "Connexion au serveur impossible. Vérifiez votre réseau.",
    "auth/popup-closed-by-user": "Fenêtre de connexion fermée.",
    "auth/invalid-email": "Adresse e-mail invalide.",
    "auth/invalid-action-code": "Ce lien de connexion a expiré. Demandez-en un nouveau.",
    "storage/unauthorized": "Envoi refusé. Vérifiez que le fichier est un PDF de moins de 15 Mo.",
  };
  return map[err?.code] || "Une erreur est survenue. Réessayez.";
}

setupNav();
