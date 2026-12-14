import {
  GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult,
  sendSignInLinkToEmail, isSignInWithEmailLink, signInWithEmailLink,
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-auth.js";
import { auth, currentUser, safeNext, errorText } from "./app.js";

const params = new URLSearchParams(location.search);
const next = safeNext(params.get("next"));
const status = document.getElementById("status");
const say = (t) => { status.textContent = t; };
const done = () => location.replace(next);

async function start() {
  if (await currentUser()) return done();
  try {
    if (await getRedirectResult(auth)) return done();
  } catch (err) { say(errorText(err)); }

  if (isSignInWithEmailLink(auth, location.href)) {
    const saved = localStorage.getItem("emailForSignIn");
    if (saved) return finishEmailLink(saved);
    document.getElementById("signin").hidden = true;
    document.getElementById("confirm-form").hidden = false;
  }
}

async function finishEmailLink(email) {
  try {
    say("Connexion en cours…");
    await signInWithEmailLink(auth, email, location.href);
    localStorage.removeItem("emailForSignIn");
    done();
  } catch (err) { say(errorText(err)); }
}

document.getElementById("google").addEventListener("click", async () => {
  const provider = new GoogleAuthProvider();
  try {
    await signInWithPopup(auth, provider);
    done();
  } catch (err) {
    if (err.code === "auth/popup-blocked") return signInWithRedirect(auth, provider);
    say(errorText(err));
  }
});

document.getElementById("email-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = new FormData(e.target).get("email").trim();
  try {
    await sendSignInLinkToEmail(auth, email, {
      url: `${location.origin}${location.pathname}?next=${encodeURIComponent(next)}`,
      handleCodeInApp: true,
    });
    localStorage.setItem("emailForSignIn", email);
    say(`Un lien de connexion a été envoyé à ${email}. Ouvrez-le sur cet appareil. Pensez à vérifier les courriers indésirables.`);
  } catch (err) { say(errorText(err)); }
});

document.getElementById("confirm-form").addEventListener("submit", (e) => {
  e.preventDefault();
  finishEmailLink(new FormData(e.target).get("email").trim());
});

start();
