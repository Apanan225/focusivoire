// "legacy" build: the default one needs very recent browsers and hangs on many phones.
import * as pdfjs from "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/build/pdf.min.mjs";
import { KINDS, levelLabel, subjectLabel, classeLabel } from "./catalog.js";
import { starsText, viewsText } from "./notes.js";
import { showDiscussions } from "./discussions.js";
import { showShare } from "./share.js";
import { showMarks } from "./suivi.js";
import { saveCopy, getCopy, deleteCopy, clearCopies } from "./offline.js";

pdfjs.GlobalWorkerOptions.workerSrc = "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/build/pdf.worker.min.mjs";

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
    const { user: member, isMod } = await app.requireProfile();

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
    showMarks(app, x.id);
    showRating(app, x, member.id);
    showDiscussions(app, x.id, { id: member.id, isMod });
    const what = [KINDS[x.kind], subjectLabel(x.level, x.subject), classeLabel(x.level, x.classe), x.year].filter(Boolean).join(" ");
    showShare(document.getElementById("share"), `📚 ${what || x.title} : le sujet est gratuit sur FocusIvoire`, `lire.html?doc=${x.id}`);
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

/** Views and average under the document, and the member's own stars (not on their own upload). */
async function showRating(app, x, memberId) {
  const box = document.getElementById("rating");
  const scoreEl = document.getElementById("score");
  const vues = (x.vues || 0) + 1; // this opening is already counted on the server
  const showScore = (nb, total) => {
    scoreEl.textContent = [starsText(nb, total) || "Pas encore noté", viewsText(vues)].join(" · ");
  };
  showScore(x.notes_nb, x.notes_total);
  box.hidden = false;
  if (x.author_id === memberId) return;

  const starsEl = document.getElementById("stars");
  const rateStatus = document.getElementById("rate-status");
  const { data: mine } = await app.sb.rpc("ma_note", { doc: x.id });
  const paint = (value) => {
    for (const b of starsEl.children) {
      const on = Number(b.dataset.v) <= value;
      b.classList.toggle("on", on);
      b.setAttribute("aria-checked", String(Number(b.dataset.v) === value));
    }
  };
  starsEl.innerHTML = [1, 2, 3, 4, 5].map((v) =>
    `<button type="button" role="radio" data-v="${v}" aria-label="${v} étoile${v > 1 ? "s" : ""}">★</button>`).join("");
  let current = mine || 0;
  paint(current);
  if (current) rateStatus.textContent = `Votre note : ${current}/5. Vous pouvez la changer.`;
  starsEl.addEventListener("mouseover", (e) => e.target.dataset?.v && paint(Number(e.target.dataset.v)));
  starsEl.addEventListener("mouseleave", () => paint(current));
  starsEl.addEventListener("click", async (e) => {
    const v = Number(e.target.dataset?.v);
    if (!v) return;
    rateStatus.textContent = "Enregistrement…";
    const { data, error } = await app.sb.rpc("noter", { doc: x.id, etoiles: v });
    if (error) {
      rateStatus.textContent = error.message || app.errorText(error);
      return;
    }
    current = v;
    paint(v);
    const [{ moyenne, nb }] = data;
    showScore(nb, Number(moyenne) * nb);
    rateStatus.textContent = `Merci ! Votre note : ${v}/5.`;
  });
  document.getElementById("rate").hidden = false;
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
    const viewport = page.getViewport({ scale: scale * Math.min(window.devicePixelRatio || 1, 2) });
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
