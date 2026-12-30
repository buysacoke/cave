import { useEffect, useState } from 'react'
import {
  supabase,
  wineTitle,
  readLabel,
  createWine,
  addBottle,
  openBottle,
  undoOpen,
  hasSticker,
  phoneUser,
  friendlyError,
  stickerUrl,
  findExistingWine,
  removeBottle,
  rememberedLocation,
  stickerCodeInPhoto,
} from './lib.js'
import { MembersOnly } from './auth.jsx'
import { Button, Header, Field, ErrorNote, WineCard, WineFields, PhotoPicker, DuplicateNotice, LocationPicker, EMPTY_WINE, addTo } from './ui.jsx'

// Photo path: photograph a label, and the app finds it in the cellar (to open it) or adds it.
export default function Scan({ location: placeLocation }) {
  const [step, setStep] = useState('start') // start | reading | match | new | opened | added
  const [status, setStatus] = useState(null)
  const [error, setError] = useState(null)
  const [shot, setShot] = useState(null) // result of readLabel
  const [wine, setWine] = useState(null) // matched wine
  const [bottles, setBottles] = useState([]) // its bottles in the cellar
  const [similar, setSimilar] = useState([])
  const [form, setForm] = useState(EMPTY_WINE)
  const [location, setLocation] = useState(placeLocation || rememberedLocation())
  const [done, setDone] = useState(null) // { code, wine }
  const [preview, setPreview] = useState(null) // the photo being read, shown while waiting

  useEffect(() => () => preview && URL.revokeObjectURL(preview), [preview])

  function reset() {
    setStep('start')
    setStatus(null)
    setError(null)
    setShot(null)
    setWine(null)
    setBottles([])
    setSimilar([])
    setForm(EMPTY_WINE)
    setDone(null)
  }

  async function showMatch(wineId) {
    const [w, b] = await Promise.all([
      supabase.from('wines').select('*').eq('id', wineId).single(),
      supabase.from('bottles').select('*').eq('wine_id', wineId).eq('status', 'in_cellar').order('added_at'),
    ])
    if (w.error) throw new Error(friendlyError(w.error.message))
    setWine(w.data)
    setBottles(b.data || [])
    setStep('match')
  }

  async function onFile(file) {
    reset()
    setPreview(URL.createObjectURL(file))
    setStep('reading')
    try {
      setStatus('Looking at the photo…')
      const code = await stickerCodeInPhoto(file)
      if (code) {
        window.location.href = stickerUrl(code)
        return
      }
      const r = await readLabel(file, { mode: 'match', tag: 'scan', onStatus: setStatus })
      setShot(r)
      setForm(r.fields)
      if (r.similar.length) {
        const [{ data }, { data: inCellar }] = await Promise.all([
          supabase.from('wines').select('*').in('id', r.similar),
          supabase.from('bottles').select('code, wine_id, location').in('wine_id', r.similar).eq('status', 'in_cellar'),
        ])
        // Keep Claude's order (closest first), and note which bottles of each are in the cellar.
        const byId = new Map((data || []).map((w) => [w.id, { ...w, bottles: [] }]))
        for (const b of inCellar || []) byId.get(b.wine_id)?.bottles.push(b)
        setSimilar(r.similar.map((id) => byId.get(id)).filter(Boolean))
      }
      if (r.error) {
        setError(`Couldn't read the label: ${r.error} You can fill it in by hand.`)
        setStep('new')
      } else if (r.match) {
        await showMatch(r.match)
      } else {
        setStep('new')
      }
    } catch (err) {
      setError(err.message)
      setStep('start')
    }
    setStatus(null)
    setPreview(null)
  }

  return (
    <div className="flex flex-col gap-6">
      <Header />
      {placeLocation && (
        <p className="-mt-3 text-xs font-semibold tracking-[0.16em] text-muted uppercase">{placeLocation}</p>
      )}

      {step === 'reading' && <Reading preview={preview} status={status} />}

      {step === 'start' && (
        <div className="flex flex-col gap-4">
          <div>
            <p className="font-serif text-3xl leading-tight">Take a photo of the bottle</p>
            <p className="mt-1 text-muted">
              Taking a bottle out or putting one in, it starts the same way. Cave looks the bottle up first, then asks
              what you're doing.
            </p>
          </div>
          <MembersOnly reason="to scan bottles">
            <PhotoPicker
              prompt="Take a photo"
              hint="Of the front label, or of the Cave sticker"
              onFile={onFile}
            />
          </MembersOnly>
          <ol className="flex flex-col gap-2 text-sm text-muted">
            {[
              'Photograph the front label. If the bottle has a numbered Cave sticker, a photo of the sticker works too.',
              'Cave finds the wine in the cellar, or tells you it is a new one.',
              <>
                Then choose: <span className="font-semibold text-ink">opening it</span>, or{' '}
                <span className="font-semibold text-ink">adding it</span> to the cellar.
              </>,
            ].map((t, i) => (
              <li key={i} className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-line text-xs font-semibold">
                  {i + 1}
                </span>
                <span className="pt-0.5">{t}</span>
              </li>
            ))}
          </ol>
        </div>
      )}

      {step === 'match' && wine && (
        <MatchView
          wine={wine}
          bottles={bottles}
          shot={shot}
          location={location}
          setLocation={setLocation}
          onOpened={(code) => {
            setDone({ code, wine })
            setStep('opened')
          }}
          onAdded={(code) => {
            setDone({ code, wine })
            setStep('added')
          }}
          onNotIt={() => {
            setWine(null)
            setStep('new')
          }}
        />
      )}

      {step === 'new' && (
        <NewView
          shot={shot}
          form={form}
          setForm={setForm}
          similar={similar}
          location={location}
          setLocation={setLocation}
          onPickSimilar={async (id) => {
            setError(null)
            try {
              await showMatch(id)
            } catch (err) {
              setError(err.message)
            }
          }}
          onAdded={(code, w) => {
            setDone({ code, wine: w })
            setStep('added')
          }}
        />
      )}

      {step === 'opened' && done && <OpenedView done={done} onScanAnother={reset} />}
      {step === 'added' && done && <AddedView done={done} onScanAnother={reset} />}

      {error && <ErrorNote message={error} />}
    </div>
  )
}

function YourPhoto({ shot }) {
  if (!shot?.preview) return null
  return (
    <div className="flex items-center gap-3 text-sm text-muted">
      <img src={shot.preview} alt="Your photo" className="h-16 w-16 rounded-lg object-cover" />
      <span>Your photo</span>
    </div>
  )
}

function MatchView({ wine, bottles, shot, location, setLocation, onOpened, onAdded, onNotIt }) {
  // Prefer a bottle without a sticker: one with a sticker would normally be scanned by its sticker.
  const ordered = [...bottles].sort((a, b) => Number(hasSticker(a.code)) - Number(hasSticker(b.code)))
  const [code, setCode] = useState(ordered[0]?.code || null)
  const [confirming, setConfirming] = useState(false)
  const [who, setWho] = useState(phoneUser())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const n = bottles.length
  const byNewest = [...bottles].sort((a, b) => new Date(b.added_at) - new Date(a.added_at))
  const newest = byNewest[0]
  // Added in the last 12 hours: most likely the same bottle scanned twice, so say so plainly.
  const recent = newest && Date.now() - new Date(newest.added_at) < 12 * 3600 * 1000 ? newest : null

  async function run(fn) {
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <p className="font-serif text-3xl leading-tight">{n ? 'Found it in the cellar' : "You've had this one before"}</p>
      <WineCard wine={wine} badge={newest && `${n > 1 ? 'Last added' : 'Added'} ${addedWhen(newest.added_at, true)}`} />
      {recent && (
        <div className="rounded-2xl border-2 border-wine/40 bg-wine/5 p-4">
          <p className="font-semibold text-wine">Added {addedWhen(recent.added_at, true)}</p>
          <p className="mt-1 text-[15px]">
            {sinceText(recent.added_at)}. If that was this bottle, it's already in the cellar and you don't need to add it again.
          </p>
        </div>
      )}
      <YourPhoto shot={shot} />
      {n === 0 ? (
        <p className="text-muted">None are in the cellar right now.</p>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-line bg-card">
          <p className="border-b border-line px-4 py-2.5 text-xs font-semibold tracking-wide text-muted uppercase">
            {n === 1 ? 'The only bottle in the cellar' : `${n} bottles in the cellar`}
          </p>
          <ul className="divide-y divide-line">
            {byNewest.map((b) => (
              <li key={b.code} className="flex items-baseline justify-between gap-3 px-4 py-3">
                <span className="flex flex-col">
                  <span className="text-lg font-semibold">Added {addedWhen(b.added_at, true)}</span>
                  <span className="text-sm text-muted">
                    No. {b.code}
                    {b.location ? `, ${b.location}` : ', no location'}
                  </span>
                </span>
                {isToday(b.added_at) && (
                  <span className="shrink-0 rounded-full bg-wine px-2.5 py-0.5 text-xs font-semibold text-white">Today</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {n > 0 && !confirming && <Button onClick={() => setConfirming(true)}>I'm opening this bottle</Button>}
      {n > 0 && confirming && (
        <div className="flex flex-col gap-4 rounded-2xl border border-line bg-card p-5">
          <p className="font-serif text-2xl leading-tight">Open {wineTitle(wine)}?</p>
          {n > 1 && (
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold tracking-wide text-muted uppercase">Which bottle</span>
              <select
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="rounded-xl border border-line bg-card px-3 py-2.5 text-base"
              >
                {ordered.map((b) => (
                  <option key={b.code} value={b.code}>
                    No. {b.code}
                    {hasSticker(b.code) ? ' (has a sticker)' : ''}
                    {b.location ? `, ${b.location}` : ''}, added {addedWhen(b.added_at, true)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <Field label="Who's opening it?" value={who} onChange={setWho} placeholder="Name" />
          <p className="-mt-2 text-xs text-muted">
            Only notes who drank it. {phoneUser() ? `The history still shows ${phoneUser()} recorded it.` : ''}
          </p>
          <Button disabled={busy} onClick={() => run(async () => { await openBottle(code, who); onOpened(code) })}>
            {busy ? 'Saving…' : 'Yes, open it'}
          </Button>
          <button className="text-sm text-muted underline underline-offset-4" onClick={() => setConfirming(false)}>
            Cancel
          </button>
        </div>
      )}

      <div className="flex flex-col gap-3 rounded-2xl border border-line p-4">
        <LocationPicker value={location} onChange={setLocation} />
        <Button
          variant={n ? 'ghost' : 'primary'}
          disabled={busy}
          onClick={() => run(async () => onAdded(await addBottle({ wineId: wine.id, location })))}
        >
          {n ? (
            <span className="flex flex-col leading-tight">
              <span>I'm adding another bottle</span>
              <span className="text-sm font-normal">{location ? `to ${location}` : 'no location'}</span>
            </span>
          ) : (
            addTo(location)
          )}
        </Button>
      </div>
      <button className="text-sm text-muted underline underline-offset-4" onClick={onNotIt}>
        That's not the right wine
      </button>
      {error && <ErrorNote message={error} />}
    </div>
  )
}

function NewView({ shot, form, setForm, similar, location, setLocation, onPickSimilar, onAdded }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [dupe, setDupe] = useState(null)

  async function save(anyway = false) {
    setBusy(true)
    setError(null)
    try {
      if (!anyway) {
        const existing = await findExistingWine(form)
        if (existing) {
          setDupe(existing)
          setBusy(false)
          return
        }
      }
      const w = await createWine(form, shot?.photoPath)
      onAdded(await addBottle({ wineId: w.id, location }), w)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  async function addToExisting() {
    setBusy(true)
    try {
      onAdded(await addBottle({ wineId: dupe.id, location }), dupe)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  if (dupe) {
    return (
      <div className="flex flex-col gap-5">
        {shot?.preview && <img src={shot.preview} alt="Label" className="max-h-48 self-center rounded-xl" />}
        <DuplicateNotice wine={dupe} busy={busy} onAddBottle={addToExisting} onAddAnyway={() => save(true)} />
        {error && <ErrorNote message={error} />}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className="font-serif text-3xl leading-tight">Not in the cellar yet</p>
        <p className="text-muted">Check the details, then add it.</p>
      </div>
      {shot?.preview && <img src={shot.preview} alt="Label" className="max-h-64 self-center rounded-xl" />}
      {similar.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-semibold">Or is it one of these?</p>
          {similar.map((w) => (
            <button key={w.id} onClick={() => onPickSimilar(w.id)} className="flex flex-col rounded-xl border border-line p-3 text-left">
              <span>
                <span className="font-medium">{wineTitle(w)}</span>
                <span className="text-muted"> {w.vintage || 'NV'}</span>
              </span>
              {[w.name?.trim() && w.varietal, w.region].filter(Boolean).length > 0 && (
                <span className="text-sm text-muted">{[w.name?.trim() && w.varietal, w.region].filter(Boolean).join(', ')}</span>
              )}
              <span className="text-sm text-muted">
                {w.bottles.length === 0
                  ? 'None in the cellar now'
                  : `${w.bottles.length} in the cellar: No. ${w.bottles.map((b) => b.code).sort().join(', ')}`}
              </span>
            </button>
          ))}
        </div>
      )}
      <WineFields form={form} setForm={setForm} />
      <LocationPicker value={location} onChange={setLocation} />
      {error && <ErrorNote message={error} />}
      <Button onClick={() => save()} disabled={busy || !(form.producer || form.name)}>
        {busy ? 'Adding…' : addTo(location)}
      </Button>
    </div>
  )
}

function OpenedView({ done, onScanAnother }) {
  const [undone, setUndone] = useState(false)
  const [error, setError] = useState(null)
  return (
    <div className="flex flex-col gap-5">
      <div className="rounded-2xl border border-line bg-card p-5 text-center">
        <p className="font-serif text-3xl">{undone ? 'Put back.' : 'Enjoy it.'}</p>
        <p className="mt-1 text-muted">
          {wineTitle(done.wine)} (No. {done.code}) {undone ? 'is back in the cellar.' : 'is out of the cellar.'}
        </p>
      </div>
      {!undone && (
        <Button
          variant="ghost"
          onClick={async () => {
            try {
              await undoOpen(done.code)
              setUndone(true)
            } catch (err) {
              setError(err.message)
            }
          }}
        >
          Undo, put it back
        </Button>
      )}
      <Button onClick={onScanAnother}>Scan another bottle</Button>
      {error && <ErrorNote message={error} />}
    </div>
  )
}

function AddedView({ done, onScanAnother }) {
  const [removed, setRemoved] = useState(false)
  const [error, setError] = useState(null)
  if (removed) {
    return (
      <div className="flex flex-col gap-5">
        <div className="rounded-2xl border border-line bg-card p-5 text-center">
          <p className="font-serif text-3xl">Removed.</p>
          <p className="mt-1 text-muted">No. {done.code} is no longer in the cellar.</p>
        </div>
        <Button onClick={onScanAnother}>Scan another bottle</Button>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-5">
      <div className="rounded-2xl border border-line bg-card p-5 text-center">
        <p className="font-serif text-3xl">Added.</p>
        <p className="mt-1 text-muted">
          {wineTitle(done.wine)} is in the cellar as{' '}
          <a href={stickerUrl(done.code)} className="font-semibold text-wine underline underline-offset-4">
            No. {done.code}
          </a>
          .
        </p>
        {!hasSticker(done.code) && (
          <p className="mt-3 text-sm text-muted">
            No sticker yet. When you put one on, scan it and choose "Already in cellar".
          </p>
        )}
      </div>
      <Button onClick={onScanAnother}>Scan another bottle</Button>
      <button
        className="text-sm text-muted underline underline-offset-4"
        onClick={async () => {
          try {
            await removeBottle(done.code)
            setRemoved(true)
          } catch (err) {
            setError(err.message)
          }
        }}
      >
        Added by mistake? Remove it
      </button>
      {error && <ErrorNote message={error} />}
    </div>
  )
}

// Shown while a photo is being read: the photo itself with a sweeping line, so it's clear Cave is working.
function Reading({ preview, status }) {
  return (
    <div className="flex flex-col items-center gap-5 py-2 text-center" role="status" aria-live="polite">
      <div>
        <p className="font-serif text-3xl leading-tight">Looking up this bottle</p>
        <p className="mt-1 text-muted">Hang on, this takes a few seconds.</p>
      </div>
      <div className="relative overflow-hidden rounded-2xl border border-line bg-sand shadow-sm">
        {preview ? (
          <img src={preview} alt="Your photo" className="block max-h-[22rem] w-auto object-contain" />
        ) : (
          <div className="h-64 w-48" />
        )}
        <div className="absolute inset-0 bg-wine/10" />
        <div className="cave-scan-line absolute inset-x-0 h-16 bg-gradient-to-b from-transparent via-card/70 to-transparent" />
      </div>
      <div className="flex items-center gap-3 text-lg">
        <span className="h-5 w-5 animate-spin rounded-full border-[3px] border-line border-t-wine" />
        <span>{status || 'Working…'}</span>
      </div>
    </div>
  )
}

// When a bottle went into the cellar, in the phone's own time: "Today, 10:42 AM", "Yesterday, 4:10 PM", "Dec 27, 3:05 PM".
function isToday(ts) {
  return new Date(ts).toDateString() === new Date().toDateString()
}
function addedWhen(ts, lower = false) {
  const d = new Date(ts)
  const word = (w) => (lower ? w.toLowerCase() : w)
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  const yesterday = new Date(Date.now() - 86400000)
  if (isToday(ts)) return `${word('Today')}, ${time}`
  if (d.toDateString() === yesterday.toDateString()) return `${word('Yesterday')}, ${time}`
  const sameYear = d.getFullYear() === new Date().getFullYear()
  const day = d.toLocaleDateString([], { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) })
  return `${day}, ${time}`
}
function sinceText(ts) {
  const min = Math.max(0, Math.round((Date.now() - new Date(ts)) / 60000))
  if (min < 1) return 'Just now'
  if (min < 60) return `${min} minute${min === 1 ? '' : 's'} ago`
  const hr = Math.round(min / 60)
  return `About ${hr} hour${hr === 1 ? '' : 's'} ago`
}
