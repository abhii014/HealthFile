import { useEffect, useState } from 'react'
import { Trash2, RotateCcw } from 'lucide-react'
import { api, errorText, retentionMs, titleOf, type BinItem, type Doc, type Member } from './api'
import { Dialog, TypeIcon } from './ui'
import './bin.css'

const deadline = (item: BinItem) => Date.parse(item.trashed_at) + retentionMs

export function RecycleBin({
  member,
  close,
  restored,
}: {
  member?: Member
  close: () => void
  restored: (record: Doc) => void
}) {
  const [items, setItems] = useState<BinItem[]>()
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState<BinItem>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [now, setNow] = useState(Date.now)
  const [refresh, setRefresh] = useState(0)
  const memberId = member?.id ?? null
  const name = member?.name || 'Me'
  useEffect(() => {
    let active = true
    const timer = window.setInterval(() => setNow(Date.now()), 15000)
    api('bin')
      .then((data: BinItem[]) => {
        if (active) setItems(data.filter((r) => r.member_id === memberId))
      })
      .catch((e) => {
        if (active) setError(errorText(e))
      })
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [memberId, refresh])
  const visible = items?.filter((item) => deadline(item) > now)
  function back() {
    if (confirm) {
      setConfirm(undefined)
      setError('')
    } else close()
  }
  async function change(item: BinItem, restore: boolean) {
    if (busy) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const result = await api('bin/' + item.id, restore ? 'POST' : 'DELETE', {
        trashed_at: item.trashed_at,
      })
      if (restore) restored(result)
      else {
        setItems((list) => list?.filter((r) => r.id !== item.id))
        setConfirm(undefined)
        setMessage('Record permanently removed from your bin.')
      }
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog title={confirm ? 'Delete forever?' : 'Recycle Bin'} close={back} lock={busy}>
      <section className="pad bin-panel">
        {confirm ? (
          <>
            <p>
              “{titleOf(confirm)}” and all its files will be permanently deleted from <b>{name}</b>. You
              cannot undo this.
            </p>
            <div className="actions">
              <button disabled={busy} className="secondary" onClick={back}>
                Cancel
              </button>
              <button disabled={busy} className="danger" onClick={() => change(confirm, false)}>
                Delete forever
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="tip">
              Records for <b>{name}</b> stay here for 30 days. Restoring a record brings back all its
              files and saved details.
            </p>
            {message && <p role="status">{message}</p>}
            {!visible && !error && <p role="status">Opening Recycle Bin…</p>}
            {visible?.length === 0 && (
              <div className="bin-empty">
                <Trash2 size={32} />
                <h3>Recycle Bin is empty</h3>
              </div>
            )}
            {visible?.map((item) => {
              const until = deadline(item)
              const days = Math.ceil((until - now) / 86400000)
              return (
                <article className="bin-item" key={item.id}>
                  <div className="row">
                    <TypeIcon kind={item.kind} />
                    <div className="grow">
                      <h3>{titleOf(item)}</h3>
                      <small>
                        {item.kind || 'Record'} ·{' '}
                        {days === 1 ? 'Less than a day left' : days + ' days left'}
                      </small>
                    </div>
                  </div>
                  <p>
                    Restore before{' '}
                    <time dateTime={new Date(until).toISOString()}>
                      {new Date(until).toLocaleString(undefined, {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </time>
                  </p>
                  <div className="bin-controls">
                    <button className="secondary" disabled={busy} onClick={() => change(item, true)}>
                      <RotateCcw size={16} />
                      Restore
                    </button>
                    <button
                      className="link red"
                      disabled={busy}
                      onClick={() => {
                        setConfirm(item)
                        setError('')
                        setMessage('')
                      }}
                    >
                      Delete forever
                    </button>
                  </div>
                </article>
              )
            })}
          </>
        )}
        {error && (
          <p className="error" role="alert">
            {error}{' '}
            {!confirm && (
              <button
                className="link"
                onClick={() => {
                  setError('')
                  setItems(undefined)
                  setRefresh((n) => n + 1)
                }}
              >
                Refresh bin
              </button>
            )}
          </p>
        )}
      </section>
    </Dialog>
  )
}
