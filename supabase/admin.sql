-- Cave update, Dec 2026: one admin (Austin) who can't be removed or changed from the app.
-- Run once in the SQL Editor, after sign-in.sql. Safe to run again.
-- The admin can do everything an owner can. Nobody, the admin included, can remove, edit or create an
-- admin from the app: that only happens here, in the SQL Editor.

alter table public.cave_members drop constraint if exists cave_members_role_check;
alter table public.cave_members add constraint cave_members_role_check check (role in ('admin', 'owner', 'guest'));

-- Only one admin, ever.
create unique index if not exists cave_members_one_admin on public.cave_members (role) where role = 'admin';

update public.cave_members set role = 'admin' where name = 'Austin';

-- Admins count as owners for managing the list.
create or replace function public.cave_is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from cave_members
    where email = lower(coalesce(auth.jwt() ->> 'email', '')) and role in ('owner', 'admin')
  )
$$;

-- Owners add, change and remove people, but never an admin row, and can't make anyone an admin.
drop policy if exists "owners add people" on public.cave_members;
create policy "owners add people" on public.cave_members for insert to authenticated
  with check (cave_is_owner() and role <> 'admin');
drop policy if exists "owners change people" on public.cave_members;
create policy "owners change people" on public.cave_members for update to authenticated
  using (cave_is_owner() and role <> 'admin') with check (cave_is_owner() and role <> 'admin');
drop policy if exists "owners remove people" on public.cave_members;
create policy "owners remove people" on public.cave_members for delete to authenticated
  using (cave_is_owner() and role <> 'admin' and email <> lower(coalesce(auth.jwt() ->> 'email', '')));

select email, name, role from public.cave_members order by role, name;
