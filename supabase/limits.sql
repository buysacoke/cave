-- Cave daily limits. Run once in the SQL Editor after schema.sql. Safe to run again.
-- Days are counted in Pacific time. The database enforces these, so they hold
-- even if someone calls Supabase directly instead of using the website.
--
--   500 bottles added per day
--   500 new wines per day
--    20 bottles opened per day
--   500 label reads (Claude calls) per day
--   500 label photo uploads per day, 5 MB max each
--  2000 history events per day

create or replace function public.cave_today_start() returns timestamptz
language sql stable as $$
  select date_trunc('day', now() at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles'
$$;

-- Bottles: cap adds and opens, and don't let the browser set its own timestamps.
create or replace function public.cave_guard_bottles() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.added_at := now();
    new.status := 'in_cellar';
    new.opened_at := null;
    new.opened_by := null;
    if (select count(*) from bottles where added_at >= cave_today_start()) >= 500 then
      raise exception 'CAVE_LIMIT: The daily limit of 500 new bottles has been reached. Try again tomorrow.';
    end if;
  elsif tg_op = 'UPDATE' then
    new.added_at := old.added_at;
    if new.status = 'opened' and old.status <> 'opened' then
      new.opened_at := now();
      if (select count(*) from bottles where opened_at >= cave_today_start()) >= 20 then
        raise exception 'CAVE_LIMIT: The daily limit of 20 opened bottles has been reached. Try again tomorrow.';
      end if;
    elsif new.status = 'in_cellar' then
      new.opened_at := null;
      new.opened_by := null;
    else
      new.opened_at := old.opened_at;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists cave_guard_bottles on bottles;
create trigger cave_guard_bottles before insert or update on bottles
  for each row execute function public.cave_guard_bottles();

-- Wines: cap new wines per day.
create or replace function public.cave_guard_wines() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.created_at := now();
  if (select count(*) from wines where created_at >= cave_today_start()) >= 500 then
    raise exception 'CAVE_LIMIT: The daily limit of 500 new wines has been reached. Try again tomorrow.';
  end if;
  return new;
end $$;

drop trigger if exists cave_guard_wines on wines;
create trigger cave_guard_wines before insert on wines
  for each row execute function public.cave_guard_wines();

-- Events: cap history rows per day.
create or replace function public.cave_guard_events() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.at := now();
  if (select count(*) from events where at >= cave_today_start()) >= 2000 then
    raise exception 'CAVE_LIMIT: The daily limit of history events has been reached. Try again tomorrow.';
  end if;
  return new;
end $$;

drop trigger if exists cave_guard_events on events;
create trigger cave_guard_events before insert on events
  for each row execute function public.cave_guard_events();

-- Label reads: a private counter the identify function bumps before calling Claude.
create table if not exists public.cave_usage (
  day date primary key,
  label_reads int not null default 0
);
alter table public.cave_usage enable row level security;
revoke all on public.cave_usage from anon, authenticated;

create or replace function public.cave_count_label_read(max_per_day int) returns boolean
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into cave_usage (day, label_reads)
  values ((now() at time zone 'America/Los_Angeles')::date, 1)
  on conflict (day) do update set label_reads = cave_usage.label_reads + 1
  returning label_reads into n;
  return n <= max_per_day;
end $$;

revoke execute on function public.cave_count_label_read(int) from public, anon, authenticated;
grant execute on function public.cave_count_label_read(int) to service_role;

-- Label photos: images only, 5 MB max, 500 uploads per day.
update storage.buckets
set file_size_limit = 5242880,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
where id = 'labels';

create or replace function public.cave_label_uploads_today() returns int
language sql stable security definer set search_path = public, storage as $$
  select count(*)::int from storage.objects
  where bucket_id = 'labels' and created_at >= public.cave_today_start()
$$;

drop policy if exists "cave labels upload" on storage.objects;
create policy "cave labels upload" on storage.objects
  for insert to anon
  with check (bucket_id = 'labels' and public.cave_label_uploads_today() < 500);
