import Sticker from './Sticker.jsx'
import Cellar from './Cellar.jsx'
import { normalizeCode } from './lib.js'

export default function App() {
  const code = normalizeCode(new URLSearchParams(window.location.search).get('b'))
  return (
    <div className="mx-auto min-h-dvh max-w-xl px-5 pt-6 pb-16">
      {code ? <Sticker code={code} /> : <Cellar />}
    </div>
  )
}
