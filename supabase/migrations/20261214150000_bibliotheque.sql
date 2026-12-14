-- FocusIvoire library: profiles, documents, file buckets and their security rules.
-- Browsers use the publishable key and are limited by the grants and RLS policies below.
-- Status changes (publish, reject, take down) and reading go through the
-- "bibliotheque" Edge Function, which uses the service role.

-- ---------------------------------------------------------------- tables

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 2 and 60),
  email text not null,
  school text not null default '' check (char_length(school) <= 120),
  level text not null check (level in ('lycee', 'prepa', 'universite')),
  role text not null default 'reader' check (role in ('reader', 'moderator', 'admin')),
  created_at timestamptz not null default now()
);

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 3 and 140),
  level text not null check (level in ('lycee', 'prepa', 'universite')),
  classe text not null check (char_length(classe) between 1 and 40),
  subject text not null check (char_length(subject) between 1 and 40),
  kind text not null check (kind in ('devoir', 'examen', 'cours', 'corrige')),
  year int not null check (year between 1990 and 2100),
  school text not null default '' check (char_length(school) <= 120),
  author_id uuid references public.profiles (id) on delete set null,
  author_name text not null,
  status text not null default 'pending' check (status in ('pending', 'published', 'rejected', 'removed')),
  rights_confirmed boolean not null check (rights_confirmed),
  file_ready boolean not null default false,
  page_count int,
  reject_reason text,
  removed_reason text,
  reviewed_by uuid,
  reviewed_at timestamptz,
  published_at timestamptz,
  created_at timestamptz not null default now()
);
create index documents_list on public.documents (status, level, subject, published_at desc);
create index documents_author on public.documents (author_id, created_at desc);
create index documents_queue on public.documents (status, created_at);

-- Who opened what: lets a leaked, stamped copy be traced back. Service role only.
create table public.read_log (
  document_id uuid not null references public.documents (id) on delete cascade,
  reader_id uuid not null references public.profiles (id) on delete cascade,
  reader_tag text not null,
  opens int not null default 0,
  last_opened_at timestamptz not null default now(),
  primary key (document_id, reader_id)
);

create table public.rate_limits (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  window_start timestamptz not null,
  count int not null
);

-- ---------------------------------------------------------------- helpers

create function public.is_moderator() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role in ('moderator', 'admin')
  );
$$;

create function public.my_display_name() returns text
language sql stable security definer set search_path = '' as $$
  select display_name from public.profiles where id = (select auth.uid());
$$;

-- Counts one opening; false once the reader passed max_per_hour in the current hour.
create function public.take_read_slot(reader uuid, max_per_hour int) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  r public.rate_limits;
begin
  select * into r from public.rate_limits where user_id = reader for update;
  if not found or r.window_start < now() - interval '1 hour' then
    insert into public.rate_limits (user_id, window_start, count) values (reader, now(), 1)
      on conflict (user_id) do update set window_start = now(), count = 1;
    return true;
  end if;
  if r.count >= max_per_hour then
    return false;
  end if;
  update public.rate_limits set count = count + 1 where user_id = reader;
  return true;
end;
$$;
revoke execute on function public.take_read_slot(uuid, int) from public, anon, authenticated;

create function public.log_read(doc uuid, reader uuid, tag text) returns void
language sql security definer set search_path = '' as $$
  insert into public.read_log (document_id, reader_id, reader_tag, opens, last_opened_at)
  values (doc, reader, tag, 1, now())
  on conflict (document_id, reader_id)
  do update set opens = public.read_log.opens + 1, last_opened_at = now();
$$;
revoke execute on function public.log_read(uuid, uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------- grants
-- Column grants decide which fields a browser may ever write; RLS decides which rows.

revoke all on public.profiles, public.documents, public.read_log, public.rate_limits from anon, authenticated;

grant select on public.profiles to authenticated;
grant insert (id, display_name, email, school, level) on public.profiles to authenticated;
grant update (display_name, school, level) on public.profiles to authenticated;

grant select on public.documents to authenticated;
grant insert (title, level, classe, subject, kind, year, school, author_id, author_name, rights_confirmed)
  on public.documents to authenticated;
grant update (title, level, classe, subject, kind, year, school) on public.documents to authenticated;

-- ---------------------------------------------------------------- row security

alter table public.profiles enable row level security;
alter table public.documents enable row level security;
alter table public.read_log enable row level security;
alter table public.rate_limits enable row level security;

create policy "profiles: read own, moderators read all" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select public.is_moderator()));

create policy "profiles: create own, real email" on public.profiles
  for insert to authenticated
  with check (id = (select auth.uid()) and email = (select auth.jwt() ->> 'email'));

create policy "profiles: edit own" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy "documents: published for members, own, or moderators" on public.documents
  for select to authenticated
  using (
    (status = 'published' and (select public.my_display_name()) is not null)
    or author_id = (select auth.uid())
    or (select public.is_moderator())
  );

create policy "documents: upload as yourself, pending" on public.documents
  for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and author_name = (select public.my_display_name())
    and status = 'pending'
    and file_ready = false
  );

create policy "documents: moderators correct metadata" on public.documents
  for update to authenticated
  using ((select public.is_moderator()))
  with check ((select public.is_moderator()));

-- read_log and rate_limits: no policies, so only the service role reaches them.

-- ---------------------------------------------------------------- file buckets

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('incoming', 'incoming', false, 10485760, array['application/pdf']),
  ('published', 'published', false, null, null),
  ('rejected', 'rejected', false, null, null);

-- incoming/<user id>/<document id>.pdf, only for your own pending document, never overwritten.
create policy "incoming: upload your own pending document" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'incoming'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.pdf$'
    and exists (
      select 1 from public.documents d
      where d.id::text = split_part(storage.filename(name), '.', 1)
        and d.author_id = (select auth.uid())
        and d.status = 'pending'
    )
  );

create policy "incoming: uploader and moderators can read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'incoming'
    and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_moderator()))
  );

-- published/ and rejected/: no policies, so no browser can read them.
