// Admin statistics: members, logins, uploads and most opened subjects.
// The numbers come from public.statistiques(), which refuses anyone but an admin.
import { sb, requireProfile, esc, formatDate, errorText } from "./app.js";
import { levelLabel, subjectLabel } from "./catalog.js";

const status = document.getElementById("status");
const { role } = await requireProfile();

const nf = new Intl.NumberFormat("fr-FR");
const tile = (value, label) => `<div class="tile"><strong>${nf.format(value ?? 0)}</strong><span>${esc(label)}</span></div>`;

function when(iso) {
  if (!iso) return "Jamais";
  const d = new Date(iso);
  const time = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  return `${formatDate(iso)} à ${time}`;
}

// One bar per day; hover or tap shows the date and count.
function chart(days) {
  const max = Math.max(1, ...days.map((d) => d.n));
  const total = days.reduce((s, d) => s + d.n, 0);
  const label = (d) => new Date(d.jour + "T12:00:00").toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
  const bars = days.map((d) => `<div class="bar" tabindex="0" data-tip="${esc(label(d))} : ${d.n} inscrit${d.n > 1 ? "s" : ""}">
      <i style="height:${d.n ? Math.max(4, (d.n / max) * 100) : 0}%"></i></div>`).join("");
  return `<figcaption class="small">${nf.format(total)} inscription${total > 1 ? "s" : ""} sur 30 jours · maximum ${max} par jour</figcaption>
    <div class="bars" role="img" aria-label="Inscriptions par jour sur 30 jours">${bars}</div>
    <div class="axis small"><span>${esc(label(days[0]))}</span><span>Aujourd'hui</span></div>
    <p class="tip small" aria-live="polite"></p>`;
}

function render(s) {
  const lv = s.par_niveau || {};
  document.getElementById("tiles-members").innerHTML = [
    tile(s.inscrits, "comptes inscrits"),
    tile(s.inscrits_7j, "nouveaux cette semaine"),
    tile(s.inscrits_30j, "nouveaux ce mois-ci (30 j)"),
    tile(lv.lycee, "lycée"),
    tile(lv.prepa, "prépa"),
    tile(lv.universite, "université"),
  ].join("");
  const docs = s.documents || {};
  document.getElementById("tiles-activity").innerHTML = [
    tile(s.actifs_24h, "connectés depuis 24 h"),
    tile(s.actifs_7j, "connectés depuis 7 jours"),
    tile(s.actifs_30j, "connectés depuis 30 jours"),
    tile(s.lecteurs_7j, "lecteurs cette semaine"),
    tile(s.ouvertures, "ouvertures de sujets"),
    tile(docs.published, "documents publiés"),
    tile(docs.pending, "en attente de modération"),
  ].join("");

  const fig = document.getElementById("chart");
  fig.innerHTML = chart(s.par_jour || []);
  const tip = fig.querySelector(".tip");
  const show = (e) => { const b = e.target.closest(".bar"); if (b) tip.textContent = b.dataset.tip; };
  fig.addEventListener("pointerover", show);
  fig.addEventListener("focusin", show);
  fig.addEventListener("click", show);

  document.getElementById("top").innerHTML = s.top_sujets.length
    ? `<thead><tr><th>#</th><th>Sujet</th><th>Ouvertures</th><th>Lecteurs</th></tr></thead><tbody>${s.top_sujets.map((t, i) => `<tr>
        <td>${i + 1}</td>
        <td><a href="lire.html?doc=${encodeURIComponent(t.id)}">${esc(t.titre)}</a><br><span class="small">${esc(levelLabel(t.niveau))} · ${esc(subjectLabel(t.niveau, t.matiere))}</span></td>
        <td data-label="Ouvertures">${nf.format(t.ouvertures)}</td><td data-label="Lecteurs">${nf.format(t.lecteurs)}</td></tr>`).join("")}</tbody>`
    : `<tbody><tr><td>Aucun sujet ouvert pour l'instant.</td></tr></tbody>`;

  document.getElementById("members").innerHTML = `<thead><tr><th>Nom</th><th>E-mail</th><th>Niveau</th><th>Inscrit le</th><th>Dernière connexion</th></tr></thead><tbody>${
    s.derniers_inscrits.map((m) => `<tr>
      <td><strong>${esc(m.nom)}</strong>${m.etablissement ? `<br><span class="small">${esc(m.etablissement)}</span>` : ""}</td>
      <td data-label="E-mail">${esc(m.email)}</td><td data-label="Niveau">${esc(levelLabel(m.niveau))}</td>
      <td data-label="Inscrit le">${formatDate(m.inscrit)}</td><td data-label="Dernière connexion">${when(m.derniere_connexion)}</td></tr>`).join("")}</tbody>`;
}

if (role !== "admin") {
  status.textContent = "Cette page est réservée à l'administrateur.";
} else {
  const { data, error } = await sb.rpc("statistiques");
  if (error) {
    status.textContent = errorText(error);
  } else {
    status.textContent = "";
    render(data);
    document.getElementById("stats").hidden = false;
  }
}
