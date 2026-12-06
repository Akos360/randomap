import { useEffect, useMemo, useRef } from 'react'
import type { Island } from '../gen/island'
import { renderMap, type View } from '../render2d/draw'
import { fontsReady } from '../render2d/exportPng'
import { buildMapModel, type MapModel } from '../render2d/model'

const MAX_ZOOM = 8

/**
 * The drawn map with pan (drag) and zoom (wheel, pinch, double-click).
 * Zoom and pan live in a ref, not React state: they change every frame
 * during a gesture and only the canvas needs to know.
 */
export function MapView({ island, onModel }: { island: Island; onModel?: (m: MapModel) => void }) {
  const model = useMemo(() => buildMapModel(island), [island])
  const canvas = useRef<HTMLCanvasElement>(null)
  const cam = useRef({ zoom: 1, cx: island.mesh.width / 2, cy: island.mesh.height / 2 })
  const redraw = useRef<() => void>(() => {})

  useEffect(() => { onModel?.(model) }, [model, onModel])

  useEffect(() => {
    const c = canvas.current!
    const ctx = c.getContext('2d')!
    const mapW = model.island.mesh.width
    let frame = 0

    const viewFor = (): View => {
      const w = c.width, h = c.height
      const fit = Math.min(w, h) / mapW
      const { zoom } = cam.current
      const scale = fit * zoom
      // keep the visible window inside the map
      const half = Math.min(w, h) / 2 / scale
      cam.current.cx = Math.min(mapW - half, Math.max(half, cam.current.cx))
      cam.current.cy = Math.min(mapW - half, Math.max(half, cam.current.cy))
      return { scale, ox: w / 2 - cam.current.cx * scale, oy: h / 2 - cam.current.cy * scale, labelScale: devicePixelRatio * zoom ** 0.35 }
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
  }, [model])

  return (
    <canvas
      ref={canvas}
      role="img"
      aria-label={`Map of ${island.settlements.islandName}: ${island.settlements.settlements.length} settlements. Drag to pan, scroll or pinch to zoom.`}
      style={{ width: '100%', height: '100%', display: 'block', touchAction: 'none', cursor: 'grab' }}
    />
  )
}
