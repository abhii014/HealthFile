import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { ShieldCheck, Undo2, Pencil, ScanLine, ZoomIn, ZoomOut, LoaderCircle } from 'lucide-react'
import { Dialog } from './ui'
import { compactMode, findMasks, reviewedImage, type Page } from './files'
import { clipBox, type Box } from './masks'
import './privacy.css'

export function PrivacyReview({
  page,
  number,
  close,
  send,
}: {
  page: Page
  number: number
  close: () => void
  send: (image: Blob) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [state, setState] = useState<'opening' | 'reading' | 'done' | 'manual' | 'error'>('opening')
  const [steps, setSteps] = useState<Box[][]>([[]])
  const boxes = steps[steps.length - 1]
  const [drawing, setDrawing] = useState(false)
  const [zoom, setZoom] = useState(false)
  const [draft, setDraft] = useState<Box>()
  const anchor = useRef<{ x: number; y: number; id: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState(false)
  const [copy, setCopy] = useState<{ image: Blob; url: string }>()
  const alive = useRef(false)
  const [verified, setVerified] = useState(false)
  const [visible, setVisible] = useState(false)
  const ready = state === 'done' || state === 'manual'
  const working = state === 'opening' || state === 'reading'
  useEffect(() => {
    const c = canvas.current!
    const ctrl = new AbortController()
    alive.current = true
    let timeout: number | undefined
    const manual = () => {
      if (ctrl.signal.aborted) return
      ctrl.abort()
      setState('manual')
    }
    async function start() {
      try {
        await page.draw(c, compactMode ? 1500 : 2000)
      } catch {
        if (!ctrl.signal.aborted) setState('error')
        return
      }
      if (ctrl.signal.aborted) return
      setState('reading')
      timeout = window.setTimeout(manual, 25000)
      try {
        const suggestions = await findMasks(c, ctrl.signal)
        if (ctrl.signal.aborted) return
        setSteps([suggestions])
        setState('done')
      } catch {
        manual()
      } finally {
        clearTimeout(timeout)
      }
    }
    void start()
    return () => {
      alive.current = false
      ctrl.abort()
      clearTimeout(timeout)
      c.width = c.height = 0
    }
  }, [page])
  useEffect(
    () => () => {
      if (copy) URL.revokeObjectURL(copy.url)
    },
    [copy],
  )
  function change(next: Box[]) {
    setSteps((old) => [...old.slice(-30), next])
    setProblem(false)
  }
  function point(e: PointerEvent<HTMLDivElement>) {
    const r = e.currentTarget.getBoundingClientRect()
    const c = canvas.current!
    return {
      x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * c.width,
      y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) * c.height,
    }
  }
  function finish() {
    anchor.current = null
    setDraft(undefined)
  }
  function drag(e: PointerEvent<HTMLDivElement>, end: boolean) {
    const start = anchor.current
    if (!start || start.id !== e.pointerId) return
    const c = canvas.current!
    const { x, y } = point(e)
    const b = clipBox({ x0: start.x, y0: start.y, x1: x, y1: y }, c.width, c.height)
    if (!end) {
      setDraft(b)
      return
    }
    finish()
    if (b.x1 - b.x0 >= 3 && b.y1 - b.y0 >= 3) {
      change([...boxes, b])
      setDrawing(false)
    }
  }
  function style(b: Box) {
    const c = canvas.current!
    return {
      left: (100 * b.x0) / c.width + '%',
      top: (100 * b.y0) / c.height + '%',
      width: (100 * (b.x1 - b.x0)) / c.width + '%',
      height: (100 * (b.y1 - b.y0)) / c.height + '%',
    }
  }
  async function preview() {
    if (!ready || draft || busy) return
    setBusy(true)
    setVerified(false)
    setVisible(false)
    setProblem(false)
    try {
      const image = await reviewedImage(canvas.current!, boxes)
      if (alive.current) setCopy({ image, url: URL.createObjectURL(image) })
    } catch {
      if (alive.current) setProblem(true)
    } finally {
      if (alive.current) setBusy(false)
    }
  }
  function back() {
    if (copy) setCopy(undefined)
    else close()
  }
  return (
    <Dialog title={copy ? 'Review AI copy' : 'Hide personal details'} close={back}>
      <div className="privacy-review">
        <div className="mask-info">
          <ShieldCheck aria-hidden="true" />
          <div>
            <strong>
              {copy ? 'Page ' + number + ' · Ready to review' : 'Page ' + number + ' · On this device'}
            </strong>
            <p role="status">
              {copy
                ? boxes.length
                  ? 'Only this image will go to Groq. Check for missed details, especially handwriting.'
                  : 'No boxes applied. Groq will receive the entire visible page.'
                : state === 'opening'
                  ? 'Preparing your page…'
                  : state === 'error'
                    ? 'Preview unavailable. Nothing was sent.'
                    : state === 'reading'
                      ? 'Looking for printed names, contact details and IDs…'
                      : state === 'manual'
                        ? 'Automatic check unavailable. Cover personal details by hand.'
                        : boxes.length
                          ? boxes.length +
                            ' ' +
                            (boxes.length === 1 ? 'area covered' : 'areas covered') +
                            '. Check for missed names and handwriting.'
                          : 'Nothing is covered. Check for names, phone numbers and IDs.'}
            </p>
          </div>
        </div>
        {state !== 'error' && (
          <>
            <div className="mask-tools">
              {!copy && (
                <>
                  <button
                    disabled={!ready || busy}
                    aria-pressed={drawing}
                    onClick={() => setDrawing(!drawing)}
                  >
                    <Pencil /> {drawing ? 'Done' : 'Draw box'}
                  </button>
                  <button
                    disabled={busy || steps.length < 2}
                    onClick={() => {
                      setSteps(steps.slice(0, -1))
                      setDrawing(false)
                    }}
                  >
                    <Undo2 /> Undo
                  </button>
                </>
              )}
              <button
                className="mask-zoom"
                aria-label={zoom ? 'Fit width' : 'Enlarge page'}
                onClick={() => setZoom(!zoom)}
              >
                {zoom ? <ZoomOut /> : <ZoomIn />}
                {zoom ? 'Fit' : '2×'}
              </button>
            </div>
            {copy && (
              <div className="mask-paper">
                <img
                  src={copy.url}
                  alt="Exact page prepared for Groq"
                  onLoad={() => setVisible(true)}
                  onError={() => {
                    setCopy(undefined)
                    setProblem(true)
                  }}
                  style={{ width: zoom ? '200%' : '100%' }}
                />
              </div>
            )}
          </>
        )}
        <div hidden={!!copy || state === 'error'} className="mask-source">
          <div
            className={'mask-layer' + (drawing ? ' drawing' : '')}
            style={{ width: zoom ? '200%' : '100%' }}
            onPointerDown={(e) => {
              if (!drawing || busy || !e.isPrimary || e.button !== 0) return
              e.currentTarget.setPointerCapture(e.pointerId)
              anchor.current = { ...point(e), id: e.pointerId }
            }}
            onPointerMove={(e) => drag(e, false)}
            onPointerUp={(e) => drag(e, true)}
            onPointerCancel={finish}
            onLostPointerCapture={finish}
          >
            <canvas ref={canvas} aria-label="Original page with editable covers" />
            {boxes.map((box, i) => (
              <button
                key={i}
                disabled={busy || drawing}
                className="mask-cover"
                aria-label={'Remove box ' + (i + 1)}
                style={style(box)}
                onClick={() => change(boxes.filter((_, index) => index !== i))}
              />
            ))}
            {draft && <span className="mask-cover draft" style={style(draft)} />}
          </div>
        </div>
        {ready && !copy && (
          <small>
            {drawing
              ? 'Drag over the detail to cover it.'
              : 'Tap a box to remove it. Use Draw box to cover missed text.'}
          </small>
        )}
        {problem && (
          <p role="alert" className="error">
            Could not prepare this copy. Nothing was sent.
          </p>
        )}
        <div className="mask-footer">
          <small>
            Boxes affect only the AI copy. Saving keeps the original. Use fictional records only.
          </small>
          {copy && !boxes.length && (
            <label className="unmasked-choice">
              <input
                type="checkbox"
                checked={verified}
                onChange={(e) => setVerified(e.target.checked)}
              />
              I want to send this page without boxes.
            </label>
          )}
          {copy ? (
            <div className="mask-actions">
              <button className="secondary" onClick={back}>
                Edit boxes
              </button>
              <button
                className="primary"
                disabled={!visible || (!boxes.length && !verified)}
                onClick={() => send(copy.image)}
              >
                Send to Groq
              </button>
            </div>
          ) : (
            <>
              {state !== 'error' && (
                <button
                  className="primary"
                  disabled={!ready || !!draft || busy || drawing}
                  onClick={preview}
                >
                  {working || busy ? <LoaderCircle className="spin" /> : <ScanLine />}
                  {working ? 'Checking page…' : busy ? 'Preparing…' : 'Preview AI copy'}
                </button>
              )}
            </>
          )}
          <button className="link" onClick={close}>
            Continue without AI
          </button>
        </div>
      </div>
    </Dialog>
  )
}
