import { useEffect, useRef, useState } from 'react'
import { BIOME_NAMES, type Biome } from '../gen/biomes'
import type { Island } from '../gen/island'
import { renderMap, type View } from '../render2d/draw'
import { fontsReady } from '../render2d/exportPng'
import type { MapModel } from '../render2d/model'

const MAX_ZOOM = 12
const PAN_STEP = 0.15 // share of the visible map one arrow press moves
const ZOOM_STEP = 1.4

/** What a click on a named place shows. */
interface Info { name: string; kind: string; lines: string[]; x: number; y: number; model: MapModel }

const KIND_LABEL = { capital: 'Capital', town: 'Town', village: 'Village', peak: 'Peak', lake: 'Lake', river: 'River mouth' }

/** The named place nearest map point (x, y), if one is within `reach` map units. */
function placeAt(island: Island, x: number, y: number, reach: number): Omit<Info, 'x' | 'y' | 'model'> | null {
  const { mesh, land, water, climate, params, settlements } = island
  const places = [...settlements.settlements, ...settlements.features]
  let best = null, bestD = reach
  for (const p of places) {
    const d = Math.hypot(mesh.points[2 * p.cell] - x, mesh.points[2 * p.cell + 1] - y)
    if (d < bestD) { best = p; bestD = d }
  }
  if (!best) return null
  const c = best.cell
  const h = Math.max(0, (water.filled[c] - params.seaLevel) / (1 - params.seaLevel))
  const lines = [`Elevation ${Math.round((h * 2400) / 10) * 10} m`, BIOME_NAMES[climate.biome[c] as Biome]]
  if (land.coastDistance[c] === 1 && best.kind !== 'river') lines.push('On the coast')
  return { name: best.name, kind: KIND_LABEL[best.kind], lines }
}

/**
 * The drawn map with pan (drag) and zoom (wheel, pinch, double-click).
 * Zoom and pan live in a ref, not React state: they change every frame
 * during a gesture and only the canvas needs to know.
 */
/** Screen space (CSS px) covered by floating controls; the map fits in what is left. */
export interface Insets { top: number; bottom: number; side: number }
const NO_INSETS: Insets = { top: 0, bottom: 0, side: 0 }

export function MapView({ model, insets = NO_INSETS, ink = false }: { model: MapModel; insets?: Insets; ink?: boolean }) {
  const { island } = model
  const canvas = useRef<HTMLCanvasElement>(null)
  const cam = useRef({ zoom: 1, cx: island.mesh.width / 2, cy: island.mesh.height / 2 })
  const redraw = useRef<() => void>(() => {})
  const [info, setInfo] = useState<Info | null>(null)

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
      return { scale, ox: midX - cam.current.cx * scale, oy: midY - cam.current.cy * scale, labelScale: d * zoom ** 0.35, detail: zoom, ink }
    }
    const draw = () => {
      frame = 0
      const t = performance.now()
      renderMap(ctx, model, viewFor(), c.width, c.height)
      if (import.meta.env.DEV) c.dataset.drawMs = (performance.now() - t).toFixed(1)
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(draw) }
    const moved = () => { setInfo(null); schedule() }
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
      moved()
    }

    const pointers = new Map<number, { x: number; y: number }>()
    let pinch = 0
    let press: { x: number; y: number } | null = null // a press that has not moved yet may be a click
    const onDown = (e: PointerEvent) => {
      c.setPointerCapture(e.pointerId)
      press = pointers.size === 0 ? { x: e.clientX, y: e.clientY } : null
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y) }
    }
    const onMove = (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId)
      if (!prev) return
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 4) press = null
      if (press) return
      if (pointers.size === 1) {
        const v = viewFor()
        cam.current.cx -= ((e.clientX - prev.x) * devicePixelRatio) / v.scale
        cam.current.cy -= ((e.clientY - prev.y) * devicePixelRatio) / v.scale
        moved()
      } else if (pointers.size === 2) {
        const [a, b] = [...pointers.values()]
        const d = Math.hypot(a.x - b.x, a.y - b.y)
        if (pinch > 0) zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, d / pinch)
        pinch = d
      }
    }
    const onUp = (e: PointerEvent) => {
      pointers.delete(e.pointerId); pinch = 0
      if (!press || e.type !== 'pointerup') return
      press = null
      const p = toMap(e.clientX, e.clientY), v = viewFor()
      const r = c.getBoundingClientRect()
      const found = placeAt(model.island, p.x, p.y, (22 * devicePixelRatio) / v.scale)
      setInfo(found && { ...found, x: e.clientX - r.left, y: e.clientY - r.top, model })
    }
    // Keyboard: arrows pan, + and - zoom about the centre.
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === 'Escape') { setInfo(null); return }
      if ((e.target as HTMLElement).matches('input, textarea, select') || document.querySelector('dialog.gallery[open]')) return
      const v = viewFor()
      const stepX = (c.width * PAN_STEP) / v.scale, stepY = (c.height * PAN_STEP) / v.scale
      const r = c.getBoundingClientRect()
      const k = e.key
      if (k === 'ArrowLeft') cam.current.cx -= stepX
      else if (k === 'ArrowRight') cam.current.cx += stepX
      else if (k === 'ArrowUp') cam.current.cy -= stepY
      else if (k === 'ArrowDown') cam.current.cy += stepY
      else if (k === '+' || k === '=') return zoomAt(r.left + r.width / 2, r.top + r.height / 2, ZOOM_STEP)
      else if (k === '-' || k === '_') return zoomAt(r.left + r.width / 2, r.top + r.height / 2, 1 / ZOOM_STEP)
      else return
      e.preventDefault()
      moved()
    }
    addEventListener('keydown', onKey)
    const onWheel = (e: WheelEvent) => { e.preventDefault(); zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015)) }
    const onDouble = (e: MouseEvent) => zoomAt(e.clientX, e.clientY, 2)
    c.addEventListener('pointerdown', onDown)
    c.addEventListener('pointermove', onMove)
    c.addEventListener('pointerup', onUp)
    c.addEventListener('pointercancel', onUp)
    c.addEventListener('wheel', onWheel, { passive: false })
    c.addEventListener('dblclick', onDouble)
    return () => {
      removeEventListener('keydown', onKey)
      ro.disconnect()
      cancelAnimationFrame(frame)
      c.removeEventListener('pointerdown', onDown)
      c.removeEventListener('pointermove', onMove)
      c.removeEventListener('pointerup', onUp)
      c.removeEventListener('pointercancel', onUp)
      c.removeEventListener('wheel', onWheel)
      c.removeEventListener('dblclick', onDouble)
    }
  }, [model, insets, ink])

  return (
    <>
    <canvas
      ref={canvas}
      role="img"
      aria-label={`Map of ${island.settlements.islandName}: ${island.settlements.settlements.length} settlements. Drag to pan, scroll or pinch to zoom.`}
      className={ink ? 'map-canvas ink' : 'map-canvas'}
    />
    {info?.model === model && (
      <div className="place-card" role="dialog" aria-label={info.name} style={{ left: info.x, top: info.y }}>
        <p className="place-name">{info.name}</p>
        <p className="place-kind">{info.kind}</p>
        {info.lines.map((l) => <p key={l}>{l}</p>)}
      </div>
    )}
    </>
  )
}
