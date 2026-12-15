-- Problem of the week: a logic puzzle, members send a handwritten solution scanned as a PDF,
-- moderators read them and pick the best one, whose author's name is then shown on the site.

-- ---------------------------------------------------------------- tables

create table public.problemes (
  id uuid primary key default gen_random_uuid(),
  titre text not null check (char_length(titre) between 3 and 120),
  enonce text not null check (char_length(enonce) between 10 and 4000),
  question text not null check (char_length(question) between 3 and 500),
  solution text not null default '' check (char_length(solution) <= 4000),
  debut timestamptz not null,
  fin timestamptz not null,
  gagnant_solution uuid,
  gagnant_nom text,
  created_at timestamptz not null default now(),
  check (fin > debut)
);
create index problemes_debut on public.problemes (debut desc);

create table public.solutions (
  id uuid primary key default gen_random_uuid(),
  probleme_id uuid not null references public.problemes (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade,
  author_name text not null,
  envoye_le timestamptz not null default now(),
  unique (probleme_id, author_id)
);

alter table public.problemes
  add constraint problemes_gagnant foreign key (gagnant_solution)
  references public.solutions (id) on delete set null;

-- ---------------------------------------------------------------- rules

alter table public.problemes enable row level security;
alter table public.solutions enable row level security;
revoke all on public.problemes, public.solutions from anon, authenticated;
grant select, insert, update, delete on public.problemes, public.solutions to service_role;

-- Problems: moderators write them directly; everybody else reads through problemes().
grant select, insert, update, delete on public.problemes to authenticated;
create policy "problemes: moderators manage" on public.problemes
  for all to authenticated
  using ((select public.is_moderator()))
  with check ((select public.is_moderator()));

create function public.probleme_ouvert(p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.problemes where id = p and now() between debut and fin);
$$;

-- Solutions: one per member and problem, sent (or replaced) while the problem is open,
-- under the member's own name. Each member sees their own; moderators see all.
grant select, insert, update on public.solutions to authenticated;
create policy "solutions: own or moderators" on public.solutions
  for select to authenticated
  using (author_id = (select auth.uid()) or (select public.is_moderator()));
create policy "solutions: send your own while open" on public.solutions
  for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and author_name = (select public.my_display_name())
    and (select public.probleme_ouvert(probleme_id))
  );
create policy "solutions: replace your own while open" on public.solutions
  for update to authenticated
  using (author_id = (select auth.uid()) and (select public.probleme_ouvert(probleme_id)))
  with check (
    author_id = (select auth.uid())
    and author_name = (select public.my_display_name())
    and (select public.probleme_ouvert(probleme_id))
  );

-- ---------------------------------------------------------------- files

-- solutions/<user id>/<problem id>.pdf
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('solutions', 'solutions', false, 10485760, array['application/pdf']);

create policy "solutions files: send your own while open" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'solutions'
    and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.pdf$'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select public.probleme_ouvert(split_part(storage.filename(name), '.', 1)::uuid))
  );
create policy "solutions files: replace your own while open" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'solutions'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select public.probleme_ouvert(split_part(storage.filename(name), '.', 1)::uuid))
  )
  with check (
    bucket_id = 'solutions'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select public.probleme_ouvert(split_part(storage.filename(name), '.', 1)::uuid))
  );
create policy "solutions files: author and moderators read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'solutions'
    and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_moderator()))
  );

-- ---------------------------------------------------------------- functions

-- Problems already started, newest first, for everyone (signed in or not).
-- The answer and the winner only appear once the problem is closed.
create function public.problemes_publics()
returns table (id uuid, titre text, enonce text, question text, debut timestamptz, fin timestamptz,
               ouvert boolean, participants int, solution text, gagnant_nom text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.titre, p.enonce, p.question, p.debut, p.fin,
         now() <= p.fin as ouvert,
         (select count(*)::int from public.solutions s where s.probleme_id = p.id),
         case when now() > p.fin then nullif(p.solution, '') end,
         case when now() > p.fin then p.gagnant_nom end
  from public.problemes p
  where p.debut <= now()
  order by p.debut desc
  limit 30;
$$;
revoke execute on function public.problemes_publics() from public;
grant execute on function public.problemes_publics() to anon, authenticated;

-- Moderators pick the best solution of a closed problem (null to undo).
-- The name shown is the author's name at the time of the choice.
create function public.choisir_gagnant(probleme uuid, gagnante uuid)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  nom text;
begin
  if not (select public.is_moderator()) then
    raise exception 'Réservé aux modérateurs.' using errcode = '42501';
  end if;
  if gagnante is not null then
    select pr.display_name into nom
    from public.solutions s join public.profiles pr on pr.id = s.author_id
    where s.id = gagnante and s.probleme_id = probleme;
    if nom is null then
      raise exception 'Solution introuvable.' using errcode = 'P0002';
    end if;
  end if;
  update public.problemes set gagnant_solution = gagnante, gagnant_nom = nom where id = probleme;
  if not found then
    raise exception 'Problème introuvable.' using errcode = 'P0002';
  end if;
  return nom;
end;
$$;
revoke execute on function public.choisir_gagnant(uuid, uuid) from public, anon;
grant execute on function public.choisir_gagnant(uuid, uuid) to authenticated;

revoke execute on function public.probleme_ouvert(uuid) from public, anon;
grant execute on function public.probleme_ouvert(uuid) to authenticated;

-- ---------------------------------------------------------------- first problem

insert into public.problemes (titre, enonce, question, solution, debut, fin) values (
  'Les trois chapeaux et l''aveugle',
  'Un professeur réunit trois élèves dans une salle : Awa, Koffi et Yao. Awa et Koffi voient parfaitement, Yao est aveugle. Tous les trois sont très logiques et disent toujours la vérité.

Le professeur leur montre cinq chapeaux : trois blancs et deux rouges. Il éteint la lumière, pose un chapeau sur la tête de chacun et cache les deux chapeaux restants. Puis il rallume.

Chaque élève qui voit peut regarder les chapeaux des deux autres, mais personne ne peut voir le sien. Le professeur demande à chacun, l''un après l''autre et à voix haute, s''il connaît la couleur de son propre chapeau.

Awa regarde Koffi et Yao, puis répond : « Je ne sais pas. »
Koffi, qui a entendu Awa, regarde Awa et Yao, puis répond : « Je ne sais pas non plus. »
Yao, l''aveugle, sourit et dit : « Moi, je sais quelle est la couleur de mon chapeau. »',
  'Quelle est la couleur du chapeau de Yao ? Expliquez pas à pas comment il a pu le savoir sans rien voir.',
  'Le chapeau de Yao est blanc.

1. Awa ne sait pas. Si elle avait vu deux chapeaux rouges sur Koffi et Yao, elle aurait su que le sien était blanc, puisqu''il n''y a que deux rouges. Donc Koffi et Yao ne portent pas tous les deux un chapeau rouge.

2. Koffi a entendu Awa : il sait donc que Koffi et Yao ne sont pas tous les deux en rouge. Si Koffi avait vu un chapeau rouge sur Yao, il en aurait déduit que le sien était blanc. Or il ne sait pas : c''est donc qu''il voit un chapeau blanc sur Yao.

3. Yao a entendu les deux réponses et fait ce même raisonnement : son chapeau est forcément blanc. La couleur des chapeaux d''Awa et de Koffi n''a pas d''importance.',
  '2026-12-15 00:00:00+00',
  '2026-12-20 23:59:59+00'
);
