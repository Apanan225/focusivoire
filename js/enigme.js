// Small helpers for the problem of the week (kept apart so the tests can import them).

const escHtml = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[c]);

/** Plain text with blank lines between paragraphs → safe <p> elements (single line breaks kept). */
export function paragraphs(text) {
  return String(text ?? "").trim().split(/\n\s*\n/).filter(Boolean)
    .map((p) => `<p>${escHtml(p.trim()).replace(/\n/g, "<br>")}</p>`).join("");
}

/** "Plus que 3 jours", "Plus que 5 h", "Dernière heure !" or "Terminé". */
export function timeLeft(fin, now = new Date()) {
  const ms = new Date(fin) - now;
  if (ms <= 0) return "Terminé";
  const hours = Math.floor(ms / 3600000);
  if (hours >= 48) return `Plus que ${Math.floor(hours / 24)} jours`;
  if (hours >= 24) return "Plus qu'un jour";
  if (hours >= 1) return `Plus que ${hours} h`;
  return "Dernière heure !";
}
