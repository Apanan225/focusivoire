-- Contributor ranking: who has the most published documents.
-- Only published documents count, so rejected or removed uploads never help.
-- `documents` counts the chosen period (all time when `depuis` is null), `total` all time.
-- Returns the current display name and nothing else about the person (no e-mail, no id).
-- Members only, like the library. `moi` marks the caller's own line, which is
-- always returned, even below the limit, so everyone sees where they stand.
create function public.classement(depuis timestamptz default null, limite int default 50)
returns table (rang int, nom text, documents int, total int, moi boolean)
language sql stable security definer set search_path = '' as $$
  with counts as (
    select d.author_id,
           (count(*) filter (where depuis is null or d.published_at >= depuis))::int as n,
           count(*)::int as total,
           max(d.published_at) filter (where depuis is null or d.published_at >= depuis) as last
    from public.documents d
    where d.status = 'published' and d.author_id is not null
    group by d.author_id
  ), ranked as (
    select rank() over (order by c.n desc)::int as rang,
           p.display_name as nom, c.n as documents, c.total,
           c.author_id = (select auth.uid()) as moi, c.last
    from counts c join public.profiles p on p.id = c.author_id
    where c.n > 0
  )
  select r.rang, r.nom, r.documents, r.total, r.moi
  from ranked r
  where (select public.my_display_name()) is not null
    and (r.rang <= least(greatest(coalesce(limite, 50), 1), 100) or r.moi)
  order by r.rang, r.last;
$$;
revoke execute on function public.classement(timestamptz, int) from public, anon;
grant execute on function public.classement(timestamptz, int) to authenticated;

create index documents_published_author on public.documents (author_id, published_at)
  where status = 'published';
