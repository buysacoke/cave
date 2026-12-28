import { createContext, useContext, useEffect, useState } from 'react'
import { PHOTO_STYLES, photoStyle, setPhotoStyle } from './lib.js'
import { supabase, fetchMe, setCurrentMember, sendCode, checkCode, listMembers, addMember, removeMember, formatDate } from './lib.js'
import { Button, ErrorNote } from './ui.jsx'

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
export function SignIn({ reason, onCancel }) {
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
    <div className="flex flex-col gap-3 rounded-2xl border-2 border-wine/40 bg-card p-5">
      <p className="font-serif text-2xl leading-tight">Sign in {reason || 'to make changes'}</p>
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
          <p className="text-sm text-muted">Anyone can look around. To add, open or edit bottles, sign in with an email on the household list. We'll email you a 6-digit code.</p>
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
            maxLength={8}
            placeholder="000000"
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
  if (open) return <SignIn reason={reason} onCancel={() => setOpen(false)} />
  return big ? (
    <Button onClick={() => setOpen(true)}>Sign in {reason}</Button>
  ) : (
    <button className="text-sm text-muted underline underline-offset-4" onClick={() => setOpen(true)}>
      Sign in {reason}
    </button>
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

// Bottom of every page: who is signed in, sign out, and (for owners) the list of people.
export function AccountFooter() {
  const { member, signedIn, ready } = useAuth()
  const [people, setPeople] = useState(false)
  if (!ready) return null
  return (
    <div className="mt-10 flex flex-col items-center gap-3 text-center text-xs text-muted">
      {member ? (
        <p>
          Signed in as {member.name}.{' '}
          {member.role === 'owner' && (
            <>
              <button className="underline underline-offset-4" onClick={() => setPeople(!people)}>
                {people ? 'Hide people' : 'People who can make changes'}
              </button>{' '}
            </>
          )}
          <button className="underline underline-offset-4" onClick={() => supabase.auth.signOut()}>
            Sign out
          </button>
        </p>
      ) : signedIn ? (
        <RemovedNote />
      ) : (
        <SignInPrompt reason="to make changes" />
      )}
      {people && member?.role === "owner" && <People me={member} />}
      <p className="flex items-center gap-1">
        Photos:
        {PHOTO_STYLES.map(([v, label]) => (
          <button
            key={v}
            className={`rounded-full px-2 py-0.5 ${photoStyle() === v ? 'bg-sand font-semibold text-ink' : 'underline underline-offset-4'}`}
            onClick={() => {
              setPhotoStyle(v)
              window.location.reload()
            }}
          >
            {label}
          </button>
        ))}
      </p>
    </div>
  )
}

// Owners add guests (for example someone staying with you) and remove them afterward.
function People({ me }) {
  const [list, setList] = useState(null)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('guest')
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

  return (
    <div className="flex w-full max-w-xl flex-col gap-3 rounded-2xl border border-line bg-card p-5 text-left text-sm text-ink">
      <p className="font-serif text-2xl leading-tight">People who can make changes</p>
      <p className="text-muted">Anyone can view the cellar. People on this list can sign in with an email code to add, open and edit bottles. Removing someone takes effect right away, even on a device they're signed in on.</p>
      <ul className="divide-y divide-line rounded-xl border border-line">
        {(list || []).map((p) => (
          <li key={p.email} className="flex items-center justify-between gap-3 p-3">
            <span className="min-w-0">
              <span className="block font-semibold">
                {p.name} <span className="font-normal text-muted">{p.role === 'owner' ? '(can manage this list)' : '(guest)'}</span>
              </span>
              <span className="block truncate text-muted">
                {p.email}
                {p.role === 'guest' && p.added_at ? `, added ${formatDate(p.added_at)}` : ''}
              </span>
            </span>
            {p.email !== me.email && (
              <button
                className="shrink-0 rounded-lg border border-line px-3 py-1.5"
                disabled={busy}
                onClick={() => window.confirm(`Remove ${p.name}? They won't be able to make changes anymore.`) && run(() => removeMember(p.email))}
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
            await addMember({ email, name, role })
            setName('')
            setEmail('')
            setRole('guest')
          })
        }}
      >
        <p className="font-semibold">Add someone</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <input className={input} placeholder="Name, for example Winston" value={name} onChange={(e) => setName(e.target.value)} />
          <input className={input} type="email" inputMode="email" placeholder="Their email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <label className="flex items-center gap-2 text-muted">
          <input type="checkbox" checked={role === 'owner'} onChange={(e) => setRole(e.target.checked ? 'owner' : 'guest')} />
          Can also manage this list
        </label>
        <Button disabled={busy || !email.trim() || !name.trim()}>{busy ? 'Saving…' : 'Add to the list'}</Button>
        <p className="text-xs text-muted">Then tell them to open buysacoke.com/cave, tap Sign in at the bottom, and enter this email.</p>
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
