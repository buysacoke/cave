// Weekly recap. Supabase Cron calls this every Sunday evening (02:00 UTC Monday, about 6 pm Pacific).
// Emails the cellar, the last 7 days of activity, any failed checks, a spot check and the full inventory CSV.
// The weekly email is also the heartbeat: if it doesn't arrive, something is down.
// Deploy: supabase functions deploy audit --no-verify-jwt
// Secrets: RESEND_API_KEY, AUDIT_EMAILS (comma separated), AUDIT_TOKEN (sent by the cron job as the x-cave-token header), optional AUDIT_FROM

import { createClient } from 'npm:@supabase/supabase-js@2'

// Admin key for this project. Older projects provide SUPABASE_SERVICE_ROLE_KEY,
// newer ones provide SUPABASE_SECRET_KEYS as a JSON dictionary of named keys.
function adminKey(): string {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (legacy) return legacy
  const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}')
  return keys.default ?? Object.values(keys)[0] ?? ''
}

type Wine = { id: string; producer: string | null; name: string | null; vintage: number | null; est_value: number | null; est_value_source: string | null }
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
const LABEL: Record<string, string> = { added: 'Added', opened: 'Opened', undo_open: 'Put back', edited: 'Edited', removed: 'Removed' }
const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`

Deno.serve(async (req) => {
  // Only the scheduled job knows AUDIT_TOKEN, so nobody else can trigger emails.
  const token = Deno.env.get('AUDIT_TOKEN')
  if (token && req.headers.get('x-cave-token') !== token) return new Response('not allowed', { status: 401 })
  const db = createClient(Deno.env.get('SUPABASE_URL')!, adminKey())
  const weekAgo = new Date(Date.now() - 7 * 86400_000).toISOString()
  const todayPacific = new Date().toLocaleDateString('en-CA', { timeZone: TZ })

  const [b, e, o] = await Promise.all([
    db.from('bottles').select('*, wine:wines(id, producer, name, vintage, est_value, est_value_source)'),
    db.from('events').select('*').gte('at', weekAgo).order('at'),
    db.from('events').select('code').eq('kind', 'opened'),
  ])
  const failed = [b, e, o].find((r) => r.error)
  if (failed) return new Response(`query failed: ${failed.error!.message}`, { status: 500 })

  const all = (b.data ?? []) as Bottle[]
  const week = (e.data ?? []) as Event[]
  const inCellar = all.filter((x) => x.status === 'in_cellar')

  // Checks
  const problems: string[] = []
  const openedCodes = new Set((o.data ?? []).map((x: { code: string }) => x.code))
  for (const x of all) {
    if (!x.wine) problems.push(`No. ${x.code} points to a wine that no longer exists.`)
    if (x.status === 'opened' && !openedCodes.has(x.code)) problems.push(`No. ${x.code} is opened but has no "opened" entry in the history.`)
  }
  const noLocation = inCellar.filter((x) => !x.location?.trim())
  // Wines whose online price lookup never ran or failed: still a rough guess from the label (or no value).
  const roughPrice = new Map<string, Bottle>()
  for (const x of inCellar) {
    const src = x.wine?.est_value_source
    if (x.wine && src !== 'web' && src !== 'manual' && !roughPrice.has(x.wine_id)) roughPrice.set(x.wine_id, x)
  }
  const count = (kind: string) => week.filter((x) => x.kind === kind).length

  const wineFor = new Map(all.map((x) => [x.code, x.wine]))
  const eventLine = (x: Event) =>
    `<li>${LABEL[x.kind] ?? x.kind} No. ${x.code} ${esc(title(wineFor.get(x.code) ?? null))}, ${time(x.at)}${x.who ? ` by ${esc(x.who)}` : ''}</li>`
  const spot = [...inCellar].sort(() => Math.random() - 0.5).slice(0, 5)
  const byWine = new Map<string, { wine: Wine | null; n: number; places: Set<string> }>()
  const byPlace = new Map<string, number>()
  let value = 0
  for (const x of inCellar) {
    const g = byWine.get(x.wine_id) ?? { wine: x.wine, n: 0, places: new Set<string>() }
    g.n++
    g.places.add(x.location?.trim() || 'No location')
    byWine.set(x.wine_id, g)
    const place = x.location?.trim() || 'No location'
    byPlace.set(place, (byPlace.get(place) ?? 0) + 1)
    value += Number(x.wine?.est_value ?? 0)
  }
  const wineRows = [...byWine.values()]
    .sort((a, z) => title(a.wine).localeCompare(title(z.wine)))
    .map((g) => `<tr><td>${esc(title(g.wine))}</td><td>${g.wine?.vintage ?? 'NV'}</td><td>${esc([...g.places].join(', '))}</td><td align="right">${g.n}</td></tr>`)
    .join('')

  const html = `<div style="font-family:Georgia,serif;color:#2a2220;max-width:600px">
<h2 style="color:#5b1f28">Cave weekly recap</h2>
<p><b>${inCellar.length}</b> bottles in the cellar, ${byWine.size} different wines${value ? `, about ${money(value)} estimated` : ''}.<br>
${[...byPlace].sort((a, z) => z[1] - a[1]).map(([p, n]) => `${esc(p)}: ${n}`).join(', ')}</p>
${problems.length ? `<h3 style="color:#b00020">Look at this</h3><ul>${problems.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : '<p>All checks passed.</p>'}
${noLocation.length ? `<p>${noLocation.length} ${noLocation.length === 1 ? 'bottle has' : 'bottles have'} no location. Filter by "No location" in Cave to fix.</p>` : ''}
${roughPrice.size ? `<p>${roughPrice.size === 1 ? 'One wine has' : `${roughPrice.size} wines have`} only a rough price, because the online lookup didn't run or failed. Open one, tap the pencil, then "Look up the price online instead":</p><ul>${[...roughPrice.values()].map((x) => `<li><a href="https://buysacoke.com/cave/?b=${x.code}">${esc(title(x.wine))}${x.wine?.vintage ? ` ${x.wine.vintage}` : ''}</a></li>`).join('')}</ul>` : ''}
<h3>Last 7 days</h3>
<p>${count('added')} added, ${count('opened')} opened, ${count('undo_open')} put back, ${count('edited')} edits.</p>
<ul>${week.map(eventLine).join('') || '<li>No activity</li>'}</ul>
<h3>Spot check</h3><p>Look for these on the shelf. If one is missing, someone took it without scanning.</p>
<ul>${spot.map((x) => `<li>No. ${x.code} ${esc(title(x.wine))}${x.location ? `, ${esc(x.location)}` : ''}</li>`).join('') || '<li>Cellar is empty</li>'}</ul>
<h3>Inventory</h3><table cellpadding="4" style="border-collapse:collapse">${wineRows}</table>
<p style="color:#6b574c;font-size:13px">Full inventory attached as a CSV. <a href="https://buysacoke.com/cave/">Open Cave</a></p></div>`

  const attachments = [{
    filename: `cave-inventory-${todayPacific}.csv`,
    content: btoa(unescape(encodeURIComponent([
      ['code', 'producer', 'name', 'vintage', 'location', 'est_value', 'added_at'].join(','),
      ...inCellar.map((x) =>
        [x.code, x.wine?.producer, x.wine?.name, x.wine?.vintage, x.location, x.wine?.est_value, x.added_at].map(csvCell).join(',')
      ),
    ].join('\n')))),
  }]

  const subject = problems.length
    ? `Cave: check this (${problems.length})`
    : `Cave weekly: ${inCellar.length} bottles, ${count('added')} added, ${count('opened')} opened`

  const to = (Deno.env.get('AUDIT_EMAILS') ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${Deno.env.get('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: Deno.env.get('AUDIT_FROM') ?? 'Cave <cave@buysacoke.com>', to, subject, html, attachments }),
  })
  if (!res.ok) return new Response(`email failed: ${await res.text()}`, { status: 502 })
  return Response.json({ ok: true, inCellar: inCellar.length, problems, emailed: true })
})
