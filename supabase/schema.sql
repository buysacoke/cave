-- Cave schema. Paste into Supabase: SQL Editor > New query > Run. Safe to run twice.
-- No auth: the anon key can read and write everything here, on purpose.

create table if not exists wines (
  id uuid primary key default gen_random_uuid(),
  producer text,
  name text,
  vintage int,
  varietal text,
  region text,
  country text,
  notes text,
  label_photo_path text,
  created_at timestamptz default now()
);

create table if not exists bottles (
  code text primary key,
  wine_id uuid references wines(id) not null,
  status text not null default 'in_cellar' check (status in ('in_cellar', 'opened')),
  location text,
  added_at timestamptz default now(),
  opened_at timestamptz,
  opened_by text
);

create table if not exists events (
  id bigint generated always as identity primary key,
  code text not null,
  kind text not null check (kind in ('added', 'opened', 'undo_open', 'edited')),
  who text,
  at timestamptz default now()
);

alter table wines disable row level security;
alter table bottles disable row level security;
alter table events disable row level security;

grant select, insert, update on wines, bottles, events to anon;
grant usage on all sequences in schema public to anon;

-- Label photos: a public bucket the app can upload to.
insert into storage.buckets (id, name, public)
values ('labels', 'labels', true)
on conflict (id) do nothing;

drop policy if exists "cave labels upload" on storage.objects;
create policy "cave labels upload" on storage.objects
  for insert to anon with check (bucket_id = 'labels');

drop policy if exists "cave labels read" on storage.objects;
create policy "cave labels read" on storage.objects
  for select to anon using (bucket_id = 'labels');
