-- Merge wines that were saved twice (same producer, wine and vintage, ignoring case).
-- A wine with no name is told apart by its varietal, so "3 Steves Winery, Zinfandel, 2019"
-- and "3 Steves Winery, Malbec, 2018" stay separate.
-- The oldest copy is kept (its photo, notes and value). Bottles of the others move onto it,
-- then the empty copies are deleted. Bottle numbers and history don't change.
--
-- Run it in the Supabase SQL Editor. Step 1 only shows what would be merged.
-- Step 2 does the merge. Safe to run again: with no duplicates left it changes nothing.

-- Step 1: preview
with k as (
  select id, created_at,
         lower(trim(coalesce(producer, ''))) as p,
         coalesce(nullif(lower(trim(name)), ''), '~' || lower(trim(coalesce(varietal, '')))) as n,
         vintage as v
  from wines
), g as (
  select id,
         first_value(id) over (partition by p, n, v order by created_at, id) as keep_id,
         count(*) over (partition by p, n, v) as copies
  from k
)
select w.producer, w.name, w.varietal, w.vintage,
       case when g.id = g.keep_id then 'keep' else 'merge into kept' end as action,
       (select string_agg(b.code, ', ' order by b.code) from bottles b where b.wine_id = g.id) as bottles
from g join wines w on w.id = g.id
where g.copies > 1
order by g.keep_id, g.id <> g.keep_id;

-- Step 2: merge (select from here to the end and run)
begin;

create temp table cave_dupes on commit drop as
with k as (
  select id, created_at,
         lower(trim(coalesce(producer, ''))) as p,
         coalesce(nullif(lower(trim(name)), ''), '~' || lower(trim(coalesce(varietal, '')))) as n,
         vintage as v
  from wines
), g as (
  select id, first_value(id) over (partition by p, n, v order by created_at, id) as keep_id
  from k
)
select id, keep_id from g where id <> keep_id;

update bottles b set wine_id = d.keep_id from cave_dupes d where b.wine_id = d.id;
delete from wines w using cave_dupes d where w.id = d.id;

commit;
