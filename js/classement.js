import { sb, requireProfile, esc, errorText } from "./app.js";
import { monthStart, plural } from "./rangs.js";

const TOP = 10;
const status = document.getElementById("status");
const list = document.getElementById("ranking");
const me = document.getElementById("me");
const tabs = [...document.querySelectorAll("[data-period]")];

await requireProfile();

const docs = (n) => plural(n, "document");

// Your own line is highlighted in the list; below the top 10, a short note says where you stand.
function showMe(mine, period) {
  const when = period === "mois" ? " ce mois-ci" : "";
  if (mine && mine.rang <= TOP) {
    me.innerHTML = "";
  } else if (mine) {
    me.innerHTML = `<p class="me-note">Vous avez ${docs(mine.documents)} publiés${when}. Encore un effort pour entrer dans le top ${TOP} !</p>`;
  } else {
    me.innerHTML = `<p class="me-note">Vous n'avez pas encore de document publié${when}. Déposez-en un pour entrer dans le classement.</p>`;
  }
}

async function load(period) {
  tabs.forEach((b) => b.setAttribute("aria-selected", String(b.dataset.period === period)));
  status.textContent = "Chargement…";
  const { data, error } = await sb.rpc("classement", {
    depuis: period === "mois" ? monthStart() : null,
    limite: TOP,
  });
  if (error) {
    status.textContent = errorText(error);
    return;
  }
  showMe(data.find((r) => r.moi), period);
  const top = data.filter((r) => r.rang <= TOP).slice(0, TOP);
  status.textContent = top.length ? "" : (period === "mois"
    ? "Aucun document publié ce mois-ci pour l'instant. Soyez le premier !"
    : "Aucun document publié pour l'instant. Soyez le premier !");
  list.innerHTML = top.map((r) => `<li class="${r.moi ? "is-me" : ""}${r.rang <= 3 ? " podium-" + r.rang : ""}">
    <span class="pos">${r.rang}</span><strong>${esc(r.nom)}</strong><span class="count">${docs(r.documents)}</span></li>`).join("");
}

tabs.forEach((b) => b.addEventListener("click", () => load(b.dataset.period)));
load("mois");
