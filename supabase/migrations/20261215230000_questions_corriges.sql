-- Questions and answers under each subject: members ask about an exercise, others answer,
-- and anyone can write up a corrigé. Text only, under the member's own name.
--
-- One table for all three: a top-level post is a 'question' or a 'corrige'; a 'reponse'
-- hangs under a top-level post of the same document. Members read the posts of published
-- documents; they write only through poster(), and delete their own posts.
-- Moderators can delete any post.

create table public.discussions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents (id) on delete cascade,
  parent_id uuid references public.discussions (id) on delete cascade,
  type text not null check (type in ('question', 'corrige', 'reponse')),
  exercice text not null default '' check (char_length(exercice) <= 40),
  texte text not null check (char_length(texte) between 2 and 4000),
  author_id uuid references public.profiles (id) on delete set null,
  author_name text not null,
  created_at timestamptz not null default now(),
  check ((type = 'reponse') = (parent_id is not null))
);
create index discussions_document on public.discussions (document_id, created_at);
create index discussions_parent on public.discussions (parent_id);
create index discussions_author on public.discussions (author_id, created_at desc);

alter table public.discussions enable row level security;
revoke all on public.discussions from anon, authenticated;
grant select, insert, update, delete on public.discussions to service_role;
grant select, delete on public.discussions to authenticated;

create policy "discussions: members read published subjects" on public.discussions
  for select to authenticated
  using (
    (select public.my_display_name()) is not null
    and exists (select 1 from public.documents d where d.id = document_id and d.status = 'published')
  );
create policy "discussions: delete your own, moderators any" on public.discussions
  for delete to authenticated
  using (author_id = (select auth.uid()) or (select public.is_moderator()));

-- Post a question, a corrigé, or an answer (parent = the question or corrigé answered).
-- At most 30 posts per member and hour, so nobody floods a subject.
create function public.poster(doc uuid, type text, texte text, exercice text default '', parent uuid default null)
returns public.discussions
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  nom text := (select public.my_display_name());
  t text := btrim(coalesce(texte, ''));
  ex text := btrim(coalesce(exercice, ''));
  res public.discussions;
begin
  if me is null or nom is null then
    raise exception 'Complétez votre profil d''abord.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.documents where id = doc and status = 'published') then
    raise exception 'Document indisponible.' using errcode = 'P0002';
  end if;
  if type not in ('question', 'corrige', 'reponse') then
    raise exception 'Type de message inconnu.' using errcode = '22023';
  end if;
  if char_length(t) < 2 then
    raise exception 'Écrivez votre message.' using errcode = '22023';
  end if;
  if char_length(t) > 4000 then
    raise exception 'Message trop long (4 000 caractères au plus).' using errcode = '22023';
  end if;
  if char_length(ex) > 40 then
    raise exception 'Nom d''exercice trop long.' using errcode = '22023';
  end if;
  if type = 'reponse' then
    if not exists (select 1 from public.discussions
                   where id = parent and document_id = doc and parent_id is null) then
      raise exception 'Message introuvable.' using errcode = 'P0002';
    end if;
    ex := '';
  else
    parent := null;
  end if;
  if (select count(*) from public.discussions
      where author_id = me and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'Trop de messages. Patientez un peu.' using errcode = '54000';
  end if;
  insert into public.discussions (document_id, parent_id, type, exercice, texte, author_id, author_name)
  values (doc, parent, type, ex, t, me, nom)
  returning * into res;
  return res;
end;
$$;
revoke execute on function public.poster(uuid, text, text, text, uuid) from public, anon;
grant execute on function public.poster(uuid, text, text, text, uuid) to authenticated;
