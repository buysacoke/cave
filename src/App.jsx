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
    <div className={`mx-auto min-h-dvh px-5 pt-6 pb-16 ${code || scan !== null ? 'max-w-xl' : 'max-w-6xl md:px-8'}`}>
      {!owner && <PhoneOwner name={owner} onChange={setOwner} />}
      {code ? <Sticker key={owner} code={code} /> : scan !== null ? <Scan location={place} /> : <Cellar />}
      {owner && <PhoneOwner key={owner} name={owner} onChange={setOwner} />}
    </div>
  )
}
