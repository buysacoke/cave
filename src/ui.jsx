import { createContext, useContext, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { AccountMenu } from './auth.jsx'
import { photoUrl, winePhoto, stickerUrl, wineTitle, formatMoney, hasSticker, knownLocations, rememberLocation, LOCATIONS } from './lib.js'


export function Header({ code }) {
  return (
    <header className="flex items-center justify-between gap-3">
      <a href={import.meta.env.BASE_URL} className="font-serif text-3xl text-wine">
        Cave
      </a>
      <div className="flex items-center gap-4">
        {code && (
          <span className="text-xs font-semibold tracking-[0.16em] whitespace-nowrap text-muted">
            {hasSticker(code) ? 'STICKER' : 'BOTTLE'} No. {code}
          </span>
        )}
        <AccountMenu />
      </div>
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

// ---- Small icons (inline SVG, inherit the text colour) ----
const icon = (d, cls = 'h-5 w-5') => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden>
    {d}
  </svg>
)
export const PencilIcon = ({ className }) => icon(<><path d="M4 20h4L19 9l-4-4L4 16v4z" /><path d="M13.5 6.5l4 4" /></>, className)
export const TrashIcon = ({ className }) => icon(<><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></>, className)
export const PersonIcon = ({ className }) => icon(<><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></>, className)
export const GearIcon = ({ className }) =>
  icon(
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </>,
    className,
  )
export const CloseIcon = ({ className }) => icon(<path d="M6 6l12 12M18 6L6 18" />, className)

// A centred pop-up over a dimmed page. Closes with the ✕, the Escape key or a tap outside.
export function Modal({ title, onClose, children }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
    }
  }, [onClose])
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-card shadow-2xl">
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <p className="font-serif text-2xl leading-tight">{title}</p>
          <button onClick={onClose} aria-label="Close" className="-mr-1 rounded-full p-1.5 text-muted hover:bg-sand">
            <CloseIcon />
          </button>
        </div>
        <div className="overflow-y-auto p-5">{children}</div>
      </div>
    </div>,
    document.body,
  )
}

export function Spinner({ className = 'py-24' }) {
  return (
    <div className={`flex justify-center ${className}`} role="status" aria-label="Loading">
      <span className="h-8 w-8 animate-spin rounded-full border-[3px] border-line border-t-wine" />
    </div>
  )
}

// Previous and next wine for the arrows on a bottle's page: { prev, next, pos, total } (codes), or null.
export const WineNavContext = createContext(null)

function NavArrow({ code, dir }) {
  const cls = `absolute top-1/2 -translate-y-1/2 ${dir === 'prev' ? 'left-3' : 'right-3'} flex h-11 w-11 items-center justify-center rounded-full bg-card/85 text-2xl leading-none text-ink shadow-md backdrop-blur transition active:scale-95`
  const label = dir === 'prev' ? 'Previous wine' : 'Next wine'
  return code ? (
    <a href={stickerUrl(code)} className={cls} aria-label={label}>
      <span aria-hidden className="-mt-0.5">{dir === 'prev' ? '‹' : '›'}</span>
    </a>
  ) : null
}

export function WineCard({ wine, location, onEdit, badge }) {
  const nav = useContext(WineNavContext)
  const src = winePhoto(wine)
  const details = [wine?.varietal, wine?.region, wine?.country].filter(Boolean).join(', ')
  return (
    <div className="wine-card relative overflow-hidden rounded-2xl border border-line bg-card md:grid md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      {onEdit && (
        <button
          onClick={onEdit}
          aria-label="Edit this bottle"
          className="absolute top-3 right-3 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-card/85 text-ink shadow-md backdrop-blur transition active:scale-95 md:border md:border-line md:shadow-none"
        >
          <PencilIcon className="h-5 w-5" />
        </button>
      )}
      {(src || nav) && (
        <div className="relative isolate flex min-h-16 items-center justify-center overflow-hidden bg-[#2b2421]">
          {src && (
            <>
              {/* The same photo, blurred and dimmed, fills the space around it so the card takes on the photo's colours. */}
              <img src={src} alt="" aria-hidden className="absolute inset-0 -z-10 h-full w-full scale-125 object-cover opacity-70 blur-2xl" />
              <img src={src} alt="" className="max-h-96 w-auto max-w-full object-contain shadow-[0_0_40px_rgba(0,0,0,0.35)] md:max-h-[34rem]" />
            </>
          )}
          {badge && (
            <span className="absolute top-3 left-3 rounded-full bg-[#2b2421]/85 px-3 py-1.5 text-sm font-semibold text-white shadow-md backdrop-blur">
              {badge}
            </span>
          )}
          {nav && (
            <>
              <NavArrow code={nav.prev} dir="prev" />
              <NavArrow code={nav.next} dir="next" />
              {nav.pos && (
                <span className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-card/80 px-2.5 py-0.5 text-xs text-muted backdrop-blur">
                  {nav.pos} of {nav.total}
                </span>
              )}
            </>
          )}
        </div>
      )}
      <div className="flex flex-col gap-1 p-5 md:justify-center md:p-8">
        {wine?.vintage && <span className="text-sm font-semibold tracking-wide text-muted">{wine.vintage}</span>}
        <h1 className="font-serif text-3xl leading-tight md:text-4xl">{wineTitle(wine)}</h1>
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

// "Estimated value $46 a bottle" with a small toggle; the note and sources open below it when tapped.
export function ValueLine({ wine }) {
  const [open, setOpen] = useState(false)
  if (!wine) return null
  const src = wine.est_value_source
  if (wine.est_value == null && src !== 'web') return null
  const sources = src === 'web' ? wine.est_value_sources || [] : []
  const hasMore = (src === 'web' && (wine.est_value_note || sources.length)) || src === 'claude' || src === 'manual'
  const hint = src === 'web' && sources.length ? `${sources.length} ${sources.length === 1 ? 'source' : 'sources'}` : src === 'claude' ? 'rough guess' : src === 'manual' ? 'set by hand' : 'details'
  return (
    <div className="text-sm text-muted">
      <p className="flex flex-wrap items-baseline gap-x-2">
        {wine.est_value != null && <span>Estimated value {formatMoney(wine.est_value)} a bottle</span>}
        {hasMore && (
          <button className="text-xs underline-offset-2 hover:underline" onClick={() => setOpen(!open)} aria-expanded={open}>
            ({hint}) <span aria-hidden className={`inline-block transition-transform ${open ? 'rotate-90' : ''}`}>›</span>
          </button>
        )}
      </p>
      {open && (
        <div className="mt-1 flex flex-col gap-0.5 text-xs">
          {src === 'claude' && <p>Rough guess from the label. Not checked online yet.</p>}
          {src === 'manual' && <p>Set by hand.</p>}
          {src === 'web' && wine.est_value_note && <p>{wine.est_value_note}</p>}
          {sources.length > 0 && (
            <p>
              Sources:{' '}
              {sources.map((x, k) => (
                <span key={x.url}>
                  {k > 0 && ', '}
                  <a href={x.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                    {host(x.url)}
                  </a>
                </span>
              ))}
            </p>
          )}
        </div>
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
