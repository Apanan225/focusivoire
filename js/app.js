// Shared setup for the library pages: Supabase client, sign-in guards, small helpers.
import { createClient } from "./vendor/supabase.js"; // @supabase/supabase-js 2.120.0, bundled into one file
import { SUPABASE_URL, SUPABASE_KEY } from "./supabase-config.js";
import { clearCopies, listCopies } from "./offline.js";

// On localhost the pages talk to a local Supabase (`supabase start`), with its fixed demo key.
export const LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname);
const url = LOCAL ? "http://127.0.0.1:54321" : SUPABASE_URL;
const key = LOCAL
  ? "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0"
  : SUPABASE_KEY;

export const sb = createClient(url, key, {
  auth: { flowType: "pkce", detectSessionInUrl: true, persistSession: true },
});

/** The library's server function: check, publish, reject, takedown, open, set-role, delete-account. */
export async function call(action, params = {}) {
  const { data, error } = await sb.functions.invoke("bibliotheque", { body: { action, ...params } });
  if (error) {
    const body = await error.context?.json?.().catch(() => null);
    const err = new Error(body?.error || "Une erreur est survenue. Réessayez.");
    err.fromServer = Boolean(body?.error);
    throw err;
  }
  return data;
}

/** The signed-in user, or null. Also finishes a sign-in coming back from Google or an e-mail link. */
export async function currentUser() {
  const { data } = await sb.auth.getSession();
  return data.session?.user ?? null;
}

export async function getProfile(user) {
  if (!user) return null;
  const { data, error } = await sb.from("profiles").select("*").eq("id", user.id).maybeSingle();
  if (error) throw error; // no network: not the same as "no profile yet"
  return data;
}

const here = () => location.pathname.split("/").pop() + location.search;
const never = () => new Promise(() => {}); // the page is navigating away

/** Sends signed-out visitors to the sign-in page, then back here. */
export async function requireUser() {
  if (!navigator.onLine) {
    // Without data only the subjects kept on the phone can be read.
    location.replace("hors-ligne.html");
    return never();
  }
  const user = await currentUser();
  if (!user) {
    location.replace(`connexion.html?next=${encodeURIComponent(here())}`);
    return never();
  }
  return user;
}

/** Same, and also makes sure the profile (name, school, level) exists. */
export async function requireProfile() {
  const user = await requireUser();
  const profile = await getProfile(user);
  if (!profile) {
    location.replace(`compte.html?next=${encodeURIComponent(here())}`);
    return never();
  }
  return { user, profile, role: profile.role, isMod: ["moderator", "admin"].includes(profile.role) };
}

export function safeNext(raw, fallback = "bibliotheque.html") {
  // Only same-site relative pages, never another host.
  return raw && /^[a-z-]+\.html(\?[^#]*)?$/.test(raw) ? raw : fallback;
}

export async function logout() {
  await clearCopies(); // shared phones: the next person does not see this member's subjects
  await sb.auth.signOut();
  location.href = "index.html";
}

/** Fills the nav links that depend on sign-in state. */
async function setupNav() {
  const user = await currentUser();
  const account = document.getElementById("nav-account");
  const mod = document.getElementById("nav-moderation");
  if (account) {
    account.textContent = user ? "Mon compte" : "Connexion";
    account.href = user ? "compte.html" : "connexion.html";
  }
  if (user && (await listCopies()).some((c) => c.userId !== user.id)) await clearCopies();
  if (mod && user) mod.hidden = !["moderator", "admin"].includes((await getProfile(user).catch(() => null))?.role);
}

/** On a phone the menu scrolls sideways: bring the current page's link into view. */
function showCurrentNavLink() {
  const nav = document.querySelector("header nav");
  const current = nav?.querySelector('a[aria-current="page"]');
  if (!nav || !current || nav.scrollWidth <= nav.clientWidth) return;
  const offset = current.getBoundingClientRect().left - nav.getBoundingClientRect().left;
  nav.scrollLeft += offset - (nav.clientWidth - current.offsetWidth) / 2;
}

export function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]);
}

export function formatDate(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
}

/** Turns an error into a sentence a reader understands. */
export function errorText(err) {
  if (err?.fromServer) return err.message;
  const msg = String(err?.message || "");
  if (/rate limit|too many/i.test(msg)) return "Trop de demandes. Patientez quelques minutes.";
  if (/invalid.*email|email.*invalid/i.test(msg)) return "Adresse e-mail invalide.";
  if (/fetch|network/i.test(msg)) return "Connexion au serveur impossible. Vérifiez votre réseau.";
  if (/row-level security|permission|not allowed|unauthorized/i.test(msg)) return "Action non autorisée.";
  if (/exceeded the maximum allowed size|payload too large/i.test(msg)) return "Le fichier dépasse 10 Mo.";
  return "Une erreur est survenue. Réessayez.";
}

showCurrentNavLink();
setupNav().finally(showCurrentNavLink);
