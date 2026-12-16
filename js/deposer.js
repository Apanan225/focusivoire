import { sb, requireProfile, call, esc, errorText } from "./app.js";
import { LEVELS, KINDS, subjectLabel, classeLabel } from "./catalog.js";
import { isPdf, isPhoto, photosToPdf, MAX_PHOTOS } from "./photos.js";

const MAX = 10 * 1024 * 1024;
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

const fileInfo = document.getElementById("file-info");
const fileHint = fileInfo.textContent;
f.file.addEventListener("change", () => {
  const files = [...f.file.files];
  const photos = files.filter(isPhoto).length;
  fileInfo.textContent = photos > 1 ? `${photos} photos : elles feront ${photos} pages, dans cet ordre.`
    : photos === 1 ? "1 photo : elle fera une page. Ajoutez les autres pages en les choisissant toutes ensemble."
    : fileHint;
});

// Coming from "Sujets demandés": the form is prefilled and the request is marked found once published.
let demandeId = null;
const askedFor = new URLSearchParams(location.search).get("demande");
if (askedFor) {
  const { data } = await sb.rpc("demande_ouverte", { demande: askedFor });
  const d = data?.[0];
  const note = document.getElementById("demande-note");
  if (d) {
    demandeId = d.id;
    f.level.value = d.level;
    fillDependent();
    f.classe.value = d.classe;
    f.subject.value = d.subject;
    f.kind.value = d.kind;
    if (d.year) f.year.value = d.year;
    const what = [KINDS[d.kind], subjectLabel(d.level, d.subject), classeLabel(d.level, d.classe), d.year]
      .filter(Boolean).map(esc).join(" · ");
    note.innerHTML = `Vous déposez un sujet demandé : <strong>${what}</strong>${d.details ? ` (« ${esc(d.details)} »)` : ""}.
      Dès qu'il sera publié, les élèves qui le cherchent le verront sur la page <a href="demandes.html">Sujets demandés</a>.`;
  } else {
    note.innerHTML = `Ce sujet a déjà été trouvé ou la demande a été retirée. Vous pouvez quand même déposer votre document.`;
  }
  note.hidden = false;
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const files = [...f.file.files];
  if (!files.length) return say("Choisissez un fichier PDF ou des photos.");
  const pdfs = files.filter(isPdf);
  if (pdfs.length && files.length > 1) return say("Envoyez soit un seul PDF, soit des photos, pas les deux.");
  if (!pdfs.length && !files.every(isPhoto)) return say("Seuls les PDF et les photos (JPG, PNG…) sont acceptés.");
  if (!pdfs.length && files.length > MAX_PHOTOS) return say(`${MAX_PHOTOS} photos maximum par document.`);
  if (pdfs.length && files[0].size > MAX) return say("Le fichier dépasse 10 Mo.");

  const button = form.querySelector("button[type=submit]");
  button.disabled = true;
  progress.hidden = false;
  progress.removeAttribute("value"); // indeterminate while sending
  try {
    // Photos become one PDF here, so the rest is the same as for a scanned PDF.
    const file = pdfs.length ? files[0] : await photosToPdf(files, MAX, say);
    // 1. The pending record, 2. the file under the same id, 3. the server checks it.
    const { data: doc, error } = await sb.from("documents").insert({
      title: f.title.value.trim(),
      level: f.level.value,
      classe: f.classe.value,
      subject: f.subject.value,
      kind: f.kind.value,
      year: Number(f.year.value),
      school: f.school.value.trim(),
      author_id: user.id,
      author_name: profile.display_name,
      rights_confirmed: true,
      ...(demandeId ? { demande_id: demandeId } : {}),
    }).select("id").single();
    if (error) throw error;
    say("Envoi du fichier…");
    const { error: upErr } = await sb.storage.from("incoming")
      .upload(`${user.id}/${doc.id}.pdf`, file, { contentType: "application/pdf" });
    if (upErr) throw upErr;
    say("Vérification du fichier…");
    const result = await call("check", { docId: doc.id });
    form.reset();
    fileInfo.textContent = fileHint;
    if (!result.ok) return say(`Fichier refusé : ${result.reason}`);
    status.innerHTML = `Merci ! Votre document a été envoyé et sera vérifié avant publication.
      Suivez son statut dans <a href="compte.html">Mon compte</a>.
      Une fois publié, il comptera pour le <a href="classement.html">classement</a>.`;
  } catch (err) {
    say(errorText(err));
  } finally {
    button.disabled = false;
    progress.hidden = true;
  }
});
