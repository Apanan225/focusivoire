// FocusIvoire phone alerts: announces new subjects and a new problem of the week.
// Called every 10 minutes by the database (pg_cron, see migrations/…_alertes.sql) when something is new.
// Safe to call by anyone: it only sends what has not been announced yet, and marks it as announced.
import { createClient } from "jsr:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

// Public half of the signing key; the browser uses the same one (js/alertes.js).
export const VAPID_PUBLIC = "BCW0pbUyJ5SuOk0YxBzBEudkoY_Hpq4NKXd_n0EjlXKk37QjlfXPqJ60koTEm6p1pqOdSJ5PCqF7rLU5xw6-d7o";
const SITE = "https://focusivoire.github.io/";

type Doc = { id: string; title: string };
type Probleme = { id: string; titre: string };
type Message = { title: string; body: string; url: string; tag: string };

/** At most one notification for subjects and one for the problem, whatever the number of items. */
export function messages(docs: Doc[], problemes: Probleme[]): Message[] {
  const out: Message[] = [];
  if (problemes.length) {
    out.push({
      title: "🧩 Nouveau problème de la semaine",
      body: `${problemes[0].titre}. À vous de jouer !`,
      url: `${SITE}probleme.html`,
      tag: "probleme",
    });
  }
  if (docs.length === 1) {
    out.push({ title: "📄 Nouveau sujet sur FocusIvoire", body: docs[0].title, url: `${SITE}lire.html?doc=${docs[0].id}`, tag: "sujets" });
  } else if (docs.length > 1) {
    const names = docs.slice(0, 3).map((d) => d.title).join(", ");
    const more = docs.length > 3 ? `, et ${docs.length - 3} autre${docs.length > 4 ? "s" : ""}` : "";
    out.push({ title: `📄 ${docs.length} nouveaux sujets sur FocusIvoire`, body: names + more, url: `${SITE}bibliotheque.html`, tag: "sujets" });
  }
  return out;
}

if (import.meta.main) {
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  Deno.serve(async () => {
    try {
      const { data: key } = await admin.rpc("cle_alertes");
      if (!key) return Response.json({ error: "Clé d'envoi absente." }, { status: 500 });
      webpush.setVapidDetails(SITE, VAPID_PUBLIC, key);

      const { data: neuf, error } = await admin.rpc("alertes_a_envoyer");
      if (error) throw error;
      const list = messages(neuf.documents, neuf.problemes);
      if (!list.length) return Response.json({ sent: 0 });

      let sent = 0, page = 0;
      const dead: string[] = [];
      for (;;) {
        const { data: subs, error: e2 } = await admin.from("abonnements_push")
          .select("endpoint, p256dh, auth").order("endpoint").range(page * 500, page * 500 + 499);
        if (e2) throw e2;
        if (!subs?.length) break;
        await Promise.all(subs.map(async (s) => {
          const sub = { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } };
          for (const m of list) {
            try {
              await webpush.sendNotification(sub, JSON.stringify(m), { TTL: 3 * 24 * 3600, urgency: "normal", topic: m.tag });
              sent++;
            } catch (err) {
              const code = (err as { statusCode?: number }).statusCode;
              // 404/410: the browser dropped the address (app removed, alerts turned off).
              if (code === 404 || code === 410) { dead.push(s.endpoint); return; }
              console.error("push", code, String(err).slice(0, 200));
            }
          }
        }));
        if (subs.length < 500) break;
        page++;
      }
      for (let i = 0; i < dead.length; i += 200) {
        await admin.from("abonnements_push").delete().in("endpoint", dead.slice(i, i + 200));
      }
      return Response.json({ sent, gone: dead.length });
    } catch (err) {
      console.error(err);
      return Response.json({ error: "Erreur du serveur." }, { status: 500 });
    }
  });
}
