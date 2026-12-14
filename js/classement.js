import { sb, requireProfile, esc, errorText } from "./app.js";
import { TIERS, tierFor, nextTier, monthStart, plural } from "./rangs.js";

const status = document.getElementById("status");
const podium = document.getElementById("podium");
const list = document.getElementById("ranking");
const me = document.getElementById("me");
const tabs = [...document.querySelectorAll("[data-period]")];

await requireProfile();

document.getElementById("tiers").innerHTML = TIERS.map((t) =>
  `<li><span class="ico" aria-hidden="true">${t.icon}</span><strong>${t.name}</strong><span class="small">${plural(t.min, "document")}</span></li>`).join("");

const tier = (total) => {
  const t = tierFor(total);
  return t ? `<span class="tier" title="Rang ${t.name}">${t.icon} ${t.name}</span>` : "";
};
const docs = (n) => plural(n, "document");

function showMe(mine, period) {
  const when = period === "mois" ? "ce mois-ci" : "";
  if (!mine) {
    me.innerHTML = `<div class="me-card"><div><strong>Vous n'êtes pas encore classé ${when}.</strong>
      <span class="small">Déposez un document : dès qu'il est publié, vous entrez dans le classement.</span></div></div>`;
    return;
  }
  const next = nextTier(mine.total);
  const goal = next
    ? `Encore ${docs(next.missing)} publiés pour atteindre le rang ${next.icon} ${next.name}.`
    : "Vous avez atteint le plus haut rang. Bravo !";
  me.innerHTML = `<div class="me-card"><div class="place">${mine.rang}<sup>${mine.rang === 1 ? "er" : "e"}</sup></div>
    <div><strong>Votre place ${when}</strong> · ${docs(mine.documents)} ${tier(mine.total)}
    <span class="small">${goal}</span></div></div>`;
}

async function load(period) {
  tabs.forEach((b) => b.setAttribute("aria-selected", String(b.dataset.period === period)));
  status.textContent = "Chargement…";
  const { data, error } = await sb.rpc("classement", {
    depuis: period === "mois" ? monthStart() : null,
    limite: 50,
  });
  if (error) {
    status.textContent = errorText(error);
    return;
  }
  const mine = data.find((r) => r.moi);
  showMe(mine, period);
  const shown = data.filter((r) => r.rang <= 50);
  status.textContent = shown.length ? "" : (period === "mois"
    ? "Aucun document publié ce mois-ci pour l'instant. Soyez le premier !"
    : "Aucun document publié pour l'instant. Soyez le premier !");
  const medal = ["🥇", "🥈", "🥉"];
  const top = shown.slice(0, 3);
  podium.innerHTML = top.map((r) => `<li class="${r.moi ? "is-me" : ""}">
    <span class="medal" aria-hidden="true">${medal[r.rang - 1] || r.rang}</span>
    <strong>${esc(r.nom)}</strong><span class="count">${docs(r.documents)}</span>${tier(r.total)}</li>`).join("");
  list.innerHTML = shown.slice(3).map((r) => `<li class="${r.moi ? "is-me" : ""}">
    <span class="pos">${r.rang}</span><strong>${esc(r.nom)}</strong>${tier(r.total)}<span class="count">${docs(r.documents)}</span></li>`).join("");
}

tabs.forEach((b) => b.addEventListener("click", () => load(b.dataset.period)));
load("mois");
