// Installs the site as an app and keeps it usable without data (see sw.js).
(() => {
  if ("serviceWorker" in navigator) {
    addEventListener("load", async () => {
      try {
        await navigator.serviceWorker.register("sw.js");
        const reg = await navigator.serviceWorker.ready;
        // Save the libraries this page already loaded (Supabase, PDF reader, fonts).
        const urls = performance.getEntriesByType("resource").map((e) => e.name);
        reg.active?.postMessage({ type: "save-libs", urls });
      } catch {
        // Not supported or blocked: the site works as before.
      }
    });
  }

  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  let prompt = null;

  function show() {
    const box = document.getElementById("install");
    if (!box || standalone) return;
    const btn = box.querySelector("button");
    const tip = box.querySelector(".ios-tip");
    if (prompt) { btn.hidden = false; tip.hidden = true; box.hidden = false; }
    else if (ios) { btn.hidden = true; tip.hidden = false; box.hidden = false; }
  }

  addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    prompt = e;
    show();
  });
  addEventListener("appinstalled", () => {
    prompt = null;
    const box = document.getElementById("install");
    if (box) box.hidden = true;
  });
  document.addEventListener("click", async (e) => {
    if (!e.target.closest("#install button") || !prompt) return;
    prompt.prompt();
    await prompt.userChoice;
    prompt = null;
    document.getElementById("install").hidden = true;
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", show);
  else show();
})();
