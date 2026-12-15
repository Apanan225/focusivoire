// Ratings (1 to 5 stars from members) and view counts, shared by the library list and the reader.

/** Library sort orders. Each is a list of [column, ascending, nullsFirst] for PostgREST. */
export const SORTS = {
  recents: { label: "Plus récents", order: [["published_at", false]] },
  "mieux-notes": { label: "Mieux notés", order: [["note_score", false, false], ["notes_nb", false], ["published_at", false]] },
  "plus-vus": { label: "Plus consultés", order: [["vues", false], ["published_at", false]] },
};

const n = (x) => x.toLocaleString("fr-FR");

/** "★ 4,3 · 12 avis", or "" while nobody has rated. */
export function starsText(nb, total) {
  if (!nb) return "";
  const avg = (total / nb).toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `★ ${avg} · ${n(nb)} avis`;
}

/** "1 vue", "1 234 vues", or "" at zero. */
export function viewsText(vues) {
  return vues ? `${n(vues)} vue${vues > 1 ? "s" : ""}` : "";
}
