import * as pdfjs from "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.min.mjs";
import { sb, requireProfile, call, esc, errorText } from "./app.js";
import { KINDS, levelLabel, subjectLabel, classeLabel } from "./catalog.js";

pdfjs.GlobalWorkerOptions.workerSrc = "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.worker.min.mjs";

const status = document.getElementById("status");
const pagesEl = document.getElementById("pages");
const docId = new URLSearchParams(location.search).get("doc") || "";

await requireProfile();

const { data: x } = /^[0-9a-f-]{36}$/.test(docId)
  ? await sb.from("documents").select("*").eq("id", docId).eq("status", "published").maybeSingle()
  : { data: null };

if (!x) {
  document.getElementById("title").textContent = "Document introuvable";
  status.textContent = "Ce document n'existe pas ou a été retiré.";
} else {
  document.title = `${x.title} – FocusIvoire`;
  document.getElementById("title").textContent = x.title;
  document.getElementById("meta").textContent = [KINDS[x.kind], levelLabel(x.level),
    classeLabel(x.level, x.classe), subjectLabel(x.level, x.subject), x.year, x.school,
    `partagé par ${x.author_name}`].filter(Boolean).join(" · ");
  document.getElementById("back").href = `bibliotheque.html?niveau=${x.level}&matiere=${x.subject}`;
  await render();
}

async function render() {
  status.textContent = "Préparation de votre copie filigranée…";
  try {
    const blob = await call("open", { docId });
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
    status.textContent = "";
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
  } catch (err) {
    status.innerHTML = esc(errorText(err));
  }
}

// Discourage casual saving. This is not protection; the watermark is.
pagesEl.addEventListener("contextmenu", (e) => e.preventDefault());
