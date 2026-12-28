import { useEffect, useMemo, useState } from 'react'
import { supabase, wineTitle, formatDate, normalizeCode, stickerUrl, formatMoney, upgradeValues, needsLookup, photoUrl, hasSticker } from './lib.js'
import { Header, ErrorNote } from './ui.jsx'

const AUTO_LOOKUP = false

const FILTERS = [
  { key: 'producer', label: 'Winery', plural: 'wineries', get: (b) => b.wine?.producer },
  { key: 'varietal', label: 'Varietal', plural: 'varietals', get: (b) => b.wine?.varietal },
  { key: 'region', label: 'Region', plural: 'regions', get: (b) => b.wine?.region },
  { key: 'country', label: 'Country', plural: 'countries', get: (b) => b.wine?.country },
  { key: 'vintage', label: 'Vintage', plural: 'vintages', get: (b) => b.wine?.vintage ?? 'NV' },
  { key: 'location', label: 'Location', plural: 'locations', get: (b) => b.location },
]
const SORTS = [
  ['name', 'A to Z'],
  ['vintage', 'Oldest first'],
  ['value', 'Most valuable'],
  ['added', 'Recently added'],
]

// A filter pill with a native picker laid over it, so the phone shows its own list.
function Chip({ label, value, active, children }) {
  return (
    <label
      className={`relative flex shrink-0 items-center gap-1 rounded-full border px-3 py-1.5 text-sm whitespace-nowrap ${
        active ? 'border-wine bg-wine text-card' : 'border-line bg-card'
      }`}
    >
      <span className={active ? '' : 'text-muted'}>{label}</span>
      {active && value && <span className="max-w-36 truncate font-semibold">{value}</span>}
      <span aria-hidden className="text-xs opacity-70">▾</span>
      <span className="absolute inset-0 opacity-0 [&>select]:h-full [&>select]:w-full">{children}</span>
    </label>
  )
}

function Thumb({ wine }) {
  const src = photoUrl(wine?.label_photo_path)
  return src ? (
    <img src={src} alt="" loading="lazy" decoding="async" className="h-16 w-12 shrink-0 rounded-lg bg-sand object-cover" />
  ) : (
    <span className="h-16 w-12 shrink-0 rounded-lg bg-sand" />
  )
}

function WineRow({ group: { wine, bottles }, open, onToggle }) {
  const single = bottles.length === 1
  const meta = [wine?.vintage || 'NV', wine?.varietal, wine?.region].filter(Boolean).join(', ')
  const body = (
    <>
      <Thumb wine={wine} />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 font-serif text-lg leading-tight">{wineTitle(wine)}</span>
        <span className="block truncate text-sm text-muted">{meta}</span>
        {wine?.est_value != null && (
          <span className="block text-xs text-muted">
            {wine.est_value_source === 'claude' ? '~' : ''}
            {formatMoney(wine.est_value)}
            {!single ? ` each, ${formatMoney(wine.est_value * bottles.length)} total` : ''}
            {single && bottles[0].location ? `, ${bottles[0].location}` : ''}
          </span>
        )}
        {wine?.est_value == null && single && bottles[0].location && (
          <span className="block text-xs text-muted">{bottles[0].location}</span>
        )}
      </span>
    </>
  )
  if (single) {
    return (
      <li>
        <a href={stickerUrl(bottles[0].code)} className="flex items-center gap-3 p-3 active:bg-sand">
          {body}
          <span aria-hidden className="shrink-0 text-muted">›</span>
        </a>
      </li>
    )
  }
  return (
    <li>
      <button className="flex w-full items-center gap-3 p-3 text-left active:bg-sand" onClick={onToggle} aria-expanded={open}>
        {body}
        <span className="shrink-0 rounded-full bg-sand px-2.5 py-1 text-xs font-semibold whitespace-nowrap">
          {bottles.length} bottles {open ? '▴' : '▾'}
        </span>
      </button>
      {open && (
        <ul className="flex flex-col gap-1 bg-paper/60 px-3 pt-1 pb-3 pl-18 text-sm">
          {bottles.map((b) => (
            <li key={b.code}>
              <a href={stickerUrl(b.code)} className="flex items-center justify-between rounded-lg border border-line bg-card px-3 py-2">
                <span className="font-semibold text-wine">
                  No. {b.code}
                  {hasSticker(b.code) ? '' : <span className="font-normal text-muted"> (no sticker)</span>}
                </span>
                <span className="text-muted">
                  {b.location || `added ${formatDate(b.added_at)}`} ›
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}

// "by Austin", or for an opening someone else drank: "opened by Winston, recorded by Austin".
function byLine(e, bottle) {
  const drinker = e.kind === 'opened' && bottle?.status === 'opened' ? bottle.opened_by : null
  if (drinker && drinker !== e.who) return e.who ? `, opened by ${drinker}, recorded by ${e.who}` : `, opened by ${drinker}`
  return e.who ? ` by ${e.who}` : ''
}

const KIND_LABEL = { added: 'Added', opened: 'Opened', undo_open: 'Put back', edited: 'Edited', removed: 'Removed' }

export default function Cellar() {
  const [tab, setTab] = useState('cellar')
  const [bottles, setBottles] = useState(null)
  const [events, setEvents] = useState([])
  const [query, setQuery] = useState('')
  const [jump, setJump] = useState('')
  const [open, setOpen] = useState(null)
  const [error, setError] = useState(null)
  const [valuing, setValuing] = useState(false)

  // Wines whose value hasn't been checked online yet get looked up (a few per visit, in the background).
  useEffect(() => {
    if (!bottles || valuing) return
    const wines = [...new Map(bottles.filter((b) => b.status === 'in_cellar').map((b) => [b.wine_id, b.wine])).values()]
    if (!wines.some(needsLookup)) return
    if (!AUTO_LOOKUP) return // paused: lookups from browsers duplicated each other and cost too much
    setValuing(true)
    upgradeValues(wines, {
      onUpdate: (w) => setBottles((bs) => bs.map((b) => (b.wine_id === w.id ? { ...b, wine: { ...b.wine, ...w } } : b))),
    })
    // runs once per visit: valuing stays true
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bottles])

  useEffect(() => {
    Promise.all([
      supabase.from('bottles').select('*, wine:wines(*)'),
      supabase.from('events').select('*').order('at', { ascending: false }).limit(100),
    ]).then(([b, e]) => {
      if (b.error || e.error) return setError((b.error || e.error).message)
      setBottles(b.data)
      setEvents(e.data)
    })
  }, [])

  const [filters, setFilters] = useState({})
  const [sort, setSort] = useState('name')
  const setFilter = (key) => (v) => setFilters((f) => ({ ...f, [key]: v }))
  const inCellarBottles = useMemo(() => (bottles || []).filter((b) => b.status === 'in_cellar'), [bottles])

  // Filter options come from what's in the cellar, with bottle counts. Text from Claude varies in case, so merge case-insensitively.
  const options = useMemo(() => {
    const out = {}
    for (const f of FILTERS) {
      const counts = new Map()
      for (const b of inCellarBottles) {
        const v = f.get(b)
        if (v == null || v === '') continue
        const key = String(v).trim().toLowerCase()
        const cur = counts.get(key) || { value: String(v).trim(), n: 0 }
        cur.n++
        counts.set(key, cur)
      }
      out[f.key] = [...counts.values()].sort((a, b) =>
        f.key === 'vintage' ? Number(b.value) - Number(a.value) : a.value.localeCompare(b.value),
      )
    }
    return out
  }, [inCellarBottles])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return inCellarBottles.filter((b) => {
      const w = b.wine || {}
      if (q && !`${w.producer} ${w.name} ${w.vintage ?? ''} ${w.varietal ?? ''} ${w.region ?? ''} ${w.country ?? ''} ${b.code}`.toLowerCase().includes(q))
        return false
      return FILTERS.every((f) => !filters[f.key] || String(f.get(b) ?? '').trim().toLowerCase() === filters[f.key].toLowerCase())
    })
  }, [inCellarBottles, query, filters])

  const groups = useMemo(() => {
    const byWine = new Map()
    for (const b of shown) {
      const g = byWine.get(b.wine_id) || { wine: b.wine, bottles: [] }
      g.bottles.push(b)
      byWine.set(b.wine_id, g)
    }
    const latest = (g) => Math.max(...g.bottles.map((b) => new Date(b.added_at).getTime()))
    const by = {
      name: (a, b) => wineTitle(a.wine).localeCompare(wineTitle(b.wine)),
      vintage: (a, b) => (a.wine?.vintage || 9999) - (b.wine?.vintage || 9999) || by.name(a, b),
      value: (a, b) => (Number(b.wine?.est_value) || 0) - (Number(a.wine?.est_value) || 0) || by.name(a, b),
      added: (a, b) => latest(b) - latest(a),
    }
    return [...byWine.values()].sort(by[sort])
  }, [shown, sort])

  const bottleByCode = useMemo(() => new Map((bottles || []).map((b) => [b.code, b])), [bottles])
  const total = inCellarBottles.length
  const valued = inCellarBottles.filter((b) => b.wine?.est_value != null)
  const totalValue = valued.reduce((sum, b) => sum + Number(b.wine.est_value), 0)
  const filtering = query.trim() || Object.values(filters).some(Boolean)

  function goToSticker(e) {
    e.preventDefault()
    const code = normalizeCode(jump)
    if (code) window.location.href = stickerUrl(code)
  }

  return (
    <div className="flex flex-col gap-4">
      <Header />
      <div className="flex items-center justify-between gap-3">
        <div className="leading-tight">
          <p>
            <span className="font-serif text-4xl">{bottles ? total : ' '}</span>{' '}
            <span className="text-muted">bottles</span>
          </p>
          {valued.length > 0 && (
            <p className="text-sm text-muted">
              about {formatMoney(totalValue)}
              {valued.length < total ? `, ${total - valued.length} not valued` : ''}
            </p>
          )}
        </div>
        <form onSubmit={goToSticker} className="flex items-center gap-2">
          <input
            value={jump}
            onChange={(e) => setJump(e.target.value)}
            inputMode="numeric"
            placeholder="No."
            aria-label="Bottle number"
            className="w-16 rounded-xl border border-line bg-card px-2 py-2 text-center"
          />
          <button className="rounded-xl border border-line px-3 py-2 text-sm font-semibold">Go</button>
        </form>
      </div>

      <a
        href={`${import.meta.env.BASE_URL}?scan=1`}
        className="flex min-h-12 items-center justify-center rounded-2xl bg-wine px-5 text-lg font-semibold text-card"
      >
        Scan a bottle
      </a>

      <div className="grid grid-cols-2 gap-2 rounded-full bg-sand p-1 text-sm font-medium">
        {[
          ['cellar', 'Cellar'],
          ['history', 'History'],
        ].map(([t, label]) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`rounded-full py-2 ${tab === t ? 'bg-card shadow-sm' : 'text-muted'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {error && <ErrorNote message={error} />}

      {tab === 'cellar' && (
        <div className="flex flex-col gap-3">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search producer, wine, grape, vintage"
            aria-label="Search"
            className="w-full rounded-xl border border-line bg-card px-3 py-2.5 outline-none focus:border-wine"
          />
          <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none]">
            <Chip label="Sort" value={SORTS.find((x) => x[0] === sort)[1]} active={sort !== 'name'}>
              <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
                {SORTS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </Chip>
            {FILTERS.filter((f) => options[f.key]?.length > 0).map((f) => (
              <Chip key={f.key} label={f.label} value={filters[f.key]} active={!!filters[f.key]}>
                <select value={filters[f.key] || ''} onChange={(e) => setFilter(f.key)(e.target.value)} aria-label={f.label}>
                  <option value="">All {f.plural}</option>
                  {options[f.key].map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.value} ({o.n})
                    </option>
                  ))}
                </select>
              </Chip>
            ))}
          </div>
          {filtering && bottles && (
            <p className="-mt-1 flex justify-between text-sm text-muted">
              <span>
                Showing {shown.length} of {total} bottles
              </span>
              <button
                className="underline underline-offset-4"
                onClick={() => {
                  setFilters({})
                  setQuery('')
                }}
              >
                Clear
              </button>
            </p>
          )}

          {bottles && !groups.length && (
            <p className="py-8 text-center text-muted">
              {total ? 'Nothing matches.' : 'The cellar is empty. Tap Scan a bottle to add one.'}
            </p>
          )}
          {groups.length > 0 && (
            <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card">
              {groups.map((g) => (
                <WineRow key={g.wine?.id} group={g} open={open === g.wine?.id} onToggle={() => setOpen(open === g.wine?.id ? null : g.wine?.id)} />
              ))}
            </ul>
          )}
        </div>
      )}

      {tab === 'history' && (
        <ul className="flex flex-col divide-y divide-line rounded-2xl border border-line bg-card">
          {!events.length && <li className="p-4 text-muted">Nothing yet.</li>}
          {events.map((e) => (
            <li key={e.id} className="flex items-baseline justify-between gap-3 p-4 text-sm">
              <span>
                <span className="font-semibold">{KIND_LABEL[e.kind] || e.kind}</span>{' '}
                <a href={stickerUrl(e.code)} className="text-wine underline underline-offset-4">
                  No. {e.code}
                </a>{' '}
                <span className="text-muted">{wineTitle(bottleByCode.get(e.code)?.wine)}</span>
                <span className="text-muted">{byLine(e, bottleByCode.get(e.code))}</span>
              </span>
              <span className="shrink-0 text-muted">{formatDate(e.at)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
