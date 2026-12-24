// Reads a wine label photo with Claude and returns structured fields.
// Deploy: supabase functions deploy identify --no-verify-jwt
// Secret: supabase secrets set ANTHROPIC_API_KEY=...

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
  try {
    const { image, mediaType = 'image/jpeg' } = await req.json()
    if (!image) return json({ error: 'No image' }, 400)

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
