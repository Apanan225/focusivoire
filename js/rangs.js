// Contributor tiers, from the number of published documents (all time).
export const TIERS = [
  { min: 1, name: "Débutant", icon: "🌱" },
  { min: 5, name: "Contributeur", icon: "⭐" },
  { min: 10, name: "Expert", icon: "🚀" },
  { min: 25, name: "Champion", icon: "🔥" },
  { min: 50, name: "Légende", icon: "👑" },
];

/** The tier reached with `count` published documents, or null below the first one. */
export function tierFor(count) {
  return TIERS.filter((t) => count >= t.min).pop() ?? null;
}

/** The next tier and how many documents are missing to reach it, or null at the top. */
export function nextTier(count) {
  const next = TIERS.find((t) => count < t.min);
  return next ? { ...next, missing: next.min - count } : null;
}

/** First day of the current month, local time, as an ISO string. */
export function monthStart(now = new Date()) {
  return new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
}

export const plural = (n, word) => `${n} ${word}${n > 1 ? "s" : ""}`;
