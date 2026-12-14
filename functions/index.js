const crypto = require("node:crypto");
const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { getStorage } = require("firebase-admin/storage");
const { setGlobalOptions } = require("firebase-functions/v2");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { onObjectFinalized } = require("firebase-functions/v2/storage");
const logger = require("firebase-functions/logger");
const { stampPdf, inspectPdf } = require("./stamp");

initializeApp();
const db = getFirestore();
const auth = getAuth();
const bucket = () => getStorage().bucket();

// Keep in step with js/firebase-config.js (FUNCTIONS_REGION).
setGlobalOptions({ region: "europe-west1", maxInstances: 10 });

const MAX_BYTES = 15 * 1024 * 1024;
const OPENS_PER_HOUR = 30;

const paths = {
  incoming: (uid, docId) => `incoming/${uid}/${docId}.pdf`,
  published: (docId) => `published/${docId}.pdf`,
  rejected: (docId) => `rejected/${docId}.pdf`,
};

function requireSignedIn(request) {
  if (!request.auth) throw new HttpsError("unauthenticated", "Connexion requise.");
  return request.auth;
}
function roleOf(authCtx) {
  return authCtx.token.role || "";
}
function requireModerator(request) {
  const a = requireSignedIn(request);
  if (!["moderator", "admin"].includes(roleOf(a))) {
    throw new HttpsError("permission-denied", "Réservé aux modérateurs.");
  }
  return a;
}
function requireDocId(data) {
  const docId = data && data.docId;
  if (typeof docId !== "string" || !/^[A-Za-z0-9]{20}$/.test(docId)) {
    throw new HttpsError("invalid-argument", "Document inconnu.");
  }
  return docId;
}
function readerTag(uid) {
  return crypto.createHash("sha256").update(uid).digest("hex").slice(0, 10);
}
async function moveFile(from, to) {
  const file = bucket().file(from);
  const [exists] = await file.exists();
  if (!exists) return false;
  // Rewrite the bytes as a fresh object instead of copying: a copy would carry
  // the upload's download token, which lets anyone holding it fetch the file
  // directly and bypass the rules.
  const [bytes] = await file.download();
  await bucket().file(to).save(bytes, { contentType: "application/pdf", resumable: false });
  await file.delete();
  return true;
}

// 1. Check each upload as it lands: a real, unencrypted PDF for a pending document.
exports.checkUpload = onObjectFinalized({ memory: "512MiB" }, async (event) => {
  const name = event.data.name || "";
  const m = name.match(/^incoming\/([^/]+)\/([A-Za-z0-9]{20})\.pdf$/);
  if (!m) return;
  const [, uid, docId] = m;
  const ref = db.doc(`documents/${docId}`);
  const snap = await ref.get();
  const file = bucket().file(name);

  if (!snap.exists || snap.get("authorUid") !== uid || snap.get("status") !== "pending") {
    logger.warn("Orphan upload removed", { name });
    await file.delete({ ignoreNotFound: true });
    return;
  }
  if (Number(event.data.size) > MAX_BYTES) {
    await moveFile(name, paths.rejected(docId));
    await ref.update({
      status: "rejected",
      rejectReason: "Fichier trop lourd (15 Mo maximum).",
      reviewedAt: FieldValue.serverTimestamp(),
    });
    return;
  }
  try {
    const [bytes] = await file.download();
    const pageCount = await inspectPdf(bytes);
    await ref.update({ pageCount, fileReady: true });
  } catch (err) {
    logger.info("Unreadable upload", { name, err: String(err) });
    await moveFile(name, paths.rejected(docId));
    await ref.update({
      status: "rejected",
      rejectReason: "Fichier illisible ou protégé par mot de passe. Déposez un PDF ordinaire.",
      reviewedAt: FieldValue.serverTimestamp(),
    });
  }
});

// 2. Moderation.
exports.publishDocument = onCall(async (request) => {
  const mod = requireModerator(request);
  const docId = requireDocId(request.data);
  const ref = db.doc(`documents/${docId}`);
  const snap = await ref.get();
  if (!snap.exists || snap.get("status") !== "pending") {
    throw new HttpsError("failed-precondition", "Ce document n'est plus en attente.");
  }
  if (!snap.get("fileReady")) {
    throw new HttpsError("failed-precondition", "Le fichier n'a pas encore été vérifié.");
  }
  const moved = await moveFile(paths.incoming(snap.get("authorUid"), docId), paths.published(docId));
  if (!moved) throw new HttpsError("not-found", "Fichier introuvable.");
  await ref.update({
    status: "published",
    publishedAt: FieldValue.serverTimestamp(),
    reviewedBy: mod.uid,
    reviewedAt: FieldValue.serverTimestamp(),
  });
  return { ok: true };
});

exports.rejectDocument = onCall(async (request) => {
  const mod = requireModerator(request);
  const docId = requireDocId(request.data);
  const reason = String((request.data && request.data.reason) || "").trim().slice(0, 500);
  if (reason.length < 3) throw new HttpsError("invalid-argument", "Indiquez une raison.");
  const ref = db.doc(`documents/${docId}`);
  const snap = await ref.get();
  if (!snap.exists || snap.get("status") !== "pending") {
    throw new HttpsError("failed-precondition", "Ce document n'est plus en attente.");
  }
  await moveFile(paths.incoming(snap.get("authorUid"), docId), paths.rejected(docId));
  await ref.update({
    status: "rejected",
    rejectReason: reason,
    reviewedBy: mod.uid,
    reviewedAt: FieldValue.serverTimestamp(),
  });
  return { ok: true };
});

// Withdrawal on request of the author or rights holder: the file leaves published/ at once.
exports.takeDownDocument = onCall(async (request) => {
  const mod = requireModerator(request);
  const docId = requireDocId(request.data);
  const reason = String((request.data && request.data.reason) || "").trim().slice(0, 500);
  const ref = db.doc(`documents/${docId}`);
  const snap = await ref.get();
  if (!snap.exists || snap.get("status") !== "published") {
    throw new HttpsError("failed-precondition", "Ce document n'est pas publié.");
  }
  await bucket().file(paths.published(docId)).delete({ ignoreNotFound: true });
  await ref.update({
    status: "removed",
    removedReason: reason,
    removedBy: mod.uid,
    removedAt: FieldValue.serverTimestamp(),
  });
  return { ok: true };
});

// 3. Reading: the only way a PDF reaches a browser, stamped with the reader's name.
exports.openDocument = onCall({ memory: "1GiB", timeoutSeconds: 120 }, async (request) => {
  const reader = requireSignedIn(request);
  const docId = requireDocId(request.data);

  const profile = await db.doc(`users/${reader.uid}`).get();
  if (!profile.exists) throw new HttpsError("failed-precondition", "Complétez votre profil d'abord.");
  const docSnap = await db.doc(`documents/${docId}`).get();
  if (!docSnap.exists || docSnap.get("status") !== "published") {
    throw new HttpsError("not-found", "Document indisponible.");
  }

  // Rate limit: OPENS_PER_HOUR per reader, in a rolling one-hour window.
  const limitRef = db.doc(`rateLimits/${reader.uid}`);
  await db.runTransaction(async (tx) => {
    const now = Date.now();
    const s = await tx.get(limitRef);
    const start = s.exists ? s.get("windowStart") : 0;
    const count = s.exists ? s.get("count") : 0;
    if (now - start > 3600_000) {
      tx.set(limitRef, { windowStart: now, count: 1 });
    } else if (count >= OPENS_PER_HOUR) {
      throw new HttpsError("resource-exhausted", "Trop de lectures en une heure. Réessayez plus tard.");
    } else {
      tx.update(limitRef, { count: count + 1 });
    }
  });

  const [bytes] = await bucket().file(paths.published(docId)).download();
  const tag = readerTag(reader.uid);
  const date = new Date().toLocaleDateString("fr-FR", { timeZone: "Africa/Abidjan" });
  const stamped = await stampPdf(bytes, { name: profile.get("displayName"), date, readerTag: tag });

  await db.doc(`readLog/${docId}/readers/${reader.uid}`).set(
    { readerTag: tag, lastOpenedAt: FieldValue.serverTimestamp(), opens: FieldValue.increment(1) },
    { merge: true },
  );
  return { pdf: Buffer.from(stamped).toString("base64") };
});

// 4. Accounts.
exports.setRole = onCall(async (request) => {
  const caller = requireSignedIn(request);
  if (roleOf(caller) !== "admin") throw new HttpsError("permission-denied", "Réservé à l'administrateur.");
  const email = String((request.data && request.data.email) || "").trim();
  const role = request.data && request.data.role;
  if (!["reader", "moderator", "admin"].includes(role)) throw new HttpsError("invalid-argument", "Rôle inconnu.");
  let user;
  try {
    user = await auth.getUserByEmail(email);
  } catch {
    throw new HttpsError("not-found", "Aucun compte avec cette adresse.");
  }
  if (user.uid === caller.uid && role !== "admin") {
    throw new HttpsError("failed-precondition", "Vous ne pouvez pas retirer votre propre rôle d'administrateur.");
  }
  await auth.setCustomUserClaims(user.uid, role === "reader" ? {} : { role });
  return { ok: true, uid: user.uid, role };
});

// Right to erasure. Published documents stay,
// signed with the stored author name; pending uploads are deleted.
exports.deleteMyAccount = onCall(async (request) => {
  const me = requireSignedIn(request);
  const pending = await db.collection("documents")
    .where("authorUid", "==", me.uid).where("status", "==", "pending").get();
  for (const d of pending.docs) {
    await bucket().file(paths.incoming(me.uid, d.id)).delete({ ignoreNotFound: true });
    await d.ref.delete();
  }
  await db.doc(`users/${me.uid}`).delete();
  await db.doc(`rateLimits/${me.uid}`).delete();
  await auth.deleteUser(me.uid);
  return { ok: true };
});

exports._test = { readerTag };
