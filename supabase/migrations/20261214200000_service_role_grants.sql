-- Since 2026, new Supabase projects no longer grant tables to the API roles by default,
-- service_role included. Without these grants the "bibliotheque" Edge Function reads
-- nothing: uploads stay unchecked ("Document inconnu.") and moderators cannot publish.
grant select, insert, update, delete
  on public.profiles, public.documents, public.read_log, public.rate_limits
  to service_role;
grant execute on function public.take_read_slot(uuid, int) to service_role;
grant execute on function public.log_read(uuid, uuid, text) to service_role;
