import { sb, currentUser, safeNext, errorText } from "./app.js";

const params = new URLSearchParams(location.search);
const next = safeNext(params.get("next"));
const status = document.getElementById("status");
const say = (t) => { status.textContent = t; };
// Where Google or the e-mail link brings the visitor back: this page, which then forwards.
const back = `${location.origin}${location.pathname}?next=${encodeURIComponent(next)}`;

if (params.get("error_description")) say("Le lien a expiré ou a déjà servi. Demandez-en un nouveau.");
if (await currentUser()) location.replace(next);

document.getElementById("google").addEventListener("click", async () => {
  const { error } = await sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: back } });
  if (error) say(errorText(error));
});

document.getElementById("email-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = new FormData(e.target).get("email").trim();
  const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: back } });
  if (error) return say(errorText(error));
  say(`Un lien de connexion a été envoyé à ${email}. Ouvrez-le dans ce même navigateur. Pensez à vérifier les courriers indésirables.`);
});
