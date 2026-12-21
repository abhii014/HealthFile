import { useId } from 'react'
import { Check, FlaskConical, Pill, Plus, Trash2 } from 'lucide-react'
import { fields, sameEntry, type Entry } from './entries'
import './entries.css'

export type Draft = { entry: Entry; page: number }

function Summary({ entry }: { entry: Entry }) {
  const Icon = entry.kind === 'medicine' ? Pill : FlaskConical
  return (
    <div className="entry-summary">
      <strong>
        <Icon size={17} />
        {entry.name || (entry.kind === 'lab' ? 'New lab result' : 'New medicine')}
      </strong>
      {Object.entries(fields[entry.kind])
        .filter(([key]) => key !== 'name' && entry[key])
        .map(([key, label]) => (
          <div key={key}>
            <small>{label}</small>
            <span>{entry[key]}</span>
          </div>
        ))}
    </div>
  )
}

function Inputs({ entry, change }: { entry: Entry; change: (entry: Entry) => void }) {
  const foodOptions = useId()
  return (
    <div className="entry-inputs">
      {Object.entries(fields[entry.kind]).map(([key, label]) => {
        const required = key === 'name' || key === 'value'
        return (
          <label key={key}>
            {label}
            <input
              value={entry[key] || ''}
              required={required}
              maxLength={100}
              list={key === 'food' ? foodOptions : undefined}
              placeholder={
                key === 'food' ? 'As written, if specified' : required ? 'Required' : 'Optional'
              }
              onChange={(event) => change({ ...entry, [key]: event.target.value })}
            />
            {key === 'food' && (
              <datalist id={foodOptions}>
                <option value="Before food" />
                <option value="After food" />
                <option value="With food" />
              </datalist>
            )}
          </label>
        )
      })}
    </div>
  )
}

export const validEntry = (entry: Entry) =>
  !!entry.name.trim() && (entry.kind === 'medicine' || !!entry.value?.trim())

export function SavedEntries({ entries }: { entries: Entry[] }) {
  if (!entries.length) return null
  return (
    <section className="record-entries">
      <h3>Medicines and lab results</h3>
      <small>Transcribed from the record. Check the original for accuracy.</small>
      {entries.map((entry, i) => (
        <div className="entry-card" key={i}>
          <Summary entry={entry} />
        </div>
      ))}
    </section>
  )
}

type Props = {
  entries: Entry[]
  change: (entries: Entry[]) => void
  drafts: Draft[]
  setDrafts: (drafts: Draft[]) => void
  showPage: (page: number) => void
}
export function EditEntries({ entries, change, drafts, setDrafts, showPage }: Props) {
  const room = entries.length < 50
  return (
    <section className="record-entries">
      <h3>Medicines and lab results</h3>
      <small>
        Copy the printed details exactly. Leave unclear fields blank. These entries are for reference
        only.
      </small>
      {drafts.length > 0 && (
        <div className="entry-review">
          <strong>Review AI suggestions</strong>
          <p>Check each row against the original. Only confirmed rows are kept when you save.</p>
          {drafts.map(({ entry, page }, i) => {
            const dismiss = () => setDrafts(drafts.filter((_, j) => i !== j))
            const duplicate = entries.some((saved) => sameEntry(saved, entry))
            return (
              <div className="entry-card" key={i}>
                <button type="button" className="link" onClick={() => showPage(page)}>
                  Show page {page}
                </button>
                <Inputs
                  entry={entry}
                  change={(updated) =>
                    setDrafts(drafts.map((row, j) => (i === j ? { entry: updated, page } : row)))
                  }
                />
                {duplicate && <small>Already added to this record.</small>}
                <div className="entry-actions">
                  <button
                    type="button"
                    className="secondary"
                    disabled={!validEntry(entry) || duplicate || !room}
                    onClick={() => {
                      change([...entries, entry])
                      dismiss()
                    }}
                  >
                    <Check />
                    Confirm {entry.kind === 'medicine' ? 'medicine' : 'result'}
                  </button>
                  <button type="button" className="link" onClick={dismiss}>
                    Dismiss
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}
      {entries.map((entry, i) => (
        <details
          className="entry-card"
          key={i}
          ref={(node) => {
            if (node && !validEntry(entry)) node.open = true
          }}
        >
          <summary>
            <Summary entry={entry} />
            <span className="link">Edit</span>
          </summary>
          <Inputs
            entry={entry}
            change={(updated) => change(entries.map((row, j) => (i === j ? updated : row)))}
          />
          <button
            type="button"
            className="link red"
            onClick={() => change(entries.filter((_, j) => i !== j))}
          >
            <Trash2 />
            Remove {entry.kind === 'medicine' ? 'medicine' : 'result'}
          </button>
        </details>
      ))}
      {room ? (
        <div className="entry-actions">
          <button
            type="button"
            className="link"
            onClick={() =>
              change([
                ...entries,
                { kind: 'medicine', name: '', dosage: '', timing: '', food: '', duration: '' },
              ])
            }
          >
            <Plus />
            Add medicine
          </button>
          <button
            type="button"
            className="link"
            onClick={() =>
              change([...entries, { kind: 'lab', name: '', value: '', unit: '', range: '' }])
            }
          >
            <Plus />
            Add lab result
          </button>
        </div>
      ) : (
        <small>This record has reached 50 entries.</small>
      )}
      {entries.some((entry) => !validEntry(entry)) && (
        <small>
          Enter a name for each entry and a result for each test, or remove the incomplete row.
        </small>
      )}
    </section>
  )
}
