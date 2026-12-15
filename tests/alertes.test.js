// Phone alerts: who can leave an address, and what is handed to the sender (supabase/functions/alertes).
import { test } from "node:test";
import assert from "node:assert";
import { createClient } from "@supabase/supabase-js";

const URL = process.env.SUPABASE_URL || "http://127.0.0.1:54321";
const ANON = process.env.SUPABASE_ANON_KEY ||
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0";
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ||
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU";

const admin = createClient(URL, SERVICE, { auth: { persistSession: false } });
const visitor = createClient(URL, ANON, { auth: { persistSession: false } });
const run = Date.now();
const address = (n) => ({
  endpoint: `https://push.example.com/${run}-${n}`,
  p256dh: "B".repeat(87),
  auth_key: "a".repeat(22),
});

test("a visitor can turn alerts on and off, but cannot read the addresses", async () => {
  const a = address(1);
  assert.ifError((await visitor.rpc("sabonner_alertes", a)).error);
  // Same browser again: no duplicate, keys updated.
  assert.ifError((await visitor.rpc("sabonner_alertes", { ...a, auth_key: "b".repeat(22) })).error);
  const { data } = await admin.from("abonnements_push").select("auth").eq("endpoint", a.endpoint);
  assert.deepStrictEqual(data, [{ auth: "b".repeat(22) }]);

  const read = await visitor.from("abonnements_push").select("*");
  assert.ok(read.error || read.data.length === 0);

  assert.ifError((await visitor.rpc("desabonner_alertes", { endpoint: a.endpoint })).error);
  const { data: after } = await admin.from("abonnements_push").select("endpoint").eq("endpoint", a.endpoint);
  assert.strictEqual(after.length, 0);
});

test("only real push addresses are accepted", async () => {
  const { error } = await visitor.rpc("sabonner_alertes", { ...address(2), endpoint: "http://evil.example.com/x" });
  assert.ok(error);
});

test("visitors cannot read what is pending or the signing key", async () => {
  for (const fn of ["alertes_a_envoyer", "alertes_en_attente", "cle_alertes", "lancer_alertes"]) {
    const { error } = await visitor.rpc(fn);
    assert.ok(error, fn);
  }
});

test("new subjects and a started problem are handed over once", async () => {
  await admin.rpc("alertes_a_envoyer"); // start from a clean slate

  const { data: doc, error } = await admin.from("documents").insert({
    title: `Sujet alerte ${run}`, level: "lycee", classe: "terminale", subject: "maths", kind: "examen",
    year: 2024, author_name: "Test", rights_confirmed: true, status: "published", published_at: new Date().toISOString(),
    author_id: null,
  }).select("id").single();
  assert.ifError(error);
  const later = new Date(Date.now() + 7 * 864e5).toISOString();
  const { data: prob, error: e2 } = await admin.from("problemes").insert({
    titre: `Énigme alerte ${run}`, enonce: "Un énoncé assez long.", question: "Combien ?",
    debut: new Date().toISOString(), fin: later,
  }).select("id").single();
  assert.ifError(e2);
  // Scheduled for later: not announced yet.
  await admin.from("problemes").insert({
    titre: `Future ${run}`, enonce: "Un énoncé assez long.", question: "Combien ?",
    debut: later, fin: new Date(Date.now() + 14 * 864e5).toISOString(),
  });

  assert.strictEqual((await admin.rpc("alertes_en_attente")).data, true);
  const { data: first } = await admin.rpc("alertes_a_envoyer");
  assert.deepStrictEqual(first.documents.map((d) => d.id), [doc.id]);
  assert.deepStrictEqual(first.problemes.map((p) => p.id), [prob.id]);

  assert.strictEqual((await admin.rpc("alertes_en_attente")).data, false);
  const { data: second } = await admin.rpc("alertes_a_envoyer");
  assert.deepStrictEqual(second, { documents: [], problemes: [] });
});
