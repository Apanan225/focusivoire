// FocusIvoire service worker: lets the site install as an app and open without data.
// Pages and scripts: network first (always the latest when online), saved copy when offline.
// Versioned libraries from the CDN and Google Fonts: saved copy first.
// Supabase calls are never touched. Saved subjects live in their own store (js/offline.js).
const SHELL = "focusivoire-site-v1";
const LIBS = "focusivoire-libs-v2"; // v2: PDF reader switched to the build that works on older phones
const KEEP = [SHELL, LIBS, "focusivoire-sujets"];

const PAGES = [
  "./", "index.html", "niveaux.html", "bibliotheque.html", "lire.html", "hors-ligne.html",
  "classement.html", "deposer.html", "compte.html", "connexion.html", "moderation.html", "statistiques.html", "probleme.html", "demandes.html",
  "mentions-legales.html", "confidentialite.html",
  "styles.css", "logo.png", "manifest.webmanifest", "icons/icon-192.png", "icons/apple-touch-icon.png",
  "js/app.js", "js/catalog.js", "js/search.js", "js/rangs.js", "js/supabase-config.js",
  "js/offline.js", "js/pwa.js", "js/lire.js", "js/hors-ligne.js", "js/bibliotheque.js", "js/notes.js", "js/discussions.js",
  "js/classement.js", "js/compte.js", "js/connexion.js", "js/deposer.js", "js/moderation.js", "js/statistiques.js", "js/probleme.js", "js/enigme.js", "js/accueil.js", "js/examens.js", "js/alertes.js", "js/demandes.js", "js/share.js", "js/photos.js", "js/suivi.js",
  "js/vendor/supabase.js", "fonts/inter.woff2", "fonts/bricolage.woff2", "fonts/syne.woff2",
];
// The PDF reader is needed to show a saved subject offline.
const READER = [
  "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/build/pdf.min.mjs",
  "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/build/pdf.worker.min.mjs",
];
const NETWORK_WAIT = 3000; // on a very slow connection, fall back to the saved page after 3 s

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const shell = await caches.open(SHELL);
    const libs = await caches.open(LIBS);
    // One by one, so a single failure does not block the install.
    await Promise.all([
      ...PAGES.map((p) => shell.add(new Request(p, { cache: "reload" })).catch(() => {})),
      ...READER.map((u) => libs.add(new Request(u, { mode: "cors" })).catch(() => {})),
    ]);
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (!KEEP.includes(key)) await caches.delete(key);
    await self.clients.claim();
  })());
});

// The page sends the library URLs it already loaded, so they are saved from the first visit.
self.addEventListener("message", (event) => {
  const urls = event.data?.type === "save-libs" ? event.data.urls : [];
  event.waitUntil?.((async () => {
    const libs = await caches.open(LIBS);
    for (const u of urls.filter(isLib)) {
      if (!(await libs.match(u))) await libs.add(new Request(u, { mode: "cors" })).catch(() => {});
    }
  })());
});

function isLib(url) {
  const { hostname } = new URL(url);
  return ["cdn.jsdelivr.net", "fonts.googleapis.com", "fonts.gstatic.com"].includes(hostname);
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (isLib(req.url)) {
    event.respondWith(savedFirst(req));
  } else if (url.origin === location.origin && !url.pathname.endsWith("/sw.js")) {
    event.respondWith(networkFirst(event, req, url));
  }
});

async function networkFirst(event, req, url) {
  const shell = await caches.open(SHELL);
  // lire.html?doc=… and bibliotheque.html?… share one saved page each.
  const key = req.mode === "navigate" ? url.origin + url.pathname : req;
  const fromNetwork = fetch(req).then((res) => {
    if (res.ok && res.type === "basic") event.waitUntil(shell.put(key, res.clone()));
    return res;
  });
  fromNetwork.catch(() => {}); // handled below; avoids a stray error after the timeout
  const timeout = new Promise((resolve) => setTimeout(resolve, NETWORK_WAIT));
  try {
    const res = await Promise.race([fromNetwork, timeout.then(() => shell.match(key))]);
    if (res) return res;
    return await fromNetwork;
  } catch {
    const saved = await shell.match(key, { ignoreSearch: true });
    if (saved) return saved;
    if (req.mode === "navigate") return (await shell.match("hors-ligne.html")) || Response.error();
    return Response.error();
  }
}

async function savedFirst(req) {
  const libs = await caches.open(LIBS);
  const saved = await libs.match(req);
  if (saved) return saved;
  const res = await fetch(req);
  if (res.ok) libs.put(req, res.clone()).catch(() => {});
  return res;
}

// Phone alerts (js/alertes.js, supabase/functions/alertes): new subjects, new problem of the week.
self.addEventListener("push", (event) => {
  let m = {};
  try { m = event.data?.json() || {}; } catch { m = { body: event.data?.text() }; }
  event.waitUntil(self.registration.showNotification(m.title || "FocusIvoire", {
    body: m.body || "Du nouveau sur FocusIvoire.",
    icon: "icons/icon-192.png",
    badge: "icons/icon-192.png",
    tag: m.tag,
    data: { url: m.url || "./" },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "./", self.location.href).href;
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const same = open.find((c) => c.url === url);
    if (same) return same.focus();
    return self.clients.openWindow(url);
  })());
});
