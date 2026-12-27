import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  ArrowLeft,
  ChevronDown,
  Download,
  HeartPulse,
  LockKeyhole,
  Pencil,
  Phone,
  QrCode,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import { QRCodeCanvas } from 'qrcode.react'
import { api, errorText, type Member } from './api'
import { Dialog } from './ui'
import {
  bloodGroups,
  cardFields,
  cardLines,
  emptyCard,
  fieldKeys,
  limits,
  qrFits,
  qrSummary,
  type Card,
  type CardFields,
  type Field,
} from './emergency'

type Screen = 'load' | 'view' | 'edit' | 'discard' | 'remove' | 'choose' | 'preview' | 'qr'
const titles: Record<Screen, string> = {
  load: 'Emergency Health Card',
  view: 'Emergency Health Card',
  edit: 'Emergency Health Card',
  discard: 'Discard changes?',
  remove: 'Remove emergency card?',
  choose: 'Choose what to share',
  preview: 'Review QR contents',
  qr: 'Emergency QR code',
}

export function EmergencyCard({
  member,
  close,
  removed,
}: {
  member?: Member
  close: () => void
  removed: () => void
}) {
  const path = 'emergency' + (member ? '/' + member.id : '')
  const person = member?.name || 'Me'
  const [screen, setScreen] = useState<Screen>('load')
  const [card, setCard] = useState<Card | null>(null)
  const [draft, setDraft] = useState<CardFields>(emptyCard)
  const [chosen, setChosen] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const image = useRef<HTMLCanvasElement>(null)
  const root = useRef<HTMLElement>(null)
  useEffect(() => {
    let active = true
    api(path)
      .then((value: Card | null) => {
        if (!active) return
        setCard(value)
        setScreen(value ? 'view' : 'edit')
      })
      .catch((e) => {
        if (active) setError(errorText(e))
      })
    return () => {
      active = false
    }
  }, [path, retry])
  useEffect(() => {
    const dialog = root.current?.closest('dialog')
    if (dialog) dialog.scrollTop = 0
    root.current?.focus({ preventScroll: true })
  }, [screen])
  useEffect(() => {
    if (error) root.current?.querySelector('[role="alert"]')?.scrollIntoView({ block: 'nearest' })
  }, [error])
  const lines = card ? cardLines(card) : []
  const summary = card ? qrSummary(card, chosen) : ''
  function show(next: Screen) {
    setError('')
    setScreen(next)
  }
  function back() {
    if (busy) return
    if (screen === 'qr') {
      setChosen([])
      show('view')
    } else if (screen === 'preview') show('choose')
    else if (screen === 'choose' || screen === 'remove') show('view')
    else if (screen === 'discard') show('edit')
    else if (screen === 'edit' && fieldKeys.some((k) => draft[k] !== (card || emptyCard)[k]))
      show('discard')
    else if (screen === 'edit' && card) show('view')
    else close()
  }
  async function save(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const fields = cardFields(draft)
      const next = await api(path, card ? 'PATCH' : 'POST', { ...fields, updated_at: card?.updated_at })
      setCard(next)
      setChosen([])
      show('view')
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  async function remove() {
    if (!card || busy) return
    setBusy(true)
    try {
      await api(path, 'DELETE', { updated_at: card.updated_at })
      removed()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  function download() {
    if (!image.current) return
    const link = document.createElement('a')
    link.href = image.current.toDataURL('image/png')
    link.download = 'HealthFile-emergency-QR.png'
    link.click()
  }
  function input(key: Field, label: string, hint = '', multi = false) {
    const props = {
      'aria-label': label,
      value: draft[key],
      maxLength: limits[key],
      placeholder: hint,
      disabled: busy,
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        setDraft({ ...draft, [key]: e.target.value }),
    }
    return (
      <label>
        {label}
        {multi ? (
          <textarea rows={2} {...props} />
        ) : (
          <input type={key.endsWith('phone') ? 'tel' : 'text'} {...props} />
        )}
      </label>
    )
  }
  return (
    <Dialog title={titles[screen]} close={back} lock={busy}>
      <section className="emergency" ref={root} tabIndex={-1}>
        {screen === 'load' &&
          (!error ? (
            <p role="status">Opening card…</p>
          ) : (
            <button
              className="secondary"
              onClick={() => {
                setError('')
                setRetry((n) => n + 1)
              }}
            >
              Retry
            </button>
          ))}
        {screen === 'edit' && (
          <form onSubmit={save} autoComplete="off">
            <div className="sos-owner">
              <HeartPulse />
              <div>
                <small>Card for</small>
                <strong>{person}</strong>
              </div>
            </div>
            <p className="hint">
              Use fictional details during testing. All fields are optional. Anyone signed into this
              account can view the card.
            </p>
            <div className="sos-pair">
              {input('display_name', 'Name on card')}
              <label>
                Blood group
                <div className="select">
                  <select
                    aria-label="Blood group"
                    value={draft.blood}
                    disabled={busy}
                    onChange={(e) => setDraft({ ...draft, blood: e.target.value })}
                  >
                    <option value="">Unknown</option>
                    {bloodGroups.map((g) => (
                      <option key={g}>{g}</option>
                    ))}
                  </select>
                  <ChevronDown aria-hidden="true" />
                </div>
              </label>
            </div>
            {input('allergies', 'Known allergies', 'Include reactions if known', true)}
            {input('conditions', 'Medical conditions', '', true)}
            {input('medicines', 'Current medications', 'Enter only medicines currently taken', true)}
            <fieldset>
              <legend>Emergency contacts</legend>
              <div className="sos-pair">
                {input('contact_name', 'Contact name', 'Name or relation')}
                {input('phone', 'Phone number', '+91 …')}
              </div>
              <div className="sos-pair">
                {input('other_name', 'Second contact')}
                {input('other_phone', 'Second phone')}
              </div>
            </fieldset>
            <fieldset>
              <legend>Health insurance</legend>
              <div className="sos-pair">
                {input('insurer', 'Insurer')}
                {input('policy', 'Policy number')}
              </div>
            </fieldset>
            <div className="sos-actions">
              <button type="button" className="secondary" disabled={busy} onClick={back}>
                Cancel
              </button>
              <button className="primary" disabled={busy}>
                {busy ? 'Saving…' : 'Save card'}
              </button>
            </div>
          </form>
        )}
        {screen === 'view' && card && (
          <>
            <div className="sos-card">
              <div className="sos-banner">
                <div>
                  <small>
                    <HeartPulse size={17} /> {person}
                  </small>
                  <h3>{card.display_name || 'Emergency details'}</h3>
                </div>
                {card.blood && (
                  <div className="sos-blood">
                    <strong>{card.blood}</strong>
                    <small>Blood group</small>
                  </div>
                )}
              </div>
              <dl>
                {lines
                  .filter((l) => !['display_name', 'blood'].includes(l.key))
                  .map((l) => (
                    <div key={l.key}>
                      <dt>{l.label}</dt>
                      <dd>
                        {l.tel ? (
                          <a href={'tel:' + l.tel.replace(/[^+0-9]/g, '')}>
                            <Phone size={16} />
                            {l.value}
                          </a>
                        ) : (
                          l.value
                        )}
                      </dd>
                    </div>
                  ))}
              </dl>
              <small className="sos-date">
                Self-reported · Updated{' '}
                {new Date(card.updated_at).toLocaleDateString(undefined, { dateStyle: 'medium' })}
              </small>
            </div>
            <p className="sos-note">
              <LockKeyhole />
              Private to this account. This card is updated manually.
            </p>
            <div className="sos-actions">
              <button
                className="secondary"
                onClick={() => {
                  setDraft(cardFields(card))
                  show('edit')
                }}
              >
                <Pencil />
                Edit
              </button>
              <button
                className="primary"
                onClick={() => {
                  setChosen([])
                  show('choose')
                }}
              >
                <QrCode />
                Create QR
              </button>
            </div>
            <button className="link red sos-remove" onClick={() => show('remove')}>
              <Trash2 />
              Remove card
            </button>
          </>
        )}
        {screen === 'discard' && (
          <>
            <p>Changes to the card for {person} will be lost.</p>
            <div className="sos-actions">
              <button className="secondary" onClick={back}>
                Keep editing
              </button>
              <button className="danger" onClick={() => (card ? show('view') : close())}>
                Discard
              </button>
            </div>
          </>
        )}
        {screen === 'remove' && (
          <>
            <p>
              This permanently removes the emergency card for <b>{person}</b>. It skips the Recycle Bin.
              Your medical records stay intact, and existing QR copies will still work.
            </p>
            <div className="sos-actions">
              <button className="secondary" disabled={busy} onClick={back}>
                Cancel
              </button>
              <button className="danger" disabled={busy} onClick={remove}>
                Delete card
              </button>
            </div>
          </>
        )}
        {screen === 'choose' && (
          <>
            <p className="hint">
              Pick details from <b>{person}</b> to include as plain text. Scanning gives no access to
              your records.
            </p>
            <div className="sos-choices">
              {lines.map((l) => (
                <label key={l.key}>
                  <input
                    type="checkbox"
                    aria-label={l.label}
                    checked={chosen.includes(l.key)}
                    onChange={(e) =>
                      setChosen(
                        e.target.checked ? [...chosen, l.key] : chosen.filter((k) => k !== l.key),
                      )
                    }
                  />
                  <span>
                    {l.label}
                    <small>{l.value}</small>
                  </span>
                </label>
              ))}
            </div>
            {summary && !qrFits(summary) && (
              <p className="error" role="alert">
                Too much text for a clear code. Choose fewer details.
              </p>
            )}
            <div className="sos-actions">
              <button className="secondary" onClick={back}>
                Back
              </button>
              <button disabled={!qrFits(summary)} className="primary" onClick={() => show('preview')}>
                Preview QR
              </button>
            </div>
          </>
        )}
        {screen === 'preview' && (
          <>
            <p className="sos-note">
              <ShieldCheck />
              This is the full text someone will see when scanning.
            </p>
            <pre className="sos-summary">{summary}</pre>
            <p className="sos-warning">
              Anyone with a copy can read these details offline. Saved codes cannot be revoked and won’t
              change when you edit or delete this card.
            </p>
            <div className="sos-actions">
              <button className="secondary" onClick={back}>
                Back
              </button>
              <button className="primary" disabled={!qrFits(summary)} onClick={() => show('qr')}>
                <QrCode />
                Generate QR
              </button>
            </div>
          </>
        )}
        {screen === 'qr' && qrFits(summary) && (
          <>
            <div className="sos-code">
              <QRCodeCanvas
                ref={image}
                value={summary}
                marginSize={4}
                size={640}
                level="M"
                title="Selected emergency details"
              />
              <p className="hint">
                Anyone can scan this code offline. Save a copy only on a device you trust.
              </p>
            </div>
            <div className="sos-actions">
              <button className="secondary" onClick={back}>
                Done
              </button>
              <button className="primary" onClick={download}>
                <Download />
                Save QR
              </button>
            </div>
            <button className="link sos-remove" onClick={() => show('choose')}>
              <ArrowLeft />
              Change selection
            </button>
          </>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </section>
    </Dialog>
  )
}
