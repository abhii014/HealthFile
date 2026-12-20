import { useEffect, useState } from 'react'
import { ArrowLeft, Building2, ChevronRight, MapPin, Plus, Search, Stethoscope } from 'lucide-react'
import { format, titleOf, type Doc } from './api'
import { directory, findDoctors, type DoctorEntry } from './directory'
import { TypeIcon } from './ui'
import './doctors.css'

type Props = {
  records: Doc[]
  doctorKey: string
  select: (key: string) => void
  view: (doc: Doc) => void
  add: (doctor?: DoctorEntry) => void
  showRecords: () => void
}

function DoctorName({ entry }: { entry: DoctorEntry }) {
  const initials = entry.doctor.replace(/^dr\.?\s+/i, '').split(' ')
  return (
    <span className="doctor-name">
      <span className="avatar" aria-hidden="true">
        {Array.from(initials[0])[0]}
        {initials.length > 1 && Array.from(initials.at(-1)!)[0]}
      </span>
      <span className="grow">
        <b>{entry.doctor}</b>
        <span className="practice">
          <Building2 size={15} />
          {entry.clinic || 'Clinic not recorded'}
        </span>
      </span>
    </span>
  )
}

export function Doctors({ records, doctorKey, select, view, add, showRecords }: Props) {
  const [query, setQuery] = useState('')
  const [recent, setRecent] = useState(false)
  const entries = directory(records)
  const selected = entries.find((entry) => entry.key === doctorKey)
  const selectedKey = selected?.key
  useEffect(() => {
    if (selectedKey) window.scrollTo(0, 0)
    else if (doctorKey) select('')
  }, [doctorKey, selectedKey, select])
  const visible = findDoctors(entries, query, recent)
  const count = (n: number) => (n === 1 ? '1 record' : n + ' records')
  if (selected)
    return (
      <section className="directory" aria-label="Doctor details">
        <button autoFocus className="link directory-back" onClick={() => select('')}>
          <ArrowLeft /> All doctors
        </button>
        <div className="practice-details">
          <div className="grow">
            <DoctorName entry={selected} />
            {selected.addresses.map((address) => (
              <p key={address}>
                <MapPin size={16} />
                {address}
              </p>
            ))}
          </div>
          <button className="primary" onClick={() => add(selected)}>
            <Plus />
            Add record
          </button>
        </div>
        <div className="library-title">
          <h2>
            Related records <span>{selected.records.length}</span>
          </h2>
        </div>
        <div className="doctor-history">
          {selected.records.map((doc) => (
            <button key={doc.id} onClick={() => view(doc)}>
              <TypeIcon kind={doc.kind} />
              <span className="grow">
                <b>{titleOf(doc)}</b>
                <small>
                  {doc.kind || 'Unclassified'}
                  {selected.addresses.length > 1 && doc.address && ' · ' + doc.address}
                </small>
              </span>
              <span className="history-date">
                {doc.date ? format(doc.date) : 'Added ' + format(doc.added)}
              </span>
              <ChevronRight />
            </button>
          ))}
        </div>
      </section>
    )
  return (
    <section className="directory" aria-label="Doctor directory">
      <div className="directory-heading">
        <div>
          <h1>Doctor directory</h1>
          <p>Saved doctors for this profile, grouped by clinic.</p>
        </div>
        <button className="primary" onClick={() => add()}>
          <Plus /> Add record
        </button>
      </div>
      {entries.length > 0 ? (
        <>
          <div className="directory-tools">
            <div className="search">
              <Search />
              <input
                aria-label="Search doctors"
                type="search"
                value={query}
                placeholder="Search by doctor, clinic, or address"
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <select
              aria-label="Sort doctors"
              value={recent ? 'recent' : 'name'}
              onChange={(e) => setRecent(e.target.value === 'recent')}
            >
              <option value="name">Name A–Z</option>
              <option value="recent">Latest document</option>
            </select>
            <div className="directory-count" role="status">
              {visible.length} {visible.length === 1 ? 'entry' : 'entries'}
            </div>
          </div>
          {visible.length ? (
            <div className="doctor-grid">
              {visible.map((entry) => (
                <button key={entry.key} className="doctor-card" onClick={() => select(entry.key)}>
                  <DoctorName entry={entry} />
                  <span className="doctor-address">
                    <MapPin size={15} />
                    <span>
                      {entry.addresses[0] || 'Address not recorded'}
                      {entry.addresses.length > 1 && ' · +' + (entry.addresses.length - 1) + ' more'}
                    </span>
                  </span>
                  <span className="doctor-summary">
                    <b>{count(entry.records.length)}</b>
                    <span>
                      {entry.records[0].date
                        ? 'Latest ' + format(entry.records[0].date)
                        : 'Date unknown'}
                    </span>
                    <ChevronRight />
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="empty">
              <Search size={34} />
              <h3>No matching doctors</h3>
              <button className="link" onClick={() => setQuery('')}>
                Clear search
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="empty">
          <Stethoscope size={36} />
          <h3>No doctors yet</h3>
          <p>Save a doctor’s name on a new or existing record to list them here.</p>
          {records.length > 0 && (
            <button className="link" onClick={showRecords}>
              Browse records <ChevronRight />
            </button>
          )}
        </div>
      )}
    </section>
  )
}
