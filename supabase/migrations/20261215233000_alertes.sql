-- Phone alerts: a notification when new subjects are published or a new problem of the week starts.
-- Browsers that accept alerts leave a Web Push address here. Every 10 minutes, if something is new,
-- the database calls the Edge Function "alertes", which sends one notification to each address.

create extension if not exists pg_net;
create extension if not exists pg_cron;

-- ---------------------------------------------------------------- addresses

create table public.abonnements_push (
  endpoint text primary key check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  p256dh text not null check (char_length(p256dh) between 40 and 200),
  auth text not null check (char_length(auth) between 10 and 100),
  user_id uuid references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.abonnements_push enable row level security;
revoke all on public.abonnements_push from anon, authenticated;
grant select, insert, update, delete on public.abonnements_push to service_role;

-- Anyone (signed in or not) can turn alerts on or off for their own browser.
create function public.sabonner_alertes(endpoint text, p256dh text, auth_key text)
returns void
language sql volatile security definer set search_path = '' as $$
  insert into public.abonnements_push (endpoint, p256dh, auth, user_id)
  values (endpoint, p256dh, auth_key, auth.uid())
  on conflict (endpoint) do update
    set p256dh = excluded.p256dh, auth = excluded.auth,
        user_id = coalesce(excluded.user_id, public.abonnements_push.user_id);
$$;

create function public.desabonner_alertes(endpoint text)
returns void
language sql volatile security definer set search_path = '' as $$
  delete from public.abonnements_push a where a.endpoint = desabonner_alertes.endpoint;
$$;

revoke execute on function public.sabonner_alertes(text, text, text), public.desabonner_alertes(text) from public;
grant execute on function public.sabonner_alertes(text, text, text), public.desabonner_alertes(text) to anon, authenticated;

-- ---------------------------------------------------------------- what is new

-- One row: everything published (or started) after "depuis" has not been announced yet.
create table public.alertes_etat (
  id int primary key default 1 check (id = 1),
  depuis timestamptz not null default now()
);
insert into public.alertes_etat default values;
alter table public.alertes_etat enable row level security;
revoke all on public.alertes_etat from anon, authenticated;
grant select, update on public.alertes_etat to service_role;

create function public.alertes_en_attente()
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
      select 1 from public.documents d, public.alertes_etat e
      where d.status = 'published' and d.published_at > e.depuis and d.published_at <= now())
    or exists (
      select 1 from public.problemes p, public.alertes_etat e
      where p.debut > e.depuis and p.debut <= now());
$$;

-- Hands over what is new and marks it as announced, in one step (two runs never send twice).
create function public.alertes_a_envoyer()
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  avant timestamptz;
  maintenant timestamptz := now();
  docs jsonb;
  probs jsonb;
begin
  select depuis into avant from public.alertes_etat where id = 1 for update;
  select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'title', d.title) order by d.published_at desc), '[]')
    into docs
    from public.documents d
    where d.status = 'published' and d.published_at > avant and d.published_at <= maintenant;
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'titre', p.titre) order by p.debut desc), '[]')
    into probs
    from public.problemes p
    where p.debut > avant and p.debut <= maintenant;
  update public.alertes_etat set depuis = maintenant where id = 1;
  return jsonb_build_object('documents', docs, 'problemes', probs);
end;
$$;

-- The key that signs the notifications lives in Vault (name: vapid_private_key), never in git.
create function public.cle_alertes()
returns text
language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'vapid_private_key' limit 1;
$$;

revoke execute on function public.alertes_en_attente(), public.alertes_a_envoyer(), public.cle_alertes() from public, anon, authenticated;
grant execute on function public.alertes_en_attente(), public.alertes_a_envoyer(), public.cle_alertes() to service_role;

-- ---------------------------------------------------------------- every 10 minutes

-- Calls the Edge Function only when there is something to announce.
create function public.lancer_alertes()
returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if public.alertes_en_attente() then
    perform net.http_post(
      url := 'https://myvlcfeltesdfvmfavot.supabase.co/functions/v1/alertes',
      body := '{}'::jsonb,
      headers := '{"Content-Type": "application/json"}'::jsonb,
      timeout_milliseconds := 60000
    );
  end if;
end;
$$;
revoke execute on function public.lancer_alertes() from public, anon, authenticated;

select cron.schedule('alertes', '*/10 * * * *', 'select public.lancer_alertes()');
