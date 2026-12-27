import { useEffect, useMemo, useState } from 'react'
import { supabase, wineTitle, formatDate, normalizeCode, stickerUrl, formatMoney, upgradeValues, needsLookup } from './lib.js'
import { Header, Field, ErrorNote } from './ui.jsx'

const AUTO_LOOKUP = false

const KIND_LABEL = { added: 'Added', opened: 'Opened', undo_open: 'Put back', edited: 'Sticker linked', removed: 'Removed' }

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

  const groups = useMemo(() => {
    const byWine = new Map()
    for (const b of bottles || []) {
      if (b.status !== 'in_cellar') continue
      const g = byWine.get(b.wine_id) || { wine: b.wine, bottles: [] }
      g.bottles.push(b)
      byWine.set(b.wine_id, g)
    }
    const q = query.toLowerCase()
    return [...byWine.values()]
      .filter(({ wine: w }) =>
        `${w?.producer} ${w?.name} ${w?.vintage ?? ''} ${w?.varietal ?? ''} ${w?.region ?? ''}`.toLowerCase().includes(q),
      )
      .sort((a, b) => wineTitle(a.wine).localeCompare(wineTitle(b.wine)))
  }, [bottles, query])

  const wineByCode = useMemo(() => new Map((bottles || []).map((b) => [b.code, b.wine])), [bottles])
  const total = (bottles || []).filter((b) => b.status === 'in_cellar').length
  const inCellarBottles = (bottles || []).filter((b) => b.status === 'in_cellar')
  const valued = inCellarBottles.filter((b) => b.wine?.est_value != null)
  const totalValue = valued.reduce((sum, b) => sum + Number(b.wine.est_value), 0)

  function goToSticker(e) {
    e.preventDefault()
    const code = normalizeCode(jump)
    if (code) window.location.href = stickerUrl(code)
  }

  return (
    <div className="flex flex-col gap-6">
      <Header />
      <div className="flex items-end justify-between">
        <div>
          <p className="font-serif text-5xl leading-none">{bottles ? total : '·'}</p>
          <p className="text-muted">bottles in the cellar</p>
          {valued.length > 0 && (
            <p className="text-sm text-muted">
              about {formatMoney(totalValue)} estimated
              {valued.length < inCellarBottles.length ? ` (${inCellarBottles.length - valued.length} not valued yet)` : ''}
            </p>
          )}
        </div>
        <form onSubmit={goToSticker} className="flex items-center gap-2">
          <input
            value={jump}
            onChange={(e) => setJump(e.target.value)}
            inputMode="numeric"
            placeholder="No."
            aria-label="Sticker number"
            className="w-20 rounded-xl border border-line bg-card px-3 py-2 text-center"
          />
          <button className="rounded-xl bg-wine px-3 py-2 text-sm font-semibold text-card">Go</button>
        </form>
      </div>

      <a
        href={`${import.meta.env.BASE_URL}?scan=1`}
        className="flex min-h-14 items-center justify-center rounded-2xl bg-wine px-5 text-lg font-semibold text-card"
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
          <Field label="Search" value={query} onChange={setQuery} placeholder="Producer, wine, vintage, grape" />
          {bottles && !groups.length && (
            <p className="py-8 text-center text-muted">
              {total ? 'Nothing matches.' : 'The cellar is empty. Scan a new sticker to add a bottle.'}
            </p>
          )}
          {groups.map(({ wine, bottles: bs }) => (
            <div key={wine?.id} className="rounded-2xl border border-line bg-card">
              <button
                className="flex w-full items-center justify-between gap-3 p-4 text-left"
                onClick={() => setOpen(open === wine?.id ? null : wine?.id)}
              >
                <span>
                  <span className="block font-serif text-xl leading-tight">{wineTitle(wine)}</span>
                  <span className="text-sm text-muted">
                    {[wine?.vintage, wine?.varietal, wine?.region].filter(Boolean).join(', ')}
                  </span>
                  {wine?.est_value != null && (
                    <span className="block text-sm text-muted">
                      {wine.est_value_source === 'claude' ? 'rough guess' : 'est.'} {formatMoney(wine.est_value)} a bottle
                      {bs.length > 1 ? `, ${formatMoney(wine.est_value * bs.length)} total` : ''}
                    </span>
                  )}
                </span>
                <span className="shrink-0 rounded-full bg-sand px-3 py-1 text-sm font-semibold">{bs.length}</span>
              </button>
              {open === wine?.id && (
                <ul className="border-t border-line px-4 py-3 text-sm">
                  {bs.map((b) => (
                    <li key={b.code} className="flex justify-between py-1">
                      <a href={stickerUrl(b.code)} className="font-semibold text-wine underline underline-offset-4">
                        No. {b.code}
                        {Number(b.code) >= 1000 ? ' (no sticker)' : ''}
                      </a>
                      <span className="text-muted">{b.location || `added ${formatDate(b.added_at)}`}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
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
                <span className="text-muted">{wineTitle(wineByCode.get(e.code))}</span>
                {e.who && <span className="text-muted"> by {e.who}</span>}
              </span>
              <span className="shrink-0 text-muted">{formatDate(e.at)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
