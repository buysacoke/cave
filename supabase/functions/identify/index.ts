// Reads a wine label photo with Claude and returns structured fields.
// Deploy: supabase functions deploy identify --no-verify-jwt
//   (or paste into Edge Functions > Deploy a new function > Via Editor, then turn off JWT verification)
// Only people on the cave_members list can use it: the caller's sign-in token is checked below.
// Secret: ANTHROPIC_API_KEY. SUPABASE_URL and the admin key are provided by Supabase.

import { createClient } from 'npm:@supabase/supabase-js@2'

// Admin key for this project. Older projects provide SUPABASE_SERVICE_ROLE_KEY,
// newer ones provide SUPABASE_SECRET_KEYS as a JSON dictionary of named keys.
function adminKey(): string {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (legacy) return legacy
  const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}')
  return keys.default ?? Object.values(keys)[0] ?? ''
}

const DAILY_LABEL_READS = 500
const MAX_IMAGE_BASE64 = 7_000_000 // about 5 MB of image

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const FIELDS = `{"producer": string|null, "name": string|null, "vintage": number|null, "varietal": string|null, "region": string|null, "country": string|null, "notes": string|null, "est_value": number|null, "label_box": {"x": number, "y": number, "w": number, "h": number}|null`

const RULES = `"name" is the wine or cuvee name, not the producer. "varietal" is the grape or blend, inferred from the appellation if the label doesn't say. "notes" is 2 to 3 plain sentences on the style and good food pairings. "est_value" is your best estimate of the typical current US retail price of one 750 ml bottle of this exact wine and vintage, in US dollars, as a plain number; null if you have no idea. "label_box" is the front label's bounding box as fractions of the image width and height (x and y are the top-left corner, all values between 0 and 1), or null if you can't find a label. Use null for anything you can't tell.`

function addPrompt() {
  return `This is a photo of a wine bottle label. Reply with JSON only, no prose and no code fences, in exactly this shape:
${FIELDS}}
${RULES}`
}

function matchPrompt(list: string) {
  return `This is a photo of a wine bottle label. Here are the wines already in this cellar, one per line as ID | producer | wine | varietal | vintage | bottles in the cellar:
${list || '(the cellar is empty)'}

Reply with JSON only, no prose and no code fences, in exactly this shape:
${FIELDS}, "match": string|null, "similar": string[]}
${RULES}
"match" is the ID of the wine in the list that is exactly this wine: same producer, same wine and same vintage. Many labels have no wine name, only the grape (for example "2019 Zinfandel"): then the wine column is blank and the varietal tells the wines apart, so a blank-named wine matches when the producer, varietal and vintage agree. If no listed wine is exactly this wine, or you are not sure, use null. A different vintage of the same wine is NOT a match. "similar" lists up to 3 IDs of listed wines that look close (same producer or same wine in another vintage), or an empty array.`
}

function valuePrompt(w: Record<string, unknown>) {
  const clean = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').slice(0, 120)
  return `Find the current typical US retail price of one bottle of this wine. Assume a standard 750 ml bottle unless the wine's name gives another size, such as "(1.5L)" or "magnum", and then price that size:
Producer: ${clean(w.producer)}
Wine: ${clean(w.name)}
Vintage: ${w.vintage ?? 'NV'}
Region: ${clean(w.region)}
Grape: ${clean(w.varietal)}

Search US retailer listings and wine price sites. Use at most 3 searches. Prefer this exact vintage. If you can only find other vintages, use the closest one and say so. If the wine is mostly sold by the winery, the winery's own price counts.

When you are done, end your reply with JSON only, no code fences, in exactly this shape:
{"value": number|null, "low": number|null, "high": number|null, "note": string}
"value" is your best single estimate in US dollars for one bottle of that size. "low" and "high" are the range you saw. "note" is one short plain sentence on what it is based on, for example "Median of 4 US retail listings for the 2019 vintage." Use null for value if you found nothing useful.`
}

// Value mode: Claude searches the web for one wine's price.
async function webValue(wine: Record<string, unknown>) {
  const messages: unknown[] = [{ role: 'user', content: valuePrompt(wine) }]
  let data: { content?: Array<Record<string, any>>; stop_reason?: string } = {}
  const blocks: Array<Record<string, any>> = []
  for (let turn = 0; turn < 4; turn++) {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': Deno.env.get('ANTHROPIC_API_KEY') ?? '',
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: 'claude-haiku-5-5', // price lookups: Haiku is plenty for reading prices off search results, and far cheaper
        max_tokens: 2000,
        tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 3, user_location: { type: 'approximate', country: 'US' } }],
        messages,
      }),
    })
    if (!r.ok) throw new Error(`Claude API ${r.status}: ${await r.text()}`)
    data = await r.json()
    blocks.push(...(data.content ?? []))
    if (data.stop_reason !== 'pause_turn') break
    messages.push({ role: 'assistant', content: data.content }) // a long search was paused: send it back to continue
  }

  // Sources: pages Claude cited, else the first search results.
  const seen = new Map<string, string>()
  for (const b of blocks) {
    for (const c of b.citations ?? []) if (c.url && !seen.has(c.url)) seen.set(c.url, c.title ?? c.url)
  }
  if (!seen.size) {
    for (const b of blocks) {
      if (b.type !== 'web_search_tool_result' || !Array.isArray(b.content)) continue
      for (const res of b.content) if (res.url && !seen.has(res.url)) seen.set(res.url, res.title ?? res.url)
    }
  }
  const sources = [...seen].slice(0, 3).map(([url, title]) => ({ url, title }))

  const text = blocks.filter((b) => b.type === 'text').map((b) => b.text).join('\n')
  const all = text.match(/\{[^{}]*"value"[^{}]*\}/g)
  const out = all ? JSON.parse(all[all.length - 1]) : {}
  const money = (v: unknown) => (typeof v === 'number' && v > 0 && v < 100000 ? Math.round(v * 100) / 100 : null)
  return {
    value: money(out.value),
    low: money(out.low),
    high: money(out.high),
    note: typeof out.note === 'string' ? out.note.slice(0, 300) : null,
    sources,
  }
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
}

// Calls Claude. res.text is a promise of the reply's text.
async function callClaude(content: unknown[]) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': Deno.env.get('ANTHROPIC_API_KEY') ?? '',
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ model: 'claude-sonnet-5-5', max_tokens: 1500, messages: [{ role: 'user', content }] }),
  })
  return {
    ok: r.ok,
    status: r.status,
    text: r.ok
      ? r.json().then((d) => (d.content?.find((c: { type: string }) => c.type === 'text')?.text ?? '{}') as string)
      : r.text(),
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  try {
    const { image, mediaType = 'image/jpeg', mode = 'add', wine } = await req.json()
    if (mode === 'value') {
      if (!wine || typeof wine !== 'object' || !(wine.producer || wine.name)) return json({ error: 'Send one wine' }, 400)
    } else {
      if (typeof image !== 'string' || !image) return json({ error: 'No image' }, 400)
      if (image.length > MAX_IMAGE_BASE64) return json({ error: 'Photo is too large' }, 413)
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(mediaType)) return json({ error: 'Unsupported image type' }, 400)
    }

    const db = createClient(Deno.env.get('SUPABASE_URL')!, adminKey())

    // Signed in, and on the list? (The public site key alone is not enough.)
    const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
    const { data: who } = token ? await db.auth.getUser(token) : { data: { user: null } }
    const email = who?.user?.email?.toLowerCase()
    const { data: member } = email
      ? await db.from('cave_members').select('name').eq('email', email).maybeSingle()
      : { data: null }
    if (!member) return json({ error: 'Sign in to read labels.' }, 401)

    // Count this read against the daily limit before spending anything on Claude.
    const { data: allowed, error: countError } = await db.rpc('cave_count_label_read', { max_per_day: DAILY_LABEL_READS })
    if (countError) return json({ error: `Usage check failed: ${countError.message}` }, 500)
    if (!allowed) {
      return json({ error: `The daily limit of ${DAILY_LABEL_READS} label reads has been reached. Fill in the details by hand, or try again tomorrow.` }, 429)
    }

    const clean = (v: unknown) => String(v ?? '').replace(/[|\n]/g, ' ').slice(0, 80)

    // Value mode: look up one wine's price on the web. No photo.
    if (mode === 'value') return json(await webValue(wine))

    // In match mode, give Claude the cellar's wine list so it can say which one this is.
    let prompt = addPrompt()
    const ids = new Map<string, string>()
    if (mode === 'match') {
      const [{ data: wines, error: wErr }, { data: bottles, error: bErr }] = await Promise.all([
        db.from('wines').select('id, producer, name, varietal, vintage'),
        db.from('bottles').select('wine_id').eq('status', 'in_cellar'),
      ])
      if (wErr || bErr) return json({ error: `Couldn't load the cellar: ${(wErr || bErr)!.message}` }, 500)
      const count = new Map<string, number>()
      for (const b of bottles ?? []) count.set(b.wine_id, (count.get(b.wine_id) ?? 0) + 1)
      const lines = (wines ?? []).map((w, i) => {
        const id = `W${i + 1}`
        ids.set(id, w.id)
        return `${id} | ${clean(w.producer)} | ${clean(w.name)} | ${clean(w.varietal)} | ${w.vintage ?? 'NV'} | ${count.get(w.id) ?? 0}`
      })
      prompt = matchPrompt(lines.join('\n'))
    }

    const res = await callClaude([
      { type: 'image', source: { type: 'base64', media_type: mediaType, data: image } },
      { type: 'text', text: prompt },
    ])
    if (!res.ok) return json({ error: `Claude API ${res.status}: ${await res.text}` }, 502)

    const text = await res.text
    const found = text.match(/\{[\s\S]*\}/)
    const out = JSON.parse(found ? found[0] : '{}')

    // Only keep a sensible label box.
    const b = out.label_box
    const ok = b && [b.x, b.y, b.w, b.h].every((v: unknown) => typeof v === 'number' && v >= 0 && v <= 1) && b.w > 0.05 && b.h > 0.05
    const result: Record<string, unknown> = {
      producer: out.producer ?? null,
      name: out.name ?? null,
      vintage: out.vintage ?? null,
      varietal: out.varietal ?? null,
      region: out.region ?? null,
      country: out.country ?? null,
      notes: out.notes ?? null,
      est_value: typeof out.est_value === 'number' && out.est_value > 0 && out.est_value < 100000 ? Math.round(out.est_value * 100) / 100 : null,
      box: ok ? { x: b.x, y: b.y, w: b.w, h: b.h } : null,
    }
    if (mode === 'match') {
      result.match = ids.get(out.match) ?? null
      result.similar = (Array.isArray(out.similar) ? out.similar : []).map((id: string) => ids.get(id)).filter(Boolean)
    }
    return json(result)
  } catch (err) {
    return json({ error: String(err) }, 500)
  }
})
