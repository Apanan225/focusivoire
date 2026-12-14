// Search bar: turns what the reader typed into filters on the documents table.
// Pure functions, no Supabase import, so the tests can load this file directly.
import { LEVELS, KINDS } from "./catalog.js";

/** Lowercase, without accents: the same folding as documents.search_text. */
export function fold(text) {
  return String(text ?? "").replace(/œ/gi, "oe").replace(/æ/gi, "ae")
    .normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

const STOP = new Set(["de", "du", "des", "la", "le", "les", "et", "en", "au", "aux", "un", "une", "d", "l", "sujet", "sujets"]);

/** The words worth searching for: letters and digits only, small words dropped. */
export function terms(query) {
  const words = fold(query).split(/[^a-z0-9]+/).filter(Boolean);
  const kept = words.filter((w) => w.length > 1 && !STOP.has(w));
  return [...new Set(kept.length ? kept : words)].slice(0, 6);
}

// A word matches a catalog entry when a word of its label or key starts with it:
// "math" → Mathématiques, "chimie" → Physique-Chimie, "terminale" → Terminale.
const hits = (word, key, label) =>
  [key, label].some((s) => fold(s).split(/[^a-z0-9]+/).some((part) => part.startsWith(word)));

/** Subject buttons to show for a search: "maths" gives every Maths, "maths prepa" only the prépa one. */
export function matchingSubjects(query) {
  const words = terms(query);
  const levelWords = words.filter((w) => Object.entries(LEVELS).some(([k, l]) => hits(w, k, l.label)));
  const out = [];
  for (const [level, l] of Object.entries(LEVELS)) {
    if (levelWords.length && !levelWords.some((w) => hits(w, level, l.label))) continue;
    for (const [subject, label] of Object.entries(l.subjects)) {
      if (words.some((w) => hits(w, subject, label))) out.push({ level, subject, label, levelLabel: l.label });
    }
  }
  return out;
}

const list = (keys) => `(${[...new Set(keys)].map((k) => `"${k}"`).join(",")})`;

/**
 * One PostgREST "or" filter per word; the filters are combined with AND.
 * Each word matches the title, school or year, or a subject, level, class or type by name.
 */
export function wordFilters(query) {
  return terms(query).map((w) => {
    const parts = [`search_text.ilike.*${w}*`];
    const subjects = [], levels = [], classes = [], kinds = [];
    for (const [level, l] of Object.entries(LEVELS)) {
      if (hits(w, level, l.label)) levels.push(level);
      for (const [k, v] of Object.entries(l.subjects)) if (hits(w, k, v)) subjects.push(k);
      for (const [k, v] of Object.entries(l.classes)) if (hits(w, k, v)) classes.push(k);
    }
    for (const [k, v] of Object.entries(KINDS)) if (hits(w, k, v)) kinds.push(k);
    if (subjects.length) parts.push(`subject.in.${list(subjects)}`);
    if (levels.length) parts.push(`level.in.${list(levels)}`);
    if (classes.length) parts.push(`classe.in.${list(classes)}`);
    if (kinds.length) parts.push(`kind.in.${list(kinds)}`);
    return parts.join(",");
  });
}
