-- Cave update, Dec 2026: moves between locations show in History ("Moved ... from Wine cave to Wine fridge").
-- Run once in the SQL Editor. Safe to run again.
alter table public.events add column if not exists detail text;
alter table public.events drop constraint if exists events_kind_check;
alter table public.events add constraint events_kind_check
  check (kind in ('added', 'opened', 'undo_open', 'edited', 'removed', 'moved'));
