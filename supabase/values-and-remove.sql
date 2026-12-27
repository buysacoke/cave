-- Cave update, Dec 2026: estimated values, and removing a bottle added by mistake.
-- Run once in the SQL Editor after schema.sql and limits.sql. Safe to run again.

-- Estimated retail value per bottle, in US dollars, from Claude.
alter table public.wines add column if not exists est_value numeric(10, 2);
alter table public.wines add column if not exists est_value_at timestamptz;

-- History can now record removals.
alter table public.events drop constraint if exists events_kind_check;
alter table public.events add constraint events_kind_check
  check (kind in ('added', 'opened', 'undo_open', 'edited', 'removed'));

-- Remove a bottle that was added by mistake. Only works for bottles added in the
-- last 24 hours, so nobody can quietly wipe the cellar. Older bottles get opened instead.
-- If no other bottle uses its wine, the wine goes too.
create or replace function public.cave_remove_bottle(p_code text, p_who text default null)
returns text
language plpgsql security definer set search_path = public as $$
declare
  b bottles%rowtype;
begin
  select * into b from bottles where code = p_code;
  if not found then
    raise exception 'CAVE_LIMIT: That bottle is not in the cellar.';
  end if;
  if b.added_at < now() - interval '24 hours' then
    raise exception 'CAVE_LIMIT: Only bottles added in the last 24 hours can be removed. For an older one, mark it opened instead.';
  end if;
  delete from bottles where code = p_code;
  insert into events (code, kind, who) values (p_code, 'removed', nullif(trim(p_who), ''));
  if not exists (select 1 from bottles where wine_id = b.wine_id) then
    delete from wines where id = b.wine_id;
  end if;
  return p_code;
end $$;

revoke execute on function public.cave_remove_bottle(text, text) from public;
grant execute on function public.cave_remove_bottle(text, text) to anon;
