import { useState, useEffect, useRef } from 'react'
import {
  Camera,
  Upload,
  ArrowRight,
  ArrowLeft,
  RotateCw,
  Trash2,
  Download,
  ScanText,
  Sparkles,
  Check,
  Minus,
  Maximize2,
  Plus,
  FilePlus2,
  Copy,
  Pencil,
  ChevronLeft,
  ChevronRight,
  LoaderCircle,
  X,
} from 'lucide-react'
import { api, blank, format, kinds, titleOf, type Doc, type Details, errorText, cloudMode } from './api'
import { Dialog, Select, StarButton, TypeIcon } from './ui'
import {
  compactMode,
  lowMemory,
  remotePhoto,
  readPages,
  readWithGroq,
  scan,
  type Doctor,
  type Page,
  type Source,
} from './files'
import { CameraView } from './Camera'
import { PrivacyReview } from './PrivacyReview'
import { usePageGestures } from './gestures'
import { printedDate } from './extract.mjs'
import type { Member } from './api'
import type { DoctorEntry } from './directory'
import { EditEntries, SavedEntries, validEntry, type Draft } from './EntriesView'
import { sameEntry } from './entries'
import { checkFiles, fingerprint, type Matches } from './duplicates'

type Props = {
  records: Doc[]
  viewExisting: (record: Doc) => void
  doc?: Doc
  preset?: DoctorEntry
  member?: Member
  mode: 'view' | 'edit' | 'add' | 'scan'
  close: () => void
  change: (d: Doc) => void
  remove: (d: Doc) => void
  removalError: string
  removing: boolean
  notice: (s: string) => void
}
type Suggestion = { key: Exclude<keyof Details, 'entries'>; value: string; page: number; source: string }
const labels = {
  title: 'Record title',
  kind: 'Type',
  doctor: 'Doctor',
  clinic: 'Clinic or lab',
  address: 'Address',
  date: 'Document date',
  tags: 'Tags',
  starred: 'Starred',
  review: 'Needs details',
}
const entryKeys = ['title', 'doctor', 'clinic', 'address', 'tags'] as const

function Preview({
  page,
  zoom,
  expanded,
  expand,
  turn,
  fitPage = false,
}: {
  page: Page
  zoom: number
  expanded: boolean
  expand?: () => void
  turn?: (delta: number) => void
  fitPage?: boolean
}) {
  const gesture = usePageGestures(expanded, page, (delta) => turn?.(delta))
  const zone = useRef<HTMLDivElement>(null)
  const [error, setError] = useState(false)
  const [waiting, setWaiting] = useState(true)
  const [retry, setRetry] = useState(0)
  const fit = fitPage || expanded || (!!expand && zoom === 100)
  const size = compactMode ? (expanded || zoom > 125 ? 1500 : 1080) : 1700
  useEffect(() => {
    let active = true
    const canvas = document.createElement('canvas')
    setError(false)
    setWaiting(true)
    page
      .draw(canvas, size)
      .then(() => {
        if (active) {
          zone.current?.replaceChildren(canvas)
          setWaiting(false)
        } else canvas.width = canvas.height = 0
      })
      .catch(() => {
        if (active) {
          setError(true)
          setWaiting(false)
        }
      })
    return () => {
      active = false
      canvas.width = canvas.height = 0
    }
  }, [page, size, retry])
  return (
    <div ref={gesture.surface} className={fit ? 'viewport fit-page' : 'viewport'}>
      {expanded && gesture.magnified && (
        <button className="reset-photo" onClick={gesture.fitPage}>
          Fit page
        </button>
      )}
      {waiting && <p role="status">Loading preview…</p>}
      {error && (
        <p>
          Preview unavailable.{' '}
          <button className="link" onClick={() => setRetry((n) => n + 1)}>
            Retry preview
          </button>
        </p>
      )}
      <div
        hidden={waiting || error}
        className="canvas"
        ref={zone}
        style={{ width: fit ? '100%' : zoom + '%' }}
        role={expand && !expanded ? 'button' : 'img'}
        aria-label={expand && !expanded ? 'Open page full screen' : 'Document page'}
        tabIndex={expand && !expanded ? 0 : undefined}
        onClick={expanded ? undefined : expand}
        onKeyDown={
          expand && !expanded
            ? (event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  expand()
                }
              }
            : undefined
        }
      />
    </div>
  )
}

export function RecordDialog({
  doc: initialDoc,
  member,
  preset,
  mode,
  close,
  change,
  remove,
  removalError,
  removing,
  notice,
  records,
  viewExisting,
}: Props) {
  const [doc, setDoc] = useState(initialDoc)
  const [saved, setSaved] = useState(doc)
  const displayed = useRef(initialDoc?.files)
  const [expanded, setExpanded] = useState(false)
  const [reviewPage, setReviewPage] = useState<Page>()
  const previewToggle = useRef<HTMLButtonElement>(null)
  const wasExpanded = useRef(expanded)
  useEffect(() => {
    if (wasExpanded.current !== expanded) previewToggle.current?.focus({ preventScroll: true })
    wasExpanded.current = expanded
  }, [expanded])
  const [d, setD] = useState<Details>(
    () =>
      doc ||
      (preset
        ? {
            ...blank,
            doctor: preset.doctor,
            clinic: preset.clinic,
            address: preset.addresses.length === 1 ? preset.addresses[0] : '',
          }
        : blank),
  )
  const [editing, setEditing] = useState(mode === 'edit' || !!preset)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [id] = useState(() => doc?.id || crypto.randomUUID())
  const [files, setFiles] = useState<Source[]>([])
  const [pending, setPending] = useState<{
    next: Source[]
    scan: 'ai' | 'local' | null
    result?: Matches
  }>()
  const checking = useRef<AbortController | null>(null)
  const [pages, setPages] = useState<Page[]>([])
  const [pos, setPos] = useState(0)
  const [zoom, setZoom] = useState(100)
  const [loading, setLoading] = useState(!!doc)
  const [confirm, setConfirm] = useState('')
  const [hints, setHints] = useState<Suggestion[]>([])
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [message, setMessage] = useState('')
  const [scanning, setScanning] = useState('')
  const controller = useRef<AbortController | null>(null)
  const [cameraOpen, setCameraOpen] = useState(false)
  const [adding, setAdding] = useState(false)
  const [photos, setPhotos] = useState<Source[]>([])
  const [reviewIndex, setReviewIndex] = useState(0)
  const [reviewPages, setReviewPages] = useState<Page[]>([])
  const extraLife = useRef(new AbortController())
  useEffect(() => {
    const life = extraLife.current
    return () => life.abort()
  }, [])
  useEffect(() => {
    let active = true
    let close: (() => void) | undefined
    setReviewPages([])
    if (!photos.length) return
    void readPages(photos).then((result) => {
      if (!active) return result.close()
      close = result.close
      setReviewPages(result.pages)
    })
    return () => {
      active = false
      close?.()
    }
  }, [photos])
  function cancelPhotos() {
    setCameraOpen(false)
    setAdding(false)
    setPhotos([])
    setReviewIndex(0)
    setError('')
  }
  function choosePhotos(list: FileList | Blob[] | null) {
    if (!list?.length || !saved) return
    const next = photos.concat(Array.from<Blob>(list).map((blob) => ({ blob, angle: 0 })))
    if (next.length + saved.files.length > 10) return setError('Up to 10 files per record.')
    if (
      next.some((f) => !f.blob.size || !['image/jpeg', 'image/png', 'image/webp'].includes(f.blob.type))
    )
      return setError('Choose JPEG, PNG or WebP photos.')
    if (next.reduce((sum, f) => sum + f.blob.size, 0) > 15 * 1024 * 1024)
      return setError('Add at most 15 MB at a time.')
    setError('')
    setReviewIndex(photos.length)
    setPhotos(next)
  }
  function startCamera() {
    if (busy || loading || scanning) return
    if (files.length >= 10) return setError('Up to 10 photos per record.')
    setError('')
    setCameraOpen(true)
  }
  const picker = useRef<HTMLInputElement>(null)
  const [changed, setChanged] = useState(false)
  const [retry, setRetry] = useState(0)
  const [autoRead, setAutoRead] = useState<'local' | 'ai' | null>(null)
  const [useAI, setUseAI] = useState(false)
  const [doctors, setDoctors] = useState<Doctor[]>([])
  const [filled, setFilled] = useState<string[]>([])
  const page = pages[pos]
  const index = page?.source ?? 0
  const source = files[index]
  const pdf = source?.blob.type === 'application/pdf'
  const url = 'records/' + id
  const removingPhoto = confirm === 'photo'
  const selectedFile = displayed.current?.[index]
  const pendingPhoto = displayed.current?.findIndex((file) => file.removing) ?? -1
  const canRemovePhoto =
    !!saved &&
    !!page &&
    !editing &&
    !scanning &&
    !busy &&
    (displayed.current?.length ?? 0) > 1 &&
    selectedFile?.mime.startsWith('image/') &&
    (pendingPhoto < 0 || pendingPhoto === index)
  function askPhoto() {
    if (!canRemovePhoto) return
    setError('')
    setConfirm('photo')
  }
  function cancelPhoto() {
    setError('')
    setConfirm('')
  }
  async function removePhoto() {
    if (!canRemovePhoto || !saved || !displayed.current || !removingPhoto) return
    setBusy('Deleting photo…')
    setError('')
    try {
      const updated: Doc = await api(url + '/photos/' + index, 'DELETE', {
        files: displayed.current,
        member_id: saved.member_id,
      })
      displayed.current = updated.files
      setConfirm('')
      setPages([])
      setFiles([])
      setLoading(true)
      setPos(Math.min(pos, pages.length - 2))
      setZoom(100)
      setDoc(updated)
      setSaved(updated)
      setD(updated)
      change(updated)
      notice('Photo deleted')
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy('')
    }
  }
  async function attach() {
    if (!saved || !photos.length || busy) return
    setError('')
    setBusy('Adding photos…')
    try {
      const form = new FormData()
      form.set('append', String(saved.files.length))
      if (displayed.current) form.set('layout', JSON.stringify(displayed.current))
      form.set('member_id', saved.member_id || '')
      for (const { blob } of photos) form.append('file', blob)
      const updated: Doc = await api(url, 'POST', form)
      displayed.current = updated.files
      const extra = photos.map(({ blob }, i) =>
        remotePhoto(saved.files.length + i, 0, async () => blob, extraLife.current.signal),
      )
      setPages([...pages, ...extra])
      setPos(pages.length)
      setZoom(100)
      setSaved(updated)
      setD(updated)
      change(updated)
      cancelPhotos()
      notice(photos.length === 1 ? 'Photo added' : 'Photos added')
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy('')
    }
  }
  const lazyPhotos =
    doc && doc.files.length > 1 && doc.files.every((file) => file.mime.startsWith('image/'))
  useEffect(() => {
    if (!doc) return
    if (lazyPhotos) {
      const ctrl = new AbortController()
      setPages(
        doc.files.map((file, i) =>
          remotePhoto(
            i,
            file.angle,
            () => api(url + '/' + (file.slot ?? i), 'GET', undefined, true),
            ctrl.signal,
          ),
        ),
      )
      setLoading(false)
      return () => ctrl.abort()
    }
    let active = true
    setLoading(true)
    setError('')
    Promise.all(
      doc.files.slice(0, 1).map(async (file, i) => ({
        blob: await api(url + '/' + (file.slot ?? i), 'GET', undefined, true),
        angle: file.angle,
      })),
    )
      .then((data) => {
        if (active) setFiles(data)
      })
      .catch((e) => {
        if (active) {
          setError(errorText(e))
          setLoading(false)
        }
      })
    return () => {
      active = false
    }
  }, [retry, doc])
  useEffect(() => {
    if (lazyPhotos) return
    if (!files.length) {
      setPages([])
      return
    }
    let active = true
    let cleanup: (() => void) | undefined
    setPages([])
    setLoading(true)
    readPages(files)
      .then((result) => {
        if (!active) return result.close()
        cleanup = result.close
        const attached =
          doc?.files
            .slice(1)
            .map((file, i) =>
              remotePhoto(
                i + 1,
                file.angle,
                () => api(url + '/' + (file.slot ?? i + 1), 'GET', undefined, true),
                extraLife.current.signal,
              ),
            ) || []
        setPages([...result.pages, ...attached])
        setLoading(false)
      })
      .catch(() => {
        if (active) {
          setLoading(false)
          setError('Preview failed. Use a readable image or an unlocked PDF with up to 40 pages.')
        }
      })
    return () => {
      active = false
      cleanup?.()
    }
  }, [files])
  useEffect(
    () => () => {
      controller.current?.abort()
      checking.current?.abort()
    },
    [],
  )
  useEffect(() => {
    if (autoRead && pages.length) {
      setAutoRead(null)
      if (autoRead === 'ai') setReviewPage(pages[0])
      else void read()
    }
  }, [autoRead, pages])
  function sample() {
    const canvas = document.createElement('canvas')
    canvas.width = 1120
    canvas.height = 1250
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, 1120, 1250)
    ctx.fillStyle = '#265ad4'
    ctx.fillRect(0, 0, 1120, 16)
    ctx.font = 'bold 54px Arial'
    ctx.fillText('Garden Family Clinic', 72, 140)
    ctx.fillStyle = '#132b48'
    ctx.font = '38px Arial'
    ctx.fillText('Address: 28 Maple Road, Fairview', 72, 222)
    ctx.fillText('Dr. Julia Smith', 72, 306)
    ctx.fillStyle = '#cbd8ed'
    ctx.fillRect(72, 371, 976, 3)
    ctx.fillStyle = '#265ad4'
    ctx.font = 'bold 46px Arial'
    ctx.fillText('Prescription', 72, 491)
    ctx.fillStyle = '#132b48'
    ctx.font = '38px Arial'
    ctx.fillText('Date: 2026-05-14', 72, 594)
    ctx.fillText('Patient: Alex Morgan', 72, 678)
    ctx.font = '32px Arial'
    ctx.fillText('Medicine: DemoMed A (fictional)', 72, 796)
    ctx.fillText('Dosage: 1 tablet     Timing: Morning     Duration: 2 days', 72, 850)
    ctx.fillText('Food instructions: After food', 72, 899)
    ctx.fillText('Lab test                 Result       Unit       Reference range', 72, 959)
    ctx.fillText('Demo marker          4.2           U/L         2.0 – 6.0', 72, 1014)
    ctx.fillStyle = '#536789'
    ctx.font = '32px Arial'
    ctx.fillText('FICTIONAL SAMPLE ONLY', 72, 1120)
    canvas.toBlob((blob) => {
      canvas.width = canvas.height = 0
      if (blob) {
        void checkUpload([{ blob, angle: 0 }], useAI ? 'ai' : 'local')
      }
    })
  }
  function resetScan() {
    controller.current?.abort()
    setScanning('')
    setHints([])
    setDoctors([])
    setMessage('')
  }
  function updateFiles(next: Source[], i = 0) {
    setDrafts([])
    resetScan()
    setAutoRead(null)
    setPages([])
    if (filled.length) {
      setD((old) => ({ ...old, ...Object.fromEntries(filled.map((key) => [key, ''])) }))
      setFilled([])
    }
    setError('')
    setZoom(100)
    setFiles(next)
    setPos(Math.max(0, i))
  }
  function choose(list: FileList | Blob[] | null, camera = false) {
    if (!list?.length) return
    const next = files.concat(Array.from<Blob>(list).map((blob) => ({ blob, angle: 0 })))
    if (next.some((f) => !f.blob.size))
      return setError('Empty photo. Please retake it or choose a saved image.')
    if (
      next.some(
        (f) => !['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(f.blob.type),
      )
    )
      return setError('Choose a JPEG, PNG, WebP or PDF.')
    if (next.some((f) => f.blob.type === 'application/pdf') && next.length > 1)
      return setError('Use one PDF or a group of photos per record.')
    if (next.length > 10 || next.reduce((total, f) => total + f.blob.size, 0) > 15 * 1024 * 1024)
      return setError('Select up to 10 photos or one PDF, up to 15 MB total.')
    void checkUpload(next, cloudMode && !files.length && (camera || useAI) ? 'ai' : null)
  }
  function cancelUpload() {
    checking.current?.abort()
    setPending(undefined)
  }
  function acceptUpload(next: Source[], scan: 'ai' | 'local' | null) {
    setPending(undefined)
    if (next.length === files.length) return
    updateFiles(next, files.length)
    setAutoRead(scan)
    setUseAI(false)
  }
  async function checkUpload(next: Source[], scan: 'ai' | 'local' | null) {
    checking.current?.abort()
    const ctrl = new AbortController()
    checking.current = ctrl
    setError('')
    setPending({ next, scan })
    try {
      const result = await checkFiles(
        next,
        files.length,
        records,
        async (record, index, sizes) => {
          const path = 'records/' + record.id + '/' + (record.files[index].slot ?? index)
          if (cloudMode) {
            const size = await api(path, 'HEAD')
            if (Number.isFinite(size) && !sizes.has(size)) return { size }
          }
          ctrl.signal.throwIfAborted()
          const blob: Blob = await api(path, 'GET', undefined, true)
          return { size: blob.size, sha256: await fingerprint(blob) }
        },
        ctrl.signal,
      )
      if (ctrl.signal.aborted) return
      if (result.repeats.length || result.saved.length || result.incomplete)
        setPending({ next, scan, result })
      else acceptUpload(next, scan)
    } catch {
      if (!ctrl.signal.aborted)
        setPending({ next, scan, result: { repeats: [], saved: [], incomplete: true } })
    }
  }
  function move(direction: number) {
    const next = [...files]
    next.splice(index + direction, 0, ...next.splice(index, 1))
    updateFiles(next, index + direction)
  }
  function setDetail(key: keyof Details, value: string) {
    setFilled((keys) => keys.filter((k) => k !== key))
    setChanged(true)
    setD((old) => ({ ...old, [key]: value }))
    setHints((h) => h.filter((s) => s.key !== key))
  }
  async function read(image?: Blob) {
    const ai = !!image
    resetScan()
    const ctrl = new AbortController()
    controller.current = ctrl
    setEditing(true)
    let fallback = ''
    try {
      if (ai && cloudMode && page) {
        setScanning('Reading page ' + (pos + 1) + ' with Groq…')
        try {
          const result = await readWithGroq(image, ctrl.signal)
          if (ctrl.signal.aborted) return
          const date = printedDate(result.date)
          const fields = { clinic: result.clinic, address: result.address, kind: result.kind, date }
          const updates = Object.entries(fields).filter(
            ([key, value]) => value && !d[key as keyof Details],
          )
          const names = d.doctor ? [] : result.doctors
          if (updates.length || names.length || result.date || result.entries.length) {
            setDrafts((old) => {
              const combined = [...old]
              for (const entry of result.entries) {
                if (
                  !d.entries.some((row) => sameEntry(row, entry)) &&
                  !combined.some((row) => sameEntry(row.entry, entry)) &&
                  combined.length < 50
                )
                  combined.push({ entry, page: pos + 1 })
              }
              return combined
            })
            if (updates.length) {
              setD((old) => ({ ...old, ...Object.fromEntries(updates) }))
              setFilled((old) => [...old, ...updates.map(([key]) => key)])
              setChanged(true)
            }
            setDoctors(names)
            setMessage(
              [
                'Page ' + (pos + 1) + ' · Check AI suggestions against the original before saving.',
                result.entries.length
                  ? 'Review medicines and lab results below. The scanner suggests up to 12 rows per page and can miss details.'
                  : '',
                result.date && !date && !d.date
                  ? 'Confirm the date manually. Groq read “' + result.date + '”.'
                  : '',
              ]
                .filter(Boolean)
                .join(' '),
            )
            return
          }
          fallback = 'Groq found no new details.'
        } catch (e) {
          if (ctrl.signal.aborted) return
          fallback = errorText(e) === 'scan_limit' ? 'Groq scan limit reached.' : 'Groq is unavailable.'
        }
        if (lowMemory) {
          setMessage(
            fallback +
              ' Automatic on-device scanning is paused to save memory. Enter details manually or choose Read text.',
          )
          return
        }
        setMessage(fallback + ' Reading this page on your device.')
      }
      const result = await scan(
        ai ? [page] : pages,
        (status) => {
          if (!ctrl.signal.aborted) setScanning(ai ? 'Reading on device…' : status)
        },
        ctrl.signal,
      )
      if (ctrl.signal.aborted) return
      const pending = (result.suggestions as Suggestion[])
        .filter((h) => !d[h.key])
        .map((h) => (ai ? { ...h, page: pos + 1 } : h))
      setHints(pending)
      setMessage(
        (fallback ? fallback + ' Used on-device text recognition. ' : '') +
          (result.ambiguous
            ? 'Check the date manually. Multiple or ambiguous dates found.'
            : pending.length
              ? ''
              : 'No additional fields found. You can type them below.'),
      )
    } catch {
      if (!ctrl.signal.aborted)
        setMessage('Text recognition failed. You can still enter details manually.')
    } finally {
      if (!ctrl.signal.aborted) setScanning('')
    }
  }
  async function save(details: boolean) {
    setBusy('Saving…')
    setError('')
    try {
      let row = saved
      if (!row) {
        const form = new FormData()
        if (member) form.append('member_id', member.id)
        files.forEach((f) => {
          form.append('file', f.blob)
          form.append('angle', String(f.angle))
        })
        row = (await api(url, 'POST', form)) as Doc
        displayed.current = row.files
        change(row)
        setSaved(row)
      }
      if (details) {
        // Only a deliberate move can change the family profile of an existing record.
        const fields = Object.fromEntries(Object.keys(blank).map((k) => [k, d[k as keyof Details]]))
        row = (await api(url, 'PATCH', { ...fields, review: false })) as Doc
        change(row)
        setD(row)
        setSaved(row)
      }
      resetScan()
      setFilled([])
      setDrafts([])
      setChanged(false)
      setEditing(false)
      notice(details ? 'Details saved' : cloudMode ? 'Saved to Supabase' : 'Saved to your local profile')
    } catch (e) {
      setError(errorText(e) + ' Retry before closing this window.')
    } finally {
      setBusy('')
    }
  }
  async function toggle() {
    if (!saved) return
    try {
      const next = await api(url, 'PATCH', { starred: !saved.starred })
      change(next)
      setSaved(next)
      setD({ ...d, starred: next.starred })
    } catch (e) {
      setError(errorText(e))
    }
  }
  async function download() {
    setBusy('Downloading…')
    try {
      const blob = page?.original ? await page.original() : source.blob
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = 'HealthFile-' + id.slice(0, 8) + '-' + (index + 1) + '.' + blob.type.split('/')[1]
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 10000)
      setConfirm('')
    } catch {
      setError('Download failed. Check your connection and try again.')
    } finally {
      setBusy('')
    }
  }
  if (reviewPage && page === reviewPage && cloudMode) {
    return (
      <PrivacyReview
        page={reviewPage}
        number={pos + 1}
        close={() => setReviewPage(undefined)}
        send={(image) => {
          setReviewPage(undefined)
          void read(image)
        }}
      />
    )
  }
  const aiScan = cloudMode && (
    <div className="ai-scan">
      <button className="secondary block" disabled={!page || !!busy} onClick={() => setReviewPage(page)}>
        <Sparkles /> Review page {pos + 1} for Groq
      </button>
      <small>
        Check suggested boxes on your device before sending a copy to Groq. Use fictional records only.
      </small>
    </div>
  )
  const buttons = (
    <>
      <button className={mode === 'scan' ? 'primary' : 'secondary'} onClick={startCamera}>
        <Camera /> Take photo
      </button>
      <button
        className={mode === 'scan' ? 'secondary' : 'primary'}
        onClick={() => picker.current?.click()}
      >
        <Upload /> Choose files
      </button>
    </>
  )
  return (
    <Dialog
      expanded={expanded && !removingPhoto}
      title={
        removingPhoto
          ? 'Delete photo?'
          : expanded
            ? 'Full page preview'
            : adding
              ? 'Add photos'
              : saved
                ? editing
                  ? 'Review details'
                  : 'Record details'
                : mode === 'scan'
                  ? 'Scan document'
                  : 'Add record'
      }
      wide={!removingPhoto && !adding && !cameraOpen && !pending && (files.length > 0 || !!saved)}
      lock={!!busy || removing}
      close={() =>
        removingPhoto
          ? cancelPhoto()
          : expanded
            ? setExpanded(false)
            : cameraOpen
              ? setCameraOpen(false)
              : adding
                ? cancelPhotos()
                : pending
                  ? cancelUpload()
                  : confirm
                    ? setConfirm('')
                    : changed || (!saved && files.length)
                      ? setConfirm('discard')
                      : close()
      }
    >
      {(!expanded || removingPhoto) && (
        <div className="filing-for">
          Record for <b>{member ? member.name : 'Me'}</b>
          {preset && !saved && d.doctor && <> · {d.doctor}</>}
        </div>
      )}
      <input
        type="file"
        hidden
        multiple
        accept={
          adding ? 'image/jpeg,image/png,image/webp' : 'image/jpeg,image/png,image/webp,application/pdf'
        }
        ref={picker}
        onChange={(e) => {
          if (adding) choosePhotos(e.target.files)
          else choose(e.target.files)
          e.target.value = ''
        }}
      />
      {removalError && (
        <div role="alert" className="error">
          {removalError}
        </div>
      )}
      {error && (
        <div role="alert" className="error">
          {error}{' '}
          {!adding && doc && !pages.length && <button onClick={() => setRetry(retry + 1)}>Retry</button>}
        </div>
      )}
      {cameraOpen ? (
        <CameraView
          cancel={() => setCameraOpen(false)}
          pick={() => {
            setCameraOpen(false)
            picker.current?.click()
          }}
          accept={(blob) => {
            setCameraOpen(false)
            if (adding) choosePhotos([blob])
            else choose([blob], true)
          }}
        />
      ) : adding && saved ? (
        <section className="pad attach-photos">
          <h3>{titleOf(saved)}</h3>
          <p>Add medicine photos or extra pages to this record. The original stays first.</p>
          {photos.length > 0 && (
            <>
              <div className="photo-review">
                {reviewPages[reviewIndex] && (
                  <Preview page={reviewPages[reviewIndex]} zoom={100} expanded={false} fitPage />
                )}
              </div>
              <div className="tools">
                <button
                  className="icon"
                  aria-label="Previous photo"
                  disabled={!!busy || !reviewIndex}
                  onClick={() => setReviewIndex(reviewIndex - 1)}
                >
                  <ChevronLeft />
                </button>
                <span>
                  {reviewIndex + 1} / {photos.length}
                </span>
                <button
                  className="icon"
                  aria-label="Next photo"
                  disabled={!!busy || reviewIndex >= photos.length - 1}
                  onClick={() => setReviewIndex(reviewIndex + 1)}
                >
                  <ChevronRight />
                </button>
                <span className="grow" />
                <button
                  className="link red"
                  disabled={!!busy}
                  onClick={() => {
                    setPhotos(photos.filter((_, i) => i !== reviewIndex))
                    setReviewIndex(Math.max(0, reviewIndex - 1))
                    setError('')
                  }}
                >
                  <Trash2 />
                  Remove
                </button>
              </div>
            </>
          )}
          <small>{saved.files.length + photos.length} of 10 files · Up to 15 MB per upload</small>
          {!busy && photos.length + saved.files.length < 10 && <div className="actions">{buttons}</div>}
          {photos.length > 0 && (
            <button
              className="primary block"
              disabled={!!busy || reviewPages.length !== photos.length}
              onClick={attach}
            >
              <Check />
              {busy || 'Save ' + photos.length + (photos.length === 1 ? ' photo' : ' photos')}
            </button>
          )}
          <button className="link block" disabled={!!busy} onClick={cancelPhotos}>
            Cancel
          </button>
        </section>
      ) : pending ? (
        <section className="pad duplicate-check">
          {!pending.result ? (
            <p role="status">Checking for duplicates…</p>
          ) : (
            <>
              <h3 role="alert">
                <Copy />{' '}
                {pending.result.saved.length
                  ? 'Already in this profile'
                  : pending.result.repeats.length
                    ? 'Repeated photos'
                    : 'Duplicate check incomplete'}
              </h3>
              {pending.result.saved.map(({ record, pages }) => (
                <div className="duplicate-match" key={record.id}>
                  <b>{titleOf(record)}</b>
                  <small>
                    {record.doctor && record.doctor + ' · '}Added {format(record.added)}
                  </small>
                  <p>
                    {pending.next.length === 1
                      ? 'This file is already in this record.'
                      : (pages.length === 1
                          ? 'This record contains photo '
                          : 'This record contains photos ') +
                        pages.join(', ') +
                        ' from your upload.'}
                  </p>
                  {!files.length && (
                    <button className="link" onClick={() => viewExisting(record)}>
                      Open saved record <ArrowRight />
                    </button>
                  )}
                </div>
              ))}
              {!!pending.result.repeats.length && (
                <>
                  <p>
                    {pending.result.repeats.length === 1
                      ? 'Photo ' +
                        pending.result.repeats[0] +
                        ' repeats an earlier photo in this upload.'
                      : 'Photos ' +
                        pending.result.repeats.join(', ') +
                        ' repeat earlier photos in this upload.'}
                  </p>
                  <button
                    className="secondary block"
                    onClick={() =>
                      acceptUpload(
                        pending.next.filter((_, i) => !pending.result!.repeats.includes(i + 1)),
                        pending.scan,
                      )
                    }
                  >
                    Remove repeated photos
                  </button>
                </>
              )}
              {pending.result.incomplete && (
                <p>Some files could not be checked. You can still continue.</p>
              )}
              {pending.scan === 'ai' && (
                <small>
                  Continue to review the first page on this device. No image goes to Groq yet.
                </small>
              )}
              <button
                className="secondary block"
                onClick={() => acceptUpload(pending.next, pending.scan)}
              >
                Continue anyway
              </button>
            </>
          )}
          <button className="link block" onClick={cancelUpload}>
            Cancel upload
          </button>
        </section>
      ) : removingPhoto && saved && page ? (
        <section className="pad photo-delete">
          <h3>
            {titleOf(saved)} · Page {pos + 1} of {pages.length}
          </h3>
          <div className="photo-review">
            <Preview page={page} zoom={100} expanded={false} fitPage />
          </div>
          <p>
            Only this photo will be permanently deleted. The record, its other files and saved details
            will stay.
          </p>
          <div className="actions">
            <button className="secondary" disabled={!!busy} onClick={cancelPhoto}>
              Cancel
            </button>
            <button className="danger" disabled={!!busy} onClick={removePhoto}>
              {busy || 'Delete this photo'}
            </button>
          </div>
        </section>
      ) : confirm ? (
        <section className="pad">
          <h3>
            {confirm === 'download'
              ? 'Download original?'
              : confirm === 'delete'
                ? 'Move to Recycle Bin?'
                : 'Discard unsaved changes?'}
          </h3>
          <p>
            {confirm === 'download'
              ? 'A copy of ' +
                (pdf ? 'the entire PDF' : 'image ' + (index + 1)) +
                ' will leave HealthFile and be saved on this device.'
              : confirm === 'delete'
                ? 'You can restore this record and all its files from the profile menu for 30 days. After that, they will be permanently deleted.'
                : 'Your unsaved changes will be lost.'}
          </p>
          <div className="actions">
            <button className="secondary" onClick={() => setConfirm('')}>
              Cancel
            </button>
            <button
              disabled={removing}
              className={confirm === 'download' ? 'primary' : 'danger'}
              onClick={() => {
                if (confirm === 'download') download()
                else if (confirm === 'delete' && saved) {
                  setConfirm('')
                  remove(saved)
                } else close()
              }}
            >
              {confirm === 'download' ? 'Download' : confirm === 'delete' ? 'Move to bin' : 'Discard'}
            </button>
          </div>
        </section>
      ) : !files.length && !saved ? (
        <section className="pad">
          {cloudMode && (
            <label className="ai-opt">
              <input type="checkbox" checked={useAI} onChange={(e) => setUseAI(e.target.checked)} />
              <span>
                Auto-fill with Groq AI
                <small>
                  Review the first page and hide personal details before sending it. Camera photos open
                  the privacy check automatically. Nothing goes to Groq without your approval.
                </small>
              </span>
            </label>
          )}
          <div
            className="drop"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              choose(e.dataTransfer.files)
            }}
          >
            {mode === 'scan' ? <ScanText size={42} /> : <FilePlus2 size={42} />}
            <h3>{mode === 'scan' ? 'Capture a printed document' : 'Choose your document'}</h3>
            <p>
              Drop one PDF or up to 10 photos here.
              <br />
              JPEG, PNG or WebP · 15 MB total
            </p>
            <div className="actions">{buttons}</div>
          </div>
          <button className="link block" onClick={sample}>
            <ScanText />
            Try a sample scan
          </button>
          <p className="hint">
            Use fictional records only.{' '}
            {cloudMode ? 'Saving uploads files to Supabase.' : 'Files are stored on this computer.'}{' '}
            Select Read text for on-device suggestions.
          </p>
        </section>
      ) : (
        <div className="split">
          <section className="viewer">
            <div
              className={
                'tools' +
                (pages.length > 1 ? ' many-pages' : '') +
                (expanded && canRemovePhoto ? ' has-photo-delete' : '')
              }
            >
              {expanded && (
                <>
                  <button
                    ref={previewToggle}
                    className="return-details"
                    aria-label="Record details"
                    onClick={() => setExpanded(false)}
                  >
                    <ArrowLeft />
                    <span>Record details</span>
                  </button>
                  <span className="grow" />
                </>
              )}
              {(!saved || pages.length > 1) && (
                <>
                  <button
                    className="icon"
                    aria-label="Previous page"
                    disabled={!pos}
                    onClick={() => setPos(pos - 1)}
                  >
                    <ChevronLeft />
                  </button>
                  <span aria-live="polite">{pages.length ? pos + 1 + ' / ' + pages.length : '—'}</span>
                  <button
                    className="icon"
                    aria-label="Next page"
                    disabled={pos >= pages.length - 1}
                    onClick={() => setPos(pos + 1)}
                  >
                    <ChevronRight />
                  </button>
                </>
              )}
              {expanded && canRemovePhoto && (
                <button
                  className="icon remove-photo"
                  aria-label="Delete photo"
                  title="Delete photo"
                  onClick={askPhoto}
                >
                  <Trash2 />
                </button>
              )}
              {!expanded && (
                <>
                  {saved && (
                    <button
                      ref={previewToggle}
                      className="expand-page"
                      aria-label="Full screen"
                      disabled={!page || !!busy}
                      onClick={() => setExpanded(true)}
                    >
                      <Maximize2 />
                      <span>Full screen</span>
                    </button>
                  )}
                  <span className="grow" />
                  <button
                    className="icon"
                    aria-label="Zoom out"
                    disabled={zoom <= (saved ? 100 : 50)}
                    onClick={() => setZoom(zoom - 25)}
                  >
                    <Minus />
                  </button>
                  <span className="zoom-value">{saved && zoom === 100 ? 'Fit' : zoom + '%'}</span>
                  <button
                    className="icon"
                    aria-label="Zoom in"
                    disabled={zoom >= 275}
                    onClick={() => setZoom(zoom + 25)}
                  >
                    <Plus />
                  </button>
                  {saved && (
                    <button
                      className="icon"
                      aria-label="Download original"
                      disabled={!source && !page?.original}
                      onClick={() => setConfirm('download')}
                    >
                      <Download />
                    </button>
                  )}
                </>
              )}
            </div>
            {page && autoRead !== 'ai' ? (
              <Preview
                key={pos}
                page={page}
                zoom={zoom}
                expanded={expanded}
                turn={(delta) =>
                  setPos((current) => Math.max(0, Math.min(pages.length - 1, current + delta)))
                }
                expand={saved && !busy ? () => setExpanded(true) : undefined}
              />
            ) : (
              <p className="pad">{loading ? 'Loading preview…' : 'No preview available'}</p>
            )}
            {!saved && (
              <div className="tools bottom">
                {!pdf && (
                  <>
                    <button
                      className="icon"
                      title="Move earlier"
                      disabled={!index || loading}
                      onClick={() => move(-1)}
                    >
                      <ArrowLeft />
                    </button>
                    <button
                      className="icon"
                      title="Move later"
                      disabled={index === files.length - 1 || loading}
                      onClick={() => move(1)}
                    >
                      <ArrowRight />
                    </button>
                  </>
                )}
                <button
                  className="icon"
                  title="Rotate"
                  disabled={loading}
                  onClick={() =>
                    updateFiles(
                      files.map((f, i) => (i === index ? { ...f, angle: (f.angle + 90) % 360 } : f)),
                      pos,
                    )
                  }
                >
                  <RotateCw />
                </button>
                <button
                  className="icon"
                  title="Remove file"
                  onClick={() => updateFiles(files.filter((_, i) => i !== index))}
                >
                  <Trash2 />
                </button>
                {!pdf && (
                  <>
                    <span className="grow" />
                    <button className="link" onClick={() => picker.current?.click()}>
                      + Page
                    </button>
                    <button
                      className="icon"
                      title="Take another photo"
                      disabled={loading || !!scanning || !!busy}
                      onClick={startCamera}
                    >
                      <Camera />
                    </button>
                  </>
                )}
              </div>
            )}
          </section>
          <section className="side" hidden={expanded}>
            {!editing && saved ? (
              <>
                <div className="row">
                  <TypeIcon kind={saved.kind} />
                  <div className="grow">
                    <h3>{titleOf(saved)}</h3>
                    <small>{saved.kind || 'Unclassified'}</small>
                  </div>
                  <StarButton active={saved.starred} toggle={toggle} />
                </div>
                {canRemovePhoto && (
                  <button className="link red block delete-one" onClick={askPhoto}>
                    <Trash2 />
                    {selectedFile?.removing ? 'Finish deleting photo' : 'Delete photo'}
                  </button>
                )}
                {pendingPhoto >= 0 ? (
                  <p className="tip">
                    Photo removal was interrupted. Open page{' '}
                    {pages.findIndex((p) => p.source === pendingPhoto) + 1} to finish.
                  </p>
                ) : saved.files.length < 10 ? (
                  <button
                    className="secondary block attach-button"
                    disabled={loading || !!busy || !pages.length}
                    onClick={() => {
                      setError('')
                      setAdding(true)
                    }}
                  >
                    <Plus />
                    Add photos
                  </button>
                ) : (
                  <p className="tip">This record has reached the 10-file limit.</p>
                )}
                {saved.review && <p className="tip">Saved. You can fill in the details now or later.</p>}
                <dl>
                  {(['doctor', 'clinic', 'address', 'date', 'tags'] as const).map((k) => (
                    <div key={k}>
                      <dt>{labels[k]}</dt>
                      <dd>{k === 'date' ? format(saved[k]) : saved[k] || '—'}</dd>
                    </div>
                  ))}
                  <div>
                    <dt>Date added</dt>
                    <dd>{format(saved.added)}</dd>
                  </div>
                </dl>
                <SavedEntries entries={saved.entries} />
                <button className="primary block" onClick={() => setEditing(true)}>
                  <Pencil />
                  {saved.review ? 'Review details' : 'Edit details'}
                </button>
                <button
                  disabled={removing}
                  className="link red block"
                  onClick={() => setConfirm('delete')}
                >
                  <Trash2 />
                  Delete record
                </button>
              </>
            ) : !editing ? (
              <>
                <h3>Save your original</h3>
                <p>Save now and add the details later, or use text recognition to help fill them in.</p>
                <button
                  disabled={!!busy || !pages.length}
                  className="primary block"
                  onClick={() => save(false)}
                >
                  <Check />
                  {busy || 'Save now'}
                </button>
                {aiScan}
                <button
                  disabled={!pages.length || !!busy}
                  className="secondary block"
                  onClick={() => read()}
                >
                  <ScanText /> Read text
                </button>
                <button className="link block" onClick={() => setEditing(true)}>
                  Enter details manually
                </button>
                <p className="hint">
                  English text recognition runs on this device. Check every suggestion against the page.
                </p>
              </>
            ) : (
              <>
                {scanning ? (
                  <button className="secondary block" onClick={resetScan}>
                    <LoaderCircle className="spin" />
                    {scanning} Stop
                  </button>
                ) : (
                  <>
                    {aiScan}
                    <button
                      className="secondary block"
                      disabled={!pages.length || !!busy}
                      onClick={() => read()}
                    >
                      <ScanText />
                      Read text
                    </button>
                  </>
                )}
                {message && (
                  <p role="status" className="tip">
                    {message}
                  </p>
                )}
                {doctors.length > 0 && (
                  <div className="doctor-options" role="group" aria-label="Doctors on this page">
                    <strong>Which doctor did you see?</strong>
                    <small>Only the name you choose will be saved. Leave it blank if unsure.</small>
                    {doctors.map((person) => (
                      <button
                        key={person.name}
                        aria-pressed={d.doctor === person.name}
                        onClick={() => setDetail('doctor', d.doctor === person.name ? '' : person.name)}
                      >
                        <span>
                          {person.name}
                          <small>
                            {[
                              person.qualification,
                              person.registration && 'Reg. ' + person.registration,
                              ...person.phones,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </small>
                        </span>
                        {d.doctor === person.name && <Check />}
                      </button>
                    ))}
                  </div>
                )}
                {!!hints.length && (
                  <div className="suggestions">
                    <strong>Check each suggestion</strong>
                    {hints.map((h) => (
                      <div key={h.key}>
                        <button className="evidence" onClick={() => setPos(h.page - 1)}>
                          <small>
                            {labels[h.key]} · Page {h.page}
                          </small>
                          <b>{h.value}</b>
                          <small>{h.source}</small>
                        </button>
                        <button
                          className="icon"
                          aria-label={'Accept ' + labels[h.key]}
                          onClick={() => {
                            if (!d[h.key]) setDetail(h.key, h.value)
                          }}
                        >
                          <Check />
                        </button>
                        <button
                          className="icon"
                          aria-label={'Dismiss ' + labels[h.key]}
                          onClick={() => setHints(hints.filter((x) => x !== h))}
                        >
                          <X />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <fieldset disabled={!!busy || !!scanning}>
                  <EditEntries
                    entries={d.entries}
                    drafts={drafts}
                    setDrafts={setDrafts}
                    showPage={(number) => {
                      setPos(number - 1)
                      document.querySelector('dialog .viewer')?.scrollIntoView({ block: 'center' })
                    }}
                    change={(entries) => {
                      setD((old) => ({ ...old, entries }))
                      setChanged(true)
                    }}
                  />
                  {entryKeys.map((k) => (
                    <div key={k}>
                      <label>
                        {labels[k]}
                        {filled.includes(k) && (
                          <span className="ai-label" aria-hidden="true">
                            AI
                          </span>
                        )}
                        <input
                          maxLength={160}
                          placeholder={k === 'tags' ? 'e.g. Annual, follow-up' : 'Optional'}
                          value={d[k]}
                          onChange={(e) => setDetail(k, e.target.value)}
                        />
                      </label>
                      {k === 'title' && (
                        <>
                          <Select
                            label="Type"
                            options={kinds}
                            defaultText="Unclassified"
                            value={d.kind}
                            onChange={(v) => setDetail('kind', v)}
                          />
                          <label>
                            Document date
                            {filled.includes('date') && (
                              <span className="ai-label" aria-hidden="true">
                                AI
                              </span>
                            )}
                            <input
                              type="date"
                              value={d.date}
                              onChange={(e) => setDetail('date', e.target.value)}
                            />
                          </label>
                        </>
                      )}
                    </div>
                  ))}
                  <button
                    className="primary block"
                    disabled={(!saved && !pages.length) || d.entries.some((entry) => !validEntry(entry))}
                    onClick={() => save(true)}
                  >
                    <Check />
                    {busy || 'Save details'}
                  </button>
                  <button
                    className="link block"
                    onClick={() => {
                      resetScan()
                      setDrafts([])
                      setFilled([])
                      setD(saved || blank)
                      setChanged(false)
                      setEditing(false)
                    }}
                  >
                    Cancel edits
                  </button>
                </fieldset>
              </>
            )}
          </section>
        </div>
      )}
    </Dialog>
  )
}
