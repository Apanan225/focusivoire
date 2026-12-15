import * as pdfjs from "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.min.mjs";
import { KINDS, levelLabel, subjectLabel, classeLabel } from "./catalog.js";
import { saveCopy, getCopy, deleteCopy, clearCopies } from "./offline.js";

pdfjs.GlobalWorkerOptions.workerSrc = "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.worker.min.mjs";

const status = document.getElementById("status");
const pagesEl = document.getElementById("pages");
const docId = new URLSearchParams(location.search).get("doc") || "";
const validId = /^[0-9a-f-]{36}$/.test(docId);

let saved = validId ? await getCopy(docId) : null;

if (saved && !navigator.onLine) {
  await showSaved();
} else {
  await openOnline();
}

/** The usual path: signed-in member, fresh watermarked copy from the server, kept on the device. */
async function openOnline() {
  let app;
  try {
    app = await import("./app.js");
    const user = await app.currentUser();
    if (saved && user && saved.info.userId !== user.id) {
      // Another member signed in on this phone: their copies are not shown.
      await clearCopies();
      saved = null;
    }
    if (!user && saved) return showSaved();
    const { user: member } = await app.requireProfile();

    const { data: x, error } = validId
      ? await app.sb.from("documents").select("*").eq("id", docId).eq("status", "published").maybeSingle()
      : { data: null };
    if (error) throw error;
    if (!x) {
      if (saved) await deleteCopy(docId); // withdrawn: the saved copy goes too
      document.getElementById("title").textContent = "Document introuvable";
      status.textContent = "Ce document n'existe pas ou a été retiré.";
      return;
    }
    const line = [KINDS[x.kind], levelLabel(x.level), classeLabel(x.level, x.classe),
      subjectLabel(x.level, x.subject), x.year, x.school, `partagé par ${x.author_name}`].filter(Boolean).join(" · ");
    showHeader(x.title, line);
    document.getElementById("back").href = `bibliotheque.html?niveau=${x.level}&matiere=${x.subject}`;

    status.textContent = "Préparation de votre copie filigranée…";
    const blob = await app.call("open", { docId });
    await render(blob);
    status.textContent = "";
    saveCopy(docId, member.id, { title: x.title, line }, blob).then(() => {
      if ("caches" in self) document.getElementById("offline-note").hidden = false;
    });
  } catch (err) {
    if (saved) return showSaved();
    status.textContent = app ? app.errorText(err) : "Connexion au serveur impossible. Vérifiez votre réseau.";
  }
}

/** No network: show the copy kept on this phone the last time the subject was opened. */
async function showSaved() {
  pagesEl.replaceChildren();
  showHeader(saved.info.title, saved.info.line);
  document.getElementById("back").href = "hors-ligne.html";
  document.getElementById("back").textContent = "← Mes sujets hors connexion";
  const day = new Date(saved.info.savedAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
  try {
    await render(saved.blob);
    status.textContent = `Vous êtes hors connexion : voici la copie gardée sur ce téléphone (ouverte le ${day}).`;
  } catch {
    status.textContent = "Impossible d'afficher la copie gardée sur ce téléphone.";
  }
}

function showHeader(title, line) {
  document.title = `${title} – FocusIvoire`;
  document.getElementById("title").textContent = title;
  document.getElementById("meta").textContent = line || "";
}

async function render(blob) {
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const width = Math.min(pagesEl.clientWidth || 800, 900);
    const scale = width / page.getViewport({ scale: 1 }).width;
    const viewport = page.getViewport({ scale: scale * (window.devicePixelRatio || 1) });
    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    canvas.style.width = `${width}px`;
    canvas.setAttribute("aria-label", `Page ${n} sur ${pdf.numPages}`);
    pagesEl.appendChild(canvas);
    await page.render({ canvas, viewport }).promise;
  }
}

// Discourage casual saving. This is not protection; the watermark is.
pagesEl.addEventListener("contextmenu", (e) => e.preventDefault());
