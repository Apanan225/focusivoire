// Subjects a member has opened are kept on the device, so they stay readable without data.
// Each copy is the member's own watermarked PDF. Signing out deletes them all.
const STORE = "focusivoire-sujets";
const pdfKey = (id) => `/hors-ligne/${id}.pdf`;
const metaKey = (id) => `/hors-ligne/${id}.json`;
const ok = () => "caches" in self;

/** Keeps a copy of a subject: the PDF bytes and what the list shows about it. */
export async function saveCopy(id, userId, meta, blob) {
  if (!ok()) return;
  try {
    const cache = await caches.open(STORE);
    await cache.put(pdfKey(id), new Response(blob, { headers: { "Content-Type": "application/pdf" } }));
    const info = { id, userId, title: meta.title, line: meta.line, savedAt: new Date().toISOString() };
    await cache.put(metaKey(id), new Response(JSON.stringify(info), { headers: { "Content-Type": "application/json" } }));
  } catch {
    // Storage full or blocked (private browsing): reading online still works.
  }
}

/** The saved copy of a subject, or null: { info, blob }. */
export async function getCopy(id) {
  if (!ok()) return null;
  try {
    const cache = await caches.open(STORE);
    const [m, p] = await Promise.all([cache.match(metaKey(id)), cache.match(pdfKey(id))]);
    return m && p ? { info: await m.json(), blob: await p.blob() } : null;
  } catch {
    return null;
  }
}

/** Every saved subject, newest first. */
export async function listCopies() {
  if (!ok()) return [];
  try {
    const cache = await caches.open(STORE);
    const keys = (await cache.keys()).filter((r) => r.url.endsWith(".json"));
    const infos = await Promise.all(keys.map(async (r) => (await cache.match(r)).json()));
    return infos.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  } catch {
    return [];
  }
}

export async function deleteCopy(id) {
  if (!ok()) return;
  const cache = await caches.open(STORE);
  await Promise.all([cache.delete(pdfKey(id)), cache.delete(metaKey(id))]);
}

/** Removes every saved subject (on sign-out, or when another member signs in on this phone). */
export async function clearCopies() {
  if (ok()) await caches.delete(STORE).catch(() => {});
}
