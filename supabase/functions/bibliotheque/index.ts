// FocusIvoire library server: one function, several actions.
//   check     the author confirms an upload; the PDF is verified
//   publish / reject / takedown   moderators only
//   open      returns the PDF stamped with the reader's name (the only way to read)
//   set-role  admin only
//   delete-account
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { inspectPdf, stampPdf } from "./stamp.ts";

const MAX_BYTES = 10 * 1024 * 1024;
const OPENS_PER_HOUR = 30;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

class Refused extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const admin: SupabaseClient = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

type Profile = { id: string; display_name: string; role: string; email: string };
type Doc = { id: string; author_id: string | null; status: string; file_ready: boolean };

async function caller(req: Request): Promise<{ id: string; profile: Profile | null }> {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer /, "");
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) throw new Refused(401, "Connexion requise.");
  const { data: profile } = await admin.from("profiles").select("id, display_name, role, email")
    .eq("id", data.user.id).maybeSingle();
  return { id: data.user.id, profile };
}

function requireModerator(profile: Profile | null) {
  if (!profile || !["moderator", "admin"].includes(profile.role)) {
    throw new Refused(403, "Réservé aux modérateurs.");
  }
}

function docIdOf(body: Record<string, unknown>): string {
  const id = String(body.docId || "");
  if (!ID.test(id)) throw new Refused(400, "Document inconnu.");
  return id;
}

async function getDoc(id: string): Promise<Doc | null> {
  const { data } = await admin.from("documents").select("id, author_id, status, file_ready").eq("id", id).maybeSingle();
  return data;
}

async function update(id: string, fields: Record<string, unknown>) {
  const { error } = await admin.from("documents").update(fields).eq("id", id);
  if (error) throw error;
}

async function download(bucket: string, path: string): Promise<Uint8Array | null> {
  const { data, error } = await admin.storage.from(bucket).download(path);
  if (error || !data) return null;
  return new Uint8Array(await data.arrayBuffer());
}

async function move(fromBucket: string, fromPath: string, toBucket: string, toPath: string): Promise<boolean> {
  const bytes = await download(fromBucket, fromPath);
  if (!bytes) return false;
  const { error } = await admin.storage.from(toBucket).upload(toPath, bytes, {
    contentType: "application/pdf",
    upsert: true,
  });
  if (error) throw error;
  await admin.storage.from(fromBucket).remove([fromPath]);
  return true;
}

async function readerTag(uid: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(uid));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 10);
}

const incoming = (doc: Doc) => `${doc.author_id}/${doc.id}.pdf`;
const now = () => new Date().toISOString();

async function handle(req: Request): Promise<Response> {
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const me = await caller(req);

  switch (body.action) {
    case "check": {
      const id = docIdOf(body);
      const doc = await getDoc(id);
      if (!doc || doc.author_id !== me.id || doc.status !== "pending") throw new Refused(404, "Document inconnu.");
      const bytes = await download("incoming", incoming(doc));
      if (!bytes) throw new Refused(404, "Fichier introuvable.");
      const reject = async (reason: string) => {
        await move("incoming", incoming(doc), "rejected", `${id}.pdf`);
        await update(id, { status: "rejected", reject_reason: reason, reviewed_at: now() });
        return json({ ok: false, reason });
      };
      if (bytes.length > MAX_BYTES) return await reject("Fichier trop lourd (10 Mo maximum).");
      try {
        const pages = await inspectPdf(bytes);
        await update(id, { page_count: pages, file_ready: true });
        return json({ ok: true, pages });
      } catch {
        return await reject("Fichier illisible ou protégé par mot de passe. Déposez un PDF ordinaire.");
      }
    }

    case "publish": {
      requireModerator(me.profile);
      const id = docIdOf(body);
      const doc = await getDoc(id);
      if (!doc || doc.status !== "pending") throw new Refused(409, "Ce document n'est plus en attente.");
      if (!doc.file_ready) throw new Refused(409, "Le fichier n'a pas encore été vérifié.");
      if (!await move("incoming", incoming(doc), "published", `${id}.pdf`)) {
        throw new Refused(404, "Fichier introuvable.");
      }
      await update(id, { status: "published", published_at: now(), reviewed_by: me.id, reviewed_at: now() });
      return json({ ok: true });
    }

    case "reject": {
      requireModerator(me.profile);
      const id = docIdOf(body);
      const reason = String(body.reason || "").trim().slice(0, 500);
      if (reason.length < 3) throw new Refused(400, "Indiquez une raison.");
      const doc = await getDoc(id);
      if (!doc || doc.status !== "pending") throw new Refused(409, "Ce document n'est plus en attente.");
      await move("incoming", incoming(doc), "rejected", `${id}.pdf`);
      await update(id, { status: "rejected", reject_reason: reason, reviewed_by: me.id, reviewed_at: now() });
      return json({ ok: true });
    }

    // Withdrawal on request of the author or rights holder: the file leaves published/ at once.
    case "takedown": {
      requireModerator(me.profile);
      const id = docIdOf(body);
      const doc = await getDoc(id);
      if (!doc || doc.status !== "published") throw new Refused(409, "Ce document n'est pas publié.");
      await admin.storage.from("published").remove([`${id}.pdf`]);
      await update(id, {
        status: "removed",
        removed_reason: String(body.reason || "").trim().slice(0, 500),
        reviewed_by: me.id,
        reviewed_at: now(),
      });
      return json({ ok: true });
    }

    case "open": {
      if (!me.profile) throw new Refused(412, "Complétez votre profil d'abord.");
      const id = docIdOf(body);
      const doc = await getDoc(id);
      if (!doc || doc.status !== "published") throw new Refused(404, "Document indisponible.");
      const { data: allowed, error } = await admin.rpc("take_read_slot", { reader: me.id, max_per_hour: OPENS_PER_HOUR });
      if (error) throw error;
      if (!allowed) throw new Refused(429, "Trop de lectures en une heure. Réessayez plus tard.");
      const bytes = await download("published", `${id}.pdf`);
      if (!bytes) throw new Refused(404, "Document indisponible.");
      const tag = await readerTag(me.id);
      const date = new Date().toLocaleDateString("fr-FR", { timeZone: "Africa/Abidjan" });
      const stamped = await stampPdf(bytes, { name: me.profile.display_name, date, readerTag: tag });
      await admin.rpc("log_read", { doc: id, reader: me.id, tag });
      return new Response(stamped, {
        headers: { ...CORS, "Content-Type": "application/pdf", "Cache-Control": "no-store" },
      });
    }

    case "set-role": {
      if (me.profile?.role !== "admin") throw new Refused(403, "Réservé à l'administrateur.");
      const email = String(body.email || "").trim().toLowerCase();
      const role = String(body.role || "");
      if (!["reader", "moderator", "admin"].includes(role)) throw new Refused(400, "Rôle inconnu.");
      const { data: target } = await admin.from("profiles").select("id").ilike("email", email).maybeSingle();
      if (!target) throw new Refused(404, "Aucun compte avec cette adresse. La personne doit d'abord se connecter une fois.");
      if (target.id === me.id && role !== "admin") {
        throw new Refused(409, "Vous ne pouvez pas retirer votre propre rôle d'administrateur.");
      }
      const { error } = await admin.from("profiles").update({ role }).eq("id", target.id);
      if (error) throw error;
      return json({ ok: true });
    }

    // Right to erasure. Published documents stay, signed with the stored author name.
    case "delete-account": {
      const { data: pending } = await admin.from("documents").select("id")
        .eq("author_id", me.id).eq("status", "pending");
      for (const d of pending || []) {
        await admin.storage.from("incoming").remove([`${me.id}/${d.id}.pdf`]);
        await admin.from("documents").delete().eq("id", d.id);
      }
      // Problem-of-the-week solutions: the files here, the rows follow the profile by cascade.
      const { data: sols } = await admin.storage.from("solutions").list(me.id, { limit: 1000 });
      if (sols?.length) await admin.storage.from("solutions").remove(sols.map((f) => `${me.id}/${f.name}`));
      const { error } = await admin.auth.admin.deleteUser(me.id); // profile follows by cascade
      if (error) throw error;
      return json({ ok: true });
    }

    default:
      throw new Refused(400, "Action inconnue.");
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    return await handle(req);
  } catch (err) {
    if (err instanceof Refused) return json({ error: err.message }, err.status);
    console.error(err);
    return json({ error: "Erreur du serveur. Réessayez." }, 500);
  }
});
