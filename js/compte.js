import {
  doc, getDoc, setDoc, serverTimestamp, collection, query, where, orderBy, getDocs,
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";
import { db, requireUser, call, logout, safeNext, esc, formatDate, errorText } from "./app.js";
import { LEVELS, levelLabel, subjectLabel } from "./catalog.js";

const params = new URLSearchParams(location.search);
const status = document.getElementById("status");
const form = document.getElementById("profile-form");
const say = (t) => { status.textContent = t; };

const STATUS = {
  pending: "En attente de vérification",
  published: "Publié",
  rejected: "Refusé",
  removed: "Retiré",
};

const user = await requireUser();
const profileRef = doc(db, "users", user.uid);
const levelSelect = form.elements.level;
levelSelect.innerHTML = `<option value="">Choisir…</option>` +
  Object.entries(LEVELS).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join("");

form.elements.email.value = user.email || "";
const snap = await getDoc(profileRef);
if (snap.exists()) {
  const p = snap.data();
  form.elements.displayName.value = p.displayName;
  form.elements.school.value = p.school || "";
  levelSelect.value = p.level;
  showAccount();
} else {
  form.elements.displayName.value = user.displayName || "";
  document.getElementById("intro").textContent =
    "Bienvenue ! Complétez votre profil pour accéder à la bibliothèque.";
}
form.hidden = false;

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = form.elements;
  const data = {
    displayName: f.displayName.value.trim(),
    email: user.email,
    school: f.school.value.trim(),
    level: f.level.value,
    createdAt: snap.exists() ? snap.data().createdAt : serverTimestamp(),
  };
  try {
    await setDoc(profileRef, data);
    if (params.get("next")) return location.replace(safeNext(params.get("next")));
    say("Profil enregistré.");
    showAccount();
  } catch (err) { say(errorText(err)); }
});

async function showAccount() {
  document.getElementById("uploads-section").hidden = false;
  document.getElementById("danger").hidden = false;
  const q = query(collection(db, "documents"),
    where("authorUid", "==", user.uid), orderBy("createdAt", "desc"));
  const rows = (await getDocs(q)).docs.map((d) => {
    const x = d.data();
    const reason = x.status === "rejected" && x.rejectReason
      ? `<br><span class="small">Raison : ${esc(x.rejectReason)}</span>` : "";
    const title = x.status === "published"
      ? `<a href="lire.html?doc=${d.id}">${esc(x.title)}</a>` : esc(x.title);
    return `<tr><td>${title}<br><span class="small">${esc(levelLabel(x.level))} · ${esc(subjectLabel(x.level, x.subject))}</span></td>
      <td>${formatDate(x.createdAt)}</td><td><span class="badge ${x.status}">${STATUS[x.status] || x.status}</span>${reason}</td></tr>`;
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
    await call("deleteMyAccount")();
    await logout();
  } catch (err) { say(errorText(err)); }
});
