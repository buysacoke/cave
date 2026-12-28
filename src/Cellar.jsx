import { useEffect, useMemo, useState } from 'react'
import { supabase, wineTitle, formatDate, normalizeCode, stickerUrl, formatMoney, upgradeValues, needsLookup, photoUrl, hasSticker, moveBottlesTo, restoreLocations, knownLocations, winePhoto } from './lib.js'
import { Header, ErrorNote, CloseIcon } from './ui.jsx'
import { useAuth } from './auth.jsx'

const AUTO_LOOKUP = false // never per visit: several open tabs would each look up the same wines

const FILTERS = [
  { key: 'producer', label: 'Winery', plural: 'wineries', get: (b) => b.wine?.producer },
  { key: 'varietal', label: 'Varietal', plural: 'varietals', get: (b) => b.wine?.varietal },
  { key: 'region', label: 'Region', plural: 'regions', get: (b) => b.wine?.region },
  { key: 'country', label: 'Country', plural: 'countries', get: (b) => b.wine?.country },
  { key: 'vintage', label: 'Vintage', plural: 'vintages', get: (b) => b.wine?.vintage ?? 'NV' },
  { key: 'location', label: 'Location', plural: 'locations', get: (b) => b.location },
]
// Filter value for bottles with no location. Shown first, so unplaced bottles are easy to spot.
const NONE = '__none__'
const optionLabel = (key, v) => (v === NONE ? (key === 'location' ? 'No location' : 'Not set') : v)

// Sorts are "key:direction". Clicking a table heading sorts by it; clicking again flips the order.
const SORTS = [
  ['name:asc', 'A to Z', 'A to Z'],
  ['name:desc', 'Z to A', 'Z to A'],
  ['number:asc', 'Bottle number, low to high', 'No. ▴'],
  ['number:desc', 'Bottle number, high to low', 'No. ▾'],
  ['vintage:asc', 'Oldest vintage', 'Oldest'],
  ['vintage:desc', 'Newest vintage', 'Newest'],
  ['value:desc', 'Most valuable', 'Priciest'],
  ['value:asc', 'Least valuable', 'Cheapest'],
  ['added:desc', 'Recently added', 'Recent'],
  ['added:asc', 'First added', 'First added'],
]
const FIRST_DIR = { name: 'asc', number: 'asc', vintage: 'asc', value: 'desc', added: 'desc' }
const lowestCode = (bottles) => Math.min(...bottles.map((b) => Number(b.code)))
const codeLabel = (bottles) => {
  const sorted = bottles.map((b) => b.code).sort((a, z) => Number(a) - Number(z))
  return sorted.length > 1 ? `${sorted[0]} +${sorted.length - 1}` : sorted[0]
}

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

function Thumb({ wine, size = 'h-[4.5rem] w-14' }) {
  const src = winePhoto(wine)
  return src ? (
    <img src={src} alt="" loading="lazy" decoding="async" className={`${size} block shrink-0 rounded-lg bg-sand object-cover`} />
  ) : (
    <span className={`${size} block shrink-0 rounded-lg bg-sand`} />
  )
}

// Wide screens: one table row per wine, sortable by clicking a column heading.
function CellarTable({ groups, open, setOpen, selectable, selected, onSelect, onSelectAll, allSelected, someSelected, sort, setSort }) {
  const [sortKey, sortDir] = sort.split(':')
  const head = (label, key, cls = '') => (
    <th className={`px-3 py-2 text-left font-semibold ${cls}`}>
      {key ? (
        <button
          className={`inline-flex items-center gap-1 tracking-wide uppercase ${sortKey === key ? 'text-ink' : ''}`}
          onClick={() => setSort(sortKey === key ? `${key}:${sortDir === 'asc' ? 'desc' : 'asc'}` : `${key}:${FIRST_DIR[key]}`)}
          title={sortKey === key ? 'Click to reverse' : 'Sort by this'}
        >
          {label}
          {sortKey === key && <span aria-hidden>{sortDir === 'asc' ? '▴' : '▾'}</span>}
        </button>
      ) : (
        label
      )}
    </th>
  )
  const go = (code) => (window.location.href = stickerUrl(code))
  return (
    <div className="hidden overflow-hidden rounded-2xl border border-line bg-card md:block">
      <table className="w-full text-sm">
        <thead className="border-b border-line bg-sand/50 text-xs tracking-wide text-muted uppercase">
          <tr>
            {selectable && (
              <th className="w-10 pl-3">
                <button onClick={onSelectAll} aria-label="Select all" className="flex">
                  <Check on={allSelected} some={someSelected && !allSelected} />
                </button>
              </th>
            )}
            <th className="w-14" />
            {head('No.', 'number')}
            {head('Wine', 'name')}
            {head('Vintage', 'vintage')}
            {head('Varietal')}
            {head('Region')}
            {head('Location')}
            {head('Bottles', null, 'text-right')}
            {head('Value', 'value', 'text-right')}
            {head('Added', 'added', 'text-right')}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {groups.map(({ wine, bottles }) => {
            const codes = bottles.map((b) => b.code)
            const picked = codes.filter((c) => selected.has(c)).length
            const single = bottles.length === 1
            const isOpen = open === wine?.id
            const locations = [...new Set(bottles.map((b) => b.location || ''))]
            const latest = bottles.reduce((a, b) => (a.added_at > b.added_at ? a : b)).added_at
            const onRow = () => (single ? go(codes[0]) : setOpen(isOpen ? null : wine?.id))
            const tick = (e, list) => {
              e.stopPropagation()
              onSelect(list)
            }
            return [
              <tr key={wine?.id} onClick={onRow} className="cursor-pointer hover:bg-sand/40">
                {selectable && (
                  <td className="pl-3" onClick={(e) => tick(e, codes)}>
                    <Check on={picked === codes.length} some={picked > 0} />
                  </td>
                )}
                <td className="py-1 pl-3">
                  <Thumb wine={wine} size="h-[3.75rem] w-12" />
                </td>
                <td className="px-3 whitespace-nowrap text-wine tabular-nums">{codeLabel(bottles)}</td>
                <td className="px-3 py-2">
                  <span className="font-serif text-lg leading-tight">{wineTitle(wine)}</span>
                </td>
                <td className="px-3 whitespace-nowrap">{wine?.vintage || 'NV'}</td>
                <td className="px-3 text-muted">{wine?.varietal}</td>
                <td className="px-3 text-muted">{[wine?.region, wine?.country].filter(Boolean).join(', ')}</td>
                <td className="px-3 whitespace-nowrap text-muted">
                  {locations.map((l) => l || <em key="none">No location</em>).reduce((acc, l, i) => (i ? [...acc, ', ', l] : [l]), [])}
                </td>
                <td className="px-3 text-right whitespace-nowrap">
                  {single ? (
                    1
                  ) : (
                    <span className="rounded-full bg-sand px-2 py-0.5 text-xs font-semibold">
                      {`${codes.length} ${isOpen ? '▴' : '▾'}`}
                    </span>
                  )}
                </td>
                <td className="px-3 text-right whitespace-nowrap">
                  {wine?.est_value != null && (
                    <>
                      {wine.est_value_source === 'claude' ? '~' : ''}
                      {formatMoney(wine.est_value)}
                      {!single && <span className="block text-xs text-muted">{formatMoney(wine.est_value * codes.length)} total</span>}
                    </>
                  )}
                </td>
                <td className="px-3 pr-4 text-right whitespace-nowrap text-muted">{formatDate(latest)}</td>
              </tr>,
              ...(isOpen
                ? bottles.map((b) => (
                    <tr
                      key={b.code}
                      onClick={() => go(b.code)}
                      className="cursor-pointer bg-paper/60 hover:bg-sand/40"
                    >
                      {selectable && (
                        <td className="pl-3" onClick={(e) => tick(e, [b.code])}>
                          <Check on={selected.has(b.code)} />
                        </td>
                      )}
                      <td />
                      <td className="px-3 py-1.5 text-wine tabular-nums">{b.code}</td>
                      <td className="px-3 py-1.5 text-muted" colSpan={4}>
                        {!hasSticker(b.code) && <em>no bottle sticker</em>}
                      </td>
                      <td className="px-3 whitespace-nowrap text-muted">{b.location || <em>No location</em>}</td>
                      <td colSpan={2} />
                      <td className="px-3 pr-4 text-right text-muted">{formatDate(b.added_at)}</td>
                    </tr>
                  ))
                : []),
            ]
          })}
        </tbody>
      </table>
    </div>
  )
}

function Check({ on, some }) {
  return (
    <span
      aria-hidden
      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-[1.5px] text-sm font-bold ${
        on ? 'border-wine bg-wine text-card' : some ? 'border-wine text-wine' : 'border-line bg-card'
      }`}
    >
      {on ? '✓' : some ? '–' : ''}
    </span>
  )
}

function WineRow({ group: { wine, bottles }, open, onToggle, selecting, selected, onSelect }) {
  const single = bottles.length === 1
  const codes = bottles.map((b) => b.code)
  const picked = codes.filter((c) => selected.has(c)).length
  const meta = [wine?.vintage || 'NV', wine?.varietal, wine?.region].filter(Boolean).join(', ')
  const body = (
    <>
      <Thumb wine={wine} />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 font-serif text-lg leading-tight">{wineTitle(wine)}</span>
        <span className="block truncate text-sm text-muted">{meta}</span>
        <span className="block text-xs text-muted">
          <span className="text-wine tabular-nums">No. {codeLabel(bottles)}</span>
          {wine?.est_value != null && (
            <>
              {', '}
              {wine.est_value_source === 'claude' ? '~' : ''}
              {formatMoney(wine.est_value)}
              {!single ? ' each' : ''}
            </>
          )}
          {single && bottles[0].location ? `, ${bottles[0].location}` : ''}
        </span>
      </span>
    </>
  )
  if (selecting) {
    return (
      <li>
        <button
          className="flex w-full items-center gap-3 px-3 py-2 text-left active:bg-sand"
          onClick={() => onSelect(codes)}
          aria-pressed={picked === codes.length}
        >
          <Check on={picked === codes.length} some={picked > 0} />
          {body}
          {!single && <span className="shrink-0 text-xs font-semibold text-muted">{picked}/{codes.length}</span>}
        </button>
        {!single && (
          <ul className="flex flex-col gap-1 px-3 pb-3 pl-12 text-sm">
            {bottles.map((b) => (
              <li key={b.code}>
                <button
                  className="flex w-full items-center gap-3 rounded-lg border border-line bg-card px-3 py-2 text-left"
                  onClick={() => onSelect([b.code])}
                  aria-pressed={selected.has(b.code)}
                >
                  <Check on={selected.has(b.code)} />
                  <span className="font-semibold">No. {b.code}</span>
                  <span className="ml-auto text-muted">{b.location || 'no location'}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </li>
    )
  }
  if (single) {
    return (
      <li>
        <a href={stickerUrl(bottles[0].code)} className="flex items-center gap-3 px-3 py-2 active:bg-sand">
          {body}
          <span aria-hidden className="shrink-0 text-muted">›</span>
        </a>
      </li>
    )
  }
  return (
    <li>
      <button className="flex w-full items-center gap-3 px-3 py-2 text-left active:bg-sand" onClick={onToggle} aria-expanded={open}>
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
                <span className="whitespace-nowrap text-wine tabular-nums">
                  No. {b.code}
                  {!hasSticker(b.code) && <em className="block text-xs text-muted">no bottle sticker</em>}
                </span>
                <span className="ml-2 text-right text-muted">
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

const KIND_LABEL = { added: 'Added', opened: 'Opened', undo_open: 'Put back', edited: 'Edited', removed: 'Removed', moved: 'Moved' }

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

  const { member } = useAuth()
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState(() => new Set())
  const [moving, setMoving] = useState(false)
  const [toast, setToast] = useState(null) // { text, places, to }
  const [places, setPlaces] = useState(['Wine fridge', 'Wine cave'])
  useEffect(() => {
    knownLocations().then(setPlaces).catch(() => {})
  }, [bottles?.length])
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 10000)
    return () => clearTimeout(t)
  }, [toast])
  const toggle = (codes) =>
    setSelected((cur) => {
      const next = new Set(cur)
      const all = codes.every((c) => next.has(c))
      for (const c of codes) all ? next.delete(c) : next.add(c)
      return next
    })
  const stopSelecting = () => {
    setSelecting(false)
    setSelected(new Set())
  }
  const reloadEvents = () =>
    supabase.from('events').select('*').order('at', { ascending: false }).limit(100).then((r) => !r.error && setEvents(r.data))
  const setLocal = (map) => setBottles((bs) => bs.map((b) => (b.code in map ? { ...b, location: map[b.code] } : b)))
  async function move(dest) {
    const to = dest?.trim() || null
    const codes = [...selected]
    const before = Object.fromEntries((bottles || []).filter((b) => selected.has(b.code)).map((b) => [b.code, b.location || null]))
    setMoving(true)
    setError(null)
    try {
      const eventIds = await moveBottlesTo(codes, to, before)
      setLocal(Object.fromEntries(codes.map((c) => [c, to])))
      stopSelecting()
      reloadEvents()
      setToast({ text: `Moved ${codes.length} ${codes.length === 1 ? 'bottle' : 'bottles'} to ${to || 'no location'}`, places: before, to, eventIds })
    } catch (err) {
      setError(err.message)
    }
    setMoving(false)
  }
  async function undoMove() {
    const t = toast
    setToast(null)
    try {
      await restoreLocations(t.places, t.to, t.eventIds)
      setLocal(t.places)
      reloadEvents()
    } catch (err) {
      setError(err.message)
    }
  }
  const [filters, setFilters] = useState({})
  const [sort, setSort] = useState('name:asc')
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
      const missing = f.key === 'location' ? inCellarBottles.filter((b) => !f.get(b)?.trim?.()).length : 0
      if (missing) out[f.key].unshift({ value: NONE, n: missing })
    }
    return out
  }, [inCellarBottles])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return inCellarBottles.filter((b) => {
      const w = b.wine || {}
      if (q && !`${w.producer} ${w.name} ${w.vintage ?? ''} ${w.varietal ?? ''} ${w.region ?? ''} ${w.country ?? ''} ${b.code}`.toLowerCase().includes(q))
        return false
      return FILTERS.every((f) => {
        const want = filters[f.key]
        const have = String(f.get(b) ?? '').trim().toLowerCase()
        return !want || (want === NONE ? !have : have === want.toLowerCase())
      })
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
    const name = (a, b) => wineTitle(a.wine).localeCompare(wineTitle(b.wine))
    const by = {
      name,
      number: (a, b) => lowestCode(a.bottles) - lowestCode(b.bottles),
      vintage: (a, b) => (a.wine?.vintage || 9999) - (b.wine?.vintage || 9999),
      value: (a, b) => (Number(a.wine?.est_value) || 0) - (Number(b.wine?.est_value) || 0),
      added: (a, b) => latest(a) - latest(b),
    }
    const [key, dir] = sort.split(':')
    const sign = dir === 'desc' ? -1 : 1
    return [...byWine.values()].sort((a, b) => sign * (by[key] || name)(a, b) || name(a, b))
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
      {/* Phones: count and number box, then Scan, then the tabs. Computers: one row, tabs centred. */}
      <div className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-4 md:grid-cols-[1fr_auto_1fr]">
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
        <div className="col-span-2 row-start-3 grid w-full grid-cols-2 gap-2 rounded-full bg-sand p-1 text-sm font-medium md:col-span-1 md:col-start-2 md:row-start-1 md:w-72">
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
        <div className="col-start-2 row-start-1 flex items-center gap-2 justify-self-end md:col-start-3">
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
          <a
            href={`${import.meta.env.BASE_URL}?scan=1`}
            className="hidden min-h-11 items-center rounded-xl bg-wine px-6 font-semibold whitespace-nowrap text-card md:flex"
          >
            Scan a bottle
          </a>
        </div>
        <a
          href={`${import.meta.env.BASE_URL}?scan=1`}
          className="col-span-2 row-start-2 flex min-h-12 items-center justify-center rounded-2xl bg-wine px-5 text-lg font-semibold text-card md:hidden"
        >
          Scan a bottle
        </a>
      </div>

      {error && <ErrorNote message={error} />}

      {tab === 'cellar' && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search producer, wine, grape, vintage"
            aria-label="Search"
            className="w-full rounded-xl border border-line bg-card px-3 py-2.5 outline-none focus:border-wine lg:w-80 lg:shrink-0"
          />
          <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
            <Chip label="Sort" value={SORTS.find((x) => x[0] === sort)?.[2]} active={sort !== 'name:asc'}>
              <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
                {SORTS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </Chip>
            {FILTERS.filter((f) => options[f.key]?.length > 0).map((f) => (
              <Chip key={f.key} label={f.label} value={optionLabel(f.key, filters[f.key])} active={!!filters[f.key]}>
                <select value={filters[f.key] || ''} onChange={(e) => setFilter(f.key)(e.target.value)} aria-label={f.label}>
                  <option value="">All {f.plural}</option>
                  {options[f.key].map((o) => (
                    <option key={o.value} value={o.value}>
                      {optionLabel(f.key, o.value)} ({o.n})
                    </option>
                  ))}
                </select>
              </Chip>
            ))}
            {member && (
              <button
                onClick={() => (selecting ? stopSelecting() : setSelecting(true))}
                className={`shrink-0 rounded-full border px-3 py-1.5 text-sm md:hidden ${selecting ? 'border-wine bg-wine text-card' : 'border-line bg-card text-muted'}`}
              >
                Select
              </button>
            )}
          </div>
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
          {member && (selecting || selected.size > 0) && (
            <div className="sticky top-0 z-20 -mx-1 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-line bg-card/95 px-3 py-2 text-sm shadow-md backdrop-blur">
              <button onClick={stopSelecting} aria-label="Stop selecting" className="rounded-full p-1 text-muted hover:bg-sand">
                <CloseIcon className="h-4 w-4" />
              </button>
              <span className="font-semibold">{selected.size ? `${selected.size} selected` : 'Tap bottles to select'}</span>
              <button
                className="text-muted underline-offset-4 hover:underline"
                onClick={() => setSelected(selected.size === shown.length ? new Set() : new Set(shown.map((b) => b.code)))}
              >
                {selected.size === shown.length ? 'Select none' : `Select all ${shown.length}`}
              </button>
              <label className={`relative ml-auto flex items-center gap-1 rounded-full px-3 py-1.5 font-semibold ${selected.size ? 'bg-wine text-card' : 'bg-sand text-muted'}`}>
                {moving ? 'Moving…' : 'Move to'} <span aria-hidden className="text-xs">▾</span>
                <select
                  aria-label="Move selected bottles to"
                  className="absolute inset-0 opacity-0"
                  disabled={!selected.size || moving}
                  value=""
                  onChange={(e) => {
                    let v = e.target.value
                    if (v === '__new__') v = window.prompt('Name of the new location') || ''
                    if (v === '__new__' || (e.target.value === '__new__' && !v.trim())) return
                    move(v === '__none__' ? '' : v)
                  }}
                >
                  <option value="" disabled>
                    Move to…
                  </option>
                  {places.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                  <option value="__none__">No location</option>
                  <option value="__new__">New location…</option>
                </select>
              </label>
            </div>
          )}
          {groups.length > 0 && (
            <CellarTable
              groups={groups}
              open={open}
              setOpen={setOpen}
              selectable={!!member}
              selected={selected}
              onSelect={toggle}
              onSelectAll={() => setSelected(selected.size === shown.length ? new Set() : new Set(shown.map((b) => b.code)))}
              allSelected={shown.length > 0 && selected.size === shown.length}
              someSelected={selected.size > 0}
              sort={sort}
              setSort={setSort}
            />
          )}
          {groups.length > 0 && (
            <ul className={`divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card md:hidden`}>
              {groups.map((g) => (
                <WineRow
                  key={g.wine?.id}
                  group={g}
                  open={open === g.wine?.id}
                  onToggle={() => setOpen(open === g.wine?.id ? null : g.wine?.id)}
                  selecting={selecting}
                  selected={selected}
                  onSelect={toggle}
                />
              ))}
            </ul>
          )}
          {toast && (
            <div className="fixed inset-x-0 bottom-4 z-30 flex justify-center px-4">
              <div className="flex items-center gap-4 rounded-full bg-ink px-5 py-3 text-sm text-card shadow-lg">
                <span>{toast.text}</span>
                <button className="font-semibold underline underline-offset-4" onClick={undoMove}>
                  Undo
                </button>
              </div>
            </div>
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
                {e.detail && <span className="text-ink"> {e.detail}</span>}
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
