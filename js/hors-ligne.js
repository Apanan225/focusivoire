import { listCopies, deleteCopy } from "./offline.js";

const list = document.getElementById("results");
const status = document.getElementById("status");
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[c]);
const day = (iso) => new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });

async function show() {
  const copies = await listCopies();
  list.innerHTML = copies.map((c) => `<li data-id="${esc(c.id)}">
    <a href="lire.html?doc=${encodeURIComponent(c.id)}"><strong>${esc(c.title)}</strong></a>
    <span class="small">${esc(c.line)}</span>
    <span class="small">Gardé le ${day(c.savedAt)} · <button class="link" type="button">Retirer du téléphone</button></span>
  </li>`).join("");
  status.innerHTML = copies.length ? ""
    : "Aucun sujet gardé pour l'instant. Ouvrez un sujet une fois avec une connexion : il restera lisible ici sans données.";
}

list.addEventListener("click", async (e) => {
  if (!e.target.matches("button.link")) return;
  await deleteCopy(e.target.closest("li").dataset.id);
  show();
});

document.getElementById("offline-banner").hidden = navigator.onLine;
addEventListener("online", () => { document.getElementById("offline-banner").hidden = true; });
addEventListener("offline", () => { document.getElementById("offline-banner").hidden = false; });
show();
