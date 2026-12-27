import { useState } from 'react'
import { Check, ChevronDown, Pencil, UserPlus, UsersRound } from 'lucide-react'
import { api, errorText, type Doc, type Library, type Member } from './api'
import { Dialog } from './ui'

export function ProfileSelect({
  library,
  value,
  onSelect,
  moving = false,
  compact = false,
  disabled,
}: {
  library: Library
  value: string
  onSelect: (id: string) => void
  moving?: boolean
  compact?: boolean
  disabled?: boolean
}) {
  return (
    <label className="person-select">
      <UsersRound size={19} />
      <span>{moving ? 'Move to' : 'Records for'}</span>
      <select
        value={value}
        disabled={disabled}
        onChange={(e) => onSelect(e.target.value)}
        aria-label={moving ? 'Move to' : 'Records for'}
      >
        <option value="">{compact ? 'My profile' : 'Me · ' + library.user.name}</option>
        {library.members.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
            {m.relationship && ' · ' + m.relationship}
          </option>
        ))}
      </select>
      <ChevronDown size={16} />
    </label>
  )
}

type FamilyProps = {
  library: Library
  active: string
  close: () => void
  select: (id: string) => void
  change: (person: Member, action: 'add' | 'edit' | 'remove') => void
}

export function FamilyDialog({ library, active, close, select, change }: FamilyProps) {
  const [person, setPerson] = useState<Member | null>(null)
  const [remove, setRemove] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const count = (id: string) => library.records.filter((r) => (r.member_id || '') === id).length
  function edit(next: Member | null) {
    setPerson(next)
    setRemove(false)
    setError('')
  }
  const heading = remove
    ? 'Remove family profile?'
    : person
      ? person.id
        ? 'Edit family profile'
        : 'Add family member'
      : 'Family profiles'
  async function save() {
    if (!person || busy) return
    setBusy(true)
    setError('')
    try {
      if (remove) {
        await api('members/' + person.id, 'DELETE')
        change(person, 'remove')
      } else {
        const updated = await api(
          person.id ? 'members/' + person.id : 'members',
          person.id ? 'PATCH' : 'POST',
          { name: person.name.trim(), relationship: person.relationship.trim() },
        )
        change(updated, person.id ? 'edit' : 'add')
      }
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog title={heading} close={close} lock={busy}>
      <section className="pad family-panel">
        {!person ? (
          <>
            <p className="hint">
              Everyone here shares your sign-in. Anyone with access to this account can see all profiles.
              Use fictional names and records.
            </p>
            <div className="family-list">
              {[{ id: '', name: library.user.name, relationship: 'Me' }, ...library.members].map((m) => {
                const total = count(m.id)
                return (
                  <div className="row" key={m.id || 'self'}>
                    <button
                      className="person-row"
                      aria-pressed={active === m.id}
                      onClick={() => select(m.id)}
                    >
                      <span className="avatar">{Array.from(m.name)[0]?.toUpperCase()}</span>
                      <span className="grow">
                        {m.name}
                        <small>
                          {m.relationship && m.relationship + ' · '}
                          {total} {total === 1 ? 'record' : 'records'}
                        </small>
                      </span>
                      {active === m.id && <Check />}
                    </button>
                    {m.id && (
                      <button
                        className="icon"
                        aria-label={'Edit profile for ' + m.name}
                        onClick={() => edit(m)}
                      >
                        <Pencil />
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
            <button
              className="primary block"
              onClick={() => edit({ id: '', name: '', relationship: '' })}
            >
              <UserPlus />
              Add family member
            </button>
          </>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void save()
            }}
          >
            <fieldset disabled={busy}>
              {remove ? (
                <p>
                  Remove the empty profile for <b>{person.name}</b> from this account?
                </p>
              ) : (
                <>
                  <label>
                    Member name
                    <input
                      autoComplete="off"
                      required
                      maxLength={50}
                      placeholder="e.g. Mira"
                      value={person.name}
                      onChange={(e) => setPerson({ ...person, name: e.target.value })}
                    />
                  </label>
                  <label>
                    Relationship (optional)
                    <input
                      autoComplete="off"
                      maxLength={40}
                      placeholder="e.g. Parent, child, partner"
                      value={person.relationship}
                      onChange={(e) => setPerson({ ...person, relationship: e.target.value })}
                    />
                  </label>
                  {person.id ? (
                    count(person.id) > 0 ? (
                      <p className="hint">
                        Move this member’s records to another profile before removing them.
                      </p>
                    ) : (
                      <button className="link red" type="button" onClick={() => setRemove(true)}>
                        Remove profile
                      </button>
                    )
                  ) : (
                    <p className="hint">This will open a new, empty archive under your account.</p>
                  )}
                </>
              )}
              {error && (
                <p role="alert" className="error">
                  {error}
                </p>
              )}
              <div className="actions">
                <button type="button" className="secondary" onClick={() => edit(remove ? person : null)}>
                  Back
                </button>
                <button
                  className={remove ? 'danger' : 'primary'}
                  disabled={!remove && !person.name.trim()}
                >
                  {busy
                    ? 'Please wait…'
                    : remove
                      ? 'Remove'
                      : person.id
                        ? 'Save changes'
                        : 'Create profile'}
                </button>
              </div>
            </fieldset>
          </form>
        )}
      </section>
    </Dialog>
  )
}

export function MoveDialog({
  library,
  doc,
  close,
  moved,
}: {
  library: Library
  doc: Doc
  close: () => void
  moved: (record: Doc) => void
}) {
  const current = doc.member_id || ''
  const [target, setTarget] = useState(current)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function move() {
    if (current === target || busy) return
    setBusy(true)
    try {
      moved(await api('records/' + doc.id, 'PATCH', { member_id: target || null }))
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog title="Move record" close={close} lock={busy}>
      <section className="pad family-panel">
        <p>
          Move this record and its original files from{' '}
          <b>{library.members.find((m) => m.id === current)?.name || 'Me'}</b> to another profile in this
          account.
        </p>
        <ProfileSelect moving library={library} value={target} onSelect={setTarget} disabled={busy} />
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="actions">
          <button className="secondary" disabled={busy} onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={busy || target === current} onClick={move}>
            Move record
          </button>
        </div>
      </section>
    </Dialog>
  )
}
