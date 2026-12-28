import { useCallback, useEffect, useState } from 'react'
import {
  supabase,
  wineTitle,
  formatDate,
  friendlyError,
  phoneUser,
  readLabel,
  createWine,
  addBottle,
  openBottle,
  undoOpen,
  linkSticker,
  hasSticker,
  photoUrl,
  winePhoto,
  findExistingWine,
  removeBottle,
  setValueByHand,
  rememberedLocation,
  replacePhoto,
  lookUpValue,
  needsLookup,
  fieldsFrom,
  changesIdentity,
  otherBottlesOf,
  updateWineDetails,
  moveBottles,
  splitBottle,
  setBottleLocation,
  bottleOrder,
  stickerUrl,
} from './lib.js'
import { MembersOnly, useAuth } from './auth.jsx'
// On computers the wine card spans the page and everything else in a section stays phone width, centred.
const WIDE = 'wide flex flex-col gap-5 md:[&>*:not(.wine-card)]:mx-auto md:[&>*:not(.wine-card)]:w-full md:[&>*:not(.wine-card)]:max-w-xl'

import { WineNavContext, Button, Header, Field, ErrorNote, WineCard, WineFields, PhotoPicker, Tabs, DuplicateNotice, LocationPicker, EMPTY_WINE, addTo } from './ui.jsx'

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

  const nav = useWineNav(bottle)

  return (
    <WineNavContext.Provider value={nav}>
    <div className="flex flex-col gap-6 md:[&>*:not(.wide)]:mx-auto md:[&>*:not(.wide)]:w-full md:[&>*:not(.wide)]:max-w-xl">
      <div className="wide">
        <Header code={code} />
      </div>
      {error && <ErrorNote message={error} onRetry={load} />}
      {!error && bottle === undefined && <p className="text-muted">Looking up sticker {code}…</p>}
      {!error && bottle === null && <UnusedNote code={code} />}
      {!error && bottle === null && (
        <MembersOnly reason="to add a bottle">
          <AddBottle code={code} onSaved={load} />
        </MembersOnly>
      )}
      {!error && bottle?.status === 'in_cellar' && <InCellar bottle={bottle} onChanged={load} />}
      {!error && bottle?.status === 'opened' && <Opened bottle={bottle} onChanged={load} />}
      <a href={import.meta.env.BASE_URL} className="text-center text-sm text-muted underline underline-offset-4">
        See the whole cellar
      </a>
    </div>
    </WineNavContext.Provider>
  )
}

// Previous and next bottle by number, with left/right arrow keys and a sideways swipe to move between them.
function useWineNav(bottle) {
  const [order, setOrder] = useState(null)
  useEffect(() => {
    if (bottle) bottleOrder().then(setOrder)
  }, [bottle?.code])

  let nav = null
  if (bottle && order?.length) {
    const n = Number(bottle.code)
    const i = order.indexOf(bottle.code)
    if (i >= 0) nav = { prev: order[i - 1], next: order[i + 1], pos: i + 1, total: order.length }
    else nav = { prev: [...order].reverse().find((c) => Number(c) < n), next: order.find((c) => Number(c) > n) } // opened bottle
    if (!nav.prev && !nav.next) nav = null
  }

  useEffect(() => {
    if (!nav) return
    const go = (code) => code && (window.location.href = stickerUrl(code))
    const typing = (el) => el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)
    const onKey = (e) => {
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === 'ArrowLeft') go(nav.prev)
      if (e.key === 'ArrowRight') go(nav.next)
    }
    let start = null
    const onStart = (e) => {
      start = typing(e.target) || e.touches.length > 1 ? null : { x: e.touches[0].clientX, y: e.touches[0].clientY }
    }
    const onEnd = (e) => {
      if (!start) return
      const dx = e.changedTouches[0].clientX - start.x
      const dy = e.changedTouches[0].clientY - start.y
      if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 2) go(dx > 0 ? nav.prev : nav.next)
      start = null
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('touchstart', onStart, { passive: true })
    window.addEventListener('touchend', onEnd)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('touchstart', onStart)
      window.removeEventListener('touchend', onEnd)
    }
  }, [nav?.prev, nav?.next])

  return nav
}

function UnusedNote({ code }) {
  const { member, ready } = useAuth()
  if (!ready || member) return null
  return (
    <div>
      <p className="font-serif text-3xl leading-tight">New sticker</p>
      <p className="text-muted">Sticker {code} isn't on a bottle yet.</p>
    </div>
  )
}

function InCellar(props) {
  const { member, ready } = useAuth()
  if (ready && !member) {
    return (
      <div className={WIDE}>
        <WineCard wine={props.bottle.wine} location={props.bottle.location} />
        <MembersOnly reason="to open or edit this bottle" />
      </div>
    )
  }
  return <InCellarEditable {...props} />
}

function InCellarEditable({ bottle, onChanged }) {
  const [who, setWho] = useState(phoneUser())
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function open() {
    setBusy(true)
    setError(null)
    try {
      await openBottle(bottle.code, who)
      onChanged()
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <div className={WIDE}>
      <WineCard wine={bottle.wine} location={bottle.location} />
      {!confirming ? (
        <Button onClick={() => setConfirming(true)}>I'm opening this bottle</Button>
      ) : (
        <div className="flex flex-col gap-4 rounded-2xl border border-line bg-card p-5">
          <p className="font-serif text-2xl leading-tight">Open {wineTitle(bottle.wine)}?</p>
          <p className="text-sm text-muted">This takes it out of the cellar inventory. You can undo it.</p>
          <Field label="Who's opening it?" value={who} onChange={setWho} placeholder="Name" />
          <p className="-mt-2 text-xs text-muted">
            Only notes who drank it. {phoneUser() ? `The history still shows ${phoneUser()} recorded it.` : ''}
          </p>
          <Button onClick={open} disabled={busy}>
            {busy ? 'Saving…' : 'Yes, open it'}
          </Button>
          <button className="text-sm text-muted underline underline-offset-4" onClick={() => setConfirming(false)}>
            Cancel
          </button>
        </div>
      )}
      <div className="flex flex-col items-center gap-3">
        <DetailsEditor bottle={bottle} onSaved={onChanged} />
        <PhotoReplacer wine={bottle.wine} onSaved={onChanged} />
        <ValueEditor wine={bottle.wine} onSaved={onChanged} />
        <PriceLookup wine={bottle.wine} onSaved={onChanged} />
        <RemoveLink bottle={bottle} onRemoved={onChanged} />
      </div>
      {error && <ErrorNote message={error} />}
    </div>
  )
}

// Fix the producer, wine, vintage and so on after a bottle was saved (for example a vintage that is
// only on the back label), and the bottle's location.
function DetailsEditor({ bottle, onSaved }) {
  const wine = bottle.wine
  const inCellar = bottle.status === 'in_cellar'
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState(() => fieldsFrom(wine || {}))
  const [location, setLocation] = useState(bottle.location || '')
  const [others, setOthers] = useState(0)
  const [step, setStep] = useState('edit') // edit | dupe | scope
  const [existing, setExisting] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  if (!wine) return null

  const start = () => {
    setForm(fieldsFrom(wine))
    setLocation(bottle.location || '')
    setStep('edit')
    setError(null)
    setOpen(true)
  }

  async function run(fn) {
    setBusy(true)
    setError(null)
    try {
      await fn()
      if (inCellar && (location || '') !== (bottle.location || '')) await setBottleLocation(bottle.code, location)
      setOpen(false)
      onSaved()
    } catch (err) {
      setError(err.message)
    }
    setBusy(false)
  }

  async function save() {
    if (!form.producer?.trim() && !form.name?.trim()) return setError('Give it at least a producer or a wine name.')
    if (form.vintage && !/^\d{4}$/.test(form.vintage.trim())) return setError('Vintage should be a year, like 2019, or empty for NV.')
    const identity = changesIdentity(wine, form)
    if (identity) {
      setBusy(true)
      let found, n
      try {
        ;[found, n] = await Promise.all([findExistingWine(form), otherBottlesOf(wine.id, bottle.code)])
      } catch (err) {
        setBusy(false)
        return setError(err.message)
      }
      setBusy(false)
      setOthers(n)
      if (found && found.id !== wine.id) {
        setExisting(found)
        return setStep('dupe')
      }
      if (n > 0) return setStep('scope')
    }
    run(() => updateWineDetails(wine, form, bottle.code))
  }

  const keepSeparate = () => (others > 0 ? setStep('scope') : run(() => updateWineDetails(wine, form, bottle.code)))

  if (!open) {
    return (
      <button className="text-sm text-muted underline underline-offset-4" onClick={start}>
        Edit the details
      </button>
    )
  }

  const card = 'flex w-full flex-col gap-3 rounded-2xl border border-line bg-card p-5'
  const cancel = (
    <button className="text-sm text-muted underline underline-offset-4" onClick={() => (step === 'edit' ? setOpen(false) : setStep('edit'))}>
      {step === 'edit' ? 'Cancel' : 'Back'}
    </button>
  )
  const newTitle = `${wineTitle(form)} ${form.vintage || 'NV'}`

  if (step === 'dupe') {
    return (
      <div className={card}>
        <p className="font-serif text-2xl leading-tight">You already have this wine</p>
        <p className="text-muted">
          {wineTitle(existing)} {existing.vintage || 'NV'} is already in Cave
          {existing.inCellar ? `, with ${existing.inCellar} in the cellar` : ''}. Move this bottle there?
        </p>
        <Button disabled={busy} onClick={() => run(() => moveBottles({ code: bottle.code, toWineId: existing.id }))}>
          Move this bottle there
        </Button>
        {others > 0 && (
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => run(() => moveBottles({ code: bottle.code, fromWineId: wine.id, toWineId: existing.id, all: true }))}
          >
            Move all {others + 1} bottles of this wine there
          </Button>
        )}
        <Button variant="ghost" disabled={busy} onClick={keepSeparate}>
          It's a different wine, keep it separate
        </Button>
        {cancel}
        {error && <ErrorNote message={error} />}
      </div>
    )
  }

  if (step === 'scope') {
    return (
      <div className={card}>
        <p className="font-serif text-2xl leading-tight">Just this bottle, or all of them?</p>
        <p className="text-muted">
          {others === 1 ? 'One other bottle shares' : `${others} other bottles share`} these details. Should they all become {newTitle}?
        </p>
        <Button disabled={busy} onClick={() => run(() => splitBottle(wine, form, bottle.code))}>
          Just this bottle (No. {bottle.code})
        </Button>
        <Button variant="ghost" disabled={busy} onClick={() => run(() => updateWineDetails(wine, form, bottle.code))}>
          All {others + 1} bottles
        </Button>
        {cancel}
        {error && <ErrorNote message={error} />}
      </div>
    )
  }

  return (
    <div className={card}>
      <WineFields form={form} setForm={setForm} withValue={false} />
      <p className="text-xs text-muted">If the vintage isn't on the front label, it's often on the back. Leave it empty for NV.</p>
      {inCellar && <LocationPicker value={location} onChange={setLocation} label="Where is it?" remember={false} />}
      <Button onClick={save} disabled={busy}>
        {busy ? 'Saving…' : 'Save changes'}
      </Button>
      {cancel}
      {error && <ErrorNote message={error} />}
    </div>
  )
}

function PhotoReplacer({ wine, onSaved }) {
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState(null)
  const [error, setError] = useState(null)
  if (!wine) return null
  if (!open) {
    return (
      <button className="text-sm text-muted underline underline-offset-4" onClick={() => setOpen(true)}>
        Replace the photo
      </button>
    )
  }
  return (
    <div className="flex w-full flex-col gap-3 rounded-2xl border border-line bg-card p-5">
      <PhotoPicker
        prompt="Take a new photo"
        hint="Front label, whole bottle in the frame"
        disabled={!!status}
        onFile={async (file) => {
          setError(null)
          try {
            await replacePhoto(wine, file, setStatus)
            setStatus(null)
            setOpen(false)
            onSaved()
          } catch (err) {
            setStatus(null)
            setError(err.message)
          }
        }}
      />
      {status && <p className="text-center text-muted">{status}</p>}
      <p className="text-xs text-muted">This replaces the photo for every bottle of this wine.</p>
      <button className="text-sm text-muted underline underline-offset-4" onClick={() => setOpen(false)}>
        Cancel
      </button>
      {error && <ErrorNote message={error} />}
    </div>
  )
}

function PriceLookup({ wine, onSaved }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  if (!wine || !needsLookup(wine)) return null
  return (
    <>
      <button
        className="text-sm text-muted underline underline-offset-4"
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          setError(null)
          try {
            await lookUpValue(wine)
            onSaved()
          } catch (err) {
            setError(err.message)
          }
          setBusy(false)
        }}
      >
        {busy ? 'Looking up the price online…' : 'Look up the price online'}
      </button>
      {error && <ErrorNote message={error} />}
    </>
  )
}

function ValueEditor({ wine, onSaved }) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(wine?.est_value != null ? String(wine.est_value) : '')
  const [error, setError] = useState(null)
  if (!wine) return null
  if (!editing) {
    return (
      <button className="text-sm text-muted underline underline-offset-4" onClick={() => setEditing(true)}>
        Change the estimated value
      </button>
    )
  }
  return (
    <div className="flex w-full flex-col gap-3 rounded-2xl border border-line bg-card p-5">
      <Field label="Value per bottle ($)" value={value} onChange={setValue} inputMode="decimal" placeholder="45" />
      <p className="text-xs text-muted">This replaces the online estimate for every bottle of this wine. Leave it empty to clear it.</p>
      <Button
        onClick={async () => {
          try {
            await setValueByHand(wine.id, value)
            setEditing(false)
            onSaved()
          } catch (err) {
            setError(err.message)
          }
        }}
      >
        Save value
      </Button>
      <button className="text-sm text-muted underline underline-offset-4" onClick={() => setEditing(false)}>
        Cancel
      </button>
      {error && <ErrorNote message={error} />}
    </div>
  )
}

function RemoveLink({ bottle, onRemoved }) {
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState(null)
  const recent = Date.now() - new Date(bottle.added_at).getTime() < 24 * 3600 * 1000
  if (!recent) return null
  if (!asking) {
    return (
      <button className="text-sm text-muted underline underline-offset-4" onClick={() => setAsking(true)}>
        Added by mistake? Remove this bottle
      </button>
    )
  }
  return (
    <div className="flex w-full flex-col gap-3 rounded-2xl border border-line bg-card p-5">
      <p>Remove No. {bottle.code} from the cellar completely? Use this only for a bottle that was added by mistake.</p>
      <Button
        variant="ghost"
        onClick={async () => {
          try {
            await removeBottle(bottle.code)
            if (hasSticker(bottle.code)) onRemoved()
            else window.location.href = import.meta.env.BASE_URL
          } catch (err) {
            setError(err.message)
          }
        }}
      >
        Yes, remove it
      </Button>
      <button className="text-sm text-muted underline underline-offset-4" onClick={() => setAsking(false)}>
        Cancel
      </button>
      {error && <ErrorNote message={error} />}
    </div>
  )
}

function Opened({ bottle, onChanged }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function undo() {
    setBusy(true)
    try {
      await undoOpen(bottle.code)
      onChanged()
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <div className={WIDE}>
      <WineCard wine={bottle.wine} />
      <div className="rounded-2xl border border-line bg-card p-5 text-center">
        <p className="font-serif text-2xl">Enjoy it.</p>
        <p className="mt-1 text-muted">
          Opened {formatDate(bottle.opened_at)}
          {bottle.opened_by ? ` by ${bottle.opened_by}` : ''}.
        </p>
      </div>
      <MembersOnly reason="to undo or edit" big={false}>
        <Button variant="ghost" onClick={undo} disabled={busy}>
          {busy ? 'Undoing…' : 'Undo, put it back in the cellar'}
        </Button>
        <div className="flex flex-col items-center">
          <DetailsEditor bottle={bottle} onSaved={onChanged} />
        </div>
      </MembersOnly>
      {error && <ErrorNote message={error} />}
    </div>
  )
}

function AddBottle({ code, onSaved }) {
  const [mode, setMode] = useState('photo') // photo | existing | link
  const [form, setForm] = useState(EMPTY_WINE)
  const [shot, setShot] = useState(null)
  const [location, setLocation] = useState(rememberedLocation())
  const [status, setStatus] = useState(null)
  const [error, setError] = useState(null)
  const [wines, setWines] = useState([])
  const [unstickered, setUnstickered] = useState([])
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState(null)
  const [dupe, setDupe] = useState(null)

  useEffect(() => {
    if (mode === 'existing' && !wines.length) {
      supabase.from('wines').select('*').order('producer').then(({ data }) => setWines(data || []))
    }
    if (mode === 'link') {
      supabase
        .from('bottles')
        .select('*, wine:wines(*)')
        .eq('status', 'in_cellar')
        .order('added_at', { ascending: false })
        .then(({ data }) => setUnstickered((data || []).filter((b) => !hasSticker(b.code))))
    }
  }, [mode, wines.length])

  async function onPhoto(file) {
    setError(null)
    try {
      const r = await readLabel(file, { mode: 'add', tag: code, onStatus: setStatus })
      setShot(r)
      setForm(r.fields)
      if (r.error) setError(`Couldn't read the label: ${r.error} You can fill it in by hand.`)
    } catch (err) {
      setError(err.message)
    }
    setStatus(null)
  }

  async function save(anyway = false) {
    setError(null)
    setStatus('Saving…')
    try {
      if (mode === 'link') {
        await linkSticker(picked.code, code)
      } else if (mode === 'existing') {
        await addBottle({ code, wineId: picked.id, location })
      } else {
        if (!anyway) {
          const existing = await findExistingWine(form)
          if (existing) {
            setDupe(existing)
            setStatus(null)
            return
          }
        }
        await addBottle({ code, wineId: (await createWine(form, shot?.photoPath)).id, location })
      }
      onSaved()
    } catch (err) {
      setStatus(null)
      setError(friendlyError(err.message))
    }
  }

  const canSave = mode === 'photo' ? form.producer || form.name : picked
  const q = query.toLowerCase()
  const filteredWines = wines.filter((w) =>
    `${w.producer} ${w.name} ${w.vintage ?? ''} ${w.varietal ?? ''}`.toLowerCase().includes(q),
  )
  const filteredBottles = unstickered.filter((b) =>
    `${b.code} ${b.wine?.producer} ${b.wine?.name} ${b.wine?.vintage ?? ''}`.toLowerCase().includes(q),
  )
  const hint = {
    photo: 'A wine that is not in the cellar yet.',
    existing: 'Another bottle of a wine that is already in the cellar.',
    link: 'This bottle is already in the cellar, it just had no sticker. Pick it below.',
  }[mode]

  if (dupe) {
    return (
      <div className="flex flex-col gap-5">
        <DuplicateNotice
          wine={dupe}
          busy={!!status}
          onAddBottle={async () => {
            setStatus('Saving…')
            try {
              await addBottle({ code, wineId: dupe.id, location })
              onSaved()
            } catch (err) {
              setStatus(null)
              setError(err.message)
            }
          }}
          onAddAnyway={() => {
            setDupe(null)
            save(true)
          }}
        />
        {error && <ErrorNote message={error} />}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className="font-serif text-3xl leading-tight">New sticker</p>
        <p className="text-muted">Sticker {code} isn't on a bottle yet. What is it going on?</p>
      </div>

      <Tabs
        value={mode}
        onChange={(m) => {
          setMode(m)
          setPicked(null)
          setQuery('')
          setError(null)
        }}
        options={[
          ['photo', 'New wine'],
          ['existing', 'Another bottle'],
          ['link', 'Already in cellar'],
        ]}
      />
      <p className="-mt-2 text-sm text-muted">{hint}</p>

      {mode === 'photo' && (
        <div className="flex flex-col gap-4">
          <PhotoPicker
            preview={shot?.preview}
            prompt="Take a photo of the label"
            hint="Claude will fill in the details"
            onFile={onPhoto}
            disabled={!!status}
          />
          {status && <p className="text-center text-muted">{status}</p>}
          <WineFields form={form} setForm={setForm} />
        </div>
      )}

      {mode === 'existing' && (
        <div className="flex flex-col gap-3">
          <Field label="Search the cellar" value={query} onChange={setQuery} placeholder="Producer, wine, vintage" />
          <div className="flex max-h-80 flex-col gap-2 overflow-y-auto">
            {filteredWines.map((w) => (
              <button
                key={w.id}
                onClick={() => setPicked(w)}
                className={`rounded-xl border p-3 text-left ${picked?.id === w.id ? 'border-wine bg-card' : 'border-line'}`}
              >
                <span className="font-medium">{wineTitle(w)}</span>
                <span className="text-muted"> {w.vintage || ''}</span>
              </button>
            ))}
            {!filteredWines.length && <p className="text-sm text-muted">No matches yet.</p>}
          </div>
        </div>
      )}

      {mode === 'link' && (
        <div className="flex flex-col gap-3">
          <Field label="Search bottles without a sticker" value={query} onChange={setQuery} placeholder="Producer, wine, number" />
          <div className="flex max-h-96 flex-col gap-2 overflow-y-auto">
            {filteredBottles.map((b) => (
              <button
                key={b.code}
                onClick={() => setPicked(b)}
                className={`flex items-center gap-3 rounded-xl border p-2 text-left ${picked?.code === b.code ? 'border-wine bg-card' : 'border-line'}`}
              >
                {winePhoto(b.wine) ? (
                  <img src={winePhoto(b.wine)} alt="" className="h-12 w-12 shrink-0 rounded-lg object-cover" />
                ) : (
                  <span className="h-12 w-12 shrink-0 rounded-lg bg-sand" />
                )}
                <span>
                  <span className="block font-medium">{wineTitle(b.wine)}</span>
                  <span className="text-sm text-muted">
                    {b.wine?.vintage || 'NV'}, No. {b.code}
                    {b.location ? `, ${b.location}` : ''}
                  </span>
                </span>
              </button>
            ))}
            {!filteredBottles.length && <p className="text-sm text-muted">Every bottle in the cellar already has a sticker.</p>}
          </div>
        </div>
      )}

      {mode !== 'link' && (
        <LocationPicker value={location} onChange={setLocation} />
      )}
      {error && <ErrorNote message={error} />}
      <Button onClick={() => save()} disabled={!canSave || !!status}>
        {status === 'Saving…' ? 'Saving…' : mode === 'link' ? `Put sticker ${code} on this bottle` : addTo(location)}
      </Button>
    </div>
  )
}
