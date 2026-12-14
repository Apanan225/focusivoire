import { doc, getDoc } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";
import * as pdfjs from "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.min.mjs";
import { db, requireProfile, call, esc, errorText } from "./app.js";
import { KINDS, levelLabel, subjectLabel, classeLabel } from "./catalog.js";

pdfjs.GlobalWorkerOptions.workerSrc = "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.worker.min.mjs";

const status = document.getElementById("status");
const pagesEl = document.getElementById("pages");
const docId = new URLSearchParams(location.search).get("doc") || "";

await requireProfile();

try {
  if (!/^[A-Za-z0-9]{20}$/.test(docId)) throw new Error("bad id");
  const snap = await getDoc(doc(db, "documents", docId));
  if (!snap.exists() || snap.data().status !== "published") throw new Error("missing");
  const x = snap.data();
  document.title = `${x.title} – FocusIvoire`;
  document.getElementById("title").textContent = x.title;
  document.getElementById("meta").textContent = [KINDS[x.kind], levelLabel(x.level),
    classeLabel(x.level, x.classe), subjectLabel(x.level, x.subject), x.year, x.school,
    `partagé par ${x.authorName}`].filter(Boolean).join(" · ");
  document.getElementById("back").href = `bibliotheque.html?niveau=${x.level}&matiere=${x.subject}`;
} catch {
  document.getElementById("title").textContent = "Document introuvable";
  status.textContent = "Ce document n'existe pas ou a été retiré.";
  throw new Error("stop");
}

status.textContent = "Préparation de votre copie filigranée…";
try {
  const { data } = await call("openDocument")({ docId });
  const bytes = Uint8Array.from(atob(data.pdf), (c) => c.charCodeAt(0));
  const pdf = await pdfjs.getDocument({ data: bytes }).promise;
  status.textContent = "";
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const width = Math.min(pagesEl.clientWidth || 800, 900);
    const scale = width / page.getViewport({ scale: 1 }).width;
    const ratio = window.devicePixelRatio || 1;
    const viewport = page.getViewport({ scale: scale * ratio });
    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    canvas.style.width = `${width}px`;
    canvas.setAttribute("aria-label", `Page ${n} sur ${pdf.numPages}`);
    pagesEl.appendChild(canvas);
    await page.render({ canvas, viewport }).promise;
  }
} catch (err) {
  status.innerHTML = esc(errorText(err));
}

// Discourage casual saving. This is not protection; the watermark is.
pagesEl.addEventListener("contextmenu", (e) => e.preventDefault());
