-- Site statistics for the admin page (statistiques.html).
-- Admins only: anyone else, even a moderator, gets an error.
-- Openings come from read_log, which keeps one line per member and subject
-- (total opens and the last time), so "most opened" counts all time.
-- Subjects read offline from the phone are not counted (nothing reaches the server).
create function public.statistiques()
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb;
begin
  if not exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'admin') then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'inscrits', (select count(*) from public.profiles),
    'inscrits_7j', (select count(*) from public.profiles where created_at >= now() - interval '7 days'),
    'inscrits_30j', (select count(*) from public.profiles where created_at >= now() - interval '30 days'),
    'actifs_24h', (select count(*) from auth.users u join public.profiles p on p.id = u.id
                   where u.last_sign_in_at >= now() - interval '24 hours'),
    'actifs_7j', (select count(*) from auth.users u join public.profiles p on p.id = u.id
                  where u.last_sign_in_at >= now() - interval '7 days'),
    'actifs_30j', (select count(*) from auth.users u join public.profiles p on p.id = u.id
                   where u.last_sign_in_at >= now() - interval '30 days'),
    'lecteurs_7j', (select count(distinct reader_id) from public.read_log
                    where last_opened_at >= now() - interval '7 days'),
    'ouvertures', (select coalesce(sum(opens), 0) from public.read_log),
    'par_niveau', (select coalesce(jsonb_object_agg(level, n), '{}'::jsonb)
                   from (select level, count(*) as n from public.profiles group by level) x),
    'documents', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb)
                  from (select status, count(*) as n from public.documents group by status) x),
    'par_jour', (select jsonb_agg(jsonb_build_object('jour', d::date, 'n',
                   (select count(*) from public.profiles p
                    where p.created_at >= d and p.created_at < d + interval '1 day')) order by d)
                 from generate_series(date_trunc('day', now()) - interval '29 days',
                                      date_trunc('day', now()), interval '1 day') d),
    'top_sujets', (select coalesce(jsonb_agg(t order by t.ouvertures desc, t.lecteurs desc), '[]'::jsonb) from (
                     select d.id, d.title as titre, d.subject as matiere, d.level as niveau,
                            sum(r.opens)::int as ouvertures, count(*)::int as lecteurs
                     from public.read_log r join public.documents d on d.id = r.document_id
                     group by d.id order by ouvertures desc, lecteurs desc limit 10) t),
    'derniers_inscrits', (select coalesce(jsonb_agg(m order by m.inscrit desc), '[]'::jsonb) from (
                     select p.display_name as nom, p.email, p.school as etablissement, p.level as niveau,
                            p.created_at as inscrit, u.last_sign_in_at as derniere_connexion
                     from public.profiles p left join auth.users u on u.id = p.id
                     order by p.created_at desc limit 50) m)
  ) into result;
  return result;
end;
$$;
revoke execute on function public.statistiques() from public, anon;
grant execute on function public.statistiques() to authenticated;
