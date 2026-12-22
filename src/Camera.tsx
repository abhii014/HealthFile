import { useEffect, useRef, useState } from 'react'
import { Camera, Check, RotateCcw, Upload } from 'lucide-react'

type Props = { accept: (blob: Blob) => void; cancel: () => void; pick: () => void }

// Capture in the foreground. Opening a separate Android camera can evict the browser.
export function CameraView({ accept, cancel, pick }: Props) {
  const video = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const [attempt, retry] = useState(0)
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [shot, setShot] = useState<{ blob: Blob; url: string }>()
  function stop() {
    stream.current?.getTracks().forEach((t) => t.stop())
    stream.current = null
    if (video.current) video.current.srcObject = null
  }
  useEffect(() => {
    if (shot) return () => URL.revokeObjectURL(shot.url)
    let active = true
    function fail(message: string) {
      if (!active) return
      active = false
      stop()
      setReady(false)
      setError(message)
    }
    async function start() {
      try {
        const media = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1920, max: 1920 },
            height: { ideal: 1440, max: 1920 },
            aspectRatio: { ideal: 4 / 3 },
            frameRate: { ideal: 15, max: 24 },
          },
        })
        const el = video.current
        if (!active || !el) {
          media.getTracks().forEach((t) => t.stop())
          return
        }
        stream.current = media
        media.getVideoTracks()[0].onended = () => fail('Camera stopped. Retry or choose a saved photo.')
        el.srcObject = media
        await el.play()
        if (active) setReady(true)
      } catch (e) {
        fail(
          e instanceof DOMException && e.name === 'NotAllowedError'
            ? 'Camera access is off. Allow it for HealthFile or choose a saved photo.'
            : 'Camera unavailable. Close other camera apps and retry, or choose a saved photo.',
        )
      }
    }
    function pause() {
      if (document.hidden && stream.current)
        fail('Camera paused while HealthFile was in the background.')
    }
    void start()
    document.addEventListener('visibilitychange', pause)
    return () => {
      active = false
      stop()
      document.removeEventListener('visibilitychange', pause)
    }
  }, [attempt, shot])
  async function capture() {
    const src = video.current
    if (!src || !ready || busy) return
    setBusy(true)
    const canvas = document.createElement('canvas')
    try {
      const scale = Math.min(1, 1800 / Math.max(src.videoWidth, src.videoHeight))
      canvas.width = Math.round(src.videoWidth * scale)
      canvas.height = Math.round(src.videoHeight * scale)
      const ctx = canvas.getContext('2d', { alpha: false })
      if (!ctx || !canvas.width || !canvas.height) throw Error()
      ctx.drawImage(src, 0, 0, canvas.width, canvas.height)
      stop()
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.93))
      if (!blob?.size) throw Error()
      if (src.isConnected) setShot({ blob, url: URL.createObjectURL(blob) })
    } catch {
      stop()
      setError('Could not capture the page. Retry or choose a saved photo.')
    } finally {
      canvas.width = canvas.height = 0
      setReady(false)
      setBusy(false)
    }
  }
  return (
    <section className="phone-camera">
      {shot ? (
        <img src={shot.url} alt="Captured page" />
      ) : (
        !error && <video ref={video} muted playsInline autoPlay aria-label="Camera preview" />
      )}
      {error ? (
        <p role="alert">{error}</p>
      ) : (
        <p role="status">
          {shot
            ? 'Check that every line is readable before continuing.'
            : busy
              ? 'Preparing photo…'
              : ready
                ? 'Fit one page in the frame and hold still.'
                : 'Opening camera…'}
        </p>
      )}
      <div className="actions">
        {shot ? (
          <>
            <button className="secondary" onClick={() => setShot(undefined)}>
              <RotateCcw />
              Retake
            </button>
            <button className="primary" onClick={() => accept(shot.blob)}>
              <Check />
              Use photo
            </button>
          </>
        ) : error ? (
          <>
            <button
              className="secondary"
              onClick={() => {
                setError('')
                retry((n) => n + 1)
              }}
            >
              Retry
            </button>
            <button className="primary" onClick={pick}>
              <Upload />
              Choose files
            </button>
          </>
        ) : (
          <button className="primary" disabled={!ready || busy} onClick={capture}>
            <Camera />
            Capture page
          </button>
        )}
      </div>
      <button className="link block" onClick={cancel}>
        Back to upload
      </button>
    </section>
  )
}
