// End-to-end flow against the emulators, Cloud Functions included:
// upload -> automatic check -> moderator publishes -> reader gets a stamped copy.
import { test, before } from "node:test";
import assert from "node:assert";
import { initializeApp as adminApp } from "firebase-admin/app";
import { getAuth as adminAuth } from "firebase-admin/auth";
import { getFirestore as adminDb } from "firebase-admin/firestore";
import { getStorage as adminStorage } from "firebase-admin/storage";
import { initializeApp, deleteApp } from "firebase/app";
import { getAuth, connectAuthEmulator, signInWithEmailAndPassword } from "firebase/auth";
import { getFirestore, connectFirestoreEmulator, doc, collection, setDoc, serverTimestamp } from "firebase/firestore";
import { getStorage, connectStorageEmulator, ref, uploadBytes } from "firebase/storage";
import { getFunctions, connectFunctionsEmulator, httpsCallable } from "firebase/functions";
import { PDFDocument, StandardFonts } from "pdf-lib";

const PROJECT = "demo-focusivoire";
const BUCKET = `${PROJECT}.appspot.com`;
adminApp({ projectId: PROJECT, storageBucket: BUCKET });
const adb = adminDb();
const bucket = adminStorage().bucket();

async function client(email, role) {
  let user;
  try { user = await adminAuth().getUserByEmail(email); }
  catch { user = await adminAuth().createUser({ email, password: "secret123" }); }
  if (role) await adminAuth().setCustomUserClaims(user.uid, { role });
  const app = initializeApp({ apiKey: "demo-key", projectId: PROJECT, storageBucket: BUCKET, appId: "x" }, email);
  const auth = getAuth(app);
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  const db = getFirestore(app); connectFirestoreEmulator(db, "127.0.0.1", 8080);
  const storage = getStorage(app); connectStorageEmulator(storage, "127.0.0.1", 9199);
  const fns = getFunctions(app, "europe-west1"); connectFunctionsEmulator(fns, "127.0.0.1", 5001);
  await signInWithEmailAndPassword(auth, email, "secret123");
  const name = email.split("@")[0];
  await setDoc(doc(db, "users", user.uid), { displayName: name, email, school: "", level: "lycee", createdAt: serverTimestamp() });
  return { uid: user.uid, name, app, db, storage, call: (n) => httpsCallable(fns, n, { timeout: 60_000 }) };
}

async function samplePdf() {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  pdf.addPage([595, 842]).drawText("Sujet de test", { x: 50, y: 780, size: 18, font });
  pdf.addPage([595, 842]);
  return pdf.save();
}

async function upload(author, bytes) {
  const docRef = doc(collection(author.db, "documents"));
  await setDoc(docRef, {
    title: "Bac blanc", level: "lycee", classe: "terminale", subject: "maths", kind: "examen",
    year: 2025, school: "", authorUid: author.uid, authorName: author.name, status: "pending",
    rightsConfirmed: true, createdAt: serverTimestamp(),
  });
  await uploadBytes(ref(author.storage, `incoming/${author.uid}/${docRef.id}.pdf`), bytes, { contentType: "application/pdf" });
  return docRef.id;
}

async function waitFor(docId, check) {
  for (let i = 0; i < 60; i++) {
    const d = (await adb.doc(`documents/${docId}`).get()).data();
    if (check(d)) return d;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`timed out waiting on ${docId}`);
}

let author, mod, reader;
before(async () => {
  author = await client("aya@example.com");
  mod = await client("mod@example.com", "moderator");
  reader = await client("kofi@example.com");
});

test("upload is checked, published, and read back with the reader's stamp", async () => {
  const docId = await upload(author, await samplePdf());
  const checked = await waitFor(docId, (d) => d.fileReady);
  assert.strictEqual(checked.pageCount, 2);

  await assert.rejects(reader.call("openDocument")({ docId }), /indisponible/);
  await assert.rejects(reader.call("publishDocument")({ docId }), /modérateurs/);

  await mod.call("publishDocument")({ docId });
  const published = await waitFor(docId, (d) => d.status === "published");
  assert.ok(published.publishedAt);
  const [inIncoming] = await bucket.file(`incoming/${author.uid}/${docId}.pdf`).exists();
  assert.strictEqual(inIncoming, false);
  const [meta] = await bucket.file(`published/${docId}.pdf`).getMetadata();
  assert.ok(!meta.metadata || !meta.metadata.firebaseStorageDownloadTokens, `download token stripped: ${JSON.stringify(meta.metadata)}`);

  const { data } = await reader.call("openDocument")({ docId });
  const stamped = await PDFDocument.load(Buffer.from(data.pdf, "base64"));
  assert.strictEqual(stamped.getPageCount(), 2);
  assert.match(stamped.getSubject(), /^FocusIvoire - lecteur [0-9a-f]{10}$/);
  const log = await adb.doc(`readLog/${docId}/readers/${reader.uid}`).get();
  assert.strictEqual(log.get("opens"), 1);
});

test("a broken file is rejected automatically with a reason", async () => {
  const docId = await upload(author, new TextEncoder().encode("%PDF-1.4 broken"));
  const d = await waitFor(docId, (x) => x.status === "rejected");
  assert.match(d.rejectReason, /illisible/);
  const [moved] = await bucket.file(`rejected/${docId}.pdf`).exists();
  assert.ok(moved);
});

test("moderator rejects with a reason, then takes down a published document", async () => {
  const rejectedId = await upload(author, await samplePdf());
  await waitFor(rejectedId, (d) => d.fileReady);
  await assert.rejects(mod.call("rejectDocument")({ docId: rejectedId, reason: "" }), /raison/);
  await mod.call("rejectDocument")({ docId: rejectedId, reason: "Nom d'élève visible" });
  assert.strictEqual((await waitFor(rejectedId, (d) => d.status === "rejected")).rejectReason, "Nom d'élève visible");

  const pubId = await upload(author, await samplePdf());
  await waitFor(pubId, (d) => d.fileReady);
  await mod.call("publishDocument")({ docId: pubId });
  await mod.call("takeDownDocument")({ docId: pubId, reason: "Demande de l'auteur" });
  assert.strictEqual((await waitFor(pubId, (d) => d.status === "removed")).removedReason, "Demande de l'auteur");
  const [still] = await bucket.file(`published/${pubId}.pdf`).exists();
  assert.strictEqual(still, false);
  await assert.rejects(reader.call("openDocument")({ docId: pubId }), /indisponible/);
});

test("reading is rate limited to 30 opens an hour", async () => {
  const docId = await upload(author, await samplePdf());
  await waitFor(docId, (d) => d.fileReady);
  await mod.call("publishDocument")({ docId });
  await adb.doc(`rateLimits/${reader.uid}`).set({ windowStart: Date.now(), count: 30 });
  await assert.rejects(reader.call("openDocument")({ docId }), /Trop de lectures/);
  await adb.doc(`rateLimits/${reader.uid}`).delete();
});

test("only an admin grants roles", async () => {
  await assert.rejects(mod.call("setRole")({ email: "kofi@example.com", role: "moderator" }), /administrateur/);
  const admin = await client("ethan@example.com", "admin");
  await admin.call("setRole")({ email: "kofi@example.com", role: "moderator" });
  assert.strictEqual((await adminAuth().getUserByEmail("kofi@example.com")).customClaims.role, "moderator");
  await admin.call("setRole")({ email: "kofi@example.com", role: "reader" });
  assert.deepStrictEqual((await adminAuth().getUserByEmail("kofi@example.com")).customClaims, {});
  await deleteApp(admin.app);
});

test("deleteMyAccount removes the profile, pending uploads and the login", async () => {
  const leaver = await client("leaver@example.com");
  const docId = await upload(leaver, await samplePdf());
  await waitFor(docId, (d) => d.fileReady);
  await leaver.call("deleteMyAccount")();
  assert.strictEqual((await adb.doc(`users/${leaver.uid}`).get()).exists, false);
  assert.strictEqual((await adb.doc(`documents/${docId}`).get()).exists, false);
  await assert.rejects(adminAuth().getUser(leaver.uid));
  await deleteApp(leaver.app);
});
