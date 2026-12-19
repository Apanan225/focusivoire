import { sb, requireUser, getProfile, call, logout, safeNext, esc, formatDate, errorText } from "./app.js";
import * as app from "./app.js";
import { LEVELS, levelLabel, subjectLabel } from "./catalog.js";
import { showTableau } from "./suivi.js";

const params = new URLSearchParams(location.search);
const status = document.getElementById("status");
const form = document.getElementById("profile-form");
const say = (t) => { status.textContent = t; };
let tableauShown = false;

const STATUS = {
  pending: "En attente de vérification",
  published: "Publié",
  rejected: "Refusé",
  removed: "Retiré",
};

const user = await requireUser();
const levelSelect = form.elements.level;
levelSelect.innerHTML = `<option value="">Choisir…</option>` +
  Object.entries(LEVELS).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join("");

form.elements.email.value = user.email || "";
let profile = await getProfile(user);
if (profile) {
  form.elements.displayName.value = profile.display_name;
  form.elements.school.value = profile.school || "";
  levelSelect.value = profile.level;
  showAccount();
} else {
  form.elements.displayName.value = user.user_metadata?.full_name || "";
  document.getElementById("intro").textContent =
    "Bienvenue ! Complétez votre profil pour accéder à la bibliothèque.";
}
form.hidden = false;

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = form.elements;
  const fields = {
    display_name: f.displayName.value.trim(),
    school: f.school.value.trim(),
    level: f.level.value,
  };
  const { error } = profile
    ? await sb.from("profiles").update(fields).eq("id", user.id)
    : await sb.from("profiles").insert({ id: user.id, email: user.email, ...fields });
  if (error) return say(errorText(error));
  profile = { ...profile, ...fields };
  if (params.get("next")) return location.replace(safeNext(params.get("next")));
  say("Profil enregistré.");
  showAccount();
});

async function showAccount() {
  if (!tableauShown) {
    tableauShown = true;
    document.getElementById("intro").textContent = "Suivez vos révisions, et gérez votre profil et vos dépôts.";
    showTableau(app).catch((err) => say(errorText(err)));
  }
  document.getElementById("uploads-section").hidden = false;
  document.getElementById("danger").hidden = false;
  const { data, error } = await sb.from("documents").select("*")
    .eq("author_id", user.id).order("created_at", { ascending: false });
  if (error) return say(errorText(error));
  const rows = data.map((x) => {
    const reason = x.status === "rejected" && x.reject_reason
      ? `<br><span class="small">Raison : ${esc(x.reject_reason)}</span>` : "";
    const title = x.status === "published"
      ? `<a href="lire.html?doc=${x.id}">${esc(x.title)}</a>` : esc(x.title);
    return `<tr><td>${title}<br><span class="small">${esc(levelLabel(x.level))} · ${esc(subjectLabel(x.level, x.subject))}</span></td>
      <td>${formatDate(x.created_at)}</td><td><span class="badge ${x.status}">${STATUS[x.status] || x.status}</span>${reason}</td></tr>`;
  });
  document.getElementById("uploads").innerHTML = rows.length
    ? `<table><thead><tr><th>Document</th><th>Déposé le</th><th>Statut</th></tr></thead><tbody>${rows.join("")}</tbody></table>`
    : `<p>Vous n'avez encore rien déposé.</p>`;
}

document.getElementById("logout").addEventListener("click", logout);
document.getElementById("delete").addEventListener("click", async () => {
  if (!confirm("Supprimer définitivement votre compte ? Vos dépôts en attente seront effacés.")) return;
  try {
    say("Suppression en cours…");
    await call("delete-account");
    await logout();
  } catch (err) { say(errorText(err)); }
});
