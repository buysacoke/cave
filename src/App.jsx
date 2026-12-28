import Sticker from './Sticker.jsx'
import Cellar from './Cellar.jsx'
import Scan from './Scan.jsx'
import { normalizeCode, LOCATIONS } from './lib.js'
import { AuthProvider, AccountFooter } from './auth.jsx'

export default function App() {
  const params = new URLSearchParams(window.location.search)
  const code = normalizeCode(params.get('b'))
  const scan = params.get('scan')
  const place = scan && scan !== '1' ? LOCATIONS[scan] || scan : null
  return (
    <AuthProvider>
      <div className={`mx-auto min-h-dvh px-5 pt-6 pb-16 ${code ? 'max-w-xl md:max-w-5xl md:px-8' : scan !== null ? 'max-w-xl' : 'max-w-6xl md:px-8'}`}>
        {code ? <Sticker code={code} /> : scan !== null ? <Scan location={place} /> : <Cellar />}
        <AccountFooter page={code ? 'bottle' : scan !== null ? 'scan' : 'cellar'} />
      </div>
    </AuthProvider>
  )
}
