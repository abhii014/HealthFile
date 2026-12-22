import { useEffect, useRef, useState } from 'react'

type Point = { x: number; y: number }
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const clamp = (v: number, limit: number) => Math.max(-limit, Math.min(limit, v))

// Move the displayed canvas only. Never decode a second photo while pinching.
export function usePageGestures(enabled: boolean, page: unknown, turn: (delta: number) => void) {
  const surface = useRef<HTMLDivElement>(null)
  const reset = useRef(() => {})
  const [magnified, setMagnified] = useState(false)
  const change = useRef(turn)
  change.current = turn
  useEffect(() => {
    const el = surface.current
    if (!enabled || !el) return
    const points = new Map<number, Point>()
    let scale = 1,
      x = 0,
      y = 0,
      start: Point | undefined
    const apply = (z: number, dx: number, dy: number) => {
      const canvas = el.querySelector('canvas')
      if (!canvas?.width || !canvas.height) return
      const w = el.clientWidth,
        h = el.clientHeight
      const fit = Math.min(w / canvas.width, h / canvas.height)
      scale = z
      x = clamp(dx, Math.max(0, (canvas.width * fit * z - w) / 2))
      y = clamp(dy, Math.max(0, (canvas.height * fit * z - h) / 2))
      canvas.style.transform = z === 1 ? '' : 'translate(' + x + 'px,' + y + 'px) scale(' + z + ')'
      setMagnified(z > 1)
    }
    function clear() {
      points.clear()
      start = undefined
      apply(1, 0, 0)
      setMagnified(false)
    }
    reset.current = clear
    function down(e: PointerEvent) {
      if (e.button !== 0 || points.size >= 2 || !(e.target instanceof HTMLCanvasElement) || !el) return
      el.setPointerCapture(e.pointerId)
      const p = { x: e.clientX, y: e.clientY }
      start = points.size === 0 && scale === 1 ? p : undefined
      points.set(e.pointerId, p)
    }
    function move(e: PointerEvent) {
      const p = points.get(e.pointerId)
      if (!p || !el) return
      const q = { x: e.clientX, y: e.clientY }
      const other = Array.from(points.values()).find((a) => a !== p)
      points.set(e.pointerId, q)
      if (!other) {
        if (scale > 1) apply(scale, x + q.x - p.x, y + q.y - p.y)
        return
      }
      const box = el.getBoundingClientRect()
      const cx = (p.x + other.x - box.width) / 2 - box.left,
        cy = (p.y + other.y - box.height) / 2 - box.top
      const z = Math.max(1, Math.min(5, (scale * distance(other, q)) / Math.max(1, distance(other, p))))
      apply(
        z,
        cx + (q.x - p.x) / 2 - ((cx - x) * z) / scale,
        cy + (q.y - p.y) / 2 - ((cy - y) * z) / scale,
      )
    }
    function end(e: PointerEvent) {
      if (!points.delete(e.pointerId)) return
      if (start && e.type === 'pointerup' && !points.size && scale === 1) {
        const dx = e.clientX - start.x,
          dy = e.clientY - start.y
        if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.4) change.current(dx < 0 ? 1 : -1)
      }
      start = undefined
      if (!points.size && scale < 1.06) apply(1, 0, 0)
    }
    const resize = new ResizeObserver(clear)
    resize.observe(el)
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', end)
    el.addEventListener('pointercancel', end)
    el.addEventListener('lostpointercapture', end)
    return () => {
      resize.disconnect()
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', end)
      el.removeEventListener('pointercancel', end)
      el.removeEventListener('lostpointercapture', end)
      clear()
    }
  }, [enabled, page])
  return { surface, magnified, fitPage: () => reset.current() }
}
