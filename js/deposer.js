import {
  doc, collection, setDoc, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";
import { ref, uploadBytesResumable } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-storage.js";
import { db, storage, requireProfile, esc, errorText } from "./app.js";
import { LEVELS, KINDS } from "./catalog.js";

const MAX = 15 * 1024 * 1024;
const form = document.getElementById("upload-form");
const status = document.getElementById("status");
const progress = document.getElementById("progress");
const f = form.elements;
const say = (t) => { status.textContent = t; };

const { user, profile } = await requireProfile();

const options = (entries) =>
  `<option value="">Choisir…</option>` + entries.map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("");
function fillDependent() {
  const lvl = LEVELS[f.level.value];
  f.classe.innerHTML = options(lvl ? Object.entries(lvl.classes) : []);
  f.subject.innerHTML = options(lvl ? Object.entries(lvl.subjects) : []);
}
f.level.innerHTML = options(Object.entries(LEVELS).map(([k, v]) => [k, v.label]));
f.kind.innerHTML = options(Object.entries(KINDS));
f.level.value = profile.level || "";
fillDependent();
f.level.addEventListener("change", fillDependent);
f.year.value = new Date().getFullYear();
f.school.value = profile.school || "";

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const file = f.file.files[0];
  if (!file) return say("Choisissez un fichier.");
  if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
    return say("Seuls les fichiers PDF sont acceptés.");
  }
  if (file.size > MAX) return say("Le fichier dépasse 15 Mo.");

  const button = form.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    // 1. The pending record, then 2. the file under the same id.
    const docRef = doc(collection(db, "documents"));
    await setDoc(docRef, {
      title: f.title.value.trim(),
      level: f.level.value,
      classe: f.classe.value,
      subject: f.subject.value,
      kind: f.kind.value,
      year: Number(f.year.value),
      school: f.school.value.trim(),
      authorUid: user.uid,
      authorName: profile.displayName,
      status: "pending",
      rightsConfirmed: true,
      createdAt: serverTimestamp(),
    });
    progress.hidden = false;
    const task = uploadBytesResumable(
      ref(storage, `incoming/${user.uid}/${docRef.id}.pdf`), file, { contentType: "application/pdf" });
    task.on("state_changed", (s) => { progress.value = (100 * s.bytesTransferred) / s.totalBytes; });
    await task;
    form.reset();
    progress.hidden = true;
    status.innerHTML = `Merci ! Votre document a été envoyé et sera vérifié avant publication.
      Suivez son statut dans <a href="compte.html">Mon compte</a>.`;
  } catch (err) {
    say(errorText(err));
  } finally {
    button.disabled = false;
  }
});
