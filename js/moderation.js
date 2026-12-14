import {
  collection, query, where, orderBy, limit, getDocs, doc, updateDoc,
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";
import { ref, getDownloadURL } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-storage.js";
import { db, storage, requireProfile, call, esc, formatDate, errorText } from "./app.js";
import { LEVELS, KINDS, levelLabel, subjectLabel } from "./catalog.js";

const status = document.getElementById("status");
const say = (t) => { status.textContent = t; };
const { role, isMod } = await requireProfile();
if (!isMod) {
  say("Cette page est réservée aux modérateurs.");
  throw new Error("stop");
}
document.getElementById("mod").hidden = false;
document.getElementById("roles").hidden = role !== "admin";

const opts = (entries, value) => entries.map(([k, v]) =>
  `<option value="${k}"${k === value ? " selected" : ""}>${esc(v)}</option>`).join("");

function pendingCard(id, x) {
  const lvl = LEVELS[x.level] || { classes: {}, subjects: {} };
  return `<form class="card review" data-id="${id}" data-author="${esc(x.authorUid)}">
    <p class="small">Déposé le ${formatDate(x.createdAt)} par ${esc(x.authorName)}
      ${x.fileReady ? `· ${x.pageCount} p.` : "· <strong>fichier en cours de vérification ou manquant</strong>"}</p>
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
      <button class="cta ghost" type="button" data-act="open" ${x.fileReady ? "" : "disabled"}>Ouvrir le fichier</button>
      <button class="cta ghost" type="button" data-act="save">Enregistrer les corrections</button>
      <button class="cta" type="button" data-act="publish" ${x.fileReady ? "" : "disabled"}>Publier</button>
    </p>
    <p class="row"><label>Raison du refus<input name="reason" maxlength="500" placeholder="Ex. document illisible, mauvais niveau, nom d'élève visible…"></label>
      <button class="cta danger" type="button" data-act="reject">Refuser</button></p>
  </form>`;
}

async function load() {
  const pending = await getDocs(query(collection(db, "documents"),
    where("status", "==", "pending"), orderBy("createdAt", "asc"), limit(50)));
  document.getElementById("pending-count").textContent = pending.size;
  document.getElementById("pending").innerHTML = pending.size
    ? pending.docs.map((d) => pendingCard(d.id, d.data())).join("")
    : "<p>Rien à vérifier pour le moment.</p>";

  const published = await getDocs(query(collection(db, "documents"),
    where("status", "==", "published"), orderBy("publishedAt", "desc"), limit(30)));
  document.getElementById("published").innerHTML = published.size
    ? `<table><tbody>${published.docs.map((d) => {
      const x = d.data();
      return `<tr data-id="${d.id}"><td><a href="lire.html?doc=${d.id}">${esc(x.title)}</a><br>
        <span class="small">${esc(levelLabel(x.level))} · ${esc(subjectLabel(x.level, x.subject))} · ${formatDate(x.publishedAt)}</span></td>
        <td><button class="cta danger" type="button" data-act="takedown">Retirer</button></td></tr>`;
    }).join("")}</tbody></table>`
    : "<p>Aucun document publié.</p>";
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
      const url = await getDownloadURL(ref(storage, `incoming/${form.dataset.author}/${id}.pdf`));
      window.open(url, "_blank", "noopener");
    } else if (act === "save") {
      await updateDoc(doc(db, "documents", id), {
        title: f.title.value.trim(), level: f.level.value, classe: f.classe.value,
        subject: f.subject.value, kind: f.kind.value, year: Number(f.year.value), school: f.school.value.trim(),
      });
      say("Corrections enregistrées.");
    } else if (act === "publish") {
      await call("publishDocument")({ docId: id });
      say("Document publié.");
      await load();
    } else if (act === "reject") {
      await call("rejectDocument")({ docId: id, reason: f.reason.value });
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
    await call("takeDownDocument")({ docId: id, reason });
    say("Document retiré.");
    await load();
  } catch (err) { say(errorText(err)); }
});

document.getElementById("role-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target.elements;
  try {
    await call("setRole")({ email: f.email.value.trim(), role: f.role.value });
    say(`Rôle « ${f.role.selectedOptions[0].textContent} » appliqué à ${f.email.value}.`);
  } catch (err) { say(errorText(err)); }
});

load().catch((err) => say(errorText(err)));
