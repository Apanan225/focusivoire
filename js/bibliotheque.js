import {
  collection, query, where, orderBy, limit, startAfter, getDocs,
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";
import { db, requireProfile, esc, formatDate, errorText } from "./app.js";
import { LEVELS, KINDS, classeLabel } from "./catalog.js";

const PAGE = 20;
const form = document.getElementById("filters");
const results = document.getElementById("results");
const more = document.getElementById("more");
const status = document.getElementById("status");
const params = new URLSearchParams(location.search);
const f = form.elements;

const options = (entries, empty) =>
  `<option value="">${empty}</option>` + entries.map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("");

function fillDependent() {
  const lvl = LEVELS[f.niveau.value];
  f.matiere.innerHTML = options(lvl ? Object.entries(lvl.subjects) : [], "Choisir…");
  f.classe.innerHTML = options(lvl ? Object.entries(lvl.classes) : [], "Toutes");
  f.matiere.disabled = f.classe.disabled = !lvl;
}

f.niveau.innerHTML = options(Object.entries(LEVELS).map(([k, v]) => [k, v.label]), "Choisir…");
f.type.innerHTML = options(Object.entries(KINDS), "Tous");
f.niveau.value = params.get("niveau") || "";
fillDependent();
f.matiere.value = params.get("matiere") || "";
f.classe.value = params.get("classe") || "";
f.type.value = params.get("type") || "";

form.addEventListener("change", (e) => {
  if (e.target === f.niveau) fillDependent();
  const p = new URLSearchParams();
  for (const k of ["niveau", "matiere", "classe", "type"]) if (f[k].value) p.set(k, f[k].value);
  location.search = p.toString();
});

// Without a level and subject, show the same chooser as niveaux.html.
function showChooser() {
  document.getElementById("chooser").innerHTML = Object.entries(LEVELS).map(([k, v]) => `
    <h2>${esc(v.label)}</h2>
    <div>${Object.entries(v.subjects).map(([s, label]) =>
      `<a class="tag" href="bibliotheque.html?niveau=${k}&matiere=${s}">${esc(label)}</a>`).join("")}</div>`).join("");
}

let cursor = null;
async function loadPage() {
  const filters = [
    where("status", "==", "published"),
    where("level", "==", f.niveau.value),
    where("subject", "==", f.matiere.value),
  ];
  if (f.classe.value) filters.push(where("classe", "==", f.classe.value));
  if (f.type.value) filters.push(where("kind", "==", f.type.value));
  const parts = [collection(db, "documents"), ...filters, orderBy("publishedAt", "desc"), limit(PAGE)];
  if (cursor) parts.push(startAfter(cursor));
  try {
    const snap = await getDocs(query(...parts));
    cursor = snap.docs.at(-1) || cursor;
    results.insertAdjacentHTML("beforeend", snap.docs.map((d) => {
      const x = d.data();
      const bits = [KINDS[x.kind], classeLabel(x.level, x.classe), x.year, x.school,
        x.pageCount ? `${x.pageCount} p.` : ""].filter(Boolean).map(esc).join(" · ");
      return `<li><a href="lire.html?doc=${d.id}"><strong>${esc(x.title)}</strong></a>
        <span class="small">${bits}</span>
        <span class="small">Partagé par ${esc(x.authorName)} · ${formatDate(x.publishedAt)}</span></li>`;
    }).join(""));
    more.hidden = snap.size < PAGE;
    if (!results.children.length) {
      status.innerHTML = `Aucun document pour l'instant. <a href="deposer.html">Soyez le premier à en déposer un.</a>`;
    }
  } catch (err) {
    status.textContent = errorText(err);
  }
}

more.addEventListener("click", loadPage);

if (f.niveau.value && f.matiere.value) {
  await requireProfile();
  loadPage();
} else {
  showChooser();
}
