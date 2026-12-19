// Follow-up helpers shown in "Mon compte": calendar, streak sentence, lists. No Supabase needed.
import { test } from "node:test";
import assert from "node:assert";
import { calendrier, joursText, serieMessage, listes, todayAbidjan } from "../js/suivi.js";

test("today is the UTC date, like Abidjan", () => {
  assert.strictEqual(todayAbidjan(new Date("2026-12-19T23:30:00Z")), "2026-12-19");
  assert.strictEqual(todayAbidjan(new Date("2026-12-20T00:10:00Z")), "2026-12-20");
});

test("the calendar covers the last 28 days, ending today, across months", () => {
  const cal = calendrier(["2026-12-03", "2026-11-25", "2026-12-02", "2026-10-01"], "2026-12-03");
  assert.strictEqual(cal.length, 28);
  assert.strictEqual(cal[0].day, "2026-11-06");
  assert.strictEqual(cal[27].day, "2026-12-03");
  assert.deepStrictEqual(cal.filter((c) => c.actif).map((c) => c.day), ["2026-11-25", "2026-12-02", "2026-12-03"]);
  assert.strictEqual(calendrier(null, "2026-03-01")[26].day, "2026-02-28");
});

test("streak sentences", () => {
  assert.strictEqual(joursText(1), "1 jour");
  assert.strictEqual(joursText(4), "4 jours");
  const today = "2026-12-19";
  assert.match(serieMessage({ actuelle: 0, record: 3 }, [], today), /lancer/);
  assert.match(serieMessage({ actuelle: 2, record: 5 }, ["2026-12-18"], today), /garder/);
  assert.match(serieMessage({ actuelle: 5, record: 5 }, [today], today), /record/);
  assert.match(serieMessage({ actuelle: 2, record: 5 }, [today], today), /compte/);
});

test("lists: withdrawn subjects left out, newest first, one row in several lists", () => {
  const doc = (id, status = "published") => ({ id, title: id, status });
  const rows = [
    { document_id: "a", favori: true, a_faire: false, travaille_le: "2026-12-10T10:00:00Z", updated_at: "2026-12-10T10:00:00Z", documents: doc("a") },
    { document_id: "b", favori: true, a_faire: true, travaille_le: null, updated_at: "2026-12-12T10:00:00Z", documents: doc("b") },
    { document_id: "c", favori: true, a_faire: true, travaille_le: null, updated_at: "2026-12-15T10:00:00Z", documents: doc("c", "removed") },
    { document_id: "d", favori: false, a_faire: false, travaille_le: "2026-12-14T10:00:00Z", updated_at: "2026-12-14T10:00:00Z", documents: null },
  ];
  const l = listes(rows);
  assert.deepStrictEqual(l.favoris.map((r) => r.document_id), ["b", "a"]);
  assert.deepStrictEqual(l.a_faire.map((r) => r.document_id), ["b"]);
  assert.deepStrictEqual(l.travailles.map((r) => r.document_id), ["a"]);
  assert.deepStrictEqual(listes(null), { a_faire: [], favoris: [], travailles: [] });
});
