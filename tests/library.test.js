// Full library flow against a local Supabase (`supabase start`), Edge Function included.
// Covers the security rules (tables and files) and the server actions.
import { test, before } from "node:test";
import assert from "node:assert";
import { createClient } from "@supabase/supabase-js";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { wordFilters } from "../js/search.js";

// Defaults are the fixed demo keys every local Supabase uses; never a real project's.
const URL = process.env.SUPABASE_URL || "http://127.0.0.1:54321";
const ANON = process.env.SUPABASE_ANON_KEY ||
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0";
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ||
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU";

const admin = createClient(URL, SERVICE, { auth: { persistSession: false } });
const run = Date.now();

async function member(name, { role, profile = true } = {}) {
  const email = `${name.normalize("NFD").replace(/[^a-zA-Z]/g, "").toLowerCase()}-${run}@example.com`;
  const { data, error } = await admin.auth.admin.createUser({ email, password: "secret-123", email_confirm: true });
  if (error) throw error;
  const sb = createClient(URL, ANON, { auth: { persistSession: false } });
  const { error: e2 } = await sb.auth.signInWithPassword({ email, password: "secret-123" });
  if (e2) throw e2;
  const uid = data.user.id;
  if (profile) {
    const { error: e3 } = await sb.from("profiles").insert({ id: uid, display_name: name, email, school: "", level: "lycee" });
    if (e3) throw e3;
  }
  if (role) await admin.from("profiles").update({ role }).eq("id", uid);
  const call = async (action, extra = {}) => {
    const { data, error } = await sb.functions.invoke("bibliotheque", { body: { action, ...extra } });
    if (error) {
      const body = await error.context?.json?.().catch(() => ({}));
      throw new Error(body?.error || error.message);
    }
    return data;
  };
  return { sb, uid, email, name, call };
}

async function samplePdf(pages = 2) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < pages; i++) pdf.addPage([595, 842]).drawText(`Sujet page ${i + 1}`, { x: 50, y: 780, size: 18, font });
  return pdf.save();
}

const meta = (who, over = {}) => ({
  title: "Bac blanc de maths", level: "lycee", classe: "terminale", subject: "maths", kind: "examen",
  year: 2025, school: "", author_id: who.uid, author_name: who.name, rights_confirmed: true, ...over,
});

async function upload(who, bytes) {
  const { data, error } = await who.sb.from("documents").insert(meta(who)).select("id").single();
  if (error) throw error;
  const { error: e2 } = await who.sb.storage.from("incoming")
    .upload(`${who.uid}/${data.id}.pdf`, bytes, { contentType: "application/pdf" });
  if (e2) throw e2;
  return data.id;
}

const row = async (id) => (await admin.from("documents").select("*").eq("id", id).single()).data;

let author, mod, reader, stranger;
before(async () => {
  author = await member("Aya Koné");
  mod = await member("Modo", { role: "moderator" });
  reader = await member("Kofi");
  stranger = await member("SansProfil", { profile: false });
});

test("profiles: no role self-promotion, no other account, real email", async () => {
  const { error: e1 } = await reader.sb.from("profiles").update({ role: "admin" }).eq("id", reader.uid);
  assert.ok(e1, "role column is not writable");
  await reader.sb.from("profiles").update({ display_name: "Pirate" }).eq("id", author.uid);
  assert.strictEqual((await admin.from("profiles").select("display_name").eq("id", author.uid).single()).data.display_name, "Aya Koné");
  const { error: e3 } = await stranger.sb.from("profiles")
    .insert({ id: stranger.uid, display_name: "X Y", email: "other@example.com", school: "", level: "lycee" });
  assert.ok(e3, "email must match the account");
  const { data } = await reader.sb.from("profiles").select("id");
  assert.deepStrictEqual(data.map((p) => p.id), [reader.uid]);
});

test("uploads start pending, signed with your own profile name", async () => {
  const bad = [
    { status: "published" }, { author_name: "Quelqu'un" }, { author_id: reader.uid },
    { rights_confirmed: false }, { level: "college" }, { file_ready: true },
  ];
  for (const over of bad) {
    const { error } = await author.sb.from("documents").insert(meta(author, over));
    assert.ok(error, `refused: ${JSON.stringify(over)}`);
  }
  const { error } = await stranger.sb.from("documents").insert(meta({ uid: stranger.uid, name: "SansProfil" }));
  assert.ok(error, "no profile, no upload");
});

test("full flow: check, publish, stamped reading, and what stays hidden", async () => {
  const id = await upload(author, await samplePdf(2));
  assert.deepStrictEqual(await author.call("check", { docId: id }), { ok: true, pages: 2 });

  // pending: invisible to other readers, not openable, not publishable by a reader
  assert.strictEqual((await reader.sb.from("documents").select("id").eq("id", id)).data.length, 0);
  await assert.rejects(reader.call("open", { docId: id }), /indisponible/);
  await assert.rejects(reader.call("publish", { docId: id }), /modérateurs/);
  const { error: dl } = await reader.sb.storage.from("incoming").download(`${author.uid}/${id}.pdf`);
  assert.ok(dl, "another reader can't fetch the upload");
  const { error: over } = await author.sb.storage.from("incoming")
    .upload(`${author.uid}/${id}.pdf`, await samplePdf(1), { contentType: "application/pdf", upsert: true });
  assert.ok(over, "an upload can't be swapped after the check");

  // moderators: see it, can fix metadata, can't touch status directly
  const { data: seen } = await mod.sb.storage.from("incoming").download(`${author.uid}/${id}.pdf`);
  assert.ok(seen, "moderator can open the upload");
  await mod.sb.from("documents").update({ title: "Bac blanc 2025" }).eq("id", id);
  assert.strictEqual((await row(id)).title, "Bac blanc 2025");
  const { error: st } = await mod.sb.from("documents").update({ status: "published" }).eq("id", id);
  assert.ok(st, "status is not writable from a browser");

  await mod.call("publish", { docId: id });
  const published = await row(id);
  assert.strictEqual(published.status, "published");
  assert.ok(published.published_at);

  // listed for members; the clean file is out of reach of every browser
  assert.strictEqual((await reader.sb.from("documents").select("id").eq("id", id)).data.length, 1);
  assert.strictEqual((await stranger.sb.from("documents").select("id").eq("id", id)).data.length, 0);
  for (const who of [reader, author, mod]) {
    const { error } = await who.sb.storage.from("published").download(`${id}.pdf`);
    assert.ok(error, `${who.name} can't download published/`);
  }

  const blob = await reader.call("open", { docId: id });
  const stamped = await PDFDocument.load(new Uint8Array(await blob.arrayBuffer()));
  assert.strictEqual(stamped.getPageCount(), 2);
  assert.match(stamped.getSubject(), /^FocusIvoire - lecteur [0-9a-f]{10}$/);
  const log = (await admin.from("read_log").select("*").eq("document_id", id).eq("reader_id", reader.uid).single()).data;
  assert.strictEqual(log.opens, 1);
  const { data: logs, error: logErr } = await mod.sb.from("read_log").select("*");
  assert.ok(logErr || logs.length === 0, "the read log is hidden from browsers");
  await assert.rejects(stranger.call("open", { docId: id }), /profil/);
});

test("a broken file is rejected automatically with a reason", async () => {
  const id = await upload(author, new TextEncoder().encode("%PDF-1.4 broken"));
  assert.strictEqual((await author.call("check", { docId: id })).ok, false);
  const d = await row(id);
  assert.strictEqual(d.status, "rejected");
  assert.match(d.reject_reason, /illisible/);
});

test("moderator rejects with a reason, then takes down a published document", async () => {
  const r = await upload(author, await samplePdf());
  await author.call("check", { docId: r });
  await assert.rejects(mod.call("reject", { docId: r, reason: "" }), /raison/);
  await mod.call("reject", { docId: r, reason: "Nom d'élève visible" });
  assert.strictEqual((await row(r)).reject_reason, "Nom d'élève visible");

  const p = await upload(author, await samplePdf());
  await author.call("check", { docId: p });
  await mod.call("publish", { docId: p });
  await mod.call("takedown", { docId: p, reason: "Demande de l'auteur" });
  assert.strictEqual((await row(p)).status, "removed");
  const { data: files } = await admin.storage.from("published").list("", { search: p });
  assert.strictEqual(files.length, 0);
  await assert.rejects(reader.call("open", { docId: p }), /indisponible/);
});

test("reading is limited to 30 opens an hour", async () => {
  const id = await upload(author, await samplePdf(1));
  await author.call("check", { docId: id });
  await mod.call("publish", { docId: id });
  await admin.from("rate_limits").upsert({ user_id: reader.uid, window_start: new Date().toISOString(), count: 30 });
  await assert.rejects(reader.call("open", { docId: id }), /Trop de lectures/);
  await admin.from("rate_limits").delete().eq("user_id", reader.uid);
});

test("search bar: accents ignored, subject names work, only published documents", async () => {
  const tag = `qx${run}`;
  const add = async (over) => (await admin.from("documents").insert(meta(author, over)).select("id").single()).data.id;
  const elec = await add({ title: `Sujet d'Électricité ${tag}`, subject: "physique-chimie", status: "published", published_at: new Date().toISOString() });
  const prepa = await add({ title: `Devoir surveillé ${tag}`, level: "prepa", classe: "prepa1", status: "published", published_at: new Date().toISOString() });
  await add({ title: `Électricité en attente ${tag}` });
  const search = async (text) => {
    let q = reader.sb.from("documents").select("id").eq("status", "published");
    for (const filter of wordFilters(text)) q = q.or(filter);
    const { data, error } = await q;
    if (error) throw error;
    return data.map((d) => d.id).sort();
  };
  assert.deepStrictEqual(await search(`ELECTRICITE ${tag}`), [elec]);
  assert.deepStrictEqual(await search(`mathématiques ${tag}`), [prepa]);
  assert.deepStrictEqual(await search(`Prépa ${tag}`), [prepa]);
  assert.deepStrictEqual(await search(`2025 ${tag}`), [elec, prepa].sort());
});

test("ranking: published documents only, members only, names and counts only", async () => {
  const star = await member("Étoile");
  const small = await member("Petit");
  const add = (who, over) => admin.from("documents").insert(meta(who, over));
  const published = (when = new Date()) => ({ status: "published", published_at: when.toISOString() });
  for (let i = 0; i < 101; i++) await add(star, published());
  await add(star, published(new Date(Date.now() - 400 * 86400e3)));
  await add(small, published());
  await add(small, { status: "rejected" });
  await add(small, { status: "removed" });
  await add(small, {});

  const { data: all, error } = await small.sb.rpc("classement", { limite: 1 });
  if (error) throw error;
  assert.deepStrictEqual(Object.keys(all[0]).sort(), ["documents", "moi", "nom", "rang", "total"]);
  assert.deepStrictEqual(all[0], { rang: 1, nom: "Étoile", documents: 102, total: 102, moi: false });
  const mine = all.find((r) => r.moi);
  assert.ok(mine, "your own line comes back even below the limit");
  assert.strictEqual(mine.nom, "Petit");
  assert.strictEqual(mine.documents, 1, "rejected, removed and pending uploads do not count");

  const month = new Date(); month.setDate(1); month.setHours(0, 0, 0, 0);
  const { data: recent } = await star.sb.rpc("classement", { depuis: month.toISOString() });
  const me = recent.find((r) => r.moi);
  assert.strictEqual(me.documents, 101);
  assert.strictEqual(me.total, 102);

  const anon = createClient(URL, ANON, { auth: { persistSession: false } });
  assert.ok((await anon.rpc("classement", {})).error, "signed-out visitors are refused");
  assert.deepStrictEqual((await stranger.sb.rpc("classement", {})).data, [], "no profile, no ranking");
});

test("only an admin grants roles", async () => {
  await assert.rejects(mod.call("set-role", { email: reader.email, role: "moderator" }), /administrateur/);
  const boss = await member("Ethan", { role: "admin" });
  await boss.call("set-role", { email: reader.email, role: "moderator" });
  assert.strictEqual((await admin.from("profiles").select("role").eq("id", reader.uid).single()).data.role, "moderator");
  await boss.call("set-role", { email: reader.email, role: "reader" });
});

test("statistics: admins only, with sign-ups, logins and most opened subjects", async () => {
  const boss = await member("Patron", { role: "admin" });
  const { data, error } = await boss.sb.rpc("statistiques");
  if (error) throw error;
  assert.ok(data.inscrits >= 2);
  assert.ok(data.actifs_24h >= 1, "members who just signed in count as active");
  assert.strictEqual(data.par_jour.length, 30);
  assert.ok(data.derniers_inscrits.some((m) => m.nom === "Patron" && m.derniere_connexion));
  assert.ok(Array.isArray(data.top_sujets));
  assert.ok((await mod.sb.rpc("statistiques")).error, "moderators are refused");
  assert.ok((await reader.sb.rpc("statistiques")).error, "readers are refused");
  assert.ok((await stranger.sb.rpc("statistiques")).error, "no profile, refused");
  const anon = createClient(URL, ANON, { auth: { persistSession: false } });
  assert.ok((await anon.rpc("statistiques")).error, "signed-out visitors are refused");
});

test("delete-account removes the login, the profile and pending uploads", async () => {
  const leaver = await member("Partant");
  const id = await upload(leaver, await samplePdf());
  await leaver.call("delete-account");
  assert.strictEqual((await admin.from("profiles").select("id").eq("id", leaver.uid)).data.length, 0);
  assert.strictEqual((await admin.from("documents").select("id").eq("id", id)).data.length, 0);
  const { data } = await admin.auth.admin.getUserById(leaver.uid);
  assert.strictEqual(data.user, null);
});

test("ratings and views: members who opened it, not the author, counted from the read log", async () => {
  const id = await upload(author, await samplePdf(1));
  await author.call("check", { docId: id });
  await mod.call("publish", { docId: id });
  const fan = await member("Fan");
  const rate = async (who, etoiles) => {
    const { data, error } = await who.sb.rpc("noter", { doc: id, etoiles });
    if (error) throw new Error(error.message);
    return data[0];
  };

  await assert.rejects(rate(reader, 5), /Ouvrez le document/, "you rate only what you opened");

  await reader.call("open", { docId: id });
  await reader.call("open", { docId: id });
  await fan.call("open", { docId: id });
  assert.strictEqual((await row(id)).vues, 3, "views follow the read log");

  assert.deepStrictEqual(await rate(reader, 5), { moyenne: 5, nb: 1 });
  assert.deepStrictEqual(await rate(fan, 2), { moyenne: 3.5, nb: 2 });
  assert.deepStrictEqual(await rate(reader, 4), { moyenne: 3, nb: 2 }, "changing your rating replaces it");
  assert.strictEqual((await reader.sb.rpc("ma_note", { doc: id })).data, 4);
  await assert.rejects(rate(reader, 6), /entre 1 et 5/);
  await author.call("open", { docId: id });
  await assert.rejects(rate(author, 5), /propre document/);
  await assert.rejects(rate(stranger, 5), /profil/);

  const listed = (await reader.sb.from("documents").select("vues, notes_nb, notes_total, note_score").eq("id", id).single()).data;
  assert.deepStrictEqual({ ...listed, note_score: Number(listed.note_score) }, { vues: 4, notes_nb: 2, notes_total: 6, note_score: 3 });

  // Nobody can write the counters or see who rated what.
  await mod.sb.from("documents").update({ vues: 999, notes_nb: 99 }).eq("id", id);
  assert.strictEqual((await row(id)).vues, 4);
  const { data: rows, error } = await mod.sb.from("ratings").select("*");
  assert.ok(error || rows.length === 0, "ratings are hidden from browsers");
  const anon = createClient(URL, ANON, { auth: { persistSession: false } });
  assert.ok((await anon.rpc("noter", { doc: id, etoiles: 5 })).error);
});

test("problem of the week: send a PDF solution while open, moderators pick the winner shown to all", async () => {
  const anon = createClient(URL, ANON, { auth: { persistSession: false } });
  const hour = 3600 * 1000;
  const { data: open } = await admin.from("problemes").insert({
    titre: `Énigme ${run}`, enonce: "Trois élèves entrent dans une salle.", question: "Quelle couleur ?",
    solution: "Blanc.", debut: new Date(Date.now() - hour).toISOString(), fin: new Date(Date.now() + hour).toISOString(),
  }).select("id").single();
  const { data: closed } = await admin.from("problemes").insert({
    titre: `Ancienne ${run}`, enonce: "Un problème déjà terminé.", question: "Pourquoi ?",
    solution: "Parce que.", debut: new Date(Date.now() - 9 * hour).toISOString(), fin: new Date(Date.now() - 2 * hour).toISOString(),
  }).select("id").single();
  const path = (who, pb) => `${who.uid}/${pb}.pdf`;
  const send = async (who, pb, name = who.name) => {
    const { error: e1 } = await who.sb.storage.from("solutions")
      .upload(path(who, pb), await samplePdf(1), { contentType: "application/pdf", upsert: true });
    const { error: e2 } = await who.sb.from("solutions").upsert(
      { probleme_id: pb, author_id: who.uid, author_name: name, envoye_le: new Date().toISOString() },
      { onConflict: "probleme_id,author_id" });
    return e1 || e2;
  };

  // everyone (even signed out) sees started problems; answer and winner only once closed
  const { data: pub, error } = await anon.rpc("problemes_publics");
  assert.ifError(error);
  const o = pub.find((p) => p.id === open.id);
  assert.strictEqual(o.ouvert, true);
  assert.strictEqual(o.solution, null);
  assert.strictEqual(pub.find((p) => p.id === closed.id).solution, "Parce que.");
  const { error: tbl } = await anon.from("problemes").select("solution");
  assert.ok(tbl, "the answer table itself is not readable");

  // sending: own name only, while open, members with a profile; replacing works
  assert.ifError(await send(reader, open.id));
  assert.ifError(await send(reader, open.id));
  assert.ok(await send(author, open.id, "Quelqu'un d'autre"), "no other name");
  assert.ok(await send(author, closed.id), "closed problems take no solution");
  assert.ok(await send(stranger, open.id), "no profile, no solution");
  const { error: peek } = await author.sb.storage.from("solutions").download(path(reader, open.id));
  assert.ok(peek, "other members can't read a solution");
  assert.strictEqual((await author.sb.from("solutions").select("id").eq("probleme_id", open.id)).data.length, 0);
  const { data: file } = await mod.sb.storage.from("solutions").download(path(reader, open.id));
  assert.ok(file, "moderators read the solutions");

  // winner: moderators only; hidden while the problem is open
  const { data: sol } = await mod.sb.from("solutions").select("id").eq("probleme_id", open.id).single();
  const { error: notMod } = await reader.sb.rpc("choisir_gagnant", { probleme: open.id, gagnante: sol.id });
  assert.ok(notMod, "readers can't pick the winner");
  const { data: nom, error: e3 } = await mod.sb.rpc("choisir_gagnant", { probleme: open.id, gagnante: sol.id });
  assert.ifError(e3);
  assert.strictEqual(nom, "Kofi");
  assert.strictEqual((await anon.rpc("problemes_publics")).data.find((p) => p.id === open.id).gagnant_nom, null);
  await admin.from("problemes").update({ fin: new Date(Date.now() - 1000).toISOString(), debut: new Date(Date.now() - hour).toISOString() }).eq("id", open.id);
  const after = (await anon.rpc("problemes_publics")).data.find((p) => p.id === open.id);
  assert.strictEqual(after.gagnant_nom, "Kofi");
  assert.strictEqual(after.solution, "Blanc.");
  assert.strictEqual(after.participants, 1);
});

test("questions and corrigés: members post under their own name, answer, and delete their own", async () => {
  const id = await upload(author, await samplePdf(1));
  // Status set directly: this test is about the posts, not the Edge Function.
  const pending = await reader.sb.rpc("poster", { doc: id, type: "question", texte: "Trop tôt ?" });
  assert.match(pending.error?.message || "", /indisponible/, "nothing on unpublished documents");
  await admin.from("documents").update({ status: "published", published_at: new Date().toISOString() }).eq("id", id);

  const post = async (who, fields) => {
    const { data, error } = await who.sb.rpc("poster", { doc: id, ...fields });
    if (error) throw new Error(error.message);
    return data;
  };
  const q = await post(reader, { type: "question", texte: "  Exercice 2 : comment trouver la limite ?  ", exercice: "Exercice 2" });
  assert.strictEqual(q.author_name, "Kofi");
  assert.strictEqual(q.texte, "Exercice 2 : comment trouver la limite ?");
  assert.strictEqual(q.parent_id, null);
  const a = await post(author, { type: "reponse", texte: "Factorise par x².", parent: q.id, exercice: "ignoré" });
  assert.strictEqual(a.parent_id, q.id);
  assert.strictEqual(a.exercice, "");
  const c = await post(mod, { type: "corrige", texte: "Corrigé complet…", parent: q.id });
  assert.strictEqual(c.parent_id, null, "a corrigé is always a top-level post");
  await assert.rejects(post(reader, { type: "reponse", texte: "Réponse à une réponse", parent: a.id }), /introuvable/);
  await assert.rejects(post(reader, { type: "reponse", texte: "Sans parent" }), /introuvable/);
  await assert.rejects(post(reader, { type: "question", texte: " " }), /Écrivez/);
  await assert.rejects(post(reader, { type: "spam", texte: "Hello" }), /inconnu/);
  await assert.rejects(post(stranger, { type: "question", texte: "Bonjour" }), /profil/);

  // Members read them; no direct writes, no posting under someone else's name.
  const { data: seen } = await reader.sb.from("discussions").select("id, type").eq("document_id", id);
  assert.strictEqual(seen.length, 3);
  assert.deepStrictEqual((await stranger.sb.from("discussions").select("id").eq("document_id", id)).data, []);
  const anon = createClient(URL, ANON, { auth: { persistSession: false } });
  assert.deepStrictEqual((await anon.from("discussions").select("id").eq("document_id", id)).data ?? [], []);
  assert.ok((await reader.sb.from("discussions").insert({ document_id: id, type: "question", texte: "Direct", author_id: author.uid, author_name: "Aya Koné" })).error);
  await reader.sb.from("discussions").update({ texte: "Modifié" }).eq("id", a.id);
  assert.strictEqual((await admin.from("discussions").select("texte").eq("id", a.id).single()).data.texte, "Factorise par x².");

  // Delete: your own (with its answers), or anything for moderators.
  await reader.sb.from("discussions").delete().eq("id", c.id);
  assert.ok((await admin.from("discussions").select("id").eq("id", c.id).maybeSingle()).data, "not someone else's");
  await mod.sb.from("discussions").delete().eq("id", c.id);
  assert.strictEqual((await admin.from("discussions").select("id").eq("id", c.id).maybeSingle()).data, null);
  await reader.sb.from("discussions").delete().eq("id", q.id);
  assert.deepStrictEqual((await admin.from("discussions").select("id").eq("document_id", id)).data, [], "answers go with the question");

  // A taken-down subject hides its posts.
  await post(reader, { type: "question", texte: "Encore une question" });
  await admin.from("documents").update({ status: "removed" }).eq("id", id);
  assert.deepStrictEqual((await reader.sb.from("discussions").select("id").eq("document_id", id)).data, []);
});

test("subject requests: members ask, others join, found once a matching upload is published", async () => {
  const asker = await member("Demandeur");
  const helper = await member("Aidant");
  const fan = await member("Supporter");
  const ask = async (who, over = {}) => {
    const { data, error } = await who.sb.rpc("demander", {
      level: "lycee", classe: "terminale", subject: "maths", kind: "examen", year: 2019, details: "BAC D", ...over,
    });
    if (error) throw new Error(error.message);
    return data;
  };
  const list = async (who) => {
    const { data, error } = await who.sb.rpc("demandes_liste");
    if (error) throw new Error(error.message);
    return data;
  };

  const id = await ask(asker);
  assert.strictEqual(await ask(fan), id, "the same request is joined, not duplicated");
  assert.strictEqual(await ask(asker), id, "asking again yourself changes nothing");
  let mine = (await list(asker)).find((r) => r.id === id);
  assert.deepStrictEqual(
    { auteur: mine.auteur, soutiens: mine.soutiens, mienne: mine.mienne, statut: mine.statut },
    { auteur: "Demandeur", soutiens: 1, mienne: true, statut: "ouverte" });
  assert.ok(!("author_id" in mine) && !("email" in mine), "no ids or e-mails exposed");
  const seen = (await list(fan)).find((r) => r.id === id);
  assert.strictEqual(seen.moi_aussi, true);

  const { data: n1 } = await helper.sb.rpc("soutenir_demande", { demande: id, oui: true });
  assert.strictEqual(n1, 2);
  const { data: n2 } = await helper.sb.rpc("soutenir_demande", { demande: id, oui: false });
  assert.strictEqual(n2, 1);
  assert.match((await asker.sb.rpc("soutenir_demande", { demande: id, oui: true })).error.message, /propre demande/);

  // Nobody writes the tables directly, and visitors without a profile see nothing.
  assert.ok((await helper.sb.from("demandes").insert({ level: "lycee", classe: "x", subject: "x", kind: "examen", author_id: helper.uid })).error);
  assert.ok((await helper.sb.from("demandes").update({ statut: "trouvee" }).eq("id", id)).error ||
    (await admin.from("demandes").select("statut").eq("id", id).single()).data.statut === "ouverte");
  assert.ok((await stranger.sb.rpc("demander", { level: "lycee", classe: "terminale", subject: "maths", kind: "examen", year: null })).error);
  assert.deepStrictEqual(await list(stranger), []);
  const anon = createClient(URL, ANON, { auth: { persistSession: false } });
  assert.ok((await anon.rpc("demandes_liste")).error);

  // Only the requester or a moderator withdraws.
  const other = await ask(asker, { year: 2018 });
  assert.ok((await helper.sb.rpc("retirer_demande", { demande: other })).error);
  await mod.sb.rpc("retirer_demande", { demande: other });
  assert.ok(!(await list(asker)).some((r) => r.id === other));
  for (let y = 2010; y < 2014; y++) await ask(asker, { year: y });
  await assert.rejects(ask(asker, { year: 2015 }), /5 demandes/);

  // An upload for the request: found once a moderator publishes it, not before.
  const { data: doc, error } = await helper.sb.from("documents")
    .insert({ ...meta(helper), demande_id: id }).select("id").single();
  if (error) throw error;
  await helper.sb.storage.from("incoming").upload(`${helper.uid}/${doc.id}.pdf`, await samplePdf(1), { contentType: "application/pdf" });
  assert.strictEqual((await helper.sb.rpc("demande_ouverte", { demande: id })).data.length, 1);
  await helper.call("check", { docId: doc.id });
  assert.strictEqual((await list(asker)).find((r) => r.id === id).statut, "ouverte");
  await mod.call("publish", { docId: doc.id });
  mine = (await list(asker)).find((r) => r.id === id);
  assert.strictEqual(mine.statut, "trouvee");
  assert.strictEqual(mine.document_id, doc.id);
  assert.strictEqual((await helper.sb.rpc("demande_ouverte", { demande: id })).data.length, 0);
  assert.match((await fan.sb.rpc("soutenir_demande", { demande: id, oui: false })).error.message, /plus ouverte/);
});

test("personal follow-up: own marks only, published subjects, streak of days in a row", async () => {
  const eleve = await member("Élève");
  const autre = await member("Camarade");
  const id = await upload(author, await samplePdf(1));
  await author.call("check", { docId: id });
  const suivre = async (who, quoi, oui, doc = id) => {
    const { data, error } = await who.sb.rpc("suivre", { doc, quoi, oui });
    if (error) throw new Error(error.message);
    return data;
  };
  const mine = async (who) => (await who.sb.from("suivi").select("document_id, favori, a_faire, travaille_le")).data;

  await assert.rejects(suivre(eleve, "favori", true), /indisponible/, "pending subjects can't be followed");
  await mod.call("publish", { docId: id });

  assert.strictEqual((await suivre(eleve, "favori", true)).favori, true);
  assert.strictEqual((await suivre(eleve, "a_faire", true)).a_faire, true);
  const done = await suivre(eleve, "travaille", true);
  assert.ok(done.travaille_le, "worked on, with the date");
  assert.strictEqual(done.a_faire, false, "a worked subject leaves the to-do list");
  assert.strictEqual(done.favori, true);
  await assert.rejects(suivre(eleve, "role", true), /inconnue/);
  await assert.rejects(suivre(stranger, "favori", true), /profil/);

  // Each member sees only their own marks; nobody writes the table directly.
  assert.strictEqual((await mine(eleve)).length, 1);
  assert.deepStrictEqual(await mine(autre), []);
  assert.ok((await autre.sb.from("suivi").insert({ user_id: eleve.uid, document_id: id, favori: true })).error);
  await autre.sb.from("suivi").update({ favori: false }).eq("user_id", eleve.uid);
  assert.strictEqual((await mine(eleve))[0].favori, true);

  // All marks off: the row goes.
  await suivre(eleve, "favori", false);
  await suivre(eleve, "travaille", false);
  assert.deepStrictEqual(await mine(eleve), []);

  // Streak: marking as worked counted today; opening a subject counts too.
  const day = (delta) => new Date(Date.now() + delta * 86400000).toISOString().slice(0, 10);
  const serie = async (who) => (await who.sb.rpc("ma_serie")).data[0];
  let s = await serie(eleve);
  assert.deepStrictEqual({ actuelle: s.actuelle, record: s.record, jours: s.jours }, { actuelle: 1, record: 1, jours: [day(0)] });
  await autre.call("open", { docId: id });
  assert.strictEqual((await serie(autre)).actuelle, 1, "opening a subject counts the day");

  await admin.from("activite").insert([-1, -2, -4, -5, -6, -7, -40].map((d) => ({ user_id: eleve.uid, jour: day(d) })));
  s = await serie(eleve);
  assert.strictEqual(s.actuelle, 3, "today, yesterday and the day before");
  assert.strictEqual(s.record, 4, "the 4 days in a row before the gap");
  assert.strictEqual(s.jours.length, 7, "only the last 4 weeks are listed");

  await admin.from("activite").delete().eq("user_id", eleve.uid).in("jour", [day(0)]);
  assert.strictEqual((await serie(eleve)).actuelle, 2, "still alive until tonight when today is not done yet");
  await admin.from("activite").delete().eq("user_id", eleve.uid).in("jour", [day(-1)]);
  assert.strictEqual((await serie(eleve)).actuelle, 0, "broken after a missed day");

  // Recently opened: your own openings only, never someone else's.
  const recents = (await autre.sb.rpc("mes_recents", { nb: 5 })).data;
  assert.deepStrictEqual(recents.map((r) => r.document_id), [id]);
  assert.deepStrictEqual((await eleve.sb.rpc("mes_recents")).data, []);
  const anon = createClient(URL, ANON, { auth: { persistSession: false } });
  assert.ok((await anon.rpc("ma_serie")).error);
  assert.ok((await anon.rpc("suivre", { doc: id, quoi: "favori", oui: true })).error);
  const { data: act, error: actErr } = await eleve.sb.from("activite").select("*");
  assert.ok(actErr || act.length === 0, "days of revision are not readable directly");
});
