import { useEffect, useRef } from 'react'
import { renderMap, type View } from '../render2d/draw'
import { fontsReady } from '../render2d/exportPng'
import type { MapModel } from '../render2d/model'

const MAX_ZOOM = 12

/**
 * The drawn map with pan (drag) and zoom (wheel, pinch, double-click).
 * Zoom and pan live in a ref, not React state: they change every frame
 * during a gesture and only the canvas needs to know.
 */
/** Screen space (CSS px) covered by floating controls; the map fits in what is left. */
export interface Insets { top: number; bottom: number; side: number }
const NO_INSETS: Insets = { top: 0, bottom: 0, side: 0 }

export function MapView({ model, insets = NO_INSETS }: { model: MapModel; insets?: Insets }) {
  const { island } = model
  const canvas = useRef<HTMLCanvasElement>(null)
  const cam = useRef({ zoom: 1, cx: island.mesh.width / 2, cy: island.mesh.height / 2 })
  const redraw = useRef<() => void>(() => {})

  useEffect(() => {
    const c = canvas.current!
    const ctx = c.getContext('2d')!
    const mapW = model.island.mesh.width
    let frame = 0

    const viewFor = (): View => {
      const w = c.width, h = c.height, d = devicePixelRatio
      // the free area between the floating bars
      const freeW = Math.max(1, w - 2 * insets.side * d), freeH = Math.max(1, h - (insets.top + insets.bottom) * d)
      const midX = w / 2, midY = insets.top * d + freeH / 2
      const { zoom } = cam.current
      const scale = (Math.min(freeW, freeH) / mapW) * zoom
      // keep the visible window inside the map on each axis; centre an axis that already shows it all
      const clamp = (v: number, half: number) => (half >= mapW / 2 ? mapW / 2 : Math.min(mapW - half, Math.max(half, v)))
      cam.current.cx = clamp(cam.current.cx, freeW / 2 / scale)
      cam.current.cy = clamp(cam.current.cy, freeH / 2 / scale)
      return { scale, ox: midX - cam.current.cx * scale, oy: midY - cam.current.cy * scale, labelScale: d * zoom ** 0.35, detail: zoom }
    }
    const draw = () => {
      frame = 0
      const t = performance.now()
      renderMap(ctx, model, viewFor(), c.width, c.height)
      if (import.meta.env.DEV) c.dataset.drawMs = (performance.now() - t).toFixed(1)
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(draw) }
    redraw.current = schedule

    const resize = () => {
      const r = c.getBoundingClientRect()
      c.width = Math.max(1, Math.round(r.width * devicePixelRatio))
      c.height = Math.max(1, Math.round(r.height * devicePixelRatio))
      schedule()
    }
    const ro = new ResizeObserver(resize)
    ro.observe(c)
    resize()
    void fontsReady.then(schedule)

    // --- gestures -----------------------------------------------------------
    const toMap = (clientX: number, clientY: number) => {
      const r = c.getBoundingClientRect(), v = viewFor()
      const sx = (clientX - r.left) * devicePixelRatio, sy = (clientY - r.top) * devicePixelRatio
      return { x: (sx - v.ox) / v.scale, y: (sy - v.oy) / v.scale, sx, sy }
    }
    // Zoom so the map point under (clientX, clientY) stays under it.
    const zoomAt = (clientX: number, clientY: number, factor: number) => {
      const before = toMap(clientX, clientY)
      cam.current.zoom = Math.min(MAX_ZOOM, Math.max(1, cam.current.zoom * factor))
      const v = viewFor()
      cam.current.cx += before.x - (before.sx - v.ox) / v.scale
      cam.current.cy += before.y - (before.sy - v.oy) / v.scale
      schedule()
    }

    const pointers = new Map<number, { x: number; y: number }>()
    let pinch = 0
    const onDown = (e: PointerEvent) => {
      c.setPointerCapture(e.pointerId)
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y) }
    }
    const onMove = (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId)
      if (!prev) return
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (pointers.size === 1) {
        const v = viewFor()
        cam.current.cx -= ((e.clientX - prev.x) * devicePixelRatio) / v.scale
        cam.current.cy -= ((e.clientY - prev.y) * devicePixelRatio) / v.scale
        schedule()
      } else if (pointers.size === 2) {
        const [a, b] = [...pointers.values()]
        const d = Math.hypot(a.x - b.x, a.y - b.y)
        if (pinch > 0) zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, d / pinch)
        pinch = d
      }
    }
    const onUp = (e: PointerEvent) => { pointers.delete(e.pointerId); pinch = 0 }
    const onWheel = (e: WheelEvent) => { e.preventDefault(); zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015)) }
    const onDouble = (e: MouseEvent) => zoomAt(e.clientX, e.clientY, 2)
    c.addEventListener('pointerdown', onDown)
    c.addEventListener('pointermove', onMove)
    c.addEventListener('pointerup', onUp)
    c.addEventListener('pointercancel', onUp)
    c.addEventListener('wheel', onWheel, { passive: false })
    c.addEventListener('dblclick', onDouble)
    return () => {
      ro.disconnect()
      cancelAnimationFrame(frame)
      c.removeEventListener('pointerdown', onDown)
      c.removeEventListener('pointermove', onMove)
      c.removeEventListener('pointerup', onUp)
      c.removeEventListener('pointercancel', onUp)
      c.removeEventListener('wheel', onWheel)
      c.removeEventListener('dblclick', onDouble)
    }
  }, [model, insets])

  return (
    <canvas
      ref={canvas}
      role="img"
      aria-label={`Map of ${island.settlements.islandName}: ${island.settlements.settlements.length} settlements. Drag to pan, scroll or pinch to zoom.`}
      style={{ width: '100%', height: '100%', display: 'block', touchAction: 'none', cursor: 'grab' }}
    />
  )
}
