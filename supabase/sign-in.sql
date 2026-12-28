-- Cave update, Dec 2026: sign-in with an email list.
-- Anyone can look at the cellar. Only people on the list (cave_members) can change anything.
-- They sign in with their email and a 6-digit code (no passwords). See SETUP.md, "Sign-in".
--
-- Run once in the SQL Editor after the earlier scripts. Safe to run again.
-- FIRST: put your two email addresses in the insert near the bottom.

-- 1. The list. Owners can add and remove people; guests can make changes but not manage the list.
create table if not exists public.cave_members (
  email text primary key check (email = lower(trim(email))),
  name text not null,
  role text not null default 'guest' check (role in ('owner', 'guest')),
  added_at timestamptz not null default now(),
  added_by text
);
alter table public.cave_members enable row level security;

-- Who is signed in, looked up on the list. Removing someone takes effect on their next request,
-- even on a device that is still signed in.
create or replace function public.cave_member_name() returns text
language sql stable security definer set search_path = public as $$
  select name from cave_members where email = lower(coalesce(auth.jwt() ->> 'email', ''))
$$;
create or replace function public.cave_is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from cave_members where email = lower(coalesce(auth.jwt() ->> 'email', '')))
$$;
create or replace function public.cave_is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from cave_members where email = lower(coalesce(auth.jwt() ->> 'email', '')) and role = 'owner')
$$;

-- What the app asks after sign-in: am I on the list, under what name, and as what?
create or replace function public.cave_me() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('email', email, 'name', name, 'role', role)
  from cave_members where email = lower(coalesce(auth.jwt() ->> 'email', ''))
$$;

revoke all on function public.cave_member_name(), public.cave_is_member(), public.cave_is_owner(), public.cave_me() from public;
grant execute on function public.cave_member_name(), public.cave_is_member(), public.cave_is_owner(), public.cave_me()
  to anon, authenticated, service_role;

revoke all on public.cave_members from anon, authenticated;
grant select, insert, update, delete on public.cave_members to authenticated;
drop policy if exists "members see the list" on public.cave_members;
create policy "members see the list" on public.cave_members for select to authenticated using (cave_is_member());
drop policy if exists "owners add people" on public.cave_members;
create policy "owners add people" on public.cave_members for insert to authenticated with check (cave_is_owner());
drop policy if exists "owners change people" on public.cave_members;
create policy "owners change people" on public.cave_members for update to authenticated
  using (cave_is_owner()) with check (cave_is_owner());
drop policy if exists "owners remove people" on public.cave_members;
create policy "owners remove people" on public.cave_members for delete to authenticated
  using (cave_is_owner() and email <> lower(coalesce(auth.jwt() ->> 'email', ''))); -- nobody removes themselves

-- 2. Only emails on the list can get a sign-in code. Supabase creates the account on the first
-- code request; this stops that for anyone else.
create or replace function public.cave_check_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.cave_members where email = lower(new.email)) then
    raise exception 'CAVE_AUTH: That email is not on the list. Ask Austin or Alison to add it.';
  end if;
  return new;
end $$;
drop trigger if exists cave_check_new_user on auth.users;
create trigger cave_check_new_user before insert on auth.users
  for each row execute function public.cave_check_new_user();

-- 3. Everyone can read; only people on the list can write.
alter table public.wines enable row level security;
alter table public.bottles enable row level security;
alter table public.events enable row level security;

revoke insert, update, delete on public.wines, public.bottles, public.events from anon;
grant select on public.wines, public.bottles, public.events to anon, authenticated;
grant insert, update on public.wines, public.bottles, public.events to authenticated;
grant usage on all sequences in schema public to authenticated;

do $$
declare t text;
begin
  foreach t in array array['wines', 'bottles', 'events'] loop
    execute format('drop policy if exists "anyone reads" on public.%I', t);
    execute format('create policy "anyone reads" on public.%I for select to anon, authenticated using (true)', t);
    execute format('drop policy if exists "members insert" on public.%I', t);
    execute format('create policy "members insert" on public.%I for insert to authenticated with check (cave_is_member())', t);
    execute format('drop policy if exists "members update" on public.%I', t);
    execute format('create policy "members update" on public.%I for update to authenticated using (cave_is_member()) with check (cave_is_member())', t);
  end loop;
end $$;

-- 4. The name on every history entry comes from the signed-in account, not from the device.
create or replace function public.cave_event_who() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.who := coalesce(cave_member_name(), new.who);
  return new;
end $$;
drop trigger if exists cave_event_who on public.events;
create trigger cave_event_who before insert on public.events
  for each row execute function public.cave_event_who();

-- 5. Removing a bottle added by mistake: members only.
create or replace function public.cave_remove_bottle(p_code text, p_who text default null)
returns text
language plpgsql security definer set search_path = public as $$
declare
  b bottles%rowtype;
begin
  if not cave_is_member() then
    raise exception 'CAVE_AUTH: Sign in to make changes.';
  end if;
  select * into b from bottles where code = p_code;
  if not found then
    raise exception 'CAVE_LIMIT: That bottle is not in the cellar.';
  end if;
  if b.added_at < now() - interval '24 hours' then
    raise exception 'CAVE_LIMIT: Only bottles added in the last 24 hours can be removed. For an older one, mark it opened instead.';
  end if;
  delete from bottles where code = p_code;
  insert into events (code, kind, who) values (p_code, 'removed', cave_member_name());
  if not exists (select 1 from bottles where wine_id = b.wine_id) then
    delete from wines where id = b.wine_id;
  end if;
  return p_code;
end $$;
revoke execute on function public.cave_remove_bottle(text, text) from public, anon;
grant execute on function public.cave_remove_bottle(text, text) to authenticated;

-- 6. Label photos: anyone can see them, only members can upload (same daily limit as before).
drop policy if exists "cave labels upload" on storage.objects;
create policy "cave labels upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'labels' and public.cave_is_member() and public.cave_label_uploads_today() < 500);

-- 7. The two of you. Replace the emails, then run.
insert into public.cave_members (email, name, role, added_by) values
  ('austin@example.com', 'Austin', 'owner', 'setup'),
  ('alison@example.com', 'Alison', 'owner', 'setup')
on conflict (email) do update set name = excluded.name, role = 'owner';
