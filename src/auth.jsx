import { createContext, useContext, useEffect, useState } from 'react'
import { supabase, fetchMe, setCurrentMember, sendCode, checkCode, listMembers, addMember, removeMember, formatDate } from './lib.js'
import { Button, ErrorNote, PersonIcon, GearIcon, Modal } from './ui.jsx'

const AuthContext = createContext({ member: null, ready: false })
export const useAuth = () => useContext(AuthContext)

// Keeps track of who is signed in. `member` is null when signed out, or signed in but no longer on the list.
export function AuthProvider({ children }) {
  const [state, setState] = useState({ member: null, signedIn: false, ready: false })

  useEffect(() => {
    let alive = true
    async function refresh(session) {
      const member = session ? await fetchMe() : null
      setCurrentMember(member)
      if (alive) setState({ member, signedIn: !!session, ready: true })
    }
    supabase.auth.getSession().then(({ data }) => refresh(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') refresh(session)
    })
    return () => {
      alive = false
      sub.subscription.unsubscribe()
    }
  }, [])

  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>
}

const input = 'w-full rounded-xl border border-line bg-card px-3 py-2.5 text-base outline-none focus:border-wine'

// Email, then the 6-digit code from the email. No passwords.
export function SignIn({ reason, onCancel, bare }) {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function run(fn) {
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (err) {
      setError(err.message)
    }
    setBusy(false)
  }

  return (
    <div className={bare ? 'flex flex-col gap-3' : 'flex flex-col gap-3 rounded-2xl border-2 border-wine/40 bg-card p-5'}>
      {!bare && <p className="font-serif text-2xl leading-tight">{reason ? `Sign in ${reason}` : 'Sign in'}</p>}
      {!sent ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            run(async () => {
              await sendCode(email)
              setSent(true)
            })
          }}
        >
          <p className="text-sm text-muted">We'll email you a sign-in code.</p>
          <input className={input} type="email" autoComplete="email" inputMode="email" placeholder="Your email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <Button disabled={busy || !email.trim()}>{busy ? 'Sending…' : 'Email me a code'}</Button>
        </form>
      ) : (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            run(() => checkCode(email, code))
          }}
        >
          <p className="text-sm text-muted">
            We sent a code to <span className="font-semibold text-ink">{email.trim()}</span>. It can take a minute, and may land in spam. This device then stays signed in.
          </p>
          <input
            className={`${input} text-center text-2xl tracking-[0.4em]`}
            autoComplete="one-time-code"
            inputMode="numeric"
            maxLength={10}
            placeholder="Code"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            autoFocus
          />
          <Button disabled={busy || code.length < 6}>{busy ? 'Checking…' : 'Sign in'}</Button>
          <button type="button" className="text-sm text-muted underline underline-offset-4" onClick={() => { setSent(false); setCode('') }}>
            Use a different email, or send a new code
          </button>
        </form>
      )}
      {error && <ErrorNote message={error} />}
      {onCancel && (
        <button className="text-sm text-muted underline underline-offset-4" onClick={onCancel}>
          Cancel
        </button>
      )}
    </div>
  )
}

// A small "Sign in to …" link that opens the sign-in box in place.
export function SignInPrompt({ reason, big }) {
  const [open, setOpen] = useState(false)
  const { signedIn } = useAuth()
  if (signedIn) return <RemovedNote />
  const label = reason ? `Sign in ${reason}` : 'Sign in'
  return (
    <>
      {big ? (
        <Button onClick={() => setOpen(true)}>{label}</Button>
      ) : (
        <button className="text-sm text-muted underline underline-offset-4" onClick={() => setOpen(true)}>
          {label}
        </button>
      )}
      {open && <SignInModal onClose={() => setOpen(false)} />}
    </>
  )
}

function RemovedNote() {
  return (
    <p className="rounded-xl border border-line bg-card p-3 text-sm text-muted">
      This email is no longer on the household list, so you can look but not make changes.{' '}
      <button className="underline underline-offset-4" onClick={() => supabase.auth.signOut()}>
        Sign out
      </button>
    </p>
  )
}

export function SignInModal({ onClose }) {
  const { member } = useAuth()
  useEffect(() => {
    if (member) onClose() // signed in: close the pop-up
  }, [member])
  return (
    <Modal title="Log in" onClose={onClose}>
      <SignIn bare />
    </Modal>
  )
}

const ROLE = { admin: 'admin', owner: 'manager', guest: 'guest' }

// Top right of every page. Signed in: person icon and name, opening Settings (admin and managers) and Sign out.
// Signed out: person icon and "Log in".
export function AccountMenu() {
  const { member, signedIn, ready } = useAuth()
  const [menu, setMenu] = useState(false)
  const [modal, setModal] = useState(null) // 'login' | 'users'
  useEffect(() => {
    if (!menu) return
    const close = (e) => !e.target.closest?.('[data-account]') && setMenu(false)
    document.addEventListener('mousedown', close)
    document.addEventListener('touchstart', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('touchstart', close)
    }
  }, [menu])
  if (!ready) return <span className="h-8 w-16" />
  const manager = member && (member.role === 'owner' || member.role === 'admin')
  const chip = 'flex items-center gap-1.5 rounded-full border border-line bg-card px-3 py-1.5 text-sm text-ink hover:bg-sand'
  const item = 'flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm whitespace-nowrap hover:bg-sand'
  return (
    <span className="relative" data-account>
      {member || signedIn ? (
        <button className={chip} onClick={() => setMenu(!menu)} aria-expanded={menu} aria-haspopup="menu">
          <PersonIcon className="h-4 w-4" />
          <span className="max-w-28 truncate">{member ? member.name : 'Account'}</span>
        </button>
      ) : (
        <button className={chip} onClick={() => setModal('login')}>
          <PersonIcon className="h-4 w-4" /> Log in
        </button>
      )}
      {menu && (
        <span role="menu" className="absolute top-full right-0 z-30 mt-2 min-w-40 overflow-hidden rounded-xl border border-line bg-card py-1 shadow-lg">
          {!member && <span className="block max-w-56 px-4 py-2 text-xs text-muted">This email is no longer authorized.</span>}
          {manager && (
            <button role="menuitem" className={item} onClick={() => { setMenu(false); setModal('users') }}>
              <GearIcon className="h-4 w-4" /> Settings
            </button>
          )}
          <button role="menuitem" className={item} onClick={() => { setMenu(false); supabase.auth.signOut() }}>
            <span className="w-4" /> Sign out
          </button>
        </span>
      )}
      {modal === 'login' && <SignInModal onClose={() => setModal(null)} />}
      {modal === 'users' && manager && (
        <Modal title="Authorized users" onClose={() => setModal(null)}>
          <People me={member} />
        </Modal>
      )}
    </span>
  )
}

// Bottom of every page: a way back to the cellar (not on the cellar itself) and a small copyright line.
export function AccountFooter({ page }) {
  return (
    <div className="mt-10 flex flex-col items-center gap-3 text-sm text-muted">
      {page !== 'cellar' && (
        <a href={import.meta.env.BASE_URL} className="underline-offset-4 hover:underline">
          Back to cellar
        </a>
      )}
      <p className="text-xs text-muted/70">© {new Date().getFullYear()} ALO</p>
    </div>
  )
}

// The admin and managers add guests (for example someone staying with you) and remove them afterward.
function People({ me }) {
  const [list, setList] = useState(null)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const load = () => listMembers().then(setList).catch((e) => setError(e.message))
  useEffect(() => {
    load()
  }, [])

  async function run(fn) {
    setBusy(true)
    setError(null)
    try {
      await fn()
      await load()
    } catch (err) {
      setError(err.message)
    }
    setBusy(false)
  }

  const order = { admin: 0, owner: 1, guest: 2 }
  return (
    <div className="flex flex-col gap-4 text-sm text-ink">
      <ul className="divide-y divide-line rounded-xl border border-line">
        {[...(list || [])]
          .sort((a, z) => order[a.role] - order[z.role] || a.name.localeCompare(z.name))
          .map((p) => (
            <li key={p.email} className="flex items-center justify-between gap-3 p-3">
              <span className="min-w-0">
                <span className="block font-semibold">
                  {p.name} <span className="font-normal text-muted">({ROLE[p.role] || p.role})</span>
                </span>
                <span className="block truncate text-muted">{p.email}</span>
              </span>
              {p.email !== me.email && p.role !== 'admin' && (
                <button
                  className="shrink-0 rounded-lg border border-line px-3 py-1.5"
                  disabled={busy}
                  onClick={() => window.confirm(`Remove ${p.name}?`) && run(() => removeMember(p.email))}
                >
                  Remove
                </button>
              )}
            </li>
          ))}
        {!list && <li className="p-3 text-muted">Loading…</li>}
      </ul>
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          run(async () => {
            await addMember({ email, name, role: 'guest' })
            setName('')
            setEmail('')
          })
        }}
      >
        <p className="font-semibold">Add user</p>
        <input className={input} placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
        <input className={input} type="email" inputMode="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <Button disabled={busy || !email.trim() || !name.trim()}>{busy ? 'Saving…' : 'Submit'}</Button>
      </form>
      {error && <ErrorNote message={error} />}
    </div>
  )
}

// Shows its children to people on the list; everyone else gets a sign-in prompt instead.
export function MembersOnly({ children, reason, big = true }) {
  const { member, ready } = useAuth()
  if (!ready) return null
  if (member) return children
  return <SignInPrompt reason={reason} big={big} />
}
