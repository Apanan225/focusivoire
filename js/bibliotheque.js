import { sb, requireProfile, esc, formatDate, errorText } from "./app.js";
import { LEVELS, KINDS, classeLabel, subjectLabel, subjectIcon } from "./catalog.js";
import { wordFilters, matchingSubjects } from "./search.js";
import { SORTS, starsText, viewsText } from "./notes.js";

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
f.tri.innerHTML = Object.entries(SORTS).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join("");
f.tri.value = SORTS[params.get("tri")] ? params.get("tri") : "recents";
const sort = SORTS[f.tri.value];

form.addEventListener("change", (e) => {
  if (e.target === f.niveau) fillDependent();
  const p = new URLSearchParams();
  if (query) p.set("q", query);
  for (const k of ["niveau", "matiere", "classe", "type"]) if (f[k].value) p.set(k, f[k].value);
  if (f.tri.value !== "recents") p.set("tri", f.tri.value);
  location.search = p.toString();
});

const subjectButton = (level, s, label) =>
  `<a class="subject" href="bibliotheque.html?niveau=${level}&matiere=${s}"><span class="ico" aria-hidden="true">${subjectIcon(s)}</span>${esc(label)}</a>`;

// Without a level and subject, show the same chooser as niveaux.html.
function showChooser() {
  document.getElementById("chooser").innerHTML = `<p class="sorts">
    <a class="tag" href="bibliotheque.html?tri=plus-vus">🔥 Les plus consultés</a>
    <a class="tag" href="bibliotheque.html?tri=mieux-notes">★ Les mieux notés</a></p>` + Object.entries(LEVELS).map(([k, v]) => `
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
    .select("id, title, level, classe, subject, kind, year, school, author_name, page_count, published_at, vues, notes_nb, notes_total",
      { count: query && offset === 0 ? "exact" : undefined })
    .eq("status", "published");
  if (query) for (const filter of wordFilters(query)) q = q.or(filter);
  if (f.niveau.value) q = q.eq("level", f.niveau.value);
  if (f.matiere.value) q = q.eq("subject", f.matiere.value);
  if (f.classe.value) q = q.eq("classe", f.classe.value);
  if (f.type.value) q = q.eq("kind", f.type.value);
  for (const [col, ascending, nullsFirst] of sort.order) q = q.order(col, { ascending, nullsFirst });
  const { data, error, count } = await q.order("id").range(offset, offset + PAGE - 1);
  if (error) {
    status.textContent = errorText(error);
    return;
  }
  if (query && offset === 0 && count) {
    status.textContent = `${count} document${count > 1 ? "s" : ""} trouvé${count > 1 ? "s" : ""} pour « ${query} ».`;
  }
  offset += data.length;
  results.insertAdjacentHTML("beforeend", data.map((x) => {
    const bits = [query || !f.matiere.value ? subjectLabel(x.level, x.subject) : "", KINDS[x.kind], classeLabel(x.level, x.classe), x.year, x.school,
      x.page_count ? `${x.page_count} p.` : ""].filter(Boolean).map(esc).join(" · ");
    return `<li><a href="lire.html?doc=${x.id}"><strong>${esc(x.title)}</strong></a>
      <span class="small">${bits}</span>
      <span class="small">Partagé par ${esc(x.author_name)} · ${formatDate(x.published_at)}</span>
      ${score(x)}</li>`;
  }).join(""));
  more.hidden = data.length < PAGE;
  if (!results.children.length && query) {
    status.innerHTML = `Aucun document ne correspond à « ${esc(query)} ». Essayez un autre mot, ou <a href="demandes.html?details=${encodeURIComponent(query)}">demandez ce sujet</a> aux autres membres.`;
  } else if (!results.children.length) {
    const ask = new URLSearchParams({ niveau: f.niveau.value, matiere: f.matiere.value, classe: f.classe.value, type: f.type.value });
    status.innerHTML = `Aucun document pour l'instant. <a href="deposer.html">Soyez le premier à en déposer un</a>, ou <a href="demandes.html?${ask}">demandez ce sujet</a>.`;
  }
}

function score(x) {
  const stars = starsText(x.notes_nb, x.notes_total);
  const views = viewsText(x.vues);
  if (!stars && !views) return "";
  return `<span class="score">${stars ? `<span class="stars">${esc(stars)}</span>` : ""}${views ? `<span>👁 ${esc(views)}</span>` : ""}</span>`;
}

more.addEventListener("click", loadPage);

if (query) {
  showMatchingSubjects();
  await requireProfile();
  loadPage();
} else if ((f.niveau.value && f.matiere.value) || f.tri.value !== "recents") {
  // A sort without a subject: the best of the whole library (or of one level).
  if (!f.matiere.value) document.getElementById("chooser").innerHTML = `<h2>${esc(sort.label)} <small class="small">de toute la bibliothèque</small></h2>`;
  await requireProfile();
  loadPage();
} else {
  showChooser();
}
