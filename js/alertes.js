// Phone alerts: a notification when new subjects or a new problem of the week come out.
// The box (#alertes) offers to turn them on; the service worker (sw.js) shows them.
import { sb } from "./app.js";

// Public half of the signing key; the other half stays on the server (supabase/functions/alertes).
const VAPID_PUBLIC = "BCW0pbUyJ5SuOk0YxBzBEudkoY_Hpq4NKXd_n0EjlXKk37QjlfXPqJ60koTEm6p1pqOdSJ5PCqF7rLU5xw6-d7o";
const SYNC_KEY = "focusivoire-alertes-sync";

const box = document.getElementById("alertes");
const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const ios = /iphone|ipad|ipod/i.test(navigator.userAgent)
  || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

function key() {
  const b64 = (VAPID_PUBLIC + "=".repeat((4 - (VAPID_PUBLIC.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

async function current() {
  const reg = await navigator.serviceWorker.ready;
  return { reg, sub: await reg.pushManager.getSubscription() };
}

async function save(sub) {
  const { keys } = sub.toJSON();
  const { error } = await sb.rpc("sabonner_alertes", { endpoint: sub.endpoint, p256dh: keys.p256dh, auth_key: keys.auth });
  if (error) throw error;
  localStorage.setItem(SYNC_KEY, String(Date.now()));
}

function show(state, message = "") {
  if (!box) return;
  const btn = box.querySelector("button");
  const text = box.querySelector(".alertes-txt");
  const tip = box.querySelector(".alertes-tip");
  box.hidden = false;
  btn.hidden = false;
  tip.hidden = true;
  btn.disabled = false;
  if (state === "on") {
    text.textContent = "Alertes activées : vous serez prévenu des nouveaux sujets et de chaque nouveau problème de la semaine.";
    btn.textContent = "Désactiver";
    btn.className = "cta ghost";
  } else if (state === "blocked") {
    text.textContent = "Les notifications sont bloquées pour ce site. Autorisez-les dans les réglages du navigateur, puis revenez ici.";
    btn.hidden = true;
  } else if (state === "ios") {
    text.textContent = "Recevez une alerte à chaque nouveau sujet et à chaque nouveau problème de la semaine.";
    tip.hidden = false;
    btn.hidden = true;
  } else {
    text.textContent = "Recevez une alerte sur votre téléphone à chaque nouveau sujet et à chaque nouveau problème de la semaine.";
    btn.textContent = "Activer les alertes";
    btn.className = "cta sun";
  }
  if (message) text.textContent = message;
  btn.dataset.state = state;
}

async function start() {
  if (!supported) {
    // On iPhone, alerts only work once the site is added to the home screen.
    if (ios && !standalone) show("ios");
    return;
  }
  if (Notification.permission === "denied") return show("blocked");
  const { sub } = await current();
  if (sub && Notification.permission === "granted") {
    show("on");
    // Keep the server's copy fresh (addresses can change); at most once a day.
    if (Date.now() - Number(localStorage.getItem(SYNC_KEY) || 0) > 864e5) save(sub).catch(() => {});
  } else {
    show("off");
  }
}

box?.querySelector("button").addEventListener("click", async (e) => {
  const btn = e.currentTarget;
  btn.disabled = true;
  try {
    const { reg, sub } = await current();
    if (btn.dataset.state === "on") {
      if (sub) {
        await sb.rpc("desabonner_alertes", { endpoint: sub.endpoint });
        await sub.unsubscribe();
      }
      localStorage.removeItem(SYNC_KEY);
      return show("off");
    }
    const permission = await Notification.requestPermission();
    if (permission !== "granted") return show(permission === "denied" ? "blocked" : "off");
    const fresh = sub || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key() });
    await save(fresh);
    show("on");
  } catch {
    show(btn.dataset.state === "on" ? "on" : "off", "Impossible pour le moment. Vérifiez votre connexion et réessayez.");
  }
});

start().catch(() => {});
