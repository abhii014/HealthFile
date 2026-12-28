import { useState, type FormEvent } from 'react'
import { BellRing, Plus, X } from 'lucide-react'
import { api, errorText, localDay, type Doc } from './api'
import { Dialog } from './ui'
import { pushProblem, subscribe, validateTimes, type Schedule } from './reminders'

export type Target = { doc: Doc; index: number; existing?: Schedule }

export function ReminderDialog({
  target,
  profileName,
  close,
  done,
}: {
  target: Target
  profileName: string
  close: () => void
  done: (item: Schedule | null) => void
}) {
  const { doc, index, existing } = target
  const medicine = doc.entries[index]
  const [times, setTimes] = useState(existing?.times || [''])
  const [start, setStart] = useState(existing?.start_on || localDay())
  const [end, setEnd] = useState(existing?.end_on || '')
  const [ongoing, setOngoing] = useState(existing?.end_on === null)
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [stopping, setStopping] = useState(false)
  const zone = existing?.zone || Intl.DateTimeFormat().resolvedOptions().timeZone
  const problem = pushProblem()
  const summary = [medicine.dosage, medicine.timing, medicine.food, medicine.duration]
    .filter(Boolean)
    .join(' · ')
  function change() {
    setConfirmed(false)
    setError('')
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy || stopping || !confirmed || problem) return
    const now = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date())
    const dateParts = Object.fromEntries(now.map(({ type, value }) => [type, value]))
    const invalid = validateTimes(
      times,
      start,
      ongoing ? '' : end,
      [dateParts.year, dateParts.month, dateParts.day].join('-'),
      [dateParts.hour, dateParts.minute].join(':'),
    )
    if (invalid || (!ongoing && !end)) {
      setError(invalid || 'Choose an end date or select Until I stop.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const schedule: Schedule = {
        record_id: doc.id,
        slot: index,
        start_on: start,
        end_on: ongoing ? null : end,
        zone,
        times: [...times].sort(),
      }
      const endpoint = await subscribe()
      await api('reminders', 'POST', {
        ...schedule,
        member_id: doc.member_id,
        entry: medicine,
        endpoint,
      })
      done(schedule)
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }
  async function stop() {
    if (busy) return
    setBusy(true)
    try {
      await api('reminders', 'DELETE', { record_id: doc.id, slot: index })
      done(null)
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }
  return (
    <Dialog
      title={stopping ? 'Stop reminders?' : existing ? 'Edit reminder' : 'Set reminder'}
      close={close}
      lock={busy}
    >
      <form className="pad reminder-form" onSubmit={submit}>
        <section className="reminder-summary">
          <BellRing size={20} />
          <div>
            <small>{profileName}</small>
            <h3>{medicine.name}</h3>
            {summary && <p>{summary}</p>}
          </div>
        </section>
        {stopping ? (
          <p>Stop all times for this medicine on this device? The prescription stays saved.</p>
        ) : (
          <>
            <fieldset disabled={busy}>
              <legend>Daily reminders</legend>
              <p className="hint">
                Times stay in {zone.replaceAll('_', ' ')}. Only future times will alert you.
              </p>
              <div className="reminder-times">
                {times.map((t, i) => (
                  <div key={i}>
                    <input
                      type="time"
                      aria-label={'Reminder time ' + (i + 1)}
                      value={t}
                      required
                      onChange={(e) => {
                        change()
                        setTimes(times.map((v, j) => (j === i ? e.target.value : v)))
                      }}
                    />
                    {times.length > 1 && (
                      <button
                        type="button"
                        className="icon"
                        aria-label={'Remove time ' + (i + 1)}
                        onClick={() => {
                          change()
                          setTimes(times.filter((_, j) => i !== j))
                        }}
                      >
                        <X />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {times.length < 6 && (
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    change()
                    setTimes([...times, ''])
                  }}
                >
                  <Plus /> Add time
                </button>
              )}
              <div className="reminder-dates">
                <label>
                  Start date
                  <input
                    type="date"
                    required
                    value={start}
                    onChange={(e) => {
                      change()
                      setStart(e.target.value)
                    }}
                  />
                </label>
                {!ongoing && (
                  <label>
                    Last day
                    <input
                      type="date"
                      required
                      min={start}
                      value={end}
                      onChange={(e) => {
                        change()
                        setEnd(e.target.value)
                      }}
                    />
                  </label>
                )}
              </div>
              <label className="reminder-check">
                <input
                  type="checkbox"
                  checked={ongoing}
                  onChange={(e) => {
                    change()
                    setOngoing(e.target.checked)
                  }}
                />
                Until I stop
              </label>
              <p className="hint">
                This device only. Signing out, moving the record or changing this medicine stops its
                alerts. Notifications hide names and can be delayed or missed. Keep a backup alarm.
              </p>
              {problem ? (
                <p className="tip">{problem}</p>
              ) : (
                <label className="reminder-check">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    onChange={(e) => setConfirmed(e.target.checked)}
                    required
                  />
                  I checked the prescription and confirm these times and dates.
                </label>
              )}
            </fieldset>
          </>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {stopping ? (
          <div className="actions">
            <button
              type="button"
              disabled={busy}
              className="secondary"
              onClick={() => setStopping(false)}
            >
              Keep reminders
            </button>
            <button type="button" disabled={busy} className="primary" onClick={stop}>
              Confirm stop
            </button>
          </div>
        ) : (
          <>
            <button className="primary block" disabled={busy || !!problem || !confirmed}>
              {busy ? 'Saving…' : existing ? 'Save changes' : 'Enable reminders'}
            </button>
            {existing && (
              <button
                type="button"
                className="link block"
                disabled={busy}
                onClick={() => {
                  setError('')
                  setStopping(true)
                }}
              >
                Stop reminders
              </button>
            )}
          </>
        )}
      </form>
    </Dialog>
  )
}
