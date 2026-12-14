-- Adds the "concours" level (INPHB, ENSEA, ESATIC entrance exams).
alter table public.profiles drop constraint profiles_level_check;
alter table public.profiles add constraint profiles_level_check
  check (level in ('lycee', 'concours', 'prepa', 'universite'));
alter table public.documents drop constraint documents_level_check;
alter table public.documents add constraint documents_level_check
  check (level in ('lycee', 'concours', 'prepa', 'universite'));
