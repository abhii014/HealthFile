import { useState } from 'react'
import { ChevronRight, Pill, ScanLine, Search, Utensils } from 'lucide-react'
import { format, titleOf, type Doc } from './api'
import './medicines.css'

type Props = {
  records: Doc[]
  view: (record: Doc) => void
  add: () => void
  showRecords: () => void
}

export function Medicines({ records, view, add, showRecords }: Props) {
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState('latest')
  const rows = records.flatMap((doc) =>
    doc.entries.flatMap((entry, index) => (entry.kind === 'medicine' ? [{ doc, entry, index }] : [])),
  )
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
          {visible.map(({ doc, entry, index }) => (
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
              <div className="medicine-source">
                <small>{[doc.doctor, doc.clinic].filter(Boolean).join(' · ') || titleOf(doc)}</small>
                <button className="link" onClick={() => view(doc)}>
                  View record <ChevronRight />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
