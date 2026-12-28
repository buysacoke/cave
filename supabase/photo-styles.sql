-- Cave update, Dec 2026: two styled versions of each label photo (plain background, faded background).
-- Made by the "Photo styles" GitHub Action (scripts/process_photos.py). Run once in the SQL Editor. Safe to run again.

alter table public.wines add column if not exists photo_plain_path text;  -- bottle on a flat background
alter table public.wines add column if not exists photo_faded_path text;  -- faded black and white scene, bottle in colour
alter table public.wines add column if not exists styled_from text;       -- the label_photo_path these were made from

-- Styled copies are saved by the job, not uploaded from phones, so they don't count toward the daily upload limit.
create or replace function public.cave_label_uploads_today() returns int
language sql stable security definer set search_path = public, storage as $$
  select count(*)::int from storage.objects
  where bucket_id = 'labels' and created_at >= public.cave_today_start() and name not like 'styled/%'
$$;
