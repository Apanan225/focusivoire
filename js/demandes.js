import { sb, requireProfile, esc, errorText, formatDate } from "./app.js";
import { LEVELS, KINDS, levelLabel, subjectLabel, classeLabel, subjectIcon } from "./catalog.js";
import { plural } from "./rangs.js";

const form = document.getElementById("ask-form");
const f = form.elements;
const askStatus = document.getElementById("ask-status");
const status = document.getElementById("status");
const openList = document.getElementById("open-list");
const foundList = document.getElementById("found-list");
const foundSection = document.getElementById("found-section");

const { profile, isMod } = await requireProfile();

// The database functions raise short French sentences; anything else gets the usual wording.
const serverText = (error) =>
  ["22023", "P0002", "42501"].includes(error.code) && !/permission denied/i.test(error.message)
    ? error.message : errorText(error);

// ---------------------------------------------------------------- form

const options = (entries) =>
  `<option value="">Choisir…</option>` + entries.map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("");
function fillDependent() {
  const lvl = LEVELS[f.level.value];
  f.classe.innerHTML = options(lvl ? Object.entries(lvl.classes) : []);
  f.subject.innerHTML = options(lvl ? Object.entries(lvl.subjects) : []);
}
f.level.innerHTML = options(Object.entries(LEVELS).map(([k, v]) => [k, v.label]));
f.kind.innerHTML = options(Object.entries(KINDS));
f.kind.value = "examen";

// From the library's "nothing found": the same filters come prefilled.
const params = new URLSearchParams(location.search);
f.level.value = params.get("niveau") || profile.level || "";
fillDependent();
f.classe.value = params.get("classe") || "";
f.subject.value = params.get("matiere") || "";
if (KINDS[params.get("type")]) f.kind.value = params.get("type");
f.details.value = (params.get("details") || "").slice(0, 200);
f.level.addEventListener("change", fillDependent);

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const button = form.querySelector("button[type=submit]");
  button.disabled = true;
  askStatus.textContent = "Envoi…";
  const { data: id, error } = await sb.rpc("demander", {
    level: f.level.value,
    classe: f.classe.value,
    subject: f.subject.value,
    kind: f.kind.value,
    year: f.year.value ? Number(f.year.value) : null,
    details: f.details.value.trim(),
  });
  button.disabled = false;
  if (error) {
    askStatus.textContent = serverText(error);
    return;
  }
  f.year.value = "";
  f.details.value = "";
  const rows = await load();
  const mine = rows?.find((r) => r.id === id);
  askStatus.textContent = mine && !mine.mienne
    ? "Ce sujet était déjà demandé : on a ajouté votre voix. Vous serez plus nombreux à l'attendre !"
    : "Demande envoyée. Les autres membres sont invités à déposer ce sujet.";
  document.getElementById(`d-${id}`)?.classList.add("flash");
});

// ---------------------------------------------------------------- list

function title(r) {
  return [KINDS[r.kind], subjectLabel(r.level, r.subject), classeLabel(r.level, r.classe), r.year]
    .filter(Boolean).map(esc).join(" · ");
}

function item(r) {
  const who = r.mienne ? "vous" : esc(r.auteur);
  const meta = `<span class="small">${esc(levelLabel(r.level))} · demandé par ${who} le ${formatDate(r.created_at)}</span>`;
  const details = r.details ? `<span class="details">« ${esc(r.details)} »</span>` : "";
  if (r.statut === "trouvee") {
    return `<li id="d-${r.id}" class="demande found">
      <strong>${subjectIcon(r.subject)} ${title(r)}</strong>${details}${meta}
      <div class="actions">${r.document_id
        ? `<a class="cta" href="lire.html?doc=${r.document_id}">Lire le sujet</a>`
        : `<span class="small">Le document n'est plus disponible.</span>`}</div></li>`;
  }
  const waiting = r.soutiens + 1; // the requester and everyone who said "moi aussi"
  const actions = [
    `<a class="cta sun" href="deposer.html?demande=${r.id}">Je l'ai, je le dépose</a>`,
    r.mienne ? "" : `<button type="button" class="cta ghost" data-soutien="${r.id}" data-oui="${!r.moi_aussi}"
      aria-pressed="${r.moi_aussi}">${r.moi_aussi ? "✓ Je le cherche aussi" : "Moi aussi"}</button>`,
    r.mienne || isMod ? `<button type="button" class="cta danger" data-retirer="${r.id}">${r.mienne ? "Je l'ai trouvé / retirer" : "Retirer"}</button>` : "",
  ].join("");
  return `<li id="d-${r.id}" class="demande">
    <strong>${subjectIcon(r.subject)} ${title(r)}</strong>${details}${meta}
    <span class="wanted">👥 ${esc(plural(waiting, "élève"))} ${waiting > 1 ? "le cherchent" : "le cherche"}</span>
    <div class="actions">${actions}</div></li>`;
}

async function load() {
  const { data, error } = await sb.rpc("demandes_liste");
  if (error) {
    status.textContent = errorText(error);
    return null;
  }
  const open = data.filter((r) => r.statut === "ouverte");
  const found = data.filter((r) => r.statut === "trouvee");
  status.textContent = open.length ? "" : "Aucune demande en cours. Un sujet vous manque ? Demandez-le ci-dessus.";
  openList.innerHTML = open.map(item).join("");
  foundList.innerHTML = found.map(item).join("");
  foundSection.hidden = !found.length;
  return data;
}

openList.addEventListener("click", async (e) => {
  const soutien = e.target.closest("[data-soutien]");
  const retirer = e.target.closest("[data-retirer]");
  if (!soutien && !retirer) return;
  const button = soutien || retirer;
  button.disabled = true;
  const { error } = soutien
    ? await sb.rpc("soutenir_demande", { demande: soutien.dataset.soutien, oui: soutien.dataset.oui === "true" })
    : await sb.rpc("retirer_demande", { demande: retirer.dataset.retirer });
  if (error) {
    button.disabled = false;
    status.textContent = serverText(error);
    return;
  }
  await load();
});

load();
