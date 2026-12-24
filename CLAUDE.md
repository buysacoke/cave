# Cave

A wine cellar inventory for one household. Every bottle carries a numbered QR sticker. Scanning it is the only way a bottle leaves the inventory, so the app is built around one view: the one a sticker opens.

## Principles

- As simple as possible. Two users, a few hundred bottles, no growth plans.
- No auth anywhere. Having the sticker in hand is permission.
- Online only. No PWA, no offline mode, no service worker.
- Two platforms only: GitHub Pages for the site, Supabase for everything else.

## Stack

- Vite + React + Tailwind, built as a static site and served by GitHub Pages from the `buysacoke/cave` repo at `https://buysacoke.com/cave/`. Set Vite's `base` to `/cave/`.
- Deploy with the official GitHub Pages Actions workflow (`actions/upload-pages-artifact` + `actions/deploy-pages`) on every push to `main`.
- Supabase Postgres and Storage. The browser talks to Supabase directly with the anon key. RLS is off on these tables. No Supabase Auth.
- Two Supabase Edge Functions, and nothing else server side:
  - `identify`: takes a label photo, calls Claude, returns structured wine fields.
  - `audit`: run daily by Supabase Cron, sends the audit email.
- Claude API, model `claude-sonnet-5-5`, used only for label recognition and enrichment.
- Resend for the audit email.

## Stickers and URLs

- Stickers are pre-printed and numbered `001` to `300`. Each QR encodes `https://buysacoke.com/cave/?b={code}`, for example `?b=042`.
- Use the query string, not a path. GitHub Pages has no server-side routing, and a query string needs no 404 redirect tricks.
- The number is also printed on the sticker, so a code can be typed in if a QR is damaged.
- These URLs are permanent. Never change the `?b=` parameter or the `/cave/` path.
- A code with no row in `bottles` is an unused sticker.

## Data model

```sql
create table wines (
  id uuid primary key default gen_random_uuid(),
  producer text,
  name text,
  vintage int,
  varietal text,
  region text,
  country text,
  notes text,            -- Claude's short tasting and pairing notes
  label_photo_path text, -- Supabase Storage path, public bucket "labels"
  created_at timestamptz default now()
);

create table bottles (
  code text primary key,             -- '042'
  wine_id uuid references wines(id) not null,
  status text not null default 'in_cellar', -- in_cellar | opened
  location text,                     -- optional, free text
  added_at timestamptz default now(),
  opened_at timestamptz,
  opened_by text
);

create table events (
  id bigint generated always as identity primary key,
  code text not null,
  kind text not null,  -- added | opened | undo_open | edited
  who text,
  at timestamptz default now()
);
```

Every change to a bottle writes an `events` row. That table is the audit trail.

## Views

One single-page app. If the URL has `?b=`, show the sticker view. Otherwise show the cellar.

### Sticker view (`?b=042`)

Three states, picked by looking up `code` in `bottles`:

1. **Unused sticker** (no row): "New bottle. Add a wine to sticker 042."
   - Take or upload a label photo. Upload it to Storage, call the `identify` function, show the returned fields in an editable form.
   - Or pick an existing wine from a search list, for a second bottle of something already in the cellar.
   - Save creates the `wines` row if needed, the `bottles` row and an `added` event.
2. **In the cellar**: label photo, producer, name and vintage large. One big button: "I'm opening this bottle". An optional "Who's opening?" field, remembered in localStorage. Confirm sets `status = opened`, `opened_at`, `opened_by` and writes an `opened` event.
3. **Opened**: "Opened Dec 12 by Alison." An Undo button puts it back in the cellar and writes `undo_open`. Undo is always available.

Opening must be idempotent: update only where `status = 'in_cellar'`, so a double scan does nothing.

### Cellar view (no `?b=`)

- Bottles in the cellar grouped by wine, with counts. Search by producer, name, varietal or vintage.
- Tap a wine to see its bottles, codes and history.
- A "History" tab listing recent events.
- A box to type a sticker number and jump to `?b={code}`.

That's the whole UI. No settings page.

## Edge Function: `identify`

- Deploy with `--no-verify-jwt`, and return CORS headers for `https://buysacoke.com`.
- Input: a Storage path or a base64 image.
- Send the image to Claude and ask for JSON only: producer, name, vintage, varietal, region, country, notes (2 to 3 sentences on style and food pairings).
- Return the JSON. Nothing is saved here. The client saves after the user confirms.

## Edge Function: `audit`

- Supabase Cron calls it once a day. The job is set up in the Supabase dashboard (see SETUP.md).
- Every run: checks for anything that looks wrong (a bottle whose wine row is missing, an opened bottle with no `opened` event, events in the future).
- On Sundays, or when a check fails, it emails both of us:
  - Bottles in the cellar, total and by wine.
  - Added and opened this week, with who and when.
  - Any failed checks.
  - Five random in-cellar sticker numbers with their wines and locations, to spot check on the shelf. This is the only way to catch a bottle taken without a scan.
  - A CSV of the full in-cellar inventory attached, as a weekly snapshot.
- The Sunday email is also the heartbeat. If it doesn't arrive, something is down.

## `scripts/sticker-codes.js`

Writes `stickers.csv` with columns `code,url` for codes 001 to N, ready to send to the sticker printer.

## Configuration

- Build time (GitHub Actions variables): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. Both are public by design.
- Edge Function secrets (`supabase secrets set`): `ANTHROPIC_API_KEY`, `RESEND_API_KEY`, `AUDIT_EMAILS`.
- Never put the Anthropic or Resend key in the client or the repo. The repo is public.
