import { sb, requireProfile, call, esc, formatDate, errorText } from "./app.js";
import { LEVELS, KINDS, levelLabel, subjectLabel } from "./catalog.js";

const status = document.getElementById("status");
const say = (t) => { status.textContent = t; };
const { role, isMod } = await requireProfile();

const opts = (entries, value) => entries.map(([k, v]) =>
  `<option value="${k}"${k === value ? " selected" : ""}>${esc(v)}</option>`).join("");

function pendingCard(x) {
  const lvl = LEVELS[x.level] || { classes: {}, subjects: {} };
  return `<form class="card review" data-id="${x.id}" data-author="${esc(x.author_id)}">
    <p class="small">Déposé le ${formatDate(x.created_at)} par ${esc(x.author_name)}
      ${x.file_ready ? `· ${x.page_count} p.` : "· <strong>fichier non vérifié ou manquant</strong>"}</p>
    <label>Titre<input name="title" value="${esc(x.title)}" maxlength="140"></label>
    <div class="row">
      <label>Niveau<select name="level">${opts(Object.entries(LEVELS).map(([k, v]) => [k, v.label]), x.level)}</select></label>
      <label>Classe<select name="classe">${opts(Object.entries(lvl.classes), x.classe)}</select></label>
      <label>Matière<select name="subject">${opts(Object.entries(lvl.subjects), x.subject)}</select></label>
      <label>Type<select name="kind">${opts(Object.entries(KINDS), x.kind)}</select></label>
      <label>Année<input name="year" type="number" value="${x.year}"></label>
      <label>Établissement<input name="school" value="${esc(x.school)}"></label>
    </div>
    <p>
      <button class="cta ghost" type="button" data-act="open" ${x.file_ready ? "" : "disabled"}>Ouvrir le fichier</button>
      <button class="cta ghost" type="button" data-act="save">Enregistrer les corrections</button>
      <button class="cta" type="button" data-act="publish" ${x.file_ready ? "" : "disabled"}>Publier</button>
    </p>
    <p class="row"><label>Raison du refus<input name="reason" maxlength="500" placeholder="Ex. document illisible, mauvais niveau, nom d'élève visible…"></label>
      <button class="cta danger" type="button" data-act="reject">Refuser</button></p>
  </form>`;
}

async function load() {
  const { data: pending, error } = await sb.from("documents").select("*")
    .eq("status", "pending").order("created_at", { ascending: true }).limit(50);
  if (error) return say(errorText(error));
  document.getElementById("pending-count").textContent = pending.length;
  document.getElementById("pending").innerHTML = pending.length
    ? pending.map(pendingCard).join("")
    : "<p>Rien à vérifier pour le moment.</p>";

  const { data: published } = await sb.from("documents").select("id, title, level, subject, published_at")
    .eq("status", "published").order("published_at", { ascending: false }).limit(30);
  document.getElementById("published").innerHTML = published?.length
    ? `<table><tbody>${published.map((x) => `<tr data-id="${x.id}"><td><a href="lire.html?doc=${x.id}">${esc(x.title)}</a><br>
        <span class="small">${esc(levelLabel(x.level))} · ${esc(subjectLabel(x.level, x.subject))} · ${formatDate(x.published_at)}</span></td>
        <td><button class="cta danger" type="button" data-act="takedown">Retirer</button></td></tr>`).join("")}</tbody></table>`
    : "<p>Aucun document publié.</p>";
}

if (!isMod) {
  say("Cette page est réservée aux modérateurs.");
} else {
  document.getElementById("mod").hidden = false;
  document.getElementById("roles").hidden = role !== "admin";
  document.getElementById("stats-link").hidden = role !== "admin";
  load().catch((err) => say(errorText(err)));
}

document.getElementById("pending").addEventListener("change", (e) => {
  if (e.target.name !== "level") return;
  const lvl = LEVELS[e.target.value];
  const form = e.target.form;
  form.elements.classe.innerHTML = opts(Object.entries(lvl.classes));
  form.elements.subject.innerHTML = opts(Object.entries(lvl.subjects));
});

document.getElementById("pending").addEventListener("click", async (e) => {
  const act = e.target.dataset.act;
  if (!act) return;
  const form = e.target.closest("form");
  const id = form.dataset.id;
  const f = form.elements;
  e.target.disabled = true;
  try {
    if (act === "open") {
      // A short-lived link, readable by moderators only (the upload is not published yet).
      const { data, error } = await sb.storage.from("incoming").createSignedUrl(`${form.dataset.author}/${id}.pdf`, 300);
      if (error) throw error;
      window.open(data.signedUrl, "_blank", "noopener");
    } else if (act === "save") {
      const { error } = await sb.from("documents").update({
        title: f.title.value.trim(), level: f.level.value, classe: f.classe.value,
        subject: f.subject.value, kind: f.kind.value, year: Number(f.year.value), school: f.school.value.trim(),
      }).eq("id", id);
      if (error) throw error;
      say("Corrections enregistrées.");
    } else if (act === "publish") {
      await call("publish", { docId: id });
      say("Document publié.");
      await load();
    } else if (act === "reject") {
      await call("reject", { docId: id, reason: f.reason.value });
      say("Document refusé. L'auteur voit la raison dans son compte.");
      await load();
    }
  } catch (err) {
    say(errorText(err));
  } finally {
    e.target.disabled = false;
  }
});

document.getElementById("published").addEventListener("click", async (e) => {
  if (e.target.dataset.act !== "takedown") return;
  const id = e.target.closest("tr").dataset.id;
  const reason = prompt("Raison du retrait (demande de l'auteur, droits…) :");
  if (reason === null) return;
  try {
    await call("takedown", { docId: id, reason });
    say("Document retiré.");
    await load();
  } catch (err) { say(errorText(err)); }
});

document.getElementById("role-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target.elements;
  try {
    await call("set-role", { email: f.email.value.trim(), role: f.role.value });
    say(`Rôle « ${f.role.selectedOptions[0].textContent} » appliqué à ${f.email.value}.`);
  } catch (err) { say(errorText(err)); }
});
