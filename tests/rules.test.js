// Security rules tests. Run with `npm test` (starts the emulators).
import { test, before, after, beforeEach } from "node:test";
import { readFileSync } from "node:fs";
import {
  initializeTestEnvironment, assertSucceeds, assertFails,
} from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, serverTimestamp, Timestamp } from "firebase/firestore";
import { ref, uploadBytes, getBytes } from "firebase/storage";

const PDF = new Uint8Array(Buffer.from("%PDF-1.4\n%%EOF\n"));
const PENDING_ID = "pendingDoc0000000001";
const PUBLISHED_ID = "publishedDoc00000001";
let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-focusivoire",
    firestore: { rules: readFileSync("../firestore.rules", "utf8") },
    storage: { rules: readFileSync("../storage.rules", "utf8") },
  });
});
after(() => env.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.clearStorage();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const profile = (name) => ({ displayName: name, email: `${name}@example.com`, school: "", level: "lycee", createdAt: Timestamp.now() });
    await setDoc(doc(db, "users/aya"), profile("aya"));
    await setDoc(doc(db, "users/kofi"), profile("kofi"));
    await setDoc(doc(db, "users/mod"), profile("mod"));
    const base = { title: "Devoir de maths", level: "lycee", classe: "terminale", subject: "maths", kind: "devoir", year: 2025, school: "", authorName: "aya", authorUid: "aya", rightsConfirmed: true, createdAt: Timestamp.now() };
    await setDoc(doc(db, `documents/${PENDING_ID}`), { ...base, status: "pending" });
    await setDoc(doc(db, `documents/${PUBLISHED_ID}`), { ...base, status: "published" });
    await uploadBytes(ref(ctx.storage(), `published/${PUBLISHED_ID}.pdf`), PDF, { contentType: "application/pdf" });
  });
});

const as = (uid, role) => env.authenticatedContext(uid, { email: `${uid}@example.com`, ...(role ? { role } : {}) });
const newDoc = (over = {}) => ({
  title: "Bac blanc 2025", level: "lycee", classe: "terminale", subject: "maths", kind: "examen",
  year: 2025, school: "Lycée classique", authorUid: "kofi", authorName: "kofi", status: "pending",
  rightsConfirmed: true, createdAt: serverTimestamp(), ...over,
});

test("signed-out visitors and users without a profile read nothing", async () => {
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), `documents/${PUBLISHED_ID}`)));
  await assertFails(getDoc(doc(as("stranger").firestore(), `documents/${PUBLISHED_ID}`)));
});

test("readers see published documents and their own pending ones only", async () => {
  await assertSucceeds(getDoc(doc(as("kofi").firestore(), `documents/${PUBLISHED_ID}`)));
  await assertFails(getDoc(doc(as("kofi").firestore(), `documents/${PENDING_ID}`)));
  await assertSucceeds(getDoc(doc(as("aya").firestore(), `documents/${PENDING_ID}`)));
  await assertSucceeds(getDoc(doc(as("mod", "moderator").firestore(), `documents/${PENDING_ID}`)));
});

test("uploads start pending, signed with the uploader's own profile name", async () => {
  const db = as("kofi").firestore();
  await assertSucceeds(setDoc(doc(db, "documents/newDoc00000000000001"), newDoc()));
  await assertFails(setDoc(doc(db, "documents/newDoc00000000000002"), newDoc({ status: "published" })));
  await assertFails(setDoc(doc(db, "documents/newDoc00000000000003"), newDoc({ authorName: "Someone else" })));
  await assertFails(setDoc(doc(db, "documents/newDoc00000000000004"), newDoc({ authorUid: "aya" })));
  await assertFails(setDoc(doc(db, "documents/newDoc00000000000005"), newDoc({ rightsConfirmed: false })));
  await assertFails(setDoc(doc(db, "documents/newDoc00000000000006"), newDoc({ level: "college" })));
  await assertFails(setDoc(doc(db, "documents/newDoc00000000000007"), newDoc({ fileReady: true })));
});

test("only moderators edit metadata, and nobody edits status from a browser", async () => {
  await assertFails(updateDoc(doc(as("aya").firestore(), `documents/${PENDING_ID}`), { title: "Nouveau titre" }));
  await assertFails(updateDoc(doc(as("aya").firestore(), `documents/${PENDING_ID}`), { status: "published" }));
  const mod = as("mod", "moderator").firestore();
  await assertSucceeds(updateDoc(doc(mod, `documents/${PENDING_ID}`), { title: "Devoir de maths n°2" }));
  await assertFails(updateDoc(doc(mod, `documents/${PENDING_ID}`), { status: "published" }));
  await assertFails(updateDoc(doc(mod, `documents/${PENDING_ID}`), { authorName: "mod" }));
});

test("profiles: own only, listed fields only, real email", async () => {
  const db = as("kofi").firestore();
  const p = { displayName: "Kofi Yao", email: "kofi@example.com", school: "", level: "prepa", createdAt: serverTimestamp() };
  await assertSucceeds(setDoc(doc(db, "users/kofi"), p));
  await assertFails(setDoc(doc(db, "users/aya"), p));
  await assertFails(setDoc(doc(db, "users/kofi"), { ...p, email: "other@example.com" }));
  await assertFails(setDoc(doc(db, "users/kofi"), { ...p, role: "admin" }));
  await assertFails(getDoc(doc(db, "users/aya")));
});

test("readLog and rateLimits are closed to browsers", async () => {
  await assertFails(getDoc(doc(as("mod", "admin").firestore(), `readLog/${PUBLISHED_ID}/readers/kofi`)));
  await assertFails(setDoc(doc(as("kofi").firestore(), "rateLimits/kofi"), { count: 0 }));
});

test("storage: a PDF into your own incoming folder for your own pending document", async () => {
  const s = as("aya").storage();
  const meta = { contentType: "application/pdf" };
  await assertSucceeds(uploadBytes(ref(s, `incoming/aya/${PENDING_ID}.pdf`), PDF, meta));
  await assertFails(uploadBytes(ref(s, `incoming/aya/${PENDING_ID}.pdf`), PDF, meta)); // no overwrite
  await assertFails(uploadBytes(ref(as("kofi").storage(), `incoming/kofi/${PENDING_ID}.pdf`), PDF, meta)); // not kofi's doc
  await assertFails(uploadBytes(ref(as("aya").storage(), `incoming/aya/${PUBLISHED_ID}.pdf`), PDF, meta)); // not pending
  await assertFails(uploadBytes(ref(as("aya").storage(), `incoming/aya/notAnId.pdf`), PDF, meta));
  await assertFails(uploadBytes(ref(as("aya").storage(), `published/${PENDING_ID}.pdf`), PDF, meta));
});

test("storage: other non-PDF uploads are refused", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "documents/imageDoc000000000001"), { authorUid: "aya", status: "pending" });
  });
  await assertFails(uploadBytes(ref(as("aya").storage(), "incoming/aya/imageDoc000000000001.pdf"),
    new Uint8Array([1, 2, 3]), { contentType: "image/jpeg" }));
});

test("storage: clean published PDFs can't be read by anyone from a browser", async () => {
  for (const ctx of [as("kofi"), as("aya"), as("mod", "admin")]) {
    await assertFails(getBytes(ref(ctx.storage(), `published/${PUBLISHED_ID}.pdf`)));
  }
});
