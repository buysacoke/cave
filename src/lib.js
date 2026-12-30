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

// A label with no wine name, only the grape ("2019 Zinfandel"), is named by its varietal instead.
export function wineTitle(w) {
  if (!w) return 'Unknown wine'
  return [w.producer, w.name?.trim() || w.varietal].filter(Boolean).join(' ') || 'Unnamed wine'
}

export function formatDate(iso) {
  if (!iso) return ''
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

// Turn database and function errors into something readable.
export function friendlyError(message) {
  const m = String(message || 'Something went wrong')
  const ours = m.match(/CAVE_(?:LIMIT|AUTH): (.*)/)
  if (ours) return ours[1]
  if (/row-level security|permission denied/i.test(m)) return 'Sign in to make changes.'
  return m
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

export async function logEvent(code, kind, detail) {
  const who = phoneUser() || null
  if (detail) {
    const { error } = await supabase.from('events').insert({ code, kind, who, detail })
    if (!error) return
  }
  await supabase.from('events').insert({ code, kind, who }) // before history-moves.sql, or no detail
}

// What an edit changed, in a few words for the history: "vintage 2024 → 2023, value $46 → $50".
const FIELD_NAMES = { producer: 'producer', name: 'wine', vintage: 'vintage', varietal: 'varietal', region: 'region', country: 'country', notes: 'notes' }
export function describeEdit(wine, form) {
  const parts = []
  for (const [k, label] of Object.entries(FIELD_NAMES)) {
    const before = String(wine[k] ?? '').trim()
    const after = String(form[k] ?? '').trim()
    if (before === after) continue
    if (k === 'notes') parts.push('notes')
    else parts.push(`${label} ${before || 'none'} → ${after || 'none'}`)
  }
  const v0 = wine.est_value != null ? Number(wine.est_value) : null
  const v1 = toMoney(form.est_value)
  if (v0 !== v1) parts.push(`value ${v0 == null ? 'none' : formatMoney(v0)} → ${v1 == null ? 'none' : formatMoney(v1)}`)
  return parts.join(', ')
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

// Who is signed in (set by the sign-in provider). The database puts this name on history itself;
// the app uses it to prefill "Who's opening it?".
let member = null
export const setCurrentMember = (m) => {
  member = m
}
export const phoneUser = () => member?.name || ''
export const rememberedWho = phoneUser

// Bottles added by photo (no sticker yet) get numbers from 1001 up.
// Printed stickers are 001 to 312, so the two never collide.
export const PHOTO_CODE_START = 1001
export const hasSticker = (code) => Number(code) < 1000

export const LOCATIONS = { fridge: 'Wine fridge', cave: 'Wine cave' }

// Trim the sides of a photo around the bottle, using the label box Claude found.
// The full height is always kept, so the top and bottom of the bottle are never cut off.
// Falls back to the full photo.
async function cropToBox(blob, box) {
  if (!box) return blob
  const bitmap = await createImageBitmap(blob)
  const W = bitmap.width
  const H = bitmap.height
  const pad = box.w * 0.45 // the bottle is a bit wider than its label, plus breathing room
  const x0 = Math.max(0, Math.round((box.x - pad) * W))
  const x1 = Math.min(W, Math.round((box.x + box.w + pad) * W))
  const w = x1 - x0
  if (w < W * 0.25 || w > W * 0.95) return blob // too narrow to trust, or barely worth trimming
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = H
  canvas.getContext('2d').drawImage(bitmap, x0, 0, w, H, 0, 0, w, H)
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b || blob), 'image/jpeg', 0.88))
}

export function fieldsFrom(w = {}) {
  return {
    producer: w.producer || '',
    name: w.name || '',
    vintage: w.vintage ? String(w.vintage) : '',
    varietal: w.varietal || '',
    region: w.region || '',
    country: w.country || '',
    notes: w.notes || '',
    est_value: w.est_value ? String(w.est_value) : '',
  }
}

// Photo -> Claude -> cropped photo saved to storage.
// Returns { fields, match, similar, photoPath, preview, error }. error is set if Claude couldn't read it,
// in which case the full photo is still saved so the form can be filled in by hand.
export async function readLabel(file, { mode = 'add', tag = 'scan', onStatus = () => {} } = {}) {
  onStatus('Shrinking photo…')
  const { blob, base64 } = await shrinkPhoto(file)
  onStatus('Reading the label…')
  const res = await supabase.functions.invoke('identify', { body: { image: base64, mediaType: 'image/jpeg', mode } })
  let error = null
  let data = {}
  if (res.error) error = await functionError(res.error)
  else data = res.data || {}
  const cropped = await cropToBox(blob, data.box)
  onStatus('Saving the photo…')
  const photoPath = `${tag}-${Date.now()}.jpg`
  const upload = await supabase.storage.from('labels').upload(photoPath, cropped, { contentType: 'image/jpeg' })
  if (upload.error) throw new Error(friendlyError(`Photo upload failed: ${upload.error.message}`))
  return {
    fields: fieldsFrom(data),
    match: data.match || null,
    similar: data.similar || [],
    photoPath,
    preview: URL.createObjectURL(cropped),
    error,
  }
}

export async function createWine(fields, photoPath) {
  const { data, error } = await supabase
    .from('wines')
    .insert({
      ...fields,
      vintage: fields.vintage ? parseInt(fields.vintage, 10) : null,
      est_value: toMoney(fields.est_value),
      est_value_at: toMoney(fields.est_value) ? new Date().toISOString() : null,
      est_value_source: toMoney(fields.est_value) ? 'claude' : null,
      label_photo_path: photoPath || null,
    })
    .select()
    .single()
  if (error) throw new Error(friendlyError(error.message))
  lookUpValue(data).catch(() => {}) // check the price online once, in the background, from this device only
  return data
}

// Add a bottle. With no code, it gets the next free photo number (1001 and up).
export async function addBottle({ wineId, location, code }) {
  let next = code
  if (!next) {
    const { data, error } = await supabase.from('bottles').select('code')
    if (error) throw new Error(friendlyError(error.message))
    const nums = (data || []).map((b) => Number(b.code)).filter((n) => n >= PHOTO_CODE_START)
    next = String(nums.length ? Math.max(...nums) + 1 : PHOTO_CODE_START)
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    const { error } = await supabase
      .from('bottles')
      .insert({ code: next, wine_id: wineId, location: location?.trim() || null })
    if (!error) {
      await logEvent(next, 'added')
      return next
    }
    if (code || error.code !== '23505') throw new Error(friendlyError(error.message))
    next = String(Number(next) + 1) // someone else took that number a moment ago
  }
  throw new Error('Could not find a free bottle number. Try again.')
}

// Mark a bottle opened. Only flips a bottle that is still in the cellar, so a double scan does nothing.
// `openedBy` is whoever drinks it; the event is recorded under this phone's owner.
export async function openBottle(code, openedBy) {
  const who = openedBy
  const { data, error } = await supabase
    .from('bottles')
    .update({ status: 'opened', opened_at: new Date().toISOString(), opened_by: (who || '').trim() || null })
    .eq('code', code)
    .eq('status', 'in_cellar')
    .select()
  if (error) throw new Error(friendlyError(error.message))
  if (data?.length) await logEvent(code, 'opened')
}

export async function undoOpen(code) {
  const { data, error } = await supabase
    .from('bottles')
    .update({ status: 'in_cellar', opened_at: null, opened_by: null })
    .eq('code', code)
    .eq('status', 'opened')
    .select()
  if (error) throw new Error(friendlyError(error.message))
  if (data?.length) await logEvent(code, 'undo_open')
}

// Give a bottle that has no sticker yet the number of the sticker just put on it.
export async function linkSticker(oldCode, newCode) {
  const { error } = await supabase.from('bottles').update({ code: newCode }).eq('code', oldCode)
  if (error) throw new Error(friendlyError(error.message))
  await supabase.from('events').update({ code: newCode }).eq('code', oldCode)
  await logEvent(newCode, 'edited')
}

const toMoney = (v) => {
  const n = parseFloat(String(v ?? '').replace(/[^0-9.]/g, ''))
  return n > 0 ? Math.round(n * 100) / 100 : null
}

export function formatMoney(n) {
  if (n == null || n === '') return ''
  return Number(n).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
}

// Is this wine already in the database? Same producer, wine and vintage, ignoring case.
// With no wine name (a label that only gives the grape), the varietal stands in for it.
// Catches duplicates even when Claude's match misses.
export async function findExistingWine(fields) {
  const producer = fields.producer?.trim()
  const name = fields.name?.trim()
  const varietal = fields.varietal?.trim()
  if (!producer || !(name || varietal)) return null
  const esc = (v) => v.replace(/[\\%_]/g, (c) => `\\${c}`)
  let q = supabase.from('wines').select('*').ilike('producer', esc(producer))
  q = name ? q.ilike('name', esc(name)) : q.or('name.is.null,name.eq.').ilike('varietal', esc(varietal))
  q = fields.vintage ? q.eq('vintage', parseInt(fields.vintage, 10)) : q.is('vintage', null)
  const { data } = await q.limit(1)
  const wine = data?.[0]
  if (!wine) return null
  const { count } = await supabase
    .from('bottles')
    .select('code', { count: 'exact', head: true })
    .eq('wine_id', wine.id)
    .eq('status', 'in_cellar')
  return { ...wine, inCellar: count || 0 }
}

// Remove a bottle added by mistake (only within 24 hours of adding it; the database enforces that).
export async function removeBottle(code) {
  const { error } = await supabase.rpc('cave_remove_bottle', { p_code: code, p_who: rememberedWho() || null })
  if (error) throw new Error(friendlyError(error.message))
}

// Look up one wine's price on the web (Claude with web search) and save it.
export async function lookUpValue(wine) {
  const res = await supabase.functions.invoke('identify', {
    body: {
      mode: 'value',
      wine: { producer: wine.producer, name: wine.name, vintage: wine.vintage, region: wine.region, varietal: wine.varietal },
    },
  })
  if (res.error) throw new Error(await functionError(res.error))
  const v = res.data || {}
  const update = {
    est_value_source: 'web',
    est_value_at: new Date().toISOString(),
    est_value_note: v.note || (v.value == null ? 'No prices found online.' : null),
    est_value_sources: v.sources?.length ? v.sources : null,
  }
  if (v.value != null) update.est_value = v.value
  const { error } = await supabase.from('wines').update(update).eq('id', wine.id)
  if (error) throw new Error(friendlyError(error.message))
  return { ...wine, ...update }
}

// Wines whose value hasn't been looked up online (and wasn't typed in) get looked up, a few per visit.
export const needsLookup = (w) => w && (w.producer || w.name) && !['web', 'manual'].includes(w.est_value_source)

export async function upgradeValues(wines, { max = 8, onUpdate = () => {} } = {}) {
  for (const w of wines.filter(needsLookup).slice(0, max)) {
    try {
      onUpdate(await lookUpValue(w))
    } catch {
      /* try again next visit */
    }
  }
}

export async function setValueByHand(wineId, value) {
  const n = toMoney(value)
  const { error } = await supabase
    .from('wines')
    .update({
      est_value: n,
      est_value_source: 'manual',
      est_value_note: n == null ? null : 'Set by hand.',
      est_value_sources: null,
      est_value_at: new Date().toISOString(),
    })
    .eq('id', wineId)
  if (error) throw new Error(friendlyError(error.message))
}

// Locations: the defaults plus any already used, and the last one picked on this phone.
const LOCATION_KEY = 'cave-location'
// The last pick is reused for 2 hours (one session of shelving bottles), then it goes back to "No location"
// so an old pick can't silently carry over to a later day.
const LOCATION_FOR = 2 * 3600 * 1000
export const rememberedLocation = () => {
  try {
    const { loc, at } = JSON.parse(localStorage.getItem(LOCATION_KEY) || '{}')
    return loc && Date.now() - at < LOCATION_FOR ? loc : ''
  } catch {
    return ''
  }
}
export const rememberLocation = (loc) => {
  try {
    localStorage.setItem(LOCATION_KEY, JSON.stringify({ loc: loc || '', at: Date.now() }))
  } catch {
    /* private browsing */
  }
}
export async function knownLocations() {
  const { data } = await supabase.from('bottles').select('location').not('location', 'is', null)
  const used = (data || []).map((b) => (b.location || '').trim()).filter(Boolean)
  const all = [...Object.values(LOCATIONS), ...used]
  const seen = new Map()
  for (const l of all) if (!seen.has(l.toLowerCase())) seen.set(l.toLowerCase(), l)
  return [...seen.values()]
}

// Replace a wine's label photo with a new one (trimmed the same way as when it was added).
export async function replacePhoto(wine, file, onStatus) {
  const r = await readLabel(file, { mode: 'add', tag: `wine-${wine.id}`, onStatus })
  const { error } = await supabase.from('wines').update({ label_photo_path: r.photoPath }).eq('id', wine.id)
  if (error) throw new Error(friendlyError(error.message))
  return r.photoPath
}

// ---- Editing a bottle's details ----

const IDENTITY = ['producer', 'name', 'vintage']
const DETAIL_KEYS = ['producer', 'name', 'vintage', 'varietal', 'region', 'country', 'notes']

const cleanDetails = (fields) => {
  const out = {}
  for (const k of DETAIL_KEYS) out[k] = (fields[k] ?? '').toString().trim() || null
  out.vintage = out.vintage ? parseInt(out.vintage, 10) || null : null
  return out
}

// Did the change make it a different wine (producer, wine or vintage)?
export function changesIdentity(wine, fields) {
  const next = cleanDetails(fields)
  return IDENTITY.some((k) => String(next[k] ?? '').toLowerCase() !== String(wine[k] ?? '').toLowerCase())
}

// How many other bottles (in the cellar or opened) share this wine.
export async function otherBottlesOf(wineId, code) {
  const { count, error } = await supabase
    .from('bottles')
    .select('code', { count: 'exact', head: true })
    .eq('wine_id', wineId)
    .neq('code', code)
  if (error) throw new Error(friendlyError(error.message))
  return count || 0
}

// A price looked up for the old producer, wine or vintage no longer fits, unless it was typed in by hand.
function valueAfterIdentityChange(wine) {
  if (wine.est_value_source === 'manual') return {}
  return {
    est_value_source: wine.est_value != null ? 'claude' : null,
    est_value_note: null,
    est_value_sources: null,
  }
}

// Change the wine itself, for every bottle of it.
export async function updateWineDetails(wine, fields, code) {
  const update = { ...cleanDetails(fields), ...(changesIdentity(wine, fields) ? valueAfterIdentityChange(wine) : {}) }
  const { error } = await supabase.from('wines').update(update).eq('id', wine.id)
  if (error) throw new Error(friendlyError(error.message))
}

// Move bottles to another wine: just this one, or every bottle of the old wine.
export async function moveBottles({ code, fromWineId, toWineId, all }) {
  let q = supabase.from('bottles').update({ wine_id: toWineId })
  q = all ? q.eq('wine_id', fromWineId) : q.eq('code', code)
  const { error } = await q
  if (error) throw new Error(friendlyError(error.message))
}

// Give just this bottle its own wine with the new details, keeping the photo.
export async function splitBottle(wine, fields, code) {
  const { data, error } = await supabase
    .from('wines')
    .insert({
      ...cleanDetails(fields),
      label_photo_path: wine.label_photo_path,
      est_value: wine.est_value,
      est_value_at: wine.est_value_at,
      ...(wine.est_value_source === 'manual'
        ? { est_value_source: 'manual', est_value_note: wine.est_value_note }
        : valueAfterIdentityChange(wine)),
    })
    .select()
    .single()
  if (error) throw new Error(friendlyError(error.message))
  await moveBottles({ code, toWineId: data.id })
  return data
}

export async function setBottleLocation(code, location, from) {
  const { error } = await supabase.from('bottles').update({ location: location?.trim() || null }).eq('code', code)
  if (error) throw new Error(friendlyError(error.message))
  if ((from || null) !== (location?.trim() || null)) await logMoves([{ code, from, to: location }])
}

// If the photo shows a Cave sticker's QR code, return its bottle number. Runs on the phone, no Claude call.
export async function stickerCodeInPhoto(file) {
  try {
    const { default: jsQR } = await import('jsqr')
    const bitmap = await createImageBitmap(file)
    for (const max of [1400, 2400]) {
      const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height))
      const w = Math.round(bitmap.width * scale)
      const h = Math.round(bitmap.height * scale)
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      ctx.drawImage(bitmap, 0, 0, w, h)
      const qr = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'attemptBoth' })
      const m = qr?.data?.match(/[?&]b=(\d{1,4})\b/)
      if (m) return normalizeCode(m[1])
      if (scale === 1) break
    }
  } catch {
    /* no QR, or the browser couldn't read the photo: fall back to reading the label */
  }
  return null
}

// Record moves between locations in the history: [{ code, from, to }].
const placeName = (l) => (l && l.trim()) || 'no location'
async function logMoves(moves) {
  if (!moves.length) return []
  const who = phoneUser() || null
  const rows = moves.map((m) => ({ code: m.code, kind: 'moved', who, detail: `from ${placeName(m.from)} to ${placeName(m.to)}` }))
  const { data, error } = await supabase.from('events').insert(rows).select('id')
  if (!error) return (data || []).map((r) => r.id)
  // Before history-moves.sql has been run, fall back to plain "edited" entries.
  await supabase.from('events').insert(moves.map((m) => ({ code: m.code, kind: 'edited', who })))
  return []
}

// Move bottles to one location. `from` maps each code to where it was, for the history and for Undo.
export async function moveBottlesTo(codes, location, from = {}) {
  if (!codes.length) return
  const to = location?.trim() || null
  const { error } = await supabase.from('bottles').update({ location: to }).in('code', codes)
  if (error) throw new Error(friendlyError(error.message))
  return logMoves(codes.filter((c) => (from[c] || null) !== to).map((code) => ({ code, from: from[code], to })))
}

// Undo a move: put bottles back where they were (`places` maps code to its old location) and erase the
// move from the history, since nothing really changed. `eventIds` are the ids moveBottlesTo returned.
export async function restoreLocations(places, movedTo, eventIds = []) {
  const groups = new Map()
  for (const [code, loc] of Object.entries(places)) {
    const key = loc || ''
    groups.set(key, [...(groups.get(key) || []), code])
  }
  for (const [loc, codes] of groups) {
    const { error } = await supabase.from('bottles').update({ location: loc || null }).in('code', codes)
    if (error) throw new Error(friendlyError(error.message))
  }
  const { error } = eventIds.length ? await supabase.rpc('cave_forget_moves', { p_ids: eventIds }) : { error: true }
  // Without undo-moves.sql, record the move back instead.
  if (error)
    await logMoves(
      Object.entries(places)
        .filter(([, loc]) => (loc || null) !== (movedTo || null))
        .map(([code, loc]) => ({ code, from: movedTo, to: loc })),
    )
}

// ---- Sign-in: email and a 6-digit code, only for emails on the list ----

export async function sendCode(email) {
  const { error } = await supabase.auth.signInWithOtp({ email: email.trim().toLowerCase(), options: { shouldCreateUser: true } })
  if (!error) return
  // The list check runs when Supabase creates the account, and comes back as a generic database error.
  // Refused because the email isn't on the list (our check), or because Supabase isn't accepting new accounts at all.
  if (/database error|not on the list|signups? not allowed|not allowed for this instance/i.test(error.message))
    throw new Error('New users must be authorized first.')
  if (/rate|seconds/i.test(error.message)) throw new Error('A code was just sent. Wait a minute before asking for another.')
  throw new Error(error.message)
}

export async function checkCode(email, code) {
  const { error } = await supabase.auth.verifyOtp({ email: email.trim().toLowerCase(), token: code.trim(), type: 'email' })
  if (error) throw new Error(/expired|invalid/i.test(error.message) ? 'That code is wrong or has expired. Try again, or get a new one.' : error.message)
}

export async function fetchMe() {
  const { data } = await supabase.rpc('cave_me')
  return data || null
}

export async function listMembers() {
  const { data, error } = await supabase.from('cave_members').select('*').order('role').order('name')
  if (error) throw new Error(friendlyError(error.message))
  return data
}

export async function addMember({ email, name, role = 'guest' }) {
  const clean = email.trim().toLowerCase()
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean)) throw new Error('That doesn\'t look like an email address.')
  if (!name.trim()) throw new Error('Add a name, so history shows who did what.')
  const { error } = await supabase
    .from('cave_members')
    .insert({ email: clean, name: name.trim(), role, added_by: phoneUser() || null })
  if (error) throw new Error(error.code === '23505' ? 'That email is already on the list.' : friendlyError(error.message))
}

export async function removeMember(email) {
  const { error } = await supabase.from('cave_members').delete().eq('email', email)
  if (error) throw new Error(friendlyError(error.message))
}

// ---- Photo shown in the app: the faded-background version made by the Photo styles job ----
// The original photo is always kept (label_photo_path). Until the faded version of the current photo exists,
// or if it was made from an older photo, the original is shown.
export function winePhoto(wine) {
  if (!wine?.label_photo_path) return null
  const faded = wine.photo_faded_path && wine.styled_from === wine.label_photo_path
  return photoUrl(faded ? wine.photo_faded_path : wine.label_photo_path)
}

// Bottle numbers in the cellar, in number order (1001, 1002, ...). Used by the arrows on a bottle's page.
export async function bottleOrder() {
  const { data, error } = await supabase.from('bottles').select('code').eq('status', 'in_cellar')
  if (error) return []
  return (data || []).map((b) => b.code).sort((a, z) => Number(a) - Number(z))
}
