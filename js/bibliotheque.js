import { sb, requireProfile, esc, formatDate, errorText } from "./app.js";
import { LEVELS, KINDS, classeLabel, subjectLabel, subjectIcon } from "./catalog.js";
import { wordFilters, matchingSubjects } from "./search.js";

const PAGE = 20;
const form = document.getElementById("filters");
const results = document.getElementById("results");
const more = document.getElementById("more");
const status = document.getElementById("status");
const params = new URLSearchParams(location.search);
const f = form.elements;
const query = (params.get("q") || "").trim();
document.getElementById("search").elements.q.value = query;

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
  if (query) p.set("q", query);
  for (const k of ["niveau", "matiere", "classe", "type"]) if (f[k].value) p.set(k, f[k].value);
  location.search = p.toString();
});

const subjectButton = (level, s, label) =>
  `<a class="subject" href="bibliotheque.html?niveau=${level}&matiere=${s}"><span class="ico" aria-hidden="true">${subjectIcon(s)}</span>${esc(label)}</a>`;

// Without a level and subject, show the same chooser as niveaux.html.
function showChooser() {
  document.getElementById("chooser").innerHTML = Object.entries(LEVELS).map(([k, v]) => `
    <section class="level">
    <h2>${esc(v.label)}</h2>
    <div class="subjects">${Object.entries(v.subjects).map(([s, label]) => subjectButton(k, s, label)).join("")}</div>
    </section>`).join("");
}

// A search also shows the subjects whose name matches, as shortcuts.
function showMatchingSubjects() {
  const found = matchingSubjects(query);
  if (!found.length) return;
  document.getElementById("chooser").innerHTML = `<section class="level"><h2>Matières <small>correspondant à votre recherche</small></h2>
    <div class="subjects">${found.map((m) => subjectButton(m.level, m.subject,
      found.some((o) => o !== m && o.subject === m.subject) ? `${m.label} · ${m.levelLabel}` : m.label)).join("")}</div></section>
    <h2>Documents</h2>`;
}

let offset = 0;
async function loadPage() {
  let q = sb.from("documents")
    .select("id, title, level, classe, subject, kind, year, school, author_name, page_count, published_at",
      { count: query && offset === 0 ? "exact" : undefined })
    .eq("status", "published");
  if (query) for (const filter of wordFilters(query)) q = q.or(filter);
  if (f.niveau.value) q = q.eq("level", f.niveau.value);
  if (f.matiere.value) q = q.eq("subject", f.matiere.value);
  if (f.classe.value) q = q.eq("classe", f.classe.value);
  if (f.type.value) q = q.eq("kind", f.type.value);
  const { data, error, count } = await q.order("published_at", { ascending: false }).range(offset, offset + PAGE - 1);
  if (error) {
    status.textContent = errorText(error);
    return;
  }
  if (query && offset === 0 && count) {
    status.textContent = `${count} document${count > 1 ? "s" : ""} trouvé${count > 1 ? "s" : ""} pour « ${query} ».`;
  }
  offset += data.length;
  results.insertAdjacentHTML("beforeend", data.map((x) => {
    const bits = [query ? subjectLabel(x.level, x.subject) : "", KINDS[x.kind], classeLabel(x.level, x.classe), x.year, x.school,
      x.page_count ? `${x.page_count} p.` : ""].filter(Boolean).map(esc).join(" · ");
    return `<li><a href="lire.html?doc=${x.id}"><strong>${esc(x.title)}</strong></a>
      <span class="small">${bits}</span>
      <span class="small">Partagé par ${esc(x.author_name)} · ${formatDate(x.published_at)}</span></li>`;
  }).join(""));
  more.hidden = data.length < PAGE;
  if (!results.children.length && query) {
    status.textContent = `Aucun document ne correspond à « ${query} ». Essayez un autre mot, ou choisissez une matière.`;
  } else if (!results.children.length) {
    status.innerHTML = `Aucun document pour l'instant. <a href="deposer.html">Soyez le premier à en déposer un.</a>`;
  }
}

more.addEventListener("click", loadPage);

if (query) {
  showMatchingSubjects();
  await requireProfile();
  loadPage();
} else if (f.niveau.value && f.matiere.value) {
  await requireProfile();
  loadPage();
} else {
  showChooser();
}
