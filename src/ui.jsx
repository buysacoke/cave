import { photoUrl, wineTitle } from './lib.js'

export function Header({ code }) {
  return (
    <header className="flex items-baseline justify-between">
      <a href={import.meta.env.BASE_URL} className="font-serif text-3xl text-wine">
        Cave
      </a>
      {code && <span className="text-xs font-semibold tracking-[0.16em] text-muted">STICKER No. {code}</span>}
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
        {location && <p className="text-sm text-muted">Location: {location}</p>}
        {wine?.notes && <p className="mt-2 text-[15px] leading-relaxed">{wine.notes}</p>}
      </div>
    </div>
  )
}
