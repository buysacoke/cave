# Cave setup

About an hour, start to finish. Everything is on free plans.

## 1. Test print (before anything else)

Print `Cave sticker test sheet.pdf` at 100% / Actual size. Check the 1 inch square with a ruler. Scan each code with your iPhone camera, then cut a few out and tape them to real bottles (neck and back) and scan them in the cellar's light. Write down the smallest QR size that scans instantly on a curved bottle.

Until the app is live, scanning opens a GitHub 404 page. That's fine. You're only testing that the code scans.

## 2. Supabase project

1. Go to supabase.com, create a new project called `cave` (free plan, region US West). Save the database password somewhere, though the app never uses it.
2. Open **SQL Editor**, click **New query**, paste all of `supabase/schema.sql`, and click **Run**. Choose to run it without enabling RLS. Then do the same with `supabase/limits.sql` (daily limits) `supabase/values-and-remove.sql` (estimated values and removing mistakes) and `supabase/value-sources.sql` (where each value came from).
3. Open **Project Settings > API Keys**. Copy the **Project URL** and the **publishable key** (or the legacy **anon** key). Both are safe to be public.
4. Note the **project ref**, the random string in the Project URL (`https://<ref>.supabase.co`).

## 3. GitHub repo and Pages

1. Create a new **public** repo called `cave` under the `buysacoke` account. Leave it empty (no README).
2. Push this code to it.
3. In the repo, go to **Settings > Pages** and set **Source** to **GitHub Actions**.
4. Go to **Settings > Secrets and variables > Actions**, open the **Variables** tab, and add:
   - `VITE_SUPABASE_URL` = your Project URL
   - `VITE_SUPABASE_ANON_KEY` = your publishable or anon key
5. Go to **Actions > Deploy to GitHub Pages > Run workflow**. In a minute or two the app is live at https://buysacoke.com/cave/ because the repo inherits your existing domain.

Check: https://buysacoke.com/cave/ should say "0 bottles in the cellar".

## 4. Claude and email keys

1. Anthropic API key: console.anthropic.com > API Keys > Create key.
2. Resend key: sign up at resend.com > API Keys > Create.
   - With no domain set up, Resend can only email the address you signed up with. To also email Alison, add `buysacoke.com` under **Domains** in Resend and add the DNS records it shows you wherever buysacoke.com's DNS lives. Then set `AUDIT_FROM` below.

## 5. Edge Functions (Terminal, on your Mac)

```bash
brew install supabase/tap/supabase
git clone https://github.com/buysacoke/cave && cd cave
supabase login
supabase link --project-ref YOUR_REF

supabase secrets set ANTHROPIC_API_KEY=sk-ant-...
supabase secrets set RESEND_API_KEY=re_...
supabase secrets set AUDIT_EMAILS=you@example.com,alison@example.com
# only after verifying buysacoke.com in Resend:
supabase secrets set AUDIT_FROM="Cave <cave@buysacoke.com>"

supabase functions deploy identify --no-verify-jwt
supabase functions deploy audit --no-verify-jwt
```

Check: open `https://YOUR_REF.supabase.co/functions/v1/audit?force=1` in a browser. An audit email should arrive within a minute.

## 6. Daily audit schedule

In the Supabase dashboard, open **Integrations > Cron** (enable it if asked), then **Create job**:

- Name: `cave-audit`
- Schedule: `0 5 * * *` (05:00 UTC, about 9 pm Pacific)
- Type: **Supabase Edge Function**, method POST, function `audit`

It runs every evening and emails on any day with activity, every Sunday, and whenever something looks wrong. If a Sunday email doesn't arrive, something is down.

## 7. End to end test with the printed sheet

1. Scan sticker **001**. You should see "New bottle". Take a photo of a real label and check that Claude fills in the fields. Add it.
2. Scan **001** again. You should see the wine and "I'm opening this bottle". Open it, then tap Undo.
3. Scan **002**, pick "Already have it", choose the same wine. Now the cellar shows 2 bottles of it.
4. Open https://buysacoke.com/cave/ and check the Cellar and History tabs.
5. When you're done testing, delete the test rows in Supabase (**Table Editor**) or leave them.

## 8. Order stickers

```bash
npm install
npm run stickers -- 300
```

That writes `stickers.csv` (code, url). Upload it with your chosen design to a variable data sticker printer. Ask for a proof and scan it before approving the full run.

## 9. Sign-in, weekly email and photo styles (Dec 2026)

Do these in order. Step 4 locks the old site out of saving, so tell Claude as soon as it's done and the new site goes live.

1. **Resend (sends the sign-in codes and the weekly email).** Sign up at resend.com. Domains > Add domain > `buysacoke.com`, then add the DNS records it shows wherever buysacoke.com's DNS is managed, and wait for "Verified". API Keys > Create API key (Sending access). Copy it.
2. **Supabase email sending.** Authentication > Emails > SMTP Settings > enable custom SMTP:
   host `smtp.resend.com`, port `465`, username `resend`, password = the Resend key, sender email `cave@buysacoke.com`, sender name `Cave`.
3. **Supabase email templates.** Authentication > Emails > Templates. In both **Magic Link** and **Confirm signup**:
   subject `Your Cave code: {{ .Token }}`, body `<p>Your Cave sign-in code is <strong>{{ .Token }}</strong>. It works for an hour.</p>`.
   Also Authentication > URL Configuration > Site URL: `https://buysacoke.com/cave/`. Make sure **Authentication > Sign In / Providers > Allow new users to sign up** is ON. Supabase creates the account the first time someone asks for a code, and the list in `sign-in.sql` blocks every email that isn't on it. With this off, everyone (you included) gets "Signups not allowed".
4. **SQL Editor:** open `supabase/sign-in.sql`, put your and Alison's emails in the insert at the bottom, run it. Then run `supabase/photo-styles.sql`.
5. **Edge Functions.** `identify`: paste the new code from `supabase/functions/identify/index.ts` and deploy (Verify JWT stays off).
   `audit`: Deploy a new function > Via Editor, name `audit`, paste `supabase/functions/audit/index.ts`, deploy, turn Verify JWT off.
   Edge Functions > Secrets: `RESEND_API_KEY` = the Resend key, `AUDIT_EMAILS` = your email, `AUDIT_FROM` = `Cave <cave@buysacoke.com>`, `AUDIT_TOKEN` = any long random word.
6. **Weekly schedule.** Integrations > Cron > Create job: name `cave-weekly`, schedule `0 2 * * 1` (Sunday about 6 pm Pacific), type Supabase Edge Function, function `audit`, method POST, add header `x-cave-token` = the same word as `AUDIT_TOKEN`. Run it once to get the first email now.
7. **Photo styles.** GitHub repo > Settings > Secrets and variables > Actions > New repository secret: `SUPABASE_SERVICE_KEY` = Supabase > Project Settings > API Keys > the secret key. Then Actions > Photo styles > Run workflow. After that it runs every hour by itself.
