// Problem of the week: the current puzzle, sending a scanned solution, past winners,
// and for moderators the solutions received and the form for next week's problem.
import { sb, currentUser, getProfile, esc, formatDate, errorText } from "./app.js";
import { paragraphs, timeLeft } from "./enigme.js";
import { showShare } from "./share.js";
import { isPdf, isPhoto, photosToPdf, MAX_PHOTOS } from "./photos.js";

const MAX = 10 * 1024 * 1024;
const $ = (id) => document.getElementById(id);
const status = $("status");
const sendStatus = $("send-status");
const form = $("send-form");

const user = await currentUser();
const profile = user ? await getProfile(user).catch(() => null) : null;
const isMod = ["moderator", "admin"].includes(profile?.role);

async function load() {
  status.textContent = "Chargement…";
  const { data, error } = await sb.rpc("problemes_publics");
  if (error) {
    status.textContent = navigator.onLine ? errorText(error) : "Le problème de la semaine s'affiche avec une connexion internet.";
    return;
  }
  status.textContent = data.length ? "" : "Le premier problème arrive bientôt. Revenez dans quelques jours !";
  const open = data.find((p) => p.ouvert);
  const past = data.filter((p) => !p.ouvert);
  showCurrent(open || past[0]);
  if (open) await showParticipation(open);
  else if (past[0]) showJustClosed(past[0]);
  showPast(open ? past : past.slice(1));
  if (isMod) await showMod();
}

function showCurrent(p) {
  if (!p) return;
  $("current").hidden = false;
  $("title").textContent = p.titre;
  $("statement").innerHTML = paragraphs(p.enonce);
  $("question").textContent = p.question;
  const people = p.participants ? ` · ${p.participants} participant${p.participants > 1 ? "s" : ""}` : "";
  $("countdown").textContent = (p.ouvert ? timeLeft(p.fin) : "Terminé") + people;
  showShare($("share"), p.ouvert
    ? `🧩 Problème de la semaine sur FocusIvoire : « ${p.titre} ». Tu trouves la réponse ? Envoie ta solution avant la fin !`
    : `🧩 Problème de la semaine sur FocusIvoire : « ${p.titre} ». Découvre la solution et le gagnant !`, "probleme.html");
}

async function showParticipation(p) {
  $("participate").hidden = false;
  if (!user) {
    $("signin").hidden = false;
    return;
  }
  if (!profile) {
    $("signin").hidden = false;
    $("signin-link").textContent = "Compléter mon profil pour participer";
    $("signin-link").href = "compte.html?next=probleme.html";
    return;
  }
  $("my-name").textContent = profile.display_name;
  form.hidden = false;
  const { data: mine } = await sb.from("solutions").select("envoye_le")
    .eq("probleme_id", p.id).eq("author_id", user.id).maybeSingle();
  showMine(mine, p);
  form.onsubmit = (e) => send(e, p);
}

function showMine(mine, p) {
  $("mine").innerHTML = mine
    ? `<p class="me-note">✅ Solution reçue le ${formatDate(mine.envoye_le)}. Vous pouvez encore la remplacer jusqu'au ${formatDate(p.fin)}.</p>`
    : "";
  form.querySelector("button").textContent = mine ? "Remplacer ma solution" : "Envoyer ma solution";
}

async function send(e, p) {
  e.preventDefault();
  const files = [...form.elements.file.files];
  const say = (t) => { sendStatus.textContent = t; };
  if (!files.length) return say("Choisissez votre PDF ou vos photos.");
  const pdfs = files.filter(isPdf);
  if (pdfs.length && files.length > 1) return say("Envoyez soit un seul PDF, soit des photos, pas les deux.");
  if (!pdfs.length && !files.every(isPhoto)) return say("Seuls les PDF et les photos (JPG, PNG…) sont acceptés.");
  if (!pdfs.length && files.length > MAX_PHOTOS) return say(`${MAX_PHOTOS} photos maximum.`);
  if (pdfs.length && files[0].size > MAX) return say("Le fichier dépasse 10 Mo.");
  const button = form.querySelector("button");
  button.disabled = true;
  $("progress").hidden = false;
  try {
    // Photos become one PDF here, so moderators open it like any other solution.
    const file = pdfs.length ? files[0] : await photosToPdf(files, MAX, say);
    say("Envoi du fichier…");
    const { error: upErr } = await sb.storage.from("solutions")
      .upload(`${user.id}/${p.id}.pdf`, file, { contentType: "application/pdf", upsert: true });
    if (upErr) throw upErr;
    const row = { probleme_id: p.id, author_id: user.id, author_name: profile.display_name, envoye_le: new Date().toISOString() };
    const { data: mine, error } = await sb.from("solutions")
      .upsert(row, { onConflict: "probleme_id,author_id" }).select("envoye_le").single();
    if (error) throw error;
    form.reset();
    showMine(mine, p);
    say("Merci ! Votre solution est bien arrivée. Rendez-vous à la fin de la semaine pour découvrir le gagnant.");
  } catch (err) {
    say(errorText(err));
  } finally {
    button.disabled = false;
    $("progress").hidden = true;
  }
}

function winnerLine(p) {
  return p.gagnant_nom
    ? `<p class="winner">🏆 Meilleure solution : <strong>${esc(p.gagnant_nom)}</strong></p>`
    : `<p class="small">Le gagnant sera annoncé ici très bientôt.</p>`;
}

function solutionBlock(p) {
  return p.solution
    ? `<details class="answer"><summary>Voir la solution</summary>${paragraphs(p.solution)}</details>`
    : "";
}

// Between two problems: the last one stays on top with its winner and answer.
function showJustClosed(p) {
  const el = $("closed-now");
  el.hidden = false;
  el.innerHTML = `<div class="panel">${winnerLine(p)}${solutionBlock(p)}
    <p class="small">Le prochain problème arrive bientôt.</p></div>`;
}

function showPast(list) {
  if (!list.length) return;
  $("past").hidden = false;
  $("past-list").innerHTML = list.map((p) => `<div class="card">
    <span class="small">Semaine du ${formatDate(p.debut)}</span>
    <h3>${esc(p.titre)}</h3>${winnerLine(p)}${solutionBlock(p)}</div>`).join("");
}

// ---------------------------------------------------------------- moderators

// The latest problems (scheduled ones included) with every solution received.
async function showMod() {
  $("mod").hidden = false;
  const { data: all, error: e1 } = await sb.from("problemes").select("id, titre, debut, fin, gagnant_solution")
    .order("debut", { ascending: false }).limit(6);
  if (e1) return ($("mod-solutions").textContent = errorText(e1));
  const { data: sols, error } = await sb.from("solutions").select("*")
    .in("probleme_id", all.map((p) => p.id)).order("envoye_le");
  if (error) return ($("mod-solutions").textContent = errorText(error));
  $("mod-solutions").innerHTML = all.map((p) => {
    const mine = sols.filter((s) => s.probleme_id === p.id);
    const closed = new Date(p.fin) < new Date();
    const later = new Date(p.debut) > new Date();
    return `<div class="panel" data-pb="${p.id}">
      <h3>${esc(p.titre)} <span class="tag">${mine.length} solution${mine.length > 1 ? "s" : ""}</span></h3>
      <p class="small">${later ? "Programmé pour le " + formatDate(p.debut) : closed ? "Terminé" : "Ouvert jusqu'au " + formatDate(p.fin) + " · le gagnant ne sera visible qu'après la clôture"}</p>
      ${mine.length ? `<ul class="doc-list">${mine.map((s) => `<li>
        <span><strong>${esc(s.author_name)}</strong> ${s.id === p.gagnant_solution ? '<span class="badge published">🏆 Gagnant</span>' : ""}</span>
        <span class="small">Envoyée le ${formatDate(s.envoye_le)}</span>
        <p><button class="cta ghost" type="button" data-open="${esc(s.author_id)}/${p.id}.pdf">Ouvrir le PDF</button>
        ${s.id === p.gagnant_solution
          ? `<button class="cta danger" type="button" data-win="">Annuler le choix</button>`
          : `<button class="cta sun" type="button" data-win="${s.id}">Choisir comme meilleure</button>`}</p>
      </li>`).join("")}</ul>` : `<p class="small">Aucune solution pour l'instant.</p>`}
    </div>`;
  }).join("");
}

$("mod-solutions").addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  b.disabled = true;
  $("mod-status").textContent = "";
  try {
    if (b.dataset.open) {
      const tab = window.open("", "_blank");
      const { data, error } = await sb.storage.from("solutions").createSignedUrl(b.dataset.open, 600);
      if (error) throw error;
      if (tab) tab.location = data.signedUrl; else location.href = data.signedUrl;
    } else if ("win" in b.dataset) {
      const pb = b.closest("[data-pb]").dataset.pb;
      const { error } = await sb.rpc("choisir_gagnant", { probleme: pb, gagnante: b.dataset.win || null });
      if (error) throw error;
      await load();
    }
  } catch (err) {
    $("mod-status").textContent = errorText(err);
  } finally {
    b.disabled = false;
  }
});

$("new-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target.elements;
  const say = (t) => { $("new-status").textContent = t; };
  const debut = new Date(f.debut.value), fin = new Date(f.fin.value);
  if (!(fin > debut)) return say("La fin doit être après le début.");
  const { error } = await sb.from("problemes").insert({
    titre: f.titre.value.trim(), enonce: f.enonce.value.trim(), question: f.question.value.trim(),
    solution: f.solution.value.trim(), debut: debut.toISOString(), fin: fin.toISOString(),
  });
  if (error) return say(errorText(error));
  e.target.reset();
  say("Problème enregistré. Il s'affichera automatiquement à sa date de début.");
  await load();
});

load();
