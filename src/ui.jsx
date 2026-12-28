import { useEffect, useState } from 'react'
import { photoUrl, wineTitle, formatMoney, hasSticker, knownLocations, rememberLocation, setPhoneUser, LOCATIONS } from './lib.js'

const PEOPLE = ['Austin', 'Alison']

export function Header({ code }) {
  return (
    <header className="flex items-baseline justify-between">
      <a href={import.meta.env.BASE_URL} className="font-serif text-3xl text-wine">
        Cave
      </a>
      {code && (
        <span className="text-xs font-semibold tracking-[0.16em] text-muted">
          {hasSticker(code) ? 'STICKER' : 'BOTTLE'} No. {code}
        </span>
      )}
    </header>
  )
}

export function Button({ children, variant = 'primary', ...props }) {
  const look =
    variant === 'primary'
      ? 'bg-wine text-card active:bg-wine-dark'
      : 'border border-line bg-transparent text-ink active:bg-sand'
  return (
    <button
      {...props}
      className={`min-h-14 w-full rounded-2xl px-5 text-lg font-semibold disabled:opacity-50 ${look}`}
    >
      {children}
    </button>
  )
}

export function Field({ label, value, onChange, multiline, wide, ...props }) {
  const cls = 'w-full rounded-xl border border-line bg-card px-3 py-2.5 text-base outline-none focus:border-wine'
  return (
    <label className={`flex flex-col gap-1 ${wide ? 'col-span-2' : ''}`}>
      <span className="text-xs font-semibold tracking-wide text-muted uppercase">{label}</span>
      {multiline ? (
        <textarea rows={3} className={cls} value={value} onChange={(e) => onChange(e.target.value)} {...props} />
      ) : (
        <input className={cls} value={value} onChange={(e) => onChange(e.target.value)} {...props} />
      )}
    </label>
  )
}

export function ErrorNote({ message, onRetry }) {
  return (
    <div className="rounded-xl border border-wine/30 bg-wine/5 p-3 text-sm text-wine">
      {message}
      {onRetry && (
        <button className="ml-2 underline" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  )
}

export function WineCard({ wine, location }) {
  const src = photoUrl(wine?.label_photo_path)
  const details = [wine?.varietal, wine?.region, wine?.country].filter(Boolean).join(', ')
  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-card">
      {src && <img src={src} alt="" className="max-h-80 w-full bg-sand object-contain" />}
      <div className="flex flex-col gap-1 p-5">
        {wine?.vintage && <span className="text-sm font-semibold tracking-wide text-muted">{wine.vintage}</span>}
        <h1 className="font-serif text-3xl leading-tight">{wineTitle(wine)}</h1>
        {details && <p className="text-muted">{details}</p>}
        <ValueLine wine={wine} />
        {location && <p className="text-sm text-muted">Location: {location}</p>}
        {wine?.notes && <p className="mt-2 text-[15px] leading-relaxed">{wine.notes}</p>}
      </div>
    </div>
  )
}

export const EMPTY_WINE = { producer: '', name: '', vintage: '', varietal: '', region: '', country: '', notes: '', est_value: '' }

// Shown when a "new" wine is already in the database.
export function DuplicateNotice({ wine, busy, onAddBottle, onAddAnyway }) {
  return (
    <div className="flex flex-col gap-3 rounded-2xl border-2 border-wine/40 bg-card p-5">
      <p className="font-serif text-2xl leading-tight">You already have this wine</p>
      <p className="text-muted">
        {wineTitle(wine)} {wine.vintage || 'NV'} is already in Cave
        {wine.inCellar === 0 ? ', with no bottles in the cellar right now.' : `, with ${wine.inCellar} in the cellar.`}
      </p>
      <Button onClick={onAddBottle} disabled={busy}>
        Add it as another bottle of this wine
      </Button>
      <Button variant="ghost" onClick={onAddAnyway} disabled={busy}>
        It's a different wine, add it separately
      </Button>
    </div>
  )
}

export function WineFields({ form, setForm, withValue = true }) {
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }))
  return (
    <div className="grid grid-cols-2 gap-3">
      <Field label="Producer" value={form.producer} onChange={set('producer')} wide />
      <Field label="Wine" value={form.name} onChange={set('name')} wide />
      <Field label="Vintage" value={form.vintage} onChange={set('vintage')} inputMode="numeric" placeholder="NV" />
      <Field label="Varietal" value={form.varietal} onChange={set('varietal')} />
      <Field label="Region" value={form.region} onChange={set('region')} />
      <Field label="Country" value={form.country} onChange={set('country')} />
      {withValue && <Field label="Est. value ($)" value={form.est_value} onChange={set('est_value')} inputMode="decimal" />}
      <Field label="Notes" value={form.notes} onChange={set('notes')} multiline wide />
    </div>
  )
}

export function PhotoPicker({ preview, prompt, hint, onFile, disabled }) {
  return (
    <label
      className={`flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-line bg-card p-6 text-center ${disabled ? 'pointer-events-none opacity-60' : ''}`}
    >
      {preview ? (
        <img src={preview} alt="Label" className="max-h-64 rounded-lg" />
      ) : (
        <span className="font-serif text-2xl">{prompt}</span>
      )}
      <span className="text-sm text-muted">{preview ? 'Tap to retake' : hint}</span>
      <input
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) onFile(f)
        }}
      />
    </label>
  )
}

export function Tabs({ value, onChange, options }) {
  return (
    <div
      className="grid gap-1 rounded-full bg-sand p-1 text-sm font-medium"
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map(([v, label]) => (
        <button
          key={v}
          onClick={() => onChange(v)}
          className={`rounded-full px-2 py-2 leading-tight ${value === v ? 'bg-card shadow-sm' : 'text-muted'}`}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

const host = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

export function ValueLine({ wine }) {
  if (!wine) return null
  const src = wine.est_value_source
  if (wine.est_value == null && src !== 'web') return null
  return (
    <div className="text-sm text-muted">
      {wine.est_value != null && <p>Estimated value {formatMoney(wine.est_value)} a bottle</p>}
      {src === 'claude' && <p className="text-xs">Rough guess from the label. Not checked online yet.</p>}
      {src === 'manual' && <p className="text-xs">Set by hand.</p>}
      {src === 'web' && wine.est_value_note && <p className="text-xs">{wine.est_value_note}</p>}
      {src === 'web' && wine.est_value_sources?.length > 0 && (
        <p className="text-xs">
          Sources:{' '}
          {wine.est_value_sources.map((s, i) => (
            <span key={s.url}>
              {i > 0 && ', '}
              <a href={s.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                {host(s.url)}
              </a>
            </span>
          ))}
        </p>
      )}
    </div>
  )
}

const NEW = '__new__'

// Where is the bottle: pick a known place, none, or add a new one. Remembers the pick on this phone.
// Save buttons name the location, so a carried-over pick is seen before it is saved.
export const addTo = (location) => (location ? `Add to ${location}` : 'Add (no location)')

export function LocationPicker({ value, onChange, label = 'Where is it going? (optional)', remember = true }) {
  const [options, setOptions] = useState(Object.values(LOCATIONS))
  const [adding, setAdding] = useState(false)
  useEffect(() => {
    knownLocations()
      .then(setOptions)
      .catch(() => {})
  }, [])
  const list = value && !options.some((o) => o.toLowerCase() === value.toLowerCase()) && !adding ? [...options, value] : options
  const set = (v) => {
    onChange(v)
    if (remember) rememberLocation(v)
  }
  const cls = 'w-full rounded-xl border border-line bg-card px-3 py-2.5 text-base outline-none focus:border-wine'
  return (
    <div className="flex flex-col gap-1">
      <label className="flex flex-col gap-1">
        <span className="text-xs font-semibold tracking-wide text-muted uppercase">{label}</span>
        <select
          className={cls}
          value={adding ? NEW : value || ''}
          onChange={(e) => {
            if (e.target.value === NEW) {
              setAdding(true)
              set('')
            } else {
              setAdding(false)
              set(e.target.value)
            }
          }}
        >
          <option value="">No location</option>
          {list.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
          <option value={NEW}>Add a new location…</option>
        </select>
      </label>
      {adding && (
        <input
          className={cls}
          autoFocus
          placeholder="For example: Garage rack, Dining room"
          value={value}
          onChange={(e) => set(e.target.value)}
          aria-label="New location"
        />
      )}
    </div>
  )
}

// Asks once whose phone this is, then shows it at the bottom of every page with a way to change it.
export function PhoneOwner({ name, onChange }) {
  const [editing, setEditing] = useState(!name)
  const [other, setOther] = useState(false)
  const [typed, setTyped] = useState('')
  const pick = (n) => {
    if (!n.trim()) return
    setPhoneUser(n)
    onChange(n.trim())
    setEditing(false)
    setOther(false)
  }
  if (!editing && name) {
    return (
      <p className="mt-10 text-center text-xs text-muted">
        This is {name}'s device. Everything done here is recorded under {name}.{' '}
        <button className="underline underline-offset-4" onClick={() => setEditing(true)}>
          Change
        </button>
      </p>
    )
  }
  return (
    <div className="mb-6 flex flex-col gap-3 rounded-2xl border-2 border-wine/40 bg-card p-5">
      <p className="font-serif text-2xl leading-tight">Whose phone or computer is this?</p>
      <p className="text-sm text-muted">
        Cave puts this name on everything done from this device. Set it once. It's about the device, not about who is
        drinking.
      </p>
      <div className="grid grid-cols-2 gap-2">
        {PEOPLE.map((p) => (
          <Button key={p} variant={name === p ? 'primary' : 'ghost'} onClick={() => pick(p)}>
            {p}
          </Button>
        ))}
      </div>
      {!other ? (
        <button className="text-sm text-muted underline underline-offset-4" onClick={() => setOther(true)}>
          Someone else
        </button>
      ) : (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            pick(typed)
          }}
        >
          <input
            autoFocus
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder="Name"
            className="flex-1 rounded-xl border border-line bg-card px-3 py-2.5 outline-none focus:border-wine"
          />
          <button className="rounded-xl bg-wine px-4 font-semibold text-card">Save</button>
        </form>
      )}
      {name && (
        <button className="text-sm text-muted underline underline-offset-4" onClick={() => setEditing(false)}>
          Cancel
        </button>
      )}
    </div>
  )
}
