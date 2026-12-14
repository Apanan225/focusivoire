// Small helpers for the ranking page.

/** First day of the current month, local time, as an ISO string. */
export function monthStart(now = new Date()) {
  return new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
}

export const plural = (n, word) => `${n} ${word}${n > 1 ? "s" : ""}`;
