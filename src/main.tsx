import { useEffect, useState, useRef, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import {
  House,
  Files,
  Star,
  Inbox,
  Search,
  Plus,
  ScanLine,
  ChevronDown,
  SlidersHorizontal,
  ArrowDownUp,
  LayoutGrid,
  List,
  Ellipsis,
  LogOut,
  UserRound,
  UserPlus,
  UsersRound,
  Upload,
  FolderInput,
  Trash2,
  Pencil,
  X,
  ChevronRight,
  ShieldCheck,
  FolderOpen,
  CalendarDays,
  Check,
  ArrowLeft,
  MailCheck,
  Stethoscope,
  Pill,
  HeartPulse,
} from 'lucide-react'
import { Dialog, Logo, Select, StarButton, TypeIcon } from './ui'
import { RecordDialog } from './Record'
import { RecycleBin } from './RecycleBin'
import { EmergencyCard } from './EmergencyCard'
import { PasswordReset, type PasswordScreen } from './PasswordReset'
import { Medicines } from './Medicines'
import { Doctors } from './Doctors'
import type { DoctorEntry } from './directory'
import { ProfileSelect, FamilyDialog, MoveDialog } from './Family'
import {
  api,
  setProfile,
  format,
  titleOf,
  kinds,
  type Doc,
  type Library,
  errorText,
  initialize,
  cloudMode,
} from './api'
import './style.css'
import './mobile.css'
import './emergency.css'

const tabs = ['My records', 'Starred', 'Needs details', 'Doctors', 'My Medicines']
const medicinesTab = tabs.indexOf('My Medicines')
const directoryTab = tabs.indexOf('Doctors')
const sorts = ['Date added', 'Document date', 'Title A–Z']
const clearFilters = { kind: '', from: '', to: '', by: 'Document date' }
type Panel =
  | 'account'
  | 'family'
  | 'bin'
  | 'emergency'
  | 'move'
  | 'filters'
  | 'add'
  | 'scan'
  | 'view'
  | 'edit'
  | 'delete'
  | 'erase'
  | 'signout'
  | 'signup'
  | 'signin'
  | ''
const phoneLayout = window.matchMedia('(max-width: 760px)')
const shortDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })
const longDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
function compactDate(value: string) {
  const day = new Date(value + 'T12:00')
  return (day.getFullYear() === new Date().getFullYear() ? shortDate : longDate).format(day)
}
function App() {
  const [phone, setPhone] = useState(phoneLayout.matches)
  useEffect(() => {
    const sync = () => setPhone(phoneLayout.matches)
    phoneLayout.addEventListener('change', sync)
    return () => phoneLayout.removeEventListener('change', sync)
  }, [])
  const [lib, setLib] = useState<Library | null>(null)
  const [active, setActive] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [tab, setTab] = useState(0)
  const [quick, setQuick] = useState(true)
  function navigate(next: number, home = false) {
    reset()
    setTab(next)
    setQuick(home)
    setMenu('')
    if (home) setGrid(false)
    window.scrollTo(0, 0)
  }
  const [search, setSearch] = useState('')
  const [filters, setFilters] = useState(clearFilters)
  const [draft, setDraft] = useState(clearFilters)
  const [sort, setSort] = useState(sorts[0])
  const [limit, setLimit] = useState(10)
  const [grid, setGrid] = useState(false)
  const [menu, setMenu] = useState('')
  const [panel, setPanel] = useState<Panel>('')
  const [selected, setSelected] = useState<Doc>()
  const [preset, setPreset] = useState<DoctorEntry>()
  const [doctorKey, setDoctorKey] = useState('')
  const [toast, setToast] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [confirmation, setConfirmation] = useState<'pending' | 'resent' | null>(null)
  const [email, setEmail] = useState('')
  const [recovery, setRecovery] = useState<PasswordScreen | null>(null)
  const [googleEnabled, setGoogleEnabled] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  useEffect(() => {
    if (!cooldown) return
    const timeout = window.setTimeout(() => setCooldown((n) => Math.max(0, n - 1)), 1000)
    return () => window.clearTimeout(timeout)
  }, [cooldown])
  const [name, setName] = useState('')
  const timer = useRef<number>(0)
  const user = lib?.user
  // Only one same-URL history entry is needed. Never put health data or IDs in history.
  const [backStep, setBackStep] = useState(0)
  const inside = !!user && !!(panel || menu || doctorKey || tab || !quick || search)
  const popping = useRef(false)
  useEffect(() => {
    if (!loaded || recovery) return
    const mobile = matchMedia('(max-width: 760px), (pointer: coarse)')
    const marker = () => history.state?.healthFileLayer === true
    function sync() {
      if (popping.current) return
      if (inside && mobile.matches && !marker()) history.pushState({ healthFileLayer: true }, '')
      else if ((!inside || !mobile.matches) && marker()) {
        popping.current = true
        history.back()
      }
    }
    function back() {
      if (popping.current) {
        popping.current = false
      } else if (inside && mobile.matches && !marker()) {
        const dialog = document.querySelector('dialog[open]')
        if (dialog) dialog.dispatchEvent(new Event('cancel', { cancelable: true }))
        else if (menu) setMenu('')
        else if (doctorKey) setDoctorKey('')
        else if (search) setSearch('')
        else if (tab === 1 || tab === 2) navigate(0)
        else navigate(0, true)
      }
      setBackStep((value) => value + 1)
    }
    window.addEventListener('popstate', back)
    mobile.addEventListener('change', sync)
    sync()
    return () => {
      window.removeEventListener('popstate', back)
      mobile.removeEventListener('change', sync)
    }
  }, [loaded, recovery, inside, backStep, menu, doctorKey, search, tab, quick, panel])
  useEffect(() => {
    if (!loaded || !cloudMode || user || recovery) return
    let active = true
    api('google-enabled')
      .then((enabled) => {
        if (active) setGoogleEnabled(enabled)
      })
      .catch(() => {
        if (active) setGoogleEnabled(false)
      })
    return () => {
      active = false
    }
  }, [loaded, user, recovery])
  const member = lib?.members.find((m) => m.id === active)
  const rows = lib?.records.filter((r) => (r.member_id || '') === active) || []
  function notify(s: string) {
    setToast(s)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setToast(''), 3200)
  }
  function open(value: Panel, doc?: Doc) {
    setPreset(undefined)
    setConfirmation(null)
    setEmail('')
    setMenu('')
    setError('')
    setSelected(doc)
    setPanel(value)
  }
  function reset() {
    setDoctorKey('')
    setSearch('')
    setTab(0)
    setLimit(10)
    setFilters(clearFilters)
    setSort(sorts[0])
  }
  function enter(data: Library | null) {
    setActive('')
    setQuick(true)
    setProfile(data?.user.id || '')
    setLib(data)
    setLoaded(true)
    setName(data?.user.name || '')
    open('')
    reset()
    if (data) localStorage.setItem('hf.seen', '1')
  }
  function switchMember(id: string) {
    setActive(id)
    setQuick(true)
    open('')
    reset()
    if (tab === directoryTab || tab === medicinesTab) setTab(tab)
  }
  useEffect(() => {
    initialize()
      .then((screen) => {
        if (screen) {
          setRecovery(screen)
          return null
        }
        return api('me')
      })
      .then((data) =>
        !cloudMode && !data && !localStorage.getItem('hf.seen') ? api('demo', 'POST') : data,
      )
      .then((data) => {
        if (data?.verifyEmail !== undefined) {
          enter(null)
          setRecovery({ status: 'verify', email: data.verifyEmail })
        } else enter(data)
      })
      .catch((e) => {
        setLoaded(true)
        setError(errorText(e))
      })
    function exit() {
      enter(null)
      notify('Your profile changed or expired. Sign in again.')
    }
    function sync(e: StorageEvent) {
      if (e.key === 'hf.session') location.reload()
    }
    function outside(e: PointerEvent) {
      if (!(e.target as Element).closest('.pop')) setMenu('')
    }
    function esc(e: KeyboardEvent) {
      if (e.key === 'Escape') setMenu('')
    }
    window.addEventListener('signedout', exit)
    window.addEventListener('storage', sync)
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', esc)
    return () => {
      window.removeEventListener('signedout', exit)
      window.removeEventListener('storage', sync)
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', esc)
    }
  }, [])
  function toggle(key: string) {
    setMenu(menu === key ? '' : key)
  }
  async function act(task: () => Promise<void>) {
    if (pending) return
    setPending(true)
    setError('')
    try {
      await task()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setPending(false)
    }
  }
  function update(d: Doc) {
    setLib((l) => (l ? { ...l, records: [d, ...l.records.filter((r) => r.id !== d.id)] } : null))
    if (tab !== directoryTab && tab !== medicinesTab && !rows.some((r) => r.id === d.id)) reset()
  }
  function remove(d: Doc) {
    void act(async () => {
      await api('records/' + d.id, 'DELETE', { member_id: d.member_id })
      setLib((l) => (l ? { ...l, records: l.records.filter((r) => r.id !== d.id) } : null))
      open('')
      notify('Moved to Recycle Bin for 30 days')
    })
  }
  function star(d: Doc) {
    void act(async () => update(await api('records/' + d.id, 'PATCH', { starred: !d.starred })))
  }
  function switchAccount(data: Library | null) {
    enter(data)
    localStorage.setItem('hf.session', crypto.randomUUID())
  }
  function logout(erase = false) {
    void act(async () => {
      await api(erase ? 'account' : 'logout', erase ? 'DELETE' : 'POST')
      switchAccount(null)
    })
  }
  function auth(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = Object.fromEntries(new FormData(e.currentTarget))
    void act(async () => {
      setConfirmation(null)
      const result = await api(panel === 'signup' ? 'register' : 'login', 'POST', data)
      if (result.verifyEmail !== undefined) {
        enter(null)
        setRecovery({ status: 'verify', email: result.verifyEmail })
        return
      }
      if (result.confirmation) {
        open('signin')
        setEmail(String(data.email).trim())
        setConfirmation('pending')
        if (panel === 'signup') setCooldown(60)
        return
      }
      switchAccount(result)
    })
  }
  function resend(button: HTMLButtonElement) {
    const input = button.form?.elements.namedItem('email')
    if (!(input instanceof HTMLInputElement) || !input.reportValidity()) return
    const address = input.value.trim()
    void act(async () => {
      await api('resend', 'POST', { email: address })
      setEmail(address)
      setConfirmation('resent')
      setCooldown(60)
    })
  }
  useEffect(() => {
    if (!user || recovery) return
    function show() {
      if (document.querySelector('dialog[open]')) {
        notify('Open My Medicines to check your reminders.')
        return
      }
      navigate(medicinesTab)
    }
    if (location.hash === '#medicines') {
      history.replaceState(history.state, '', location.pathname + location.search)
      show()
    }
    const receive = (event: MessageEvent) => {
      if (event.data === 'open-medicines' && event.origin === location.origin) show()
    }
    navigator.serviceWorker?.addEventListener('message', receive)
    return () => navigator.serviceWorker?.removeEventListener('message', receive)
  }, [user?.id, recovery])
  const authForm = (
    <form key={panel === 'signup' ? 'signup' : 'signin'} className="pad authform" onSubmit={auth}>
      {cloudMode && !confirmation && (
        <p className="tip">Use fictional records only. Files are stored in the cloud in Mumbai.</p>
      )}
      {cloudMode && googleEnabled && !confirmation && !user && (
        <>
          <button
            type="button"
            className="google-signin"
            disabled={pending}
            onClick={() =>
              act(async () => {
                await api('google-login', 'POST')
              })
            }
          >
            <svg width="20" height="20" viewBox="0 0 18 18" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M17.64 9.205c0-.639-.057-1.252-.164-1.841H9v3.481h4.844c-.209 1.125-.843 2.078-1.796 2.716v2.258h2.909c1.702-1.567 2.683-3.875 2.683-6.614z"
              />
              <path
                fill="#34A853"
                d="M9 18c2.43 0 4.467-.806 5.956-2.181l-2.909-2.258c-.806.54-1.837.859-3.047.859-2.344 0-4.328-1.583-5.036-3.71H.957v2.332A9 9 0 0 0 9 18z"
              />
              <path
                fill="#FBBC05"
                d="M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.71V4.958H.957A9 9 0 0 0 0 9c0 1.452.348 2.827.957 4.042z"
              />
              <path
                fill="#EA4335"
                d="M9 3.58c1.321 0 2.508.454 3.44 1.346l2.582-2.581C13.463.891 11.426 0 9 0A9 9 0 0 0 .957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58z"
              />
            </svg>
            Continue with Google
          </button>
          <div className="login-divider">or use email</div>
        </>
      )}
      {confirmation && (
        <section role="status" className="tip verify">
          <strong>
            <MailCheck size={18} />
            Check your email
          </strong>
          {confirmation === 'resent' ? 'A new link was requested. ' : ''}
          Open the newest email for <b>{email}</b> and follow the confirmation link.
          Check spam if needed.
          <p>If the link opens on another device, return here and sign in.</p>
        </section>
      )}
      {panel === 'signup' && (
        <label>
          Display name
          <input name="name" autoComplete="name" required maxLength={50} />
        </label>
      )}
      <label>
        Email
        <input
          name="email"
          autoComplete="email"
          type="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value)
            setConfirmation(null)
            setError('')
          }}
          readOnly={pending}
          required
          placeholder="tester@example.com"
        />
      </label>
      <label>
        Password
        <input
          name="password"
          autoComplete={panel === 'signup' ? 'new-password' : 'current-password'}
          minLength={cloudMode && panel !== 'signup' ? 1 : 10}
          maxLength={150}
          required
          type="password"
          placeholder={
            cloudMode && panel !== 'signup' ? 'HealthFile account password' : 'At least 10 characters'
          }
        />
      </label>
      {!confirmation && (
        <p className="hint">
          {cloudMode
            ? panel === 'signup'
              ? 'We’ll email you a one-time confirmation link. Confirm your email before signing in.'
              : 'Use your HealthFile email and password.'
            : 'Local test accounts only. Use a fictional email and a unique test password. There is no password recovery.'}
        </p>
      )}
      {user && !user.email && (
        <p className="tip">Switching accounts discards your temporary demo records.</p>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <button className="primary block" disabled={pending}>
        {pending ? 'Please wait…' : panel === 'signup' ? 'Create account' : 'Sign in'}
      </button>
      {cloudMode && panel !== 'signup' && !user && (
        <button
          type="button"
          className="link block"
          disabled={pending}
          onClick={() => setRecovery({ status: 'request', email })}
        >
          Forgot password?
        </button>
      )}
      {cloudMode && confirmation && (
        <button
          type="button"
          className="secondary block"
          disabled={pending || cooldown > 0}
          onClick={(e) => resend(e.currentTarget)}
        >
          {cooldown ? 'Resend confirmation in ' + cooldown + 's' : 'Resend confirmation email'}
        </button>
      )}
      <button
        className="link block"
        type="button"
        disabled={pending}
        onClick={() => {
          open(panel === 'signup' ? 'signin' : 'signup')
          setEmail(email)
        }}
      >
        {panel === 'signup'
          ? 'Already registered? Sign in'
          : cloudMode
            ? 'Create a cloud account'
            : 'Create a local account'}
      </button>
      {!user && !cloudMode && (
        <button
          type="button"
          className="secondary block"
          disabled={pending}
          onClick={() => act(async () => switchAccount(await api('demo', 'POST')))}
        >
          Explore sample records
        </button>
      )}
    </form>
  )
  if (!loaded)
    return (
      <div className="center">
        <Logo />
        <p>Opening records…</p>
      </div>
    )
  if (recovery)
    return (
      <PasswordReset
        initial={recovery}
        back={(address) => {
          setRecovery(null)
          open('signin')
          setEmail(address)
        }}
      />
    )
  if (!user || !lib)
    return (
      <main className="center login-screen">
        <div className="login">
          <div className="welcome-art" aria-hidden="true">
            <img src="/archive.svg" alt="" />
          </div>
          <Logo />
          <h2>
            {panel === 'signup'
              ? cloudMode
                ? 'Create a cloud account'
                : 'Create a test account'
              : cloudMode
                ? 'Sign in to HealthFile Cloud'
                : 'Sign in to HealthFile'}
          </h2>
          {authForm}
        </div>
        {toast && <div className="toast">{toast}</div>}
      </main>
    )
  const anyFilters = !!(filters.kind || filters.from || filters.to)
  const quickHome = phone && quick && !tab && !anyFilters
  const recent = quickHome && !search
  const showShortcuts = !tab && (!phone || recent)
  const useGrid = grid && !quickHome
  const docs =
    tab === directoryTab || tab === medicinesTab
      ? []
      : rows
          .filter((d) => {
            const date = filters.by === 'Date added' ? d.added : d.date
            return (
              (!tab || (tab === 1 ? d.starred : d.review)) &&
              (!filters.kind || d.kind === filters.kind) &&
              (!filters.from || date >= filters.from) &&
              (!filters.to || (date && date <= filters.to)) &&
              search
                .toLowerCase()
                .trim()
                .split(/\s+/)
                .every((part) =>
                  [
                    titleOf(d),
                    d.clinic,
                    d.doctor,
                    d.kind,
                    d.address,
                    d.tags,
                    ...d.entries.map((entry) => entry.name),
                    d.date,
                    d.added,
                    format(d.date),
                    format(d.added),
                  ]
                    .join(' ')
                    .toLowerCase()
                    .includes(part),
                )
            )
          })
          .sort((a, b) =>
            recent
              ? b.added.localeCompare(a.added) || b.created - a.created
              : sort === sorts[2]
                ? titleOf(a).localeCompare(titleOf(b))
                : (sort === sorts[0] ? b.added.localeCompare(a.added) : b.date.localeCompare(a.date)) ||
                  b.created - a.created,
          )
  const initials = user.name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0])
    .join('')
    .toUpperCase()
  const reviewCount = rows.filter((d) => d.review).length
  const avatar = <span className="avatar">{initials}</span>
  const toastEl = toast && (
    <div className="toast" role="status">
      <Check />
      {toast}
    </div>
  )
  return (
    <>
      <header className="top">
        <div className="shell bar">
          <Logo />
          <nav className="desktop-nav" aria-label="Library">
            {tabs.map((s, i) => {
              const Icon = [Files, Star, Inbox, Stethoscope, Pill][i]
              return (
                <button
                  key={s}
                  className={tab === i ? 'active' : ''}
                  aria-current={tab === i ? 'page' : undefined}
                  onClick={() => {
                    reset()
                    setTab(i)
                  }}
                >
                  <Icon />
                  <span className="nav-label">{member && i === 0 ? 'Records' : s}</span>
                  {i === 2 && reviewCount > 0 && <span className="badge">{reviewCount}</span>}
                </button>
              )
            })}
          </nav>
          <div className="account-tools">
            <button
              className="sos-button"
              aria-label="Emergency Health Card"
              title="Emergency Health Card"
              onClick={() => open('emergency')}
            >
              <HeartPulse aria-hidden="true" /> SOS<span> card</span>
            </button>
            <div className="pop">
              <button
                className="profile"
                aria-label="Profile menu"
                aria-expanded={menu === 'profile'}
                onClick={() => toggle('profile')}
              >
                {avatar}
                <span>
                  {user.name}
                  <small>
                    {cloudMode ? 'Supabase cloud' : user.email ? 'Local account' : 'Demo profile'}
                  </small>
                </span>
                <ChevronDown size={16} />
              </button>
              {menu === 'profile' && (
                <div className="menu">
                  <button onClick={() => open('bin')}>
                    <Trash2 /> Recycle Bin
                  </button>
                  <button onClick={() => open('family')}>
                    <UsersRound />
                    Family profiles
                  </button>
                  <button
                    onClick={() => {
                      setName(user.name)
                      open('account')
                    }}
                  >
                    <UserRound />
                    Profile settings
                  </button>
                  {!cloudMode && (
                    <button onClick={() => open('signup')}>
                      <UserPlus />
                      Create account
                    </button>
                  )}
                  <button onClick={() => open('signin')}>
                    <ArrowLeft />
                    Switch account
                  </button>
                  <button onClick={() => open('signout')}>
                    <LogOut />
                    Sign out
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>
      <nav className="mobile-dock" aria-label="Main">
        <button aria-current={quickHome ? 'page' : undefined} onClick={() => navigate(0, true)}>
          <House />
          Home
        </button>
        <button
          aria-label={member ? 'Records' : 'My records'}
          aria-current={tab < 3 && !quickHome ? 'page' : undefined}
          onClick={() => navigate(0)}
        >
          <Files />
          Records
        </button>
        <button
          className="dock-scan"
          aria-label={tab < 3 && !recent ? 'Scan document' : 'Scan'}
          onClick={() => open('scan')}
        >
          <span>
            <ScanLine />
          </span>
          Scan
        </button>
        <button
          aria-label="My Medicines"
          aria-current={tab === medicinesTab ? 'page' : undefined}
          onClick={() => navigate(medicinesTab)}
        >
          <Pill />
          Medicines
        </button>
        <button
          aria-current={tab === directoryTab ? 'page' : undefined}
          onClick={() => navigate(directoryTab)}
        >
          <Stethoscope />
          Doctors
        </button>
      </nav>
      <main className={'shell home' + (quickHome ? ' quick-home' : '')}>
        <div className="family-bar">
          <ProfileSelect
            library={lib}
            value={active}
            onSelect={switchMember}
            disabled={pending}
            compact={quickHome}
          />
          {showShortcuts ? (
            <small className="profile-count">
              {rows.length} {rows.length === 1 ? 'record' : 'records'}
            </small>
          ) : (
            <button className="link" onClick={() => open('family')} disabled={pending}>
              <UserPlus /> Family profiles
            </button>
          )}
        </div>
        {tab === medicinesTab ? (
          <>
            {error && !panel && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            <Medicines
              key={user.id + active}
              library={lib}
              memberId={active}
              choose={switchMember}
              profileName={member?.name || user.name}
              records={rows}
              view={(doc) => open('view', doc)}
              add={() => open('scan')}
              showRecords={reset}
            />
          </>
        ) : tab === directoryTab ? (
          <>
            {error && !panel && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            <Doctors
              key={active}
              records={rows}
              doctorKey={doctorKey}
              select={setDoctorKey}
              view={(doc) => open('view', doc)}
              add={(entry) => {
                open('add')
                setPreset(entry)
              }}
              showRecords={reset}
            />
          </>
        ) : (
          <>
            <div className="mobile-views" role="group" aria-label="Record views">
              <button aria-pressed={tab === 0} onClick={() => navigate(0)}>
                All
              </button>
              <button aria-pressed={tab === 1} onClick={() => navigate(1)}>
                <Star /> Starred
              </button>
              <button aria-pressed={tab === 2} onClick={() => navigate(2)}>
                Needs details {reviewCount || ''}
              </button>
              <button className="mobile-add" aria-label="Add record" onClick={() => open('add')}>
                <Plus />
              </button>
            </div>
            {showShortcuts ? (
              <section className="quick-panel" aria-label="Quick access">
                <div className="hero">
                  <img className="art" src="/archive.svg" alt="" />
                  <div className="intro">
                    <h1>{member ? 'Family records' : 'My records'}</h1>
                    <p>Prescriptions &amp; reports</p>
                    <button className="primary" onClick={() => open('scan')}>
                      <ScanLine />
                      Scan document
                    </button>
                  </div>
                </div>
                <div className="shortcuts">
                  <button onClick={() => open('add')}>
                    <Upload />
                    Upload
                  </button>
                  <button aria-label={phone ? 'Starred' : 'Starred records'} onClick={() => navigate(1)}>
                    <Star />
                    Starred
                  </button>
                  <button aria-label="Family profiles" disabled={pending} onClick={() => open('family')}>
                    <UsersRound />
                    Family
                  </button>
                </div>
              </section>
            ) : (
              !phone && (
                <section className="hero">
                  <img className="art" src="/archive.svg" alt="" />
                  <div className="intro">
                    <h1>{tabs[tab]}</h1>
                    <p>
                      {tab === 1
                        ? 'Quick access to the records you use most.'
                        : 'Review saved documents and add missing details.'}
                    </p>
                    <div className="actions">
                      <button className="primary" onClick={() => open('scan')}>
                        <ScanLine />
                        Scan document
                      </button>
                      <button className="secondary" onClick={() => open('add')}>
                        <Plus />
                        Add record
                      </button>
                    </div>
                  </div>
                </section>
              )
            )}
            <div className="library-title">
              <h2>
                <span className="full-label">{tab ? tabs[tab] : 'All records'}</span>
                <span className="quick-label">{search ? 'Search results' : 'Recent records'}</span>{' '}
                {!recent && <span>{docs.length}</span>}
              </h2>
              {recent && (
                <button className="link mobile-all" onClick={() => navigate(0)}>
                  View all <ChevronRight />
                </button>
              )}
              <div className="trial">
                <ShieldCheck size={16} />
                Sample records only
              </div>
            </div>
            <section className="toolbar">
              <div className="search">
                <Search size={20} />
                <input
                  aria-label="Search records"
                  type="search"
                  placeholder={
                    quickHome
                      ? 'Search records, doctors or clinics'
                      : 'Find a record, doctor or medicine'
                  }
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value)
                    setLimit(10)
                  }}
                />
              </div>
              <button
                className={'secondary filter ' + (anyFilters ? 'chosen' : '')}
                onClick={() => {
                  setDraft(filters)
                  open('filters')
                }}
              >
                <SlidersHorizontal />
                Filters{anyFilters && ' •'}
              </button>
              <div className="pop sorting">
                <button className="secondary" aria-label="Sort records" onClick={() => toggle('sort')}>
                  <ArrowDownUp />
                  {sort}
                  <ChevronDown size={15} />
                </button>
                {menu === 'sort' && (
                  <div className="menu">
                    <small>Sort by</small>
                    {sorts.map((s) => (
                      <button
                        key={s}
                        onClick={() => {
                          setSort(s)
                          setMenu('')
                        }}
                      >
                        {s}
                        {s === sort && <Check />}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="switch">
                {[List, LayoutGrid].map((Icon, i) => (
                  <button
                    aria-label={i ? 'Grid view' : 'List view'}
                    aria-pressed={grid === !!i}
                    key={i}
                    onClick={() => setGrid(!!i)}
                  >
                    <Icon />
                  </button>
                ))}
              </div>
            </section>
            {anyFilters && (
              <button className="link clear" onClick={() => setFilters(clearFilters)}>
                <X />
                {[
                  filters.kind,
                  filters.from || filters.to
                    ? filters.by + ' ' + (filters.from || 'Any') + ' – ' + (filters.to || 'Any')
                    : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}{' '}
                · Clear
              </button>
            )}
            {error && !panel && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            {docs.length ? (
              <section aria-label="Records" className={useGrid ? 'cards' : 'records'}>
                {!useGrid && (
                  <div className="line headings">
                    <span>Record name</span>
                    <span>Doctor / Facility</span>
                    <span>Document date</span>
                    <span>Date added</span>
                    <span />
                  </div>
                )}
                {docs.slice(0, recent ? 3 : limit).map((d, i) => (
                  <article className="line" key={d.id}>
                    <div className="docname">
                      <TypeIcon kind={d.kind} />
                      <div>
                        <button className="record-link" onClick={() => open('view', d)}>
                          {titleOf(d)}
                        </button>
                        <small>
                          {quickHome ? (
                            <>
                              <span>{d.doctor || d.clinic || d.kind || 'Record'}</span>
                              <time dateTime={d.date || d.added}>
                                {' '}
                                · {compactDate(d.date || d.added)}
                              </time>
                            </>
                          ) : (
                            d.kind || 'Unclassified'
                          )}
                          {d.review && !quickHome && <span className="pending">Needs details</span>}
                        </small>
                      </div>
                    </div>
                    <div className="facility">
                      <div>{d.doctor || d.clinic || '—'}</div>
                      {d.doctor && <small>{d.clinic || '—'}</small>}
                    </div>
                    <div className="date">
                      {useGrid && <CalendarDays />}
                      {format(d.date)}
                    </div>
                    <div className="added">
                      {useGrid && 'Added '}
                      {format(d.added)}
                    </div>
                    <div className="end">
                      <StarButton active={d.starred} toggle={() => star(d)} />
                      <div className="pop">
                        <button
                          aria-label={'Actions for ' + titleOf(d)}
                          className="icon"
                          onClick={() => toggle(d.id)}
                        >
                          <Ellipsis />
                        </button>
                        {menu === d.id && (
                          <div className={'menu ' + (recent || i >= limit - 1 ? 'above' : '')}>
                            <button onClick={() => open('view', d)}>
                              <FolderOpen />
                              Open record
                            </button>
                            <button onClick={() => open('edit', d)}>
                              <Pencil />
                              Edit details
                            </button>
                            {lib.members.length > 0 && (
                              <button onClick={() => open('move', d)}>
                                <FolderInput />
                                Move record
                              </button>
                            )}
                            <button className="red" onClick={() => open('delete', d)}>
                              <Trash2 />
                              Delete
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </article>
                ))}
              </section>
            ) : (
              <div className="empty">
                <FolderOpen size={36} />
                <h3>
                  {search || anyFilters
                    ? 'No matches'
                    : tab === 1
                      ? 'No starred records'
                      : tab === 2
                        ? 'All caught up'
                        : 'Your archive is ready'}
                </h3>
                <p>
                  {search || anyFilters
                    ? 'Try another search or remove filters.'
                    : tab === 1
                      ? 'Select the star on any record to keep it here.'
                      : tab === 2
                        ? 'There are no documents waiting for review.'
                        : 'Start by adding a fictional prescription or report.'}
                </p>
                <button
                  className="link"
                  onClick={() => (search || anyFilters || tab ? reset() : open('add'))}
                >
                  {search || anyFilters || tab ? 'Show all records' : 'Add a record'}
                  <ChevronRight />
                </button>
              </div>
            )}
            {!recent && docs.length > limit && (
              <button className="secondary more" onClick={() => setLimit(limit + 10)}>
                Show more records
                <ChevronDown />
              </button>
            )}
          </>
        )}
        <footer>
          {quickHome ? (
            <>
              <ShieldCheck size={15} /> Fictional records only
            </>
          ) : (
            <>
              HealthFile · {cloudMode ? 'Supabase cloud trial' : 'Local test version'} · Use fictional
              data only
            </>
          )}
        </footer>
      </main>
      {toastEl}
      {panel === 'emergency' && (
        <EmergencyCard
          key={user.id + active}
          member={member}
          close={() => open('')}
          removed={() => {
            open('')
            notify('Emergency card removed')
          }}
        />
      )}
      {panel === 'bin' && (
        <RecycleBin
          member={member}
          close={() => open('')}
          restored={(record) => {
            update(record)
            open('')
            navigate(0, true)
            notify('Record restored to ' + (member?.name || 'Me'))
          }}
        />
      )}
      {panel === 'family' && (
        <FamilyDialog
          library={lib}
          active={active}
          close={() => open('')}
          select={switchMember}
          change={(person, action) => {
            const members = lib.members.filter((m) => m.id !== person.id)
            if (action !== 'remove') members.push(person)
            members.sort((a, b) => a.name.localeCompare(b.name))
            setLib((old) => (old && old.user.id === user.id ? { ...old, members } : old))
            if (action === 'add') switchMember(person.id)
            else if (action === 'remove' && active === person.id) switchMember('')
            else open('')
            notify(
              action === 'add'
                ? 'Family profile created'
                : action === 'remove'
                  ? 'Empty profile removed'
                  : 'Profile updated',
            )
          }}
        />
      )}
      {panel === 'move' && selected && (
        <MoveDialog
          library={lib}
          doc={selected}
          close={() => open('')}
          moved={(record) => {
            update(record)
            open('')
            notify('Moved to ' + (lib.members.find((m) => m.id === record.member_id)?.name || 'Me'))
          }}
        />
      )}
      {['add', 'scan', 'view', 'edit'].includes(panel) && (
        <RecordDialog
          key={selected?.id || 'new'}
          mode={panel as 'add' | 'scan' | 'view' | 'edit'}
          doc={selected}
          preset={preset}
          records={rows}
          viewExisting={(record) => open('view', record)}
          member={member}
          change={update}
          remove={remove}
          removalError={error}
          removing={pending}
          close={() => open('')}
          notice={notify}
        />
      )}
      {panel === 'filters' && (
        <Dialog title="Filter records" close={() => open('')}>
          <form
            className="pad"
            onSubmit={(e) => {
              e.preventDefault()
              setFilters(draft)
              setLimit(10)
              open('')
            }}
          >
            <Select
              label="Record type"
              options={kinds}
              defaultText="All types"
              value={draft.kind}
              onChange={(kind) => setDraft({ ...draft, kind })}
            />
            <Select
              label="Filter dates by"
              options={sorts.slice(0, 2)}
              value={draft.by}
              onChange={(by) => setDraft({ ...draft, by })}
            />
            <div className="dates">
              <label>
                From
                <input
                  type="date"
                  max={draft.to}
                  value={draft.from}
                  onChange={(e) => setDraft({ ...draft, from: e.target.value })}
                />
              </label>
              <label>
                To
                <input
                  type="date"
                  min={draft.from}
                  value={draft.to}
                  onChange={(e) => setDraft({ ...draft, to: e.target.value })}
                />
              </label>
            </div>
            <div className="actions">
              <button type="button" className="link" onClick={() => setDraft(clearFilters)}>
                Reset
              </button>
              <button className="primary">Apply filters</button>
            </div>
          </form>
        </Dialog>
      )}
      {['signin', 'signup'].includes(panel) && (
        <Dialog
          title={
            panel === 'signup'
              ? cloudMode
                ? 'Create a cloud account'
                : 'Create local account'
              : 'Sign in'
          }
          close={() => open('')}
        >
          {authForm}
        </Dialog>
      )}
      {panel === 'account' && (
        <Dialog title="Profile settings" close={() => open('')}>
          <section className="pad">
            <div className="row">
              {avatar}
              <div>
                <h3>{user.name}</h3>
                <small>{user.email || 'Temporary demo profile'}</small>
              </div>
            </div>
            <p>
              {cloudMode
                ? 'Your records stay in Supabase after sign-out. Deleted records stay in the Recycle Bin for 30 days. Contact the project owner for account deletion.'
                : user.email
                  ? 'Your records stay here when you sign out.'
                  : 'Sign out to discard this demo. Keep edits in a separate local account.'}
            </p>
            <label>
              Display name
              <input value={name} maxLength={50} onChange={(e) => setName(e.target.value)} />
            </label>
            {error && <p className="error">{error}</p>}
            <button
              className="primary block"
              disabled={pending}
              onClick={() =>
                act(async () => {
                  const next = await api('account', 'PATCH', { name })
                  setLib((old) => (old ? { ...old, user: next } : old))
                  open('')
                  notify('Profile saved')
                })
              }
            >
              Save profile
            </button>
            {!cloudMode && (
              <button className="link red block" onClick={() => open('erase')}>
                Delete profile
              </button>
            )}
          </section>
        </Dialog>
      )}
      {['delete', 'erase', 'signout'].includes(panel) && (
        <Dialog
          title={
            panel === 'delete'
              ? 'Move to Recycle Bin?'
              : panel === 'erase'
                ? 'Delete profile?'
                : 'Sign out?'
          }
          close={() => open('')}
          lock={pending}
        >
          <section className="pad">
            <p>
              {panel === 'delete' && selected
                ? 'You can restore “' +
                  titleOf(selected) +
                  '” and all its files from the profile menu for 30 days. After that, they will be permanently deleted.'
                : panel === 'erase'
                  ? 'This permanently deletes the local profile and all of its records.'
                  : cloudMode
                    ? 'Your records will stay in your Supabase account.'
                    : user.email
                      ? 'Your records will stay on this computer.'
                      : 'Signing out deletes this temporary demo and any records you added to it.'}
            </p>
            {error && <p className="error">{error}</p>}
            <div className="actions">
              <button className="secondary" disabled={pending} onClick={() => open('')}>
                Cancel
              </button>
              <button
                disabled={pending}
                className={panel === 'signout' ? 'primary' : 'danger'}
                onClick={() =>
                  panel === 'delete' && selected ? remove(selected) : logout(panel === 'erase')
                }
              >
                {panel === 'signout'
                  ? 'Sign out'
                  : panel === 'delete'
                    ? 'Move to bin'
                    : 'Delete permanently'}
              </button>
            </div>
          </section>
        </Dialog>
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
