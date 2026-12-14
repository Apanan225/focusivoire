-- Addresses listed here become admin when their profile is first created.
-- Fill it from the SQL editor (never in this repo): insert into public.admin_emails values ('...');
create table public.admin_emails (email text primary key);
alter table public.admin_emails enable row level security;
revoke all on public.admin_emails from anon, authenticated;

create function public.promote_listed_admin() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.admin_emails a where lower(a.email) = lower(new.email)) then
    new.role := 'admin';
  end if;
  return new;
end;
$$;
revoke execute on function public.promote_listed_admin() from public, anon, authenticated;

create trigger profiles_promote_listed_admin
  before insert on public.profiles
  for each row execute function public.promote_listed_admin();
