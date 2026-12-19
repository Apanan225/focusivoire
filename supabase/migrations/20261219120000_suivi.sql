-- Personal follow-up in "Mon compte": favourites, a to-do list, subjects worked on,
-- and a streak of days in a row spent revising.
--
-- suivi: one row per member and document they keep track of. Members read their own rows;
-- writing goes through suivre() only, which checks the document is published.
-- activite: one row per member and day with some revision (a subject opened, or marked as
-- worked). Filled by a trigger on read_log and by suivre(); read through ma_serie() only.
-- Days are counted in Abidjan time. Both tables follow the profile on account deletion.

-- ---------------------------------------------------------------- follow-up

create table public.suivi (
  user_id uuid not null references public.profiles (id) on delete cascade,
  document_id uuid not null references public.documents (id) on delete cascade,
  favori boolean not null default false,
  a_faire boolean not null default false,
  travaille_le timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, document_id)
);
create index suivi_document on public.suivi (document_id);

revoke all on public.suivi from anon, authenticated;
grant select on public.suivi to authenticated;
grant select, insert, update, delete on public.suivi to service_role;
alter table public.suivi enable row level security;

create policy "suivi: read your own" on public.suivi
  for select to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------- days of revision

create table public.activite (
  user_id uuid not null references public.profiles (id) on delete cascade,
  jour date not null,
  primary key (user_id, jour)
);

-- No policies and no grants: browsers go through ma_serie() only.
revoke all on public.activite from anon, authenticated;
grant select, insert, update, delete on public.activite to service_role;
alter table public.activite enable row level security;

create function public.aujourdhui() returns date
language sql stable set search_path = '' as $$
  select (now() at time zone 'Africa/Abidjan')::date;
$$;

-- Every opening (counted by the server in read_log) marks the day as active.
create function public.read_log_to_activite() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.activite (user_id, jour) values (new.reader_id, public.aujourdhui())
    on conflict do nothing;
  return null;
end;
$$;
revoke execute on function public.read_log_to_activite() from public, anon, authenticated;

create trigger read_log_activite after insert or update of opens on public.read_log
  for each row execute function public.read_log_to_activite();

-- What is already known: the last day each member opened each subject.
insert into public.activite (user_id, jour)
  select distinct reader_id, (last_opened_at at time zone 'Africa/Abidjan')::date from public.read_log
  on conflict do nothing;

-- ---------------------------------------------------------------- functions

-- Turns one mark on or off for a published document: quoi is 'favori', 'a_faire' or 'travaille'.
-- Marking a subject as worked takes it off the to-do list and counts the day as active.
-- Returns the row (all marks off when the member no longer follows the document).
create function public.suivre(doc uuid, quoi text, oui boolean) returns public.suivi
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  r public.suivi;
begin
  if me is null or (select public.my_display_name()) is null then
    raise exception 'Complétez votre profil d''abord.' using errcode = '42501';
  end if;
  if quoi is null or quoi not in ('favori', 'a_faire', 'travaille') or oui is null then
    raise exception 'Action inconnue.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.documents where id = doc and status = 'published') then
    raise exception 'Document indisponible.' using errcode = 'P0002';
  end if;

  insert into public.suivi (user_id, document_id) values (me, doc) on conflict do nothing;
  update public.suivi s set
    favori = case when quoi = 'favori' then oui else s.favori end,
    a_faire = case when quoi = 'a_faire' then oui when quoi = 'travaille' and oui then false else s.a_faire end,
    travaille_le = case when quoi <> 'travaille' then s.travaille_le
                        when oui then coalesce(s.travaille_le, now()) end,
    updated_at = now()
  where s.user_id = me and s.document_id = doc
  returning * into r;

  if quoi = 'travaille' and oui then
    insert into public.activite (user_id, jour) values (me, public.aujourdhui()) on conflict do nothing;
  end if;
  if not r.favori and not r.a_faire and r.travaille_le is null then
    delete from public.suivi s where s.user_id = me and s.document_id = doc;
  end if;
  return r;
end;
$$;
revoke execute on function public.suivre(uuid, text, boolean) from public, anon;
grant execute on function public.suivre(uuid, text, boolean) to authenticated;

-- Current streak (days in a row ending today or yesterday), best streak,
-- and the active days of the last 4 weeks.
create function public.ma_serie() returns table (actuelle int, record int, jours date[])
language sql stable security definer set search_path = '' as $$
  with d as (
    select jour from public.activite where user_id = (select auth.uid())
  ), runs as (
    select max(jour) as fin, count(*)::int as n
    from (select jour, jour - (row_number() over (order by jour))::int as grp from d) g
    group by grp
  )
  select
    coalesce((select r.n from runs r where r.fin >= public.aujourdhui() - 1 order by r.fin desc limit 1), 0),
    coalesce((select max(r.n) from runs r), 0),
    coalesce((select array_agg(d.jour order by d.jour) from d where d.jour > public.aujourdhui() - 28), '{}');
$$;
revoke execute on function public.ma_serie() from public, anon;
grant execute on function public.ma_serie() to authenticated;

-- The published subjects you opened most recently (from read_log, which browsers cannot read).
create function public.mes_recents(nb int default 6)
returns table (document_id uuid, title text, level text, subject text, kind text, year int, last_opened_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select d.id, d.title, d.level, d.subject, d.kind, d.year, r.last_opened_at
  from public.read_log r
  join public.documents d on d.id = r.document_id and d.status = 'published'
  where r.reader_id = (select auth.uid())
  order by r.last_opened_at desc
  limit least(greatest(coalesce(nb, 6), 1), 20);
$$;
revoke execute on function public.mes_recents(int) from public, anon;
grant execute on function public.mes_recents(int) to authenticated;
