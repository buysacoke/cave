-- Cave update, Dec 2026: where each estimated value came from. Safe to run again.
--   est_value_source: 'claude' (quick guess from the label read), 'web' (looked up online), 'manual' (typed in)
--   est_value_note:   one line on what the value is based on
--   est_value_sources: up to 3 web pages the value came from, as [{"url": ..., "title": ...}]

alter table public.wines add column if not exists est_value_source text;
alter table public.wines add column if not exists est_value_note text;
alter table public.wines add column if not exists est_value_sources jsonb;

update public.wines
set est_value_source = 'claude'
where est_value is not null and est_value_source is null;
