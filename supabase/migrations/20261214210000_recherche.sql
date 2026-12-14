-- Search bar: a lowercase, accent-free copy of the title, school and year,
-- so "mathematiques" finds "Mathématiques" and "Bac 2023" finds the 2023 papers.
-- translate() and lower() are immutable, so no extension is needed.
alter table public.documents add column search_text text generated always as (
  replace(replace(translate(lower(title || ' ' || school || ' ' || year::text),
    'àâäáãåçéèêëíìîïñóòôöõúùûüýÿ', 'aaaaaaceeeeiiiinooooouuuuyy'), 'œ', 'oe'), 'æ', 'ae')
) stored;
