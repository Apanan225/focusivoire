-- Lets the daily keep-alive job reach the database without opening any table.
create function public.ping() returns int
language sql stable set search_path = '' as $$ select 1 $$;
revoke execute on function public.ping() from public;
grant execute on function public.ping() to anon;
