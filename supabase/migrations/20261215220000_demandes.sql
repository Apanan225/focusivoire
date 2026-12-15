-- "Demander un sujet": a member says which subject they are looking for (ex. BAC D 2019,
-- Terminale, maths), other members can say "moi aussi" and are invited to upload it.
--
-- A request is answered when a document uploaded "for" it (documents.demande_id) is
-- published: a trigger marks it found and links the document. Browsers never touch the
-- tables directly, only the functions below. Members only, like the rest of the library.

create table public.demandes (
  id uuid primary key default gen_random_uuid(),
  level text not null check (level in ('lycee', 'concours', 'prepa', 'universite')),
  classe text not null check (char_length(classe) between 1 and 40),
  subject text not null check (char_length(subject) between 1 and 40),
  kind text not null check (kind in ('devoir', 'examen', 'cours', 'corrige')),
  year int check (year between 1990 and 2100),
  details text not null default '' check (char_length(details) <= 200),
  author_id uuid not null references public.profiles (id) on delete cascade,
  statut text not null default 'ouverte' check (statut in ('ouverte', 'trouvee', 'retiree')),
  document_id uuid references public.documents (id) on delete set null,
  created_at timestamptz not null default now(),
  trouvee_at timestamptz
);
create index demandes_open on public.demandes (statut, created_at desc);
create index demandes_author on public.demandes (author_id, statut);

create table public.demande_soutiens (
  demande_id uuid not null references public.demandes (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (demande_id, user_id)
);
create index demande_soutiens_user on public.demande_soutiens (user_id);

revoke all on public.demandes, public.demande_soutiens from anon, authenticated;
alter table public.demandes enable row level security;
alter table public.demande_soutiens enable row level security;
grant select, insert, update, delete on public.demandes, public.demande_soutiens to service_role;

-- The upload form can say which request a document answers.
alter table public.documents add column demande_id uuid references public.demandes (id) on delete set null;
grant insert (demande_id) on public.documents to authenticated;

-- ---------------------------------------------------------------- found when published

create function public.demande_trouvee() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.demandes
     set statut = 'trouvee', document_id = new.id, trouvee_at = now()
   where id = new.demande_id and statut = 'ouverte';
  return null;
end;
$$;
revoke execute on function public.demande_trouvee() from public, anon, authenticated;

create trigger documents_demande_trouvee after insert or update of status on public.documents
  for each row when (new.status = 'published' and new.demande_id is not null)
  execute function public.demande_trouvee();

-- ---------------------------------------------------------------- reading

-- Open requests (most wanted first), then those found in the last 30 days.
-- Shows the requester's display name, never their e-mail.
create function public.demandes_liste()
returns table (
  id uuid, level text, classe text, subject text, kind text, year int, details text,
  auteur text, statut text, document_id uuid, created_at timestamptz, trouvee_at timestamptz,
  soutiens int, moi_aussi boolean, mienne boolean
)
language sql stable security definer set search_path = '' as $$
  select d.id, d.level, d.classe, d.subject, d.kind, d.year, d.details,
         p.display_name, d.statut,
         case when x.status = 'published' then d.document_id end,
         d.created_at, d.trouvee_at,
         (select count(*)::int from public.demande_soutiens s where s.demande_id = d.id),
         exists (select 1 from public.demande_soutiens s where s.demande_id = d.id and s.user_id = (select auth.uid())),
         d.author_id = (select auth.uid())
    from public.demandes d
    join public.profiles p on p.id = d.author_id
    left join public.documents x on x.id = d.document_id
   where (select public.my_display_name()) is not null
     and (d.statut = 'ouverte' or (d.statut = 'trouvee' and d.trouvee_at > now() - interval '30 days'))
   order by d.statut = 'ouverte' desc,
            case when d.statut = 'ouverte' then
              (select count(*) from public.demande_soutiens s where s.demande_id = d.id) end desc nulls last,
            coalesce(d.trouvee_at, d.created_at) desc
   limit 200;
$$;
revoke execute on function public.demandes_liste() from public, anon;
grant execute on function public.demandes_liste() to authenticated;

-- ---------------------------------------------------------------- writing

-- Ask for a subject. If the same request is already open, you join it ("moi aussi")
-- instead of creating a duplicate. At most 5 open requests per member.
create function public.demander(level text, classe text, subject text, kind text, year int, details text default '')
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  existing uuid;
  new_id uuid;
begin
  if me is null or (select public.my_display_name()) is null then
    raise exception 'Complétez votre profil d''abord.' using errcode = '42501';
  end if;
  details := btrim(coalesce(details, ''));
  if char_length(details) > 200 then
    raise exception 'Précisions : 200 caractères au maximum.' using errcode = '22023';
  end if;
  select d.id into existing from public.demandes d
   where d.statut = 'ouverte' and d.level = demander.level and d.classe = demander.classe
     and d.subject = demander.subject and d.kind = demander.kind
     and d.year is not distinct from demander.year
   order by d.created_at limit 1;
  if existing is not null then
    if not exists (select 1 from public.demandes where id = existing and author_id = me) then
      insert into public.demande_soutiens (demande_id, user_id) values (existing, me) on conflict do nothing;
    end if;
    return existing;
  end if;
  if (select count(*) from public.demandes where author_id = me and statut = 'ouverte') >= 5 then
    raise exception 'Vous avez déjà 5 demandes en cours. Retirez-en une ou attendez qu''elles soient trouvées.'
      using errcode = '42501';
  end if;
  insert into public.demandes (level, classe, subject, kind, year, details, author_id)
  values (level, classe, subject, kind, year, details, me)
  returning id into new_id;
  return new_id;
exception
  when check_violation then
    raise exception 'Demande incomplète ou invalide.' using errcode = '22023';
end;
$$;
revoke execute on function public.demander(text, text, text, text, int, text) from public, anon;
grant execute on function public.demander(text, text, text, text, int, text) to authenticated;

-- "Moi aussi" (oui = true) or take it back (oui = false). Returns the new count.
create function public.soutenir_demande(demande uuid, oui boolean)
returns int
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  d public.demandes;
begin
  if me is null or (select public.my_display_name()) is null then
    raise exception 'Complétez votre profil d''abord.' using errcode = '42501';
  end if;
  select * into d from public.demandes where id = demande;
  if not found or d.statut <> 'ouverte' then
    raise exception 'Cette demande n''est plus ouverte.' using errcode = 'P0002';
  end if;
  if d.author_id = me then
    raise exception 'C''est votre propre demande.' using errcode = '42501';
  end if;
  if oui then
    insert into public.demande_soutiens (demande_id, user_id) values (demande, me) on conflict do nothing;
  else
    delete from public.demande_soutiens where demande_id = demande and user_id = me;
  end if;
  return (select count(*)::int from public.demande_soutiens where demande_id = demande);
end;
$$;
revoke execute on function public.soutenir_demande(uuid, boolean) from public, anon;
grant execute on function public.soutenir_demande(uuid, boolean) to authenticated;

-- The requester, or a moderator, withdraws an open request (found it elsewhere, spam…).
create function public.retirer_demande(demande uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.demandes set statut = 'retiree'
   where id = demande and statut = 'ouverte'
     and (author_id = (select auth.uid()) or (select public.is_moderator()));
  if not found then
    raise exception 'Action non autorisée.' using errcode = '42501';
  end if;
end;
$$;
revoke execute on function public.retirer_demande(uuid) from public, anon;
grant execute on function public.retirer_demande(uuid) to authenticated;

-- For the upload form: the open request being answered, or nothing.
create function public.demande_ouverte(demande uuid)
returns table (id uuid, level text, classe text, subject text, kind text, year int, details text)
language sql stable security definer set search_path = '' as $$
  select d.id, d.level, d.classe, d.subject, d.kind, d.year, d.details
    from public.demandes d
   where d.id = demande and d.statut = 'ouverte' and (select public.my_display_name()) is not null;
$$;
revoke execute on function public.demande_ouverte(uuid) from public, anon;
grant execute on function public.demande_ouverte(uuid) to authenticated;
