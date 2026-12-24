// Daily audit. Supabase Cron calls this every evening (05:00 UTC, about 9 pm Pacific).
// Emails a digest on any day with activity, every Sunday (with the full inventory CSV),
// whenever a check fails or a daily limit gets close, and when called with ?force=1.
// Deploy: supabase functions deploy audit --no-verify-jwt
// Secrets: RESEND_API_KEY, AUDIT_EMAILS (comma separated), optional AUDIT_FROM

import { createClient } from 'npm:@supabase/supabase-js@2'

// Admin key for this project. Older projects provide SUPABASE_SERVICE_ROLE_KEY,
// newer ones provide SUPABASE_SECRET_KEYS as a JSON dictionary of named keys.
function adminKey(): string {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (legacy) return legacy
  const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}')
  return keys.default ?? Object.values(keys)[0] ?? ''
}

const LIMITS = { added: 500, opened: 20, labelReads: 500 }

type Wine = { id: string; producer: string | null; name: string | null; vintage: number | null }
type Bottle = {
  code: string
  wine_id: string
  status: string
  location: string | null
  added_at: string
  opened_at: string | null
  opened_by: string | null
  wine: Wine | null
}
type Event = { code: string; kind: string; who: string | null; at: string }

const TZ = 'America/Los_Angeles'
const title = (w: Wine | null) => (w ? [w.producer, w.name].filter(Boolean).join(' ') || 'Unnamed wine' : 'MISSING WINE')
const time = (iso: string) => new Date(iso).toLocaleString('en-US', { timeZone: TZ, weekday: 'short', hour: 'numeric', minute: '2-digit' })
const csvCell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
const LABEL: Record<string, string> = { added: 'Added', opened: 'Opened', undo_open: 'Put back', edited: 'Edited' }

Deno.serve(async (req) => {
  const db = createClient(Deno.env.get('SUPABASE_URL')!, adminKey())
  const dayAgo = new Date(Date.now() - 86400_000).toISOString()
  const todayPacific = new Date().toLocaleDateString('en-CA', { timeZone: TZ })

  const [b, e, o, u] = await Promise.all([
    db.from('bottles').select('*, wine:wines(id, producer, name, vintage)'),
    db.from('events').select('*').gte('at', dayAgo).order('at'),
    db.from('events').select('code').eq('kind', 'opened'),
    db.from('cave_usage').select('label_reads').eq('day', todayPacific).maybeSingle(),
  ])
  const failed = [b, e, o, u].find((r) => r.error)
  if (failed) return new Response(`query failed: ${failed.error!.message}`, { status: 500 })

  const all = (b.data ?? []) as Bottle[]
  const day = (e.data ?? []) as Event[]
  const inCellar = all.filter((x) => x.status === 'in_cellar')
  const labelReads = (u.data as { label_reads: number } | null)?.label_reads ?? 0

  // Checks
  const problems: string[] = []
  const openedCodes = new Set((o.data ?? []).map((x: { code: string }) => x.code))
  for (const x of all) {
    if (!x.wine) problems.push(`Sticker ${x.code} points to a wine that no longer exists.`)
    if (x.status === 'opened' && !openedCodes.has(x.code)) problems.push(`Sticker ${x.code} is opened but has no "opened" event.`)
  }
  const added = day.filter((x) => x.kind === 'added')
  const opened = day.filter((x) => x.kind === 'opened')
  const near = (n: number, max: number, what: string) => {
    if (n >= max * 0.8) problems.push(`${n} of ${max} daily ${what} used. That's unusual and worth a look.`)
  }
  near(added.length, LIMITS.added, 'bottle adds')
  near(opened.length, LIMITS.opened, 'bottle opens')
  near(labelReads, LIMITS.labelReads, 'label reads')

  const url = new URL(req.url)
  const sunday = new Date().toLocaleDateString('en-US', { timeZone: TZ, weekday: 'short' }) === 'Sun'
  const force = url.searchParams.get('force') === '1'
  const activity = day.length > 0 || labelReads > 0
  if (!(force || sunday || problems.length || activity)) {
    return Response.json({ ok: true, inCellar: inCellar.length, emailed: false })
  }

  const wineFor = new Map(all.map((x) => [x.code, x.wine]))
  const eventLine = (x: Event) =>
    `<li>${LABEL[x.kind] ?? x.kind} No. ${x.code} ${esc(title(wineFor.get(x.code) ?? null))}, ${time(x.at)}${x.who ? ` by ${esc(x.who)}` : ''}</li>`
  const spot = [...inCellar].sort(() => Math.random() - 0.5).slice(0, 5)
  const byWine = new Map<string, { wine: Wine | null; n: number }>()
  for (const x of inCellar) {
    const g = byWine.get(x.wine_id) ?? { wine: x.wine, n: 0 }
    g.n++
    byWine.set(x.wine_id, g)
  }
  const wineRows = [...byWine.values()]
    .sort((a, z) => title(a.wine).localeCompare(title(z.wine)))
    .map((g) => `<tr><td>${esc(title(g.wine))}</td><td>${g.wine?.vintage ?? ''}</td><td align="right">${g.n}</td></tr>`)
    .join('')

  const html = `<div style="font-family:Georgia,serif;color:#2a2220;max-width:560px">
<h2 style="color:#5b1f28">Cave ${sunday ? 'weekly' : 'daily'} report</h2>
<p><b>${inCellar.length}</b> bottles in the cellar, ${byWine.size} different wines.</p>
${problems.length ? `<h3 style="color:#b00020">Look at this</h3><ul>${problems.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : '<p>All checks passed.</p>'}
<h3>Last 24 hours</h3>
<p>${added.length} added (limit ${LIMITS.added}), ${opened.length} opened (limit ${LIMITS.opened}), ${labelReads} label reads today (limit ${LIMITS.labelReads}).</p>
<ul>${day.map(eventLine).join('') || '<li>No activity</li>'}</ul>
${sunday ? `<h3>Spot check</h3><p>Go look for these on the shelf. If one is missing, someone took it without scanning.</p>
<ul>${spot.map((x) => `<li>No. ${x.code} ${esc(title(x.wine))}${x.location ? `, ${esc(x.location)}` : ''}</li>`).join('') || '<li>Cellar is empty</li>'}</ul>
<h3>Inventory</h3><table cellpadding="4" style="border-collapse:collapse">${wineRows}</table>
<p style="color:#6b574c;font-size:13px">Full inventory attached as a CSV.</p>` : ''}</div>`

  const attachments = sunday
    ? [{
      filename: `cave-inventory-${todayPacific}.csv`,
      content: btoa(unescape(encodeURIComponent([
        ['code', 'producer', 'name', 'vintage', 'location', 'added_at'].join(','),
        ...inCellar.map((x) => [x.code, x.wine?.producer, x.wine?.name, x.wine?.vintage, x.location, x.added_at].map(csvCell).join(',')),
      ].join('\n')))),
    }]
    : []

  const subject = problems.length
    ? `Cave: check this (${problems.length})`
    : sunday
    ? `Cave weekly: ${inCellar.length} bottles`
    : `Cave today: ${added.length} added, ${opened.length} opened`

  const to = (Deno.env.get('AUDIT_EMAILS') ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${Deno.env.get('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: Deno.env.get('AUDIT_FROM') ?? 'Cave <onboarding@resend.dev>', to, subject, html, attachments }),
  })
  if (!res.ok) return new Response(`email failed: ${await res.text()}`, { status: 502 })
  return Response.json({ ok: true, inCellar: inCellar.length, problems, emailed: true })
})
