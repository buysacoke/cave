import { useCallback, useEffect, useState } from 'react'
import {
  supabase,
  wineTitle,
  formatDate,
  logEvent,
  friendlyError,
  functionError,
  shrinkPhoto,
  rememberedWho,
  rememberWho,
} from './lib.js'
import { Button, Header, Field, ErrorNote, WineCard } from './ui.jsx'

export default function Sticker({ code }) {
  const [bottle, setBottle] = useState(undefined) // undefined = loading, null = unused sticker
  const [error, setError] = useState(null)

  const load = useCallback(async () => {
    setError(null)
    const { data, error } = await supabase
      .from('bottles')
      .select('*, wine:wines(*)')
      .eq('code', code)
      .maybeSingle()
    if (error) setError(friendlyError(error.message))
    else setBottle(data)
  }, [code])

  useEffect(() => {
    load()
  }, [load])

  return (
    <div className="flex flex-col gap-6">
      <Header code={code} />
      {error && <ErrorNote message={error} onRetry={load} />}
      {!error && bottle === undefined && <p className="text-muted">Looking up sticker {code}…</p>}
      {!error && bottle === null && <AddBottle code={code} onSaved={load} />}
      {!error && bottle?.status === 'in_cellar' && <InCellar bottle={bottle} onChanged={load} />}
      {!error && bottle?.status === 'opened' && <Opened bottle={bottle} onChanged={load} />}
      <a href={import.meta.env.BASE_URL} className="text-center text-sm text-muted underline underline-offset-4">
        See the whole cellar
      </a>
    </div>
  )
}

function InCellar({ bottle, onChanged }) {
  const [who, setWho] = useState(rememberedWho())
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function open() {
    setBusy(true)
    setError(null)
    rememberWho(who.trim())
    // Only flips a bottle that is still in the cellar, so a double scan does nothing.
    const { data, error } = await supabase
      .from('bottles')
      .update({ status: 'opened', opened_at: new Date().toISOString(), opened_by: who.trim() || null })
      .eq('code', bottle.code)
      .eq('status', 'in_cellar')
      .select()
    if (error) {
      setError(friendlyError(error.message))
      setBusy(false)
      return
    }
    if (data?.length) await logEvent(bottle.code, 'opened', who.trim())
    onChanged()
  }

  return (
    <div className="flex flex-col gap-5">
      <WineCard wine={bottle.wine} location={bottle.location} />
      {!confirming ? (
        <Button onClick={() => setConfirming(true)}>I'm opening this bottle</Button>
      ) : (
        <div className="flex flex-col gap-4 rounded-2xl border border-line bg-card p-5">
          <p className="font-serif text-2xl leading-tight">Open {wineTitle(bottle.wine)}?</p>
          <p className="text-sm text-muted">This takes it out of the cellar inventory. You can undo it.</p>
          <Field label="Who's opening? (optional)" value={who} onChange={setWho} placeholder="Your name" />
          <Button onClick={open} disabled={busy}>
            {busy ? 'Saving…' : 'Yes, open it'}
          </Button>
          <button className="text-sm text-muted underline underline-offset-4" onClick={() => setConfirming(false)}>
            Cancel
          </button>
        </div>
      )}
      {error && <ErrorNote message={error} />}
    </div>
  )
}

function Opened({ bottle, onChanged }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function undo() {
    setBusy(true)
    const { data, error } = await supabase
      .from('bottles')
      .update({ status: 'in_cellar', opened_at: null, opened_by: null })
      .eq('code', bottle.code)
      .eq('status', 'opened')
      .select()
    if (error) {
      setError(friendlyError(error.message))
      setBusy(false)
      return
    }
    if (data?.length) await logEvent(bottle.code, 'undo_open', rememberedWho())
    onChanged()
  }

  return (
    <div className="flex flex-col gap-5">
      <WineCard wine={bottle.wine} />
      <div className="rounded-2xl border border-line bg-card p-5 text-center">
        <p className="font-serif text-2xl">Enjoy it.</p>
        <p className="mt-1 text-muted">
          Opened {formatDate(bottle.opened_at)}
          {bottle.opened_by ? ` by ${bottle.opened_by}` : ''}.
        </p>
      </div>
      <Button variant="ghost" onClick={undo} disabled={busy}>
        {busy ? 'Undoing…' : 'Undo, put it back in the cellar'}
      </Button>
      {error && <ErrorNote message={error} />}
    </div>
  )
}

const EMPTY = { producer: '', name: '', vintage: '', varietal: '', region: '', country: '', notes: '' }

function AddBottle({ code, onSaved }) {
  const [mode, setMode] = useState('photo') // photo | existing
  const [form, setForm] = useState(EMPTY)
  const [photoPath, setPhotoPath] = useState(null)
  const [preview, setPreview] = useState(null)
  const [location, setLocation] = useState('')
  const [status, setStatus] = useState(null)
  const [error, setError] = useState(null)
  const [wines, setWines] = useState([])
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState(null)

  useEffect(() => {
    if (mode !== 'existing' || wines.length) return
    supabase
      .from('wines')
      .select('*')
      .order('producer')
      .then(({ data }) => setWines(data || []))
  }, [mode, wines.length])

  async function onPhoto(e) {
    const file = e.target.files?.[0]
    if (!file) return
    setError(null)
    try {
      setStatus('Shrinking photo…')
      const { blob, base64 } = await shrinkPhoto(file)
      setPreview(URL.createObjectURL(blob))
      setStatus('Reading the label…')
      const path = `${code}-${Date.now()}.jpg`
      const [upload, identify] = await Promise.all([
        supabase.storage.from('labels').upload(path, blob, { contentType: 'image/jpeg' }),
        supabase.functions.invoke('identify', { body: { image: base64, mediaType: 'image/jpeg' } }),
      ])
      if (upload.error) throw new Error(`Photo upload failed: ${upload.error.message}`)
      setPhotoPath(path)
      if (identify.error) {
        throw new Error(`Couldn't read the label: ${await functionError(identify.error)} You can fill it in by hand.`)
      }
      const w = identify.data || {}
      setForm({
        producer: w.producer || '',
        name: w.name || '',
        vintage: w.vintage ? String(w.vintage) : '',
        varietal: w.varietal || '',
        region: w.region || '',
        country: w.country || '',
        notes: w.notes || '',
      })
      setStatus(null)
    } catch (err) {
      setStatus(null)
      setError(err.message)
    }
  }

  async function save() {
    setError(null)
    setStatus('Saving…')
    try {
      let wineId = picked?.id
      if (!wineId) {
        const { data, error } = await supabase
          .from('wines')
          .insert({
            ...form,
            vintage: form.vintage ? parseInt(form.vintage, 10) : null,
            label_photo_path: photoPath,
          })
          .select()
          .single()
        if (error) throw error
        wineId = data.id
      }
      const { error } = await supabase
        .from('bottles')
        .insert({ code, wine_id: wineId, location: location.trim() || null })
      if (error) throw error
      await logEvent(code, 'added', rememberedWho())
      onSaved()
    } catch (err) {
      setStatus(null)
      setError(friendlyError(err.message))
    }
  }

  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }))
  const canSave = picked || form.producer || form.name
  const filtered = wines.filter((w) =>
    `${w.producer} ${w.name} ${w.vintage ?? ''} ${w.varietal ?? ''}`.toLowerCase().includes(query.toLowerCase()),
  )

  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className="font-serif text-3xl leading-tight">New bottle</p>
        <p className="text-muted">Add a wine to sticker {code}.</p>
      </div>

      <div className="grid grid-cols-2 gap-2 rounded-full bg-sand p-1 text-sm font-medium">
        {[
          ['photo', 'New wine'],
          ['existing', 'Already have it'],
        ].map(([m, label]) => (
          <button
            key={m}
            onClick={() => {
              setMode(m)
              setPicked(null)
            }}
            className={`rounded-full py-2 ${mode === m ? 'bg-card shadow-sm' : 'text-muted'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {mode === 'photo' && (
        <div className="flex flex-col gap-4">
          <label className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-line bg-card p-6 text-center">
            {preview ? (
              <img src={preview} alt="Label" className="max-h-64 rounded-lg" />
            ) : (
              <span className="font-serif text-xl">Take a photo of the label</span>
            )}
            <span className="text-sm text-muted">{preview ? 'Tap to retake' : 'Claude will fill in the details'}</span>
            <input type="file" accept="image/*" capture="environment" className="hidden" onChange={onPhoto} />
          </label>
          {status && <p className="text-center text-muted">{status}</p>}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Producer" value={form.producer} onChange={set('producer')} wide />
            <Field label="Wine" value={form.name} onChange={set('name')} wide />
            <Field label="Vintage" value={form.vintage} onChange={set('vintage')} inputMode="numeric" />
            <Field label="Varietal" value={form.varietal} onChange={set('varietal')} />
            <Field label="Region" value={form.region} onChange={set('region')} />
            <Field label="Country" value={form.country} onChange={set('country')} />
            <Field label="Notes" value={form.notes} onChange={set('notes')} multiline wide />
          </div>
        </div>
      )}

      {mode === 'existing' && (
        <div className="flex flex-col gap-3">
          <Field label="Search the cellar" value={query} onChange={setQuery} placeholder="Producer, wine, vintage" />
          <div className="flex max-h-80 flex-col gap-2 overflow-y-auto">
            {filtered.map((w) => (
              <button
                key={w.id}
                onClick={() => setPicked(w)}
                className={`rounded-xl border p-3 text-left ${picked?.id === w.id ? 'border-wine bg-card' : 'border-line'}`}
              >
                <span className="font-medium">{wineTitle(w)}</span>
                <span className="text-muted"> {w.vintage || ''}</span>
              </button>
            ))}
            {!filtered.length && <p className="text-sm text-muted">No matches yet.</p>}
          </div>
        </div>
      )}

      <Field label="Where is it? (optional)" value={location} onChange={setLocation} placeholder="Rack 2, top shelf" />
      {error && <ErrorNote message={error} />}
      <Button onClick={save} disabled={!canSave || status === 'Saving…'}>
        Add to the cellar
      </Button>
    </div>
  )
}
