import { useEffect, useRef, type ReactNode } from 'react'
import { X, FlaskConical, ScanLine, FileText, Pill, Star, ChevronDown } from 'lucide-react'
import { kinds } from './api'
export function Logo() {
  return (
    <div className="brand">
      <img src="/mark.svg?v=hf-fold" width="38" height="38" alt="" />
      HealthFile
    </div>
  )
}
export function Dialog({
  title,
  children,
  close,
  wide = false,
  expanded = false,
  lock = false,
}: {
  title: string
  children: ReactNode
  close: () => void
  wide?: boolean
  expanded?: boolean
  lock?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={expanded ? 'page-view' : wide ? 'wide' : ''}
      onCancel={(e) => {
        e.preventDefault()
        if (!lock) close()
      }}
    >
      {!expanded && (
        <header>
          <h2>{title}</h2>
          <button className="icon" disabled={lock} aria-label="Close" onClick={close}>
            <X />
          </button>
        </header>
      )}
      {children}
    </dialog>
  )
}
export function TypeIcon({ kind }: { kind: string }) {
  const i = kinds.indexOf(kind)
  const Icon = [Pill, FlaskConical, ScanLine, FileText][i] || FileText
  return (
    <span className={'tile c' + i}>
      <Icon aria-hidden="true" size={22} strokeWidth={1.85} />
    </span>
  )
}
export function StarButton({ active, toggle }: { active: boolean; toggle: () => void }) {
  return (
    <button
      className={'icon star ' + (active ? 'gold' : '')}
      aria-label={active ? 'Unstar record' : 'Star record'}
      aria-pressed={active}
      onClick={toggle}
    >
      <Star size={19} fill={active ? 'currentColor' : 'none'} />
    </button>
  )
}
export function Select({
  label,
  value,
  options,
  onChange,
  defaultText,
}: {
  label: string
  value: string
  options: string[]
  onChange: (s: string) => void
  defaultText?: string
}) {
  return (
    <label>
      {label}
      <span className="select">
        <select value={value} onChange={(e) => onChange(e.target.value)}>
          {defaultText && <option value="">{defaultText}</option>}
          {options.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <ChevronDown size={16} />
      </span>
    </label>
  )
}
