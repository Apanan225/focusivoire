// "Questions et corrigés" under a subject in the reader: members ask about an exercise,
// others answer, and anyone can write up a corrigé. Posts go through public.poster().

const TYPES = {
  question: { label: "Question", placeholder: "Ex. : à l'exercice 2, je ne comprends pas comment trouver la limite en +∞…" },
  corrige: { label: "Corrigé", placeholder: "Écrivez votre corrigé, étape par étape. Précisez l'exercice concerné." },
};

/** Groups top-level posts with their answers, oldest answers first, newest posts first. */
export function threads(rows) {
  const top = rows.filter((r) => !r.parent_id);
  const byParent = new Map(top.map((t) => [t.id, []]));
  for (const r of rows) if (r.parent_id && byParent.has(r.parent_id)) byParent.get(r.parent_id).push(r);
  return top
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map((t) => ({ ...t, reponses: byParent.get(t.id).sort((a, b) => a.created_at.localeCompare(b.created_at)) }));
}

/** "3 questions · 1 corrigé", or "" when nothing was posted yet. */
export function countText(rows) {
  const n = (type) => rows.filter((r) => r.type === type).length;
  const part = (k, one, many) => (k ? `${k} ${k > 1 ? many : one}` : "");
  return [part(n("question"), "question", "questions"), part(n("corrige"), "corrigé", "corrigés")].filter(Boolean).join(" · ");
}

export async function showDiscussions(app, docId, member) {
  const box = document.getElementById("discussions");
  const listEl = document.getElementById("disc-list");
  const form = document.getElementById("disc-form");
  const countEl = document.getElementById("disc-count");
  const formStatus = document.getElementById("disc-status");
  const filtersEl = document.getElementById("disc-filters");
  const { esc } = app;
  let rows = [];
  let filter = "tout";

  const when = (iso) => new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
  const canDelete = (r) => r.author_id === member.id || member.isMod;
  const head = (r) => `<p class="disc-head"><strong>${esc(r.author_name)}</strong> · <span class="small">${when(r.created_at)}</span>${
    canDelete(r) ? ` · <button type="button" class="link small" data-del="${r.id}">Supprimer</button>` : ""}</p>`;

  function render() {
    countEl.textContent = countText(rows) || "Aucune question pour l'instant.";
    const shown = threads(rows).filter((t) => filter === "tout" || t.type === filter);
    if (!shown.length) {
      listEl.innerHTML = `<p class="small">${rows.length ? "Rien dans cette catégorie." : "Soyez le premier à poser une question ou à proposer un corrigé."}</p>`;
      return;
    }
    listEl.innerHTML = shown.map((t) => `
      <article class="disc ${t.type}" id="m-${t.id}">
        <p><span class="badge ${t.type}">${TYPES[t.type].label}</span>${t.exercice ? ` <span class="tag">${esc(t.exercice)}</span>` : ""}</p>
        ${head(t)}
        <div class="disc-text">${esc(t.texte)}</div>
        <div class="disc-replies">
          ${t.reponses.map((r) => `<div class="disc-reply" id="m-${r.id}">${head(r)}<div class="disc-text">${esc(r.texte)}</div></div>`).join("")}
        </div>
        <button type="button" class="link small" data-reply="${t.id}">Répondre${t.reponses.length ? ` (${t.reponses.length} réponse${t.reponses.length > 1 ? "s" : ""})` : ""}</button>
        <form class="disc-reply-form" data-parent="${t.id}" hidden>
          <textarea name="texte" rows="3" maxlength="4000" required placeholder="Votre réponse…" aria-label="Votre réponse"></textarea>
          <button class="cta" type="submit">Envoyer la réponse</button>
          <span class="small" role="status"></span>
        </form>
      </article>`).join("");
  }

  async function load() {
    const { data, error } = await app.sb.from("discussions")
      .select("id, parent_id, type, exercice, texte, author_id, author_name, created_at")
      .eq("document_id", docId).order("created_at").limit(500);
    if (error) throw error;
    rows = data;
    render();
  }

  async function post(fields, statusEl) {
    statusEl.textContent = "Envoi…";
    const { data, error } = await app.sb.rpc("poster", { doc: docId, ...fields });
    if (error) {
      statusEl.textContent = error.message || app.errorText(error);
      return null;
    }
    statusEl.textContent = "";
    rows.push(data);
    return data;
  }

  // Question or corrigé
  const typeInputs = form.querySelectorAll("input[name=type]");
  const textArea = form.querySelector("textarea");
  const syncType = () => {
    const t = form.querySelector("input[name=type]:checked").value;
    textArea.placeholder = TYPES[t].placeholder;
    form.querySelector("button[type=submit]").textContent = t === "corrige" ? "Publier le corrigé" : "Poser la question";
  };
  typeInputs.forEach((i) => i.addEventListener("change", syncType));
  syncType();
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = form.querySelector("button[type=submit]");
    btn.disabled = true;
    const fd = new FormData(form);
    const made = await post({ type: fd.get("type"), texte: fd.get("texte"), exercice: fd.get("exercice") || "" }, formStatus);
    btn.disabled = false;
    if (!made) return;
    form.reset();
    syncType();
    filter = "tout";
    paintFilters();
    render();
    formStatus.textContent = made.type === "corrige" ? "Merci ! Votre corrigé est publié." : "Votre question est publiée. Vous verrez les réponses ici.";
    document.getElementById(`m-${made.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  });

  // Answers, deleting
  listEl.addEventListener("click", async (e) => {
    const replyId = e.target.dataset?.reply;
    if (replyId) {
      const f = listEl.querySelector(`form[data-parent="${replyId}"]`);
      f.hidden = !f.hidden;
      if (!f.hidden) f.querySelector("textarea").focus();
      return;
    }
    const delId = e.target.dataset?.del;
    if (delId) {
      if (e.target.dataset.sure !== "1") {
        e.target.dataset.sure = "1";
        e.target.textContent = "Confirmer la suppression";
        return;
      }
      const { error } = await app.sb.from("discussions").delete().eq("id", delId);
      if (error) {
        e.target.textContent = app.errorText(error);
        return;
      }
      rows = rows.filter((r) => r.id !== delId && r.parent_id !== delId);
      render();
    }
  });
  listEl.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = f.querySelector("button");
    btn.disabled = true;
    const made = await post({ type: "reponse", texte: f.texte.value, parent: f.dataset.parent }, f.querySelector("[role=status]"));
    btn.disabled = false;
    if (!made) return;
    render();
    document.getElementById(`m-${made.id}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  });

  // Filters
  function paintFilters() {
    for (const b of filtersEl.querySelectorAll("button")) b.setAttribute("aria-selected", String(b.dataset.f === filter));
  }
  filtersEl.addEventListener("click", (e) => {
    if (!e.target.dataset?.f) return;
    filter = e.target.dataset.f;
    paintFilters();
    render();
  });

  box.hidden = false;
  try {
    await load();
  } catch (err) {
    listEl.innerHTML = `<p class="small">${esc(app.errorText(err))}</p>`;
  }
  if (location.hash.startsWith("#m-")) document.querySelector(location.hash)?.scrollIntoView({ block: "center" });
}
