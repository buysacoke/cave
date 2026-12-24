// Reads a wine label photo with Claude and returns structured fields.
// Deploy: supabase functions deploy identify --no-verify-jwt
//   (or paste into Edge Functions > Deploy a new function > Via Editor, then turn off JWT verification)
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

const PROMPT = `This is a photo of a wine bottle label. Reply with JSON only, no prose and no code fences, in exactly this shape:
{"producer": string|null, "name": string|null, "vintage": number|null, "varietal": string|null, "region": string|null, "country": string|null, "notes": string|null}
"name" is the wine or cuvee name, not the producer. "varietal" is the grape or blend, inferred from the appellation if the label doesn't say. "notes" is 2 to 3 plain sentences on the style and good food pairings. Use null for anything you can't tell.`

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  try {
    const { image, mediaType = 'image/jpeg' } = await req.json()
    if (typeof image !== 'string' || !image) return json({ error: 'No image' }, 400)
    if (image.length > MAX_IMAGE_BASE64) return json({ error: 'Photo is too large' }, 413)
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(mediaType)) return json({ error: 'Unsupported image type' }, 400)

    // Count this read against the daily limit before spending anything on Claude.
    const db = createClient(Deno.env.get('SUPABASE_URL')!, adminKey())
    const { data: allowed, error: countError } = await db.rpc('cave_count_label_read', { max_per_day: DAILY_LABEL_READS })
    if (countError) return json({ error: `Usage check failed: ${countError.message}` }, 500)
    if (!allowed) {
      return json({ error: `The daily limit of ${DAILY_LABEL_READS} label reads has been reached. Fill in the details by hand, or try again tomorrow.` }, 429)
    }

    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': Deno.env.get('ANTHROPIC_API_KEY') ?? '',
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: 'claude-sonnet-5-5',
        max_tokens: 800,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'image', source: { type: 'base64', media_type: mediaType, data: image } },
              { type: 'text', text: PROMPT },
            ],
          },
        ],
      }),
    })
    if (!res.ok) return json({ error: `Claude API ${res.status}: ${await res.text()}` }, 502)

    const data = await res.json()
    const text: string = data.content?.find((c: { type: string }) => c.type === 'text')?.text ?? '{}'
    const match = text.match(/\{[\s\S]*\}/)
    return json(JSON.parse(match ? match[0] : '{}'))
  } catch (err) {
    return json({ error: String(err) }, 500)
  }
})
