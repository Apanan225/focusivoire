// Search bar: what a typed query turns into. No Supabase needed.
import { test } from "node:test";
import assert from "node:assert";
import { fold, terms, matchingSubjects, wordFilters } from "../js/search.js";

test("accents and case don't matter", () => {
  assert.strictEqual(fold("Mathématiques ÉTUDIÉE Œuvre"), "mathematiques etudiee oeuvre");
  assert.deepStrictEqual(terms("Sujets de Maths, Terminale D 2023"), ["maths", "terminale", "2023"]);
  assert.deepStrictEqual(terms("  "), []);
});

test("a subject name finds its subject buttons", () => {
  const keys = (q) => matchingSubjects(q).map((m) => `${m.level}/${m.subject}`);
  assert.deepStrictEqual(keys("maths"), ["lycee/maths", "prepa/maths", "universite/maths"]);
  assert.deepStrictEqual(keys("mathematiques prepa"), ["prepa/maths"]);
  assert.deepStrictEqual(keys("chimie"), ["lycee/physique-chimie", "prepa/physique-chimie"]);
  assert.deepStrictEqual(keys("economie"), ["universite/economie"]);
  assert.deepStrictEqual(keys("inphb"), ["concours/inphb"]);
  assert.deepStrictEqual(keys("olympiade"), ["concours/olympiade"]);
  assert.deepStrictEqual(keys("miss"), ["concours/miss-math"]);
  assert.deepStrictEqual(keys("bac 2023"), []);
});

test("each word becomes one filter on title, subject, level, class or type", () => {
  assert.deepStrictEqual(wordFilters("Français corrigé"), [
    'search_text.ilike.*francais*,subject.in.("francais")',
    'search_text.ilike.*corrige*,kind.in.("corrige")',
  ]);
  assert.deepStrictEqual(wordFilters("terminale"), ['search_text.ilike.*terminale*,classe.in.("terminale")']);
  // Characters PostgREST treats specially never reach the filter.
  assert.deepStrictEqual(wordFilters("a,b).or(x*"), ["search_text.ilike.*or*"]);
});
