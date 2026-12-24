// Daily audit. Supabase Cron calls this once a day.
// Emails on Sundays (Pacific time), whenever a check fails, or when called with ?force=1.
// Deploy: supabase functions deploy audit --no-verify-jwt
// Secrets: RESEND_API_KEY, AUDIT_EMAILS (comma separated), optional AUDIT_FROM

import { createClient } from 'npm:@supabase/supabase-js@2'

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

const title = (w: Wine | null) => (w ? [w.producer, w.name].filter(Boolean).join(' ') || 'Unnamed wine' : 'MISSING WINE')
const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles', weekday: 'short', month: 'short', day: 'numeric' })
const csvCell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')

Deno.serve(async (req) => {
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const weekAgo = new Date(Date.now() - 7 * 86400_000).toISOString()

  const [{ data: bottles, error: bErr }, { data: events, error: eErr }, { data: openedEvents }] = await Promise.all([
    db.from('bottles').select('*, wine:wines(id, producer, name, vintage)'),
    db.from('events').select('*').gte('at', weekAgo).order('at'),
    db.from('events').select('code').eq('kind', 'opened'),
  ])
  if (bErr || eErr) return new Response(`query failed: ${(bErr || eErr)!.message}`, { status: 500 })

  const all = (bottles ?? []) as Bottle[]
  const week = (events ?? []) as Event[]
  const inCellar = all.filter((b) => b.status === 'in_cellar')

  // Checks
  const problems: string[] = []
  const openedCodes = new Set((openedEvents ?? []).map((e: { code: string }) => e.code))
  for (const b of all) {
    if (!b.wine) problems.push(`Sticker ${b.code} points to a wine that no longer exists.`)
    if (b.status === 'opened' && !openedCodes.has(b.code)) problems.push(`Sticker ${b.code} is opened but has no "opened" event.`)
  }
  if (week.some((e) => new Date(e.at).getTime() > Date.now() + 60_000)) problems.push('There are events dated in the future.')

  const url = new URL(req.url)
  const pacificDay = new Date().toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles', weekday: 'short' })
  const shouldEmail = url.searchParams.get('force') === '1' || pacificDay === 'Sun' || problems.length > 0
  if (!shouldEmail) return Response.json({ ok: true, inCellar: inCellar.length, problems, emailed: false })

  // Report
  const byWine = new Map<string, { wine: Wine | null; n: number }>()
  for (const b of inCellar) {
    const g = byWine.get(b.wine_id) ?? { wine: b.wine, n: 0 }
    g.n++
    byWine.set(b.wine_id, g)
  }
  const wineRows = [...byWine.values()]
    .sort((a, b) => title(a.wine).localeCompare(title(b.wine)))
    .map((g) => `<tr><td>${esc(title(g.wine))}</td><td>${g.wine?.vintage ?? ''}</td><td align="right">${g.n}</td></tr>`)
    .join('')
  const wineFor = new Map(all.map((b) => [b.code, b.wine]))
  const added = week.filter((e) => e.kind === 'added')
  const opened = week.filter((e) => e.kind === 'opened')
  const eventLine = (e: Event) =>
    `<li>No. ${e.code} ${esc(title(wineFor.get(e.code) ?? null))}, ${day(e.at)}${e.who ? ` by ${esc(e.who)}` : ''}</li>`
  const spot = [...inCellar].sort(() => Math.random() - 0.5).slice(0, 5)

  const html = `<div style="font-family:Georgia,serif;color:#2a2220;max-width:560px">
<h2 style="color:#5b1f28">Cave weekly audit</h2>
<p><b>${inCellar.length}</b> bottles in the cellar, ${byWine.size} different wines.</p>
${problems.length ? `<h3 style="color:#b00020">Problems</h3><ul>${problems.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : '<p>All checks passed.</p>'}
<h3>Opened this week (${opened.length})</h3><ul>${opened.map(eventLine).join('') || '<li>None</li>'}</ul>
<h3>Added this week (${added.length})</h3><ul>${added.map(eventLine).join('') || '<li>None</li>'}</ul>
<h3>Spot check</h3><p>Go look for these on the shelf. If one is missing, someone took it without scanning.</p>
<ul>${spot.map((b) => `<li>No. ${b.code} ${esc(title(b.wine))}${b.location ? `, ${esc(b.location)}` : ''}</li>`).join('') || '<li>Cellar is empty</li>'}</ul>
<h3>Inventory</h3><table cellpadding="4" style="border-collapse:collapse">${wineRows}</table>
<p style="color:#6b574c;font-size:13px">Full inventory attached as a CSV.</p></div>`

  const csv = [
    ['code', 'producer', 'name', 'vintage', 'location', 'added_at'].join(','),
    ...inCellar.map((b) =>
      [b.code, b.wine?.producer, b.wine?.name, b.wine?.vintage, b.location, b.added_at].map(csvCell).join(','),
    ),
  ].join('\n')

  const to = (Deno.env.get('AUDIT_EMAILS') ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${Deno.env.get('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: Deno.env.get('AUDIT_FROM') ?? 'Cave <onboarding@resend.dev>',
      to,
      subject: `Cave: ${inCellar.length} bottles${problems.length ? `, ${problems.length} problem(s)` : ''}`,
      html,
      attachments: [{ filename: `cave-inventory-${new Date().toISOString().slice(0, 10)}.csv`, content: btoa(csv) }],
    }),
  })
  if (!res.ok) return new Response(`email failed: ${await res.text()}`, { status: 502 })
  return Response.json({ ok: true, inCellar: inCellar.length, problems, emailed: true })
})
