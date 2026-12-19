// Personal follow-up: favourites, to-do list, subjects worked on and the streak of days in a row.
// Marks are set on the reader page (showMarks) and listed in "Mon compte" (showTableau).
// Writes go through public.suivre(); see supabase/migrations/20261219120000_suivi.sql.
import { KINDS, levelLabel, subjectLabel } from "./catalog.js";

const MARKS = {
  favori: { off: "☆ Ajouter aux favoris", on: "★ Dans mes favoris" },
  a_faire: { off: "＋ À faire plus tard", on: "✓ Dans ma liste à faire" },
  travaille: { off: "J'ai travaillé ce sujet", on: "✓ Sujet travaillé" },
};

/** Today's date in Abidjan (UTC all year), as YYYY-MM-DD like the dates the database returns. */
export function todayAbidjan(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

function shiftDay(day, delta) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

/** The last 28 days, oldest first, each with whether something was revised that day. */
export function calendrier(jours, today) {
  const active = new Set(jours || []);
  return Array.from({ length: 28 }, (_, i) => {
    const day = shiftDay(today, i - 27);
    return { day, actif: active.has(day) };
  });
}

/** "1 jour", "5 jours". */
export function joursText(n) {
  return `${n} jour${n > 1 ? "s" : ""}`;
}

/** The sentence under the streak: encouragement, or a reminder to keep it going today. */
export function serieMessage({ actuelle, record }, jours, today) {
  const faitAujourdhui = (jours || []).includes(today);
  if (!actuelle) return "Ouvrez un sujet aujourd'hui pour lancer votre série.";
  if (!faitAujourdhui) return "Ouvrez un sujet aujourd'hui pour garder votre série.";
  if (actuelle >= record && actuelle > 1) return "C'est votre record. Continuez demain !";
  return "Bravo, votre journée compte. Revenez demain !";
}

/** Splits the member's follow-up rows into the three lists, newest first. Withdrawn subjects are left out. */
export function listes(rows) {
  const live = (rows || []).filter((r) => r.documents && r.documents.status === "published");
  const recent = (key) => (a, b) => String(b[key] || "").localeCompare(String(a[key] || ""));
  return {
    a_faire: live.filter((r) => r.a_faire).sort(recent("updated_at")),
    favoris: live.filter((r) => r.favori).sort(recent("updated_at")),
    travailles: live.filter((r) => r.travaille_le).sort(recent("travaille_le")),
  };
}

function metaLine(d) {
  return [KINDS[d.kind], levelLabel(d.level), subjectLabel(d.level, d.subject), d.year].filter(Boolean).join(" · ");
}

/** Reader page: the three mark buttons under a published subject. */
export async function showMarks(app, docId) {
  const box = document.getElementById("suivi");
  const status = document.getElementById("suivi-status");
  const { data } = await app.sb.from("suivi").select("favori, a_faire, travaille_le").eq("document_id", docId).maybeSingle();
  let state = { favori: Boolean(data?.favori), a_faire: Boolean(data?.a_faire), travaille: Boolean(data?.travaille_le) };

  const paint = () => {
    for (const b of box.querySelectorAll("button[data-mark]")) {
      const on = state[b.dataset.mark];
      b.setAttribute("aria-pressed", String(on));
      b.textContent = MARKS[b.dataset.mark][on ? "on" : "off"];
    }
  };
  box.querySelector(".suivi-marks").innerHTML = Object.keys(MARKS)
    .map((k) => `<button type="button" class="mark mark-${k}" data-mark="${k}" aria-pressed="false"></button>`).join("");
  paint();
  box.hidden = false;

  box.addEventListener("click", async (e) => {
    const b = e.target.closest("button[data-mark]");
    if (!b || b.disabled) return;
    const quoi = b.dataset.mark;
    b.disabled = true;
    const { data: r, error } = await app.sb.rpc("suivre", { doc: docId, quoi, oui: !state[quoi] });
    b.disabled = false;
    if (error) {
      status.textContent = error.message || app.errorText(error);
      return;
    }
    state = { favori: r.favori, a_faire: r.a_faire, travaille: Boolean(r.travaille_le) };
    paint();
    status.innerHTML = quoi === "travaille" && state.travaille
      ? `Bien joué ! Ce sujet compte dans <a href="compte.html#suivi">votre suivi</a>.`
      : `Retrouvez vos listes dans <a href="compte.html#suivi">Mon compte</a>.`;
  });
}

const EMPTY = {
  a_faire: "Votre liste est vide. Sur la page d'un sujet, touchez « À faire plus tard » pour le garder ici.",
  favoris: "Aucun favori pour l'instant. Touchez « Ajouter aux favoris » sous un sujet que vous voulez retrouver vite.",
  travailles: "Quand vous avez fini un sujet, touchez « J'ai travaillé ce sujet » : il apparaîtra ici.",
  recents: "Vous n'avez encore ouvert aucun sujet.",
};

const SUIVI_COLUMNS = "document_id, favori, a_faire, travaille_le, updated_at, documents(id, title, level, subject, kind, year, status)";
const dayLabel = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

/** "Mon compte": streak, counts and the four lists. */
export async function showTableau(app) {
  const { sb, esc, formatDate } = app;
  const section = document.getElementById("suivi-section");
  const listEl = document.getElementById("suivi-list");
  const tabsEl = document.getElementById("suivi-tabs");
  let tab = "a_faire";
  let data = { a_faire: [], favoris: [], travailles: [], recents: [] };

  const paintSerie = (serie) => {
    const today = todayAbidjan();
    const jours = serie.jours || [];
    document.getElementById("serie-n").textContent = serie.actuelle;
    document.getElementById("serie-unit").textContent = serie.actuelle > 1 ? "jours d'affilée" : "jour d'affilée";
    document.getElementById("serie-record").textContent = serie.record ? `Record : ${joursText(serie.record)}.` : "";
    document.getElementById("serie-text").textContent = serieMessage(serie, jours, today);
    const cal = calendrier(jours, today);
    const calEl = document.getElementById("calendrier");
    calEl.innerHTML = cal.map((c) =>
      `<span class="${c.actif ? "on" : ""}${c.day === today ? " today" : ""}" title="${dayLabel(c.day)}"></span>`).join("");
    calEl.setAttribute("aria-label", `${joursText(cal.filter((c) => c.actif).length)} de révision sur les 4 dernières semaines`);
    document.getElementById("serie").classList.toggle("vivante", jours.includes(today));
  };

  const load = async () => {
    const [serieRes, suiviRes, recentsRes] = await Promise.all([
      sb.rpc("ma_serie"),
      sb.from("suivi").select(SUIVI_COLUMNS),
      sb.rpc("mes_recents", { nb: 8 }),
    ]);
    const err = serieRes.error || suiviRes.error || recentsRes.error;
    if (err) throw err;
    paintSerie(serieRes.data?.[0] || { actuelle: 0, record: 0, jours: [] });
    data = { ...listes(suiviRes.data), recents: recentsRes.data || [] };
    render();
  };

  const render = () => {
    for (const b of tabsEl.querySelectorAll("button")) b.setAttribute("aria-selected", String(b.dataset.t === tab));
    for (const k of ["a_faire", "favoris", "travailles"]) document.getElementById(`nb-${k}`).textContent = data[k].length;
    const rows = data[tab];
    if (!rows.length) {
      listEl.innerHTML = `<p class="suivi-empty">${EMPTY[tab]} <a href="bibliotheque.html">Parcourir la bibliothèque</a></p>`;
      return;
    }
    listEl.innerHTML = rows.map((r) => {
      const d = tab === "recents" ? { ...r, id: r.document_id } : r.documents;
      const when = tab === "travailles" ? `Travaillé le ${formatDate(r.travaille_le)}`
        : tab === "recents" ? `Ouvert le ${formatDate(r.last_opened_at)}` : "";
      const actions = tab === "a_faire"
        ? `<button type="button" class="link small" data-act="travaille" data-doc="${d.id}">Marquer comme travaillé</button>
           <button type="button" class="link small" data-act="a_faire" data-doc="${d.id}">Retirer</button>`
        : tab === "favoris" ? `<button type="button" class="link small" data-act="favori" data-doc="${d.id}">Retirer</button>` : "";
      return `<div class="suivi-item">
        <div><a href="lire.html?doc=${d.id}">${esc(d.title)}</a>
        <br><span class="small">${esc(metaLine(d))}${when ? ` · ${when}` : ""}</span></div>
        ${actions ? `<div class="suivi-actions">${actions}</div>` : ""}</div>`;
    }).join("");
  };

  await load();
  section.hidden = false;
  if (location.hash === "#suivi") section.scrollIntoView();

  tabsEl.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-t]");
    if (!b) return;
    tab = b.dataset.t;
    render();
  });
  listEl.addEventListener("click", async (e) => {
    const b = e.target.closest("button[data-act]");
    if (!b) return;
    b.disabled = true;
    const quoi = b.dataset.act;
    const { error } = await sb.rpc("suivre", { doc: b.dataset.doc, quoi, oui: quoi === "travaille" });
    if (error) {
      b.disabled = false;
      document.getElementById("status").textContent = error.message || app.errorText(error);
      return;
    }
    await load().catch((err) => { document.getElementById("status").textContent = app.errorText(err); });
  });
}
