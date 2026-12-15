-- Member ratings (1 to 5 stars) and view counts on each document.
--
-- Views: the only counter stays public.read_log (one row per reader and document,
-- `opens` bumped by the server at each opening). A trigger copies its total onto
-- documents.vues so the library can show it and sort by it. Nothing else writes vues.
--
-- Ratings: one rating per member and document, changeable. Only through noter():
-- signed-in members with a profile, published documents, not their own upload,
-- and only after opening the document once. documents.notes_nb / notes_total are
-- kept up to date by a trigger; note_score is what "best rated" sorts on.

alter table public.documents
  add column vues int not null default 0,
  add column notes_nb int not null default 0,
  add column notes_total int not null default 0,
  -- Average pulled toward 3 stars by 3 imaginary votes, so one lone 5-star rating
  -- does not beat twenty 4-star ratings. Null while nobody has rated.
  add column note_score numeric generated always as (
    case when notes_nb > 0 then (notes_total + 9)::numeric / (notes_nb + 3) end
  ) stored;

create index documents_most_viewed on public.documents (vues desc) where status = 'published';
create index documents_best_rated on public.documents (note_score desc nulls last) where status = 'published';

-- ---------------------------------------------------------------- views

create function public.read_log_to_views() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.documents
     set vues = vues + new.opens - case when tg_op = 'UPDATE' then old.opens else 0 end
   where id = new.document_id;
  return null;
end;
$$;
revoke execute on function public.read_log_to_views() from public, anon, authenticated;

create trigger read_log_views after insert or update of opens on public.read_log
  for each row execute function public.read_log_to_views();

update public.documents d
   set vues = s.total
  from (select document_id, sum(opens)::int as total from public.read_log group by document_id) s
 where s.document_id = d.id;

-- ---------------------------------------------------------------- ratings

create table public.ratings (
  document_id uuid not null references public.documents (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  etoiles smallint not null check (etoiles between 1 and 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (document_id, user_id)
);
create index ratings_user on public.ratings (user_id);

-- No policies and no grants: browsers go through noter() and ma_note() only.
revoke all on public.ratings from anon, authenticated;
alter table public.ratings enable row level security;
grant select, insert, update, delete on public.ratings to service_role;

create function public.ratings_to_documents() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    update public.documents set notes_nb = notes_nb - 1, notes_total = notes_total - old.etoiles
     where id = old.document_id;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    update public.documents set notes_nb = notes_nb + 1, notes_total = notes_total + new.etoiles
     where id = new.document_id;
  end if;
  return null;
end;
$$;
revoke execute on function public.ratings_to_documents() from public, anon, authenticated;

create trigger ratings_totals after insert or update or delete on public.ratings
  for each row execute function public.ratings_to_documents();

-- Rate a document (or change your rating). Returns the new average and count.
create function public.noter(doc uuid, etoiles int)
returns table (moyenne numeric, nb int)
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  d public.documents;
begin
  if me is null or (select public.my_display_name()) is null then
    raise exception 'Complétez votre profil d''abord.' using errcode = '42501';
  end if;
  if etoiles is null or etoiles not between 1 and 5 then
    raise exception 'Choisissez entre 1 et 5 étoiles.' using errcode = '22023';
  end if;
  select * into d from public.documents where id = doc;
  if not found or d.status <> 'published' then
    raise exception 'Document indisponible.' using errcode = 'P0002';
  end if;
  if d.author_id = me then
    raise exception 'Vous ne pouvez pas noter votre propre document.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.read_log where document_id = doc and reader_id = me) then
    raise exception 'Ouvrez le document avant de le noter.' using errcode = '42501';
  end if;
  insert into public.ratings (document_id, user_id, etoiles) values (doc, me, etoiles)
    on conflict (document_id, user_id)
    do update set etoiles = excluded.etoiles, updated_at = now()
    where public.ratings.etoiles <> excluded.etoiles;
  return query
    select round(x.notes_total::numeric / nullif(x.notes_nb, 0), 1), x.notes_nb
    from public.documents x where x.id = doc;
end;
$$;
revoke execute on function public.noter(uuid, int) from public, anon;
grant execute on function public.noter(uuid, int) to authenticated;

-- Your own rating of a document, or null.
create function public.ma_note(doc uuid) returns smallint
language sql stable security definer set search_path = '' as $$
  select etoiles from public.ratings where document_id = doc and user_id = (select auth.uid());
$$;
revoke execute on function public.ma_note(uuid) from public, anon;
grant execute on function public.ma_note(uuid) to authenticated;
