import Sticker from './Sticker.jsx'
import Cellar from './Cellar.jsx'
import Scan from './Scan.jsx'
import { normalizeCode, LOCATIONS, phoneUser } from './lib.js'
import { PhoneOwner } from './ui.jsx'

import { useState } from 'react'

export default function App() {
  const [owner, setOwner] = useState(phoneUser())
  const params = new URLSearchParams(window.location.search)
  const code = normalizeCode(params.get('b'))
  const scan = params.get('scan')
  const place = scan && scan !== '1' ? LOCATIONS[scan] || scan : null
  return (
    <div className="mx-auto min-h-dvh max-w-xl px-5 pt-6 pb-16">
      {!owner && <PhoneOwner name={owner} onChange={setOwner} />}
      {code ? <Sticker key={owner} code={code} /> : scan !== null ? <Scan location={place} /> : <Cellar />}
      {owner && <PhoneOwner key={owner} name={owner} onChange={setOwner} />}
    </div>
  )
}
