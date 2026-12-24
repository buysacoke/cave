import Sticker from './Sticker.jsx'
import Cellar from './Cellar.jsx'
import Scan from './Scan.jsx'
import { normalizeCode, LOCATIONS } from './lib.js'

export default function App() {
  const params = new URLSearchParams(window.location.search)
  const code = normalizeCode(params.get('b'))
  const scan = params.get('scan')
  const place = scan && scan !== '1' ? LOCATIONS[scan] || scan : null
  return (
    <div className="mx-auto min-h-dvh max-w-xl px-5 pt-6 pb-16">
      {code ? <Sticker code={code} /> : scan !== null ? <Scan location={place} /> : <Cellar />}
    </div>
  )
}
