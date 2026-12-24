import { createClient } from '@supabase/supabase-js'

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY,
)

// Sticker codes are always three digits: "42" and "042" are the same sticker.
export function normalizeCode(raw) {
  const digits = String(raw ?? '').replace(/\D/g, '')
  if (!digits) return null
  return digits.padStart(3, '0')
}

export function stickerUrl(code) {
  return `${import.meta.env.BASE_URL}?b=${code}`
}

export function photoUrl(path) {
  if (!path) return null
  return supabase.storage.from('labels').getPublicUrl(path).data.publicUrl
}

export function wineTitle(w) {
  if (!w) return 'Unknown wine'
  return [w.producer, w.name].filter(Boolean).join(' ') || 'Unnamed wine'
}

export function formatDate(iso) {
  if (!iso) return ''
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

// Turn database and function errors into something readable.
export function friendlyError(message) {
  const m = String(message || 'Something went wrong')
  const limit = m.match(/CAVE_LIMIT: (.*)/)
  return limit ? limit[1] : m
}

// supabase.functions.invoke hides the function's own error text. Dig it out.
export async function functionError(error) {
  try {
    const body = await error.context.json()
    if (body?.error) return body.error
  } catch {
    /* not JSON */
  }
  return error.message
}

export async function logEvent(code, kind, who = null) {
  await supabase.from('events').insert({ code, kind, who: who || null })
}

// Phone photos are huge. Shrink to a JPEG that is fine for Claude and cheap to store.
export async function shrinkPhoto(file, max = 1600) {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
  const base64 = await new Promise((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.readAsDataURL(blob)
  })
  return { blob, base64 }
}

const WHO_KEY = 'cave-who'
export const rememberedWho = () => {
  try {
    return localStorage.getItem(WHO_KEY) || ''
  } catch {
    return ''
  }
}
export const rememberWho = (who) => {
  try {
    localStorage.setItem(WHO_KEY, who)
  } catch {
    /* private browsing */
  }
}
