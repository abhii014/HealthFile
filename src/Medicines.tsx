import { useEffect, useState } from 'react'
import { Bell, BellRing, ChevronRight, Pill, ScanLine, Search, Utensils } from 'lucide-react'
import { api, cloudMode, format, titleOf, type Library, type Doc } from './api'
import { ReminderDialog, type Target } from './ReminderDialog'
import { pushProblem, type Schedule } from './reminders'
import './medicines.css'

type Props = {
  library: Library
  memberId: string
  choose: (id: string) => void
  profileName: string
  records: Doc[]
  view: (record: Doc) => void
  add: () => void
  showRecords: () => void
}

export function Medicines({
  library,
  memberId,
  choose,
  profileName,
  records,
  view,
  add,
  showRecords,
}: Props) {
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState('latest')
  const rows = records.flatMap((doc) =>
    doc.entries.flatMap((entry, index) => (entry.kind === 'medicine' ? [{ doc, entry, index }] : [])),
  )
  const [schedules, setSchedules] = useState<Schedule[]>([])
  const [target, setTarget] = useState<Target | null>(null)
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(cloudMode)
  const [notice, setNotice] = useState('')
  async function testNotification() {
    try {
      const registration = await navigator.serviceWorker.getRegistration()
      if (!registration || Notification.permission !== 'granted') throw new Error()
      await registration.showNotification('HealthFile', {
        body: 'Test notification. Alerts can appear on this device.',
        tag: 'healthfile-test',
        icon: '/mark.svg?v=hf-fold',
      })
      setNotice('Test notification requested. Check your notification centre.')
    } catch {
      setNotice('Could not display the test. Check notification permissions on this device.')
    }
  }
  const [retry, setRetry] = useState(0)
  const hasRows = library.records.some((d) => d.entries.some((e) => e.kind === 'medicine'))
  useEffect(() => {
    if (!cloudMode || !hasRows) return
    let current = true
    setLoading(true)
    setFailed(false)
    api('reminders')
      .then((data) => {
        if (current) setSchedules(data)
      })
      .catch(() => {
        if (current) setFailed(true)
      })
      .finally(() => {
        if (current) setLoading(false)
      })
    return () => {
      current = false
    }
  }, [library.records, hasRows, retry])
  const find = (doc: Doc, index: number) =>
    schedules.find((r) => r.record_id === doc.id && r.slot === index)
  function finish(item: Schedule | null) {
    if (!target) return
    const remaining = schedules.filter((r) => r.record_id !== target.doc.id || r.slot !== target.index)
    setSchedules(item ? [...remaining, item] : remaining)
    setNotice(item ? 'Reminder saved for this device.' : 'Reminders stopped for this medicine.')
    setTarget(null)
  }
  const otherProfiles = new Set<string>()
  for (const r of schedules) {
    const record = library.records.find((d) => d.id === r.record_id)
    if (record && (record.member_id || '') !== memberId) otherProfiles.add(record.member_id || '')
  }
  const words = query.toLowerCase().trim().split(/\s+/)
  const visible = rows
    .filter(({ doc, entry }) => {
      const text = [entry.name, doc.doctor, doc.clinic, titleOf(doc)].join(' ').toLowerCase()
      return words.every((word) => text.includes(word))
    })
    .sort((a, b) => {
      const recent =
        (b.doc.date || b.doc.added).localeCompare(a.doc.date || a.doc.added) ||
        b.doc.created - a.doc.created
      return sort === 'name' ? a.entry.name.localeCompare(b.entry.name) || recent : recent
    })

  return (
    <section className="directory medicines" aria-label="Medicine history">
      <div className="directory-heading">
        <div>
          <h1>My Medicines</h1>
          <p>Saved history for this profile. Check the original prescription for instructions.</p>
        </div>
        <button className="primary" onClick={add}>
          <ScanLine /> Scan document
        </button>
      </div>
      {otherProfiles.size > 0 && !failed && (
        <div className="reminder-other">
          <span>
            <Bell size={16} /> Other profiles with reminders
          </span>
          {[...otherProfiles].map((id) => (
            <button key={id} className="link" onClick={() => choose(id)}>
              {id ? library.members.find((m) => m.id === id)?.name || 'Family' : 'Me'}{' '}
              <ChevronRight size={15} />
            </button>
          ))}
        </div>
      )}
      {rows.length > 0 && (
        <div className="directory-tools">
          <div className="search">
            <Search />
            <input
              aria-label="Search medicines"
              type="search"
              placeholder="Search by medicine, doctor or clinic"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <select aria-label="Sort medicines" value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="latest">Newest first</option>
            <option value="name">Name A–Z</option>
          </select>
          <div className="directory-count" role="status">
            {visible.length} {visible.length === 1 ? 'entry' : 'entries'}
          </div>
        </div>
      )}
      {failed && (
        <p role="alert" className="error">
          Could not check reminders.{' '}
          <button className="link" onClick={() => setRetry((v) => v + 1)}>
            Try again
          </button>
        </p>
      )}
      {notice && (
        <p className="tip" role="status">
          {notice}
          {notice.startsWith('Reminder saved') && (
            <button className="link block" onClick={testNotification}>
              Test notification
            </button>
          )}
        </p>
      )}
      {target && (
        <ReminderDialog
          target={target}
          profileName={profileName}
          close={() => setTarget(null)}
          done={finish}
        />
      )}
      {!rows.length ? (
        <div className="empty">
          <Pill size={36} />
          <h3>No saved medicines yet</h3>
          <p>
            Scan a prescription or edit a record to add a medicine. Confirm any scan suggestions and save
            the details.
          </p>
          {records.length > 0 && (
            <button className="link" onClick={showRecords}>
              Browse records <ChevronRight />
            </button>
          )}
        </div>
      ) : !visible.length ? (
        <div className="empty">
          <Search size={34} />
          <h3>No matching medicines</h3>
          <button className="link" onClick={() => setQuery('')}>
            Clear search
          </button>
        </div>
      ) : (
        <div className="doctor-grid">
          {visible.map(({ doc, entry, index }) => {
            const existing = find(doc, index)
            return (
              <article className="medicine-card" key={doc.id + ':' + index}>
                <div className="medicine-heading">
                  <span className="avatar">
                    <Pill size={21} />
                  </span>
                  <div>
                    <small>{doc.date ? format(doc.date) : 'Added ' + format(doc.added)}</small>
                    <h2>{entry.name}</h2>
                  </div>
                </div>
                <dl>
                  <dt>Dosage</dt>
                  <dd>{entry.dosage || 'Not recorded'}</dd>
                  <dt>Timing</dt>
                  <dd>{entry.timing || 'Not recorded'}</dd>
                  <dt>Duration</dt>
                  <dd>{entry.duration || 'Not recorded'}</dd>
                  <dt>
                    <Utensils size={14} /> Food
                  </dt>
                  <dd>{entry.food || 'Not recorded'}</dd>
                </dl>
                {cloudMode && !failed && (
                  <div className="medicine-reminder">
                    {existing && (
                      <div>
                        <strong>{existing.times.join(' · ')}</strong>
                        <small>
                          Daily · {format(existing.start_on)}
                          {existing.end_on ? ' – ' + format(existing.end_on) : ' onwards'} ·{' '}
                          {existing.zone.replaceAll('_', ' ')}
                        </small>
                        {pushProblem() && <small>{pushProblem()}</small>}
                      </div>
                    )}
                    <button
                      disabled={loading}
                      className="secondary"
                      onClick={() => {
                        setNotice('')
                        setTarget({ doc, index, existing })
                      }}
                    >
                      {existing ? <BellRing /> : <Bell />}
                      {existing ? 'Edit reminder' : 'Set reminder'}
                    </button>
                  </div>
                )}
                <div className="medicine-source">
                  <small>{[doc.doctor, doc.clinic].filter(Boolean).join(' · ') || titleOf(doc)}</small>
                  <button className="link" onClick={() => view(doc)}>
                    View record <ChevronRight />
                  </button>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}
