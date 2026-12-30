# Cave

A wine cellar inventory for one household. Every bottle carries a numbered QR sticker. Scanning it is the only way a bottle leaves the inventory, so the app is built around one view: the one a sticker opens.

## Principles

- As simple as possible. Two users, a few hundred bottles, no growth plans.
- Anyone can view; only people on the household list can change things. They sign in with an email code (no passwords) and stay signed in on that device.
- Online only. No PWA, no offline mode, no service worker.
- Two platforms only: GitHub Pages for the site, Supabase for everything else.

## Stack

- Vite + React + Tailwind, built as a static site and served by GitHub Pages from the `buysacoke/cave` repo at `https://buysacoke.com/cave/`. Set Vite's `base` to `/cave/`.
- Deploy with the official GitHub Pages Actions workflow (`actions/upload-pages-artifact` + `actions/deploy-pages`) on every push to `main`.
- Supabase Postgres, Storage and Auth. The browser talks to Supabase directly with the anon key; RLS lets anyone read and only signed-in members write (see Sign-in).
- Two Supabase Edge Functions:
  - `identify`: takes a label photo, calls Claude, returns structured wine fields.
  - `audit`: run weekly by Supabase Cron, sends the recap email.
- One GitHub Action, "Photo styles" (hourly, free on a public repo): `scripts/process_photos.py` uses rembg (`isnet-general-use`, runs on the runner, no API) to make two versions of each label photo, saved under `labels/styled/` and recorded in `wines.photo_plain_path`, `photo_faded_path` and `styled_from` (`supabase/photo-styles.sql`). A replaced photo gets restyled because `styled_from` no longer matches. The mask keeps only the main bottle (a bag or a second bottle behind it stays in the faded background), and dark blue reflections on the bottle glass are turned back to a dark neutral. Styled files are named with a version (`-faded-v3.jpg`); bumping `VERSION` in `process_photos.py` restyles every photo. The app shows the faded version everywhere (`winePhoto`), falling back to the original until it exists. Originals are never changed, so the styling can be redone any time.
- Claude API: `claude-sonnet-5-5` for label reading, `claude-haiku-5-5` for web price lookups.
- Resend for the sign-in code emails (as Supabase's SMTP) and the weekly email.

## Stickers and URLs

- Stickers are pre-printed and numbered `001` to `312`. Each QR encodes `https://buysacoke.com/cave/?b={code}`, for example `?b=042`.
- Use the query string, not a path. GitHub Pages has no server-side routing, and a query string needs no 404 redirect tricks.
- The number is also printed on the sticker, so a code can be typed in if a QR is damaged.
- These URLs are permanent. Never change the `?b=` parameter or the `/cave/` path.
- A code with no row in `bottles` is an unused sticker.
- Bottles added by photo, with no sticker yet, get numbers from `1001` up so they never collide with printed stickers. Scanning an unused sticker offers "Already in cellar", which renames such a bottle (and its events) to the sticker's code.
- Location posters encode `https://buysacoke.com/cave/?scan=fridge` and `?scan=cave`. They open the scan view with the location pre-filled.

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
  est_value numeric(10,2),  -- Claude's estimate of US retail price per bottle (values-and-remove.sql)
  est_value_at timestamptz,
  est_value_source text,    -- claude (quick guess) | web (looked up online) | manual (typed in)  (value-sources.sql)
  est_value_note text,      -- one line on what the value is based on
  est_value_sources jsonb,  -- up to 3 [{url, title}] the web value came from; shown on the wine card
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
  kind text not null,  -- added | opened | undo_open | edited | removed | moved
  detail text,         -- for moved: 'from Wine cave to Wine fridge' (history-moves.sql)
  who text,
  at timestamptz default now()
);
```

Every change to a bottle writes an `events` row. That table is the audit trail.

- `events.who` is set by the database from the signed-in account (`cave_event_who` trigger), so it can't be faked. `bottles.opened_by` is separate: whoever drank it, which can be someone else. History shows "opened by Winston, recorded by Austin" when they differ.

## Sign-in (`supabase/sign-in.sql`)

- Supabase Auth, email one-time codes only (`signInWithOtp` then `verifyOtp` type `email`). The Magic Link and Confirm signup email templates show `{{ .Token }}`. Emails go through Resend as custom SMTP (Supabase's built-in sender only reaches team members).
- `cave_members` (email, name, role admin|owner|guest) is the list. There is exactly one admin (Austin, `supabase/admin.sql`): an owner who can't be removed, changed or created from the app, only from the SQL Editor. A trigger on `auth.users` refuses any email not on it, so strangers never get a code. The admin and managers add and remove guests in Settings > Authorized users; removal takes effect immediately because every rule checks the list on each request.
- RLS on: `anon` can only select. `authenticated` can insert and update only if `cave_is_member()`. Uploads to `labels` and `cave_remove_bottle` are members only. `identify` checks the caller's token and membership itself.
- Signed out, pages are read-only with "Sign in to …" prompts (`MembersOnly`). A refused email sees "New users must be authorized first."
- Bottle pages have previous and next arrows on the photo (plus left/right keys and a sideways swipe) that step through in-cellar bottles in number order, with "3 of 18".
- Wine card: photo over a blurred, dimmed copy of itself (so the empty space takes the photo's colours). On computers bottle pages widen to max-w-5xl and the card goes side by side (photo left, details right); buttons and forms below stay phone width.

- Before creating a wine, the app checks for an existing wine with the same producer, wine (or varietal, when there's no wine name) and vintage (ignoring case) and offers to add the bottle to it instead.
- `cave_remove_bottle(code)` deletes a bottle added by mistake, only within 24 hours of adding it, logs a `removed` event, and deletes the wine if nothing else uses it.
- Estimated values: the label read gives a quick guess (`claude`). Then `identify` mode `value` has Claude search the web (up to 3 searches, `web_search_20250305`) for that one wine and returns value, range, a note and up to 3 sources, saved as `web`. Lookups use `claude-haiku-5-5` (label reading stays on Sonnet). A lookup runs once in the background when a wine is created, from that device only; otherwise only on request ("Look up the price online instead" in a bottle's edit screen). The weekly email lists wines still on a rough price, linked to their bottle pages. Never per page visit (`AUTO_LOOKUP = false`), since several open tabs duplicated lookups.
- Bottle size: a wine is assumed to be 750 ml. For another size, put it in the wine name, for example "Sonoma Coast Pinot Noir (1.5L)"; the price lookup then prices that size. A magnum is its own wine row, separate from 750 ml bottles of the same wine.
- A value typed on the bottle page is saved as `manual` and is never replaced by a lookup. The wine card shows "Estimated value $46 a bottle (3 sources ›)"; tapping it opens the note and the source links.

## Daily limits

Enforced in the database by `supabase/limits.sql` (triggers, a private `cave_usage` counter and a storage policy), so they hold even against direct API calls. Days are Pacific time.

- 500 bottles added, 500 new wines, 20 bottles opened, 500 label reads, 500 photo uploads (5 MB max), 2000 events.
- Triggers also set all timestamps server side, so the browser can't backdate around the counts.
- Limit errors start with `CAVE_LIMIT:`. The app strips that prefix and shows the rest.

## Views

One single-page app. If the URL has `?b=`, show the sticker view. If it has `?scan=`, show the scan view. Otherwise show the cellar.

### Scan view (`?scan=1`, `?scan=fridge`, `?scan=cave`)

Photo path for bottles with no sticker, or people who don't scan stickers.

- The start screen's headline is the action ("Take a photo of the bottle"), with three short numbered steps below it: photo, Cave finds it, then choose opening or adding.
- While a photo is being read, the start screen is replaced by "Looking up this bottle": the photo itself with a sweeping highlight, a spinner and the current step, so it's clear to wait.
- If the photo shows a Cave sticker's QR code, the phone decodes it (jsQR, no Claude call) and jumps to `?b={code}`.
- Take a label photo. `identify` runs in `match` mode: it gets the cellar's wine list and says which wine this is (same producer, wine and vintage), or none.
- Match, to help spot a bottle scanned twice: the photo carries a badge "Last added today, 10:42 AM"; a bottle added in the last 12 hours gets a highlighted note ("22 minutes ago. If that was this bottle, it's already in the cellar"); and every bottle of the wine in the cellar is listed newest first with when it was added, its number and location, marked Today when it was.
- Match: show the wine, how many bottles are in the cellar, and "I'm opening this bottle" (prefers a bottle with no sticker, with a picker when there are several), or "I'm adding another bottle of this".
- No match: show close wines to pick from (each with its title, vintage, varietal and region, and which bottle numbers are in the cellar), or a prefilled form to add it as a new wine.
- A wine with no name is titled by its varietal ("3 Steves Winery Zinfandel"), and the duplicate check compares the varietal when the name is blank. `supabase/merge-duplicate-wines.sql` merges wines saved twice.
- Every label photo has its sides trimmed around the label box `identify` returns (with generous margin) before it is saved. The full height is always kept so the top and bottom of the bottle are never cut off.
- Location is a dropdown (`LocationPicker`): No location, Wine fridge, Wine cave, any location already used on a bottle, or "Add a new location". The last pick is remembered on the phone for 2 hours (then back to No location), and a poster's location overrides it. Save buttons name the location ("Add to Wine cave") so a carried-over pick is seen before saving.

### Sticker view (`?b=042`)

Three states, picked by looking up `code` in `bottles`:

1. **Unused sticker** (no row): "New bottle. Add a wine to sticker 042."
   - Take or upload a label photo. Upload it to Storage, call the `identify` function, show the returned fields in an editable form.
   - Or pick an existing wine from a search list, for a second bottle of something already in the cellar.
   - Save creates the `wines` row if needed, the `bottles` row and an `added` event.
2. **In the cellar**: label photo, producer, name and vintage large. A pencil on the card (members) opens one edit screen: replace the photo (saved straight away, for every bottle of the wine), all the details including the estimated value (saved as `manual`), location, and a trash "Remove this bottle" link (first 24 hours only). One big button: "I'm opening this bottle". A "Who's opening it?" field, prefilled with the phone's owner, saved only as `opened_by`. Confirm sets `status = opened`, `opened_at`, `opened_by` and writes an `opened` event.
3. **Opened**: "Opened Dec 12 by Alison." An Undo button puts it back in the cellar and writes `undo_open`. Undo is always available. The pencil works here too.

Editing details (for example a vintage that is only on the back label):
- Only producer, wine or vintage changes ask questions. If the new details match another wine, offer to move this bottle (or all bottles of this wine) there. If other bottles share the wine, ask "Just this bottle" (a new wine row, same photo) or "All N bottles".
- A web or label price no longer fits a changed producer, wine or vintage, so it drops back to a rough guess with no sources. A manual value is kept.
- Every edit writes an `edited` event.

Opening must be idempotent: update only where `status = 'in_cellar'`, so a double scan does nothing.

### Cellar view (no `?b=`)

- Responsive: phones get a list; on wider screens (md and up) the page widens to max-w-6xl, the Scan button joins the top row, filter chips wrap beside the search box, and wines show as a table (photo, No., wine, vintage, varietal, region, location, bottles, value, added) with sortable headings. Sticker and scan pages stay phone width.
- Bottles in the cellar grouped by wine, one compact row each with a label thumbnail (lazy loaded), vintage, varietal, region and value.
- A row with one bottle links straight to that bottle. A row with several shows "N bottles" and expands to list them, each linking to its bottle.
- Selecting bottles: on computers the table always has a checkbox column (header box selects all shown); on phones a "Select" chip at the end of the filter row turns on checkboxes. Once anything is ticked a slim bar sticks to the top: ✕, "N selected", "Select all N", and "Move to ▾" (known locations, No location, New location…). Picking a location moves them at once and shows "Moved N bottles to X. Undo" for 10 seconds; Undo puts each back where it was.
- Moves are logged as `moved` events with `detail` "from X to Y" (`supabase/history-moves.sql`), also from the edit screen's location field, and History shows them. Undo erases the move's entries (`cave_forget_moves`, `supabase/undo-moves.sql`) instead of logging a move back.
- History records only real changes: saving the edit screen with nothing changed records nothing, and an edit's `detail` says what changed ("vintage 2024 → 2023, value $46 → $50").
- Top of the cellar page: on computers one row with the count left, the Cellar/History tabs centred, and the number box and Scan right; on phones the tabs drop below Scan.
- Search box plus filter chips (native pickers): Winery, Varietal, Region, Country, Vintage (NV included), Location (No location listed first when any bottle lacks one), with bottle counts; and Sort with both directions (name, bottle number, vintage, value, date added). On computers clicking a column heading sorts by it and clicking again reverses it (▴/▾). A "No." column shows the bottle number (lowest plus "+N" for wines with several); on phones the number leads the small line under each wine. "Showing X of Y bottles" and Clear when filtering.
- A "History" tab listing recent events.
- Account at the top right of every page (`AccountMenu` in the header): signed out, a person icon and "Log in" (opens a sign-in pop-up); signed in, the person icon and name, opening a menu with Settings (admin and managers) and Sign out. Settings opens the "Authorized users" pop-up: everyone with their role (admin, manager = `owner`, guest), Remove, and "Add user" (name, email, Submit; always a guest). Bottle and scan pages end with "Back to cellar"; every page ends with a small "© {current year} ALO". Loading shows a spinner.
- A box to type a sticker number and jump to `?b={code}`.
- A "Scan a bottle" button that opens the scan view.

That's the whole UI. No settings page.

## Edge Function: `identify`

- Deploy with `--no-verify-jwt`, and return CORS headers for `https://buysacoke.com`.
- Input: a base64 image and `mode` (`add` or `match`), or `mode: 'value'` with one `wine` and no image.
- Send the image to Claude and ask for JSON only: producer, name, vintage, varietal, region, country, notes (2 to 3 sentences on style and food pairings), and the label's bounding box as fractions of the image.
- In `match` mode it also sends the cellar's wine list (short IDs, producer, wine, varietal, vintage, bottle count; many labels have no wine name, only the grape, so the varietal tells those apart) and returns `match` (a wine id or null) and `similar` (up to 3 wine ids).
- Counts against the daily label-read limit before calling Claude. Nothing is saved here. The client saves after the user confirms.

## Edge Function: `audit`

- Supabase Cron calls it every Sunday evening (`0 2 * * 1` UTC) with the header `x-cave-token` = the `AUDIT_TOKEN` secret.
- Emails Austin (`AUDIT_EMAILS`) a weekly recap from `cave@buysacoke.com` via Resend: bottles in the cellar (total, value, by location), failed checks at the top (a bottle whose wine row is missing, an opened bottle with no `opened` event), bottles with no location, everything from the last 7 days, five random bottles to spot check on the shelf, the inventory table, and a CSV of the full inventory.
- The weekly email is also the heartbeat. If it doesn't arrive, something is down.

## `scripts/sticker-codes.js`

Writes `stickers.csv` with columns `code,url` for codes 001 to N, ready to send to the sticker printer.

## Configuration

- Build time (GitHub Actions variables): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. Both are public by design.
- Edge Function secrets: `ANTHROPIC_API_KEY`, `RESEND_API_KEY`, `AUDIT_EMAILS`, `AUDIT_TOKEN`, `AUDIT_FROM`.
- GitHub Actions secret: `SUPABASE_SERVICE_KEY` (for the Photo styles job only).
- Never put the Anthropic or Resend key in the client or the repo. The repo is public.
