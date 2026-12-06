// Draws the map: parchment, sea with coastal ripple lines, watercolour land,
// inked coast, rivers, roads, mountains, trees, towns, labels, compass rose,
// scale bar and frame. Terrain is drawn in map units (it zooms with the map);
// labels and town markers keep a constant on-screen size so they stay readable.
import type { Settlement } from '../gen/settlements'
import { tracePath, type Line } from './geometry'
import { placeLabels, type Box, type LabelRequest } from './labels'
import { MarkKind, PALETTE, TreeKind, type MapModel } from './model'
import { paperTexture } from './paper'

export interface View {
  /** Screen pixels per map unit. */
  scale: number
  /** Screen position (px) of map point (0, 0). */
  ox: number
  oy: number
  /**
   * Size multiplier for labels and markers, which are specified in CSS
   * pixels: device pixel ratio, grown gently with zoom.
   */
  labelScale: number
  /**
   * Level of detail, the zoom factor (1 = whole map on screen). Contours,
   * streams, hills, dense forest and ground marks fade in as it grows.
   */
  detail: number
  /**
   * Ink-on-dark style: the canvas is shown through a CSS invert filter, so
   * the table around the sheet is pre-inverted to come out dark again.
   */
  ink?: boolean
}

/** 0 below `from`, 1 above `to`, linear between. */
const fade = (detail: number, from: number, to: number) => Math.max(0, Math.min(1, (detail - from) / (to - from)))
const BACKDROP = '#0f1316'
const INK_BACKDROP = '#f0ece9' // BACKDROP inverted
/** CSS/canvas filter that turns the parchment map into light ink on dark paper. */
export const INK_FILTER = 'invert(1) hue-rotate(180deg)'

export const FONTS = {
  title: '"IM Fell English SC", Georgia, serif',
  label: '"IM Fell English", Georgia, serif',
}

const FRAME = 14 // map units from the edge to the inner frame line

export function renderMap(ctx: CanvasRenderingContext2D, model: MapModel, view: View, width: number, height: number) {
  const { island } = model
  const { mesh } = island
  const u = view.labelScale / view.scale // map units per (scaled) CSS pixel of label size

  // Labels and symbols only need to cover the visible part of the map.
  const visible = { x0: -view.ox / view.scale, y0: -view.oy / view.scale, x1: (width - view.ox) / view.scale, y1: (height - view.oy) / view.scale }
  const sheet = { x: view.ox, y: view.oy, w: mesh.width * view.scale, h: mesh.height * view.scale }

  ctx.save()
  ctx.fillStyle = view.ink ? INK_BACKDROP : BACKDROP
  ctx.fillRect(0, 0, width, height)
  // the map as a sheet lying on a dark table
  ctx.save()
  ctx.shadowColor = view.ink ? 'rgba(255, 255, 255, 0.65)' : 'rgba(0, 0, 0, 0.65)'
  ctx.shadowBlur = 40 * view.labelScale
  ctx.shadowOffsetY = 8 * view.labelScale
  ctx.fillStyle = PALETTE.paper
  ctx.fillRect(sheet.x, sheet.y, sheet.w, sheet.h)
  ctx.restore()
  ctx.translate(view.ox, view.oy)
  ctx.scale(view.scale, view.scale)
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'

  // 1. Sea and land colour (the soft tint layer covers the whole map).
  ctx.save()
  ctx.beginPath(); ctx.rect(0, 0, mesh.width, mesh.height); ctx.clip()
  if (model.tint) {
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(model.tint, 0, 0, mesh.width, mesh.height)
  }

  // 2. Ripple lines following the coast out to sea: wide ink strokes, each
  //    covered by a slightly narrower sea-coloured stroke, leaving thin rings.
  const coastPath = new Path2D()
  for (const loop of model.coast) {
    const p = new Path2D()
    p.moveTo(loop[0], loop[1])
    for (let i = 2; i < loop.length; i += 2) p.lineTo(loop[i], loop[i + 1])
    p.closePath()
    coastPath.addPath(p)
  }
  for (const [w, alpha] of [[34, 0.14], [22, 0.2], [12, 0.3]] as const) {
    ctx.lineWidth = w
    ctx.strokeStyle = `rgba(59, 46, 33, ${alpha})`
    ctx.stroke(coastPath)
    ctx.lineWidth = w - 1.1
    ctx.strokeStyle = `rgb(${PALETTE.seaNear.join(',')})`
    ctx.globalAlpha = 0.92
    ctx.stroke(coastPath)
    ctx.globalAlpha = 1
  }

  // 3. Land on top of the ripples: the tint again, clipped to the coastline.
  ctx.save()
  ctx.clip(coastPath)
  if (model.tint) ctx.drawImage(model.tint, 0, 0, mesh.width, mesh.height)
  // shallow-water glow just inside the coast is lost under the clip; add a
  // soft inner edge so the land reads as raised
  ctx.lineWidth = 6
  ctx.strokeStyle = 'rgba(255, 248, 228, 0.35)'
  ctx.stroke(coastPath)
  ctx.restore()

  // 3b. Contour lines on land, fading in with zoom (index contours first).
  const cIndex = 0.3 * fade(view.detail, 1, 1.7), cMinor = 0.26 * fade(view.detail, 1.4, 2.3)
  if (cIndex > 0 || cMinor > 0) {
    ctx.save()
    ctx.clip(coastPath)
    for (const c of model.contours) {
      const a = c.index ? cIndex : cMinor
      if (a <= 0) continue
      ctx.strokeStyle = `rgba(88, 62, 38, ${a})`
      ctx.lineWidth = c.index ? 0.75 : 0.42
      ctx.beginPath(); tracePath(ctx, c.line, true); ctx.stroke()
    }
    ctx.restore()
  }

  // 4. Lakes.
  ctx.fillStyle = `rgb(${PALETTE.lake.join(',')})`
  ctx.strokeStyle = PALETTE.ink
  ctx.lineWidth = 0.9
  for (const loop of model.lakes) {
    ctx.beginPath(); tracePath(ctx, loop, true); ctx.fill(); ctx.stroke()
  }

  // 5. Coastline ink.
  ctx.strokeStyle = PALETTE.ink
  ctx.lineWidth = 1.5
  ctx.stroke(coastPath)

  // 6. Streams (close up), then rivers: short segments so the width can grow downstream.
  ctx.strokeStyle = PALETTE.river
  const streamAlpha = fade(view.detail, 1.5, 2.4)
  if (streamAlpha > 0) {
    ctx.globalAlpha = streamAlpha * 0.9
    for (const r of model.streams) {
      for (let i = 3; i < r.length; i += 3) {
        ctx.lineWidth = (r[i - 1] + r[i + 2]) / 2
        ctx.beginPath(); ctx.moveTo(r[i - 3], r[i - 2]); ctx.lineTo(r[i], r[i + 1]); ctx.stroke()
      }
    }
    ctx.globalAlpha = 1
  }
  for (const r of model.rivers) {
    for (let i = 3; i < r.length; i += 3) {
      ctx.lineWidth = (r[i - 1] + r[i + 2]) / 2
      ctx.beginPath(); ctx.moveTo(r[i - 3], r[i - 2]); ctx.lineTo(r[i], r[i + 1]); ctx.stroke()
    }
  }

  // 7. Roads.
  ctx.strokeStyle = PALETTE.road
  ctx.lineWidth = 1.1
  ctx.setLineDash([4, 2.6])
  for (const road of model.roads) { ctx.beginPath(); tracePath(ctx, road, false); ctx.stroke() }
  ctx.setLineDash([])

  // 8. Ground marks, hills, trees and mountains, culled to the visible area.
  const pad = 30
  const inView = (p: { x: number; y: number }) => p.x > visible.x0 - pad && p.x < visible.x1 + pad && p.y > visible.y0 - pad && p.y < visible.y1 + pad
  const markAlpha = fade(view.detail, 2.8, 4)
  if (markAlpha > 0) drawMarks(ctx, model.marks.filter(inView), markAlpha)
  const hillAlpha = fade(view.detail, 1.3, 2)
  if (hillAlpha > 0) { ctx.globalAlpha = hillAlpha; drawHills(ctx, model.hills.filter(inView)); ctx.globalAlpha = 1 }
  drawTrees(ctx, model.trees.filter(inView), fade(view.detail, 2, 2.9))
  drawMountains(ctx, model.mountains.filter(inView))
  ctx.restore() // end map clip

  // 9. Frame, compass, scale bar, title.
  drawFrame(ctx, mesh.width, mesh.height)
  drawCompass(ctx, model.compass.x, model.compass.y, 42)
  drawScaleBar(ctx, model.compass.x < 500 ? mesh.width - 215 : 60, mesh.height - 48)
  const titleBox = drawTitle(ctx, island.settlements.islandName, mesh.width / 2, 58)

  // 10. Towns and labels at constant screen size.
  // Labels must fit in the visible part of the map, not just the map.
  drawSettlementsAndLabels(ctx, model, u, titleBox, visible)

  ctx.restore()

  // 11. Paper texture and vignette on the sheet only, in screen space.
  ctx.save()
  ctx.beginPath(); ctx.rect(sheet.x, sheet.y, sheet.w, sheet.h); ctx.clip()
  ctx.globalCompositeOperation = 'multiply'
  const pattern = ctx.createPattern(paperTexture(), 'repeat')
  if (pattern) {
    pattern.setTransform(new DOMMatrix().translate(sheet.x, sheet.y))
    ctx.fillStyle = pattern; ctx.fillRect(sheet.x, sheet.y, sheet.w, sheet.h)
  }
  const cx = sheet.x + sheet.w / 2, cy = sheet.y + sheet.h / 2
  const g = ctx.createRadialGradient(cx, cy, sheet.w * 0.35, cx, cy, sheet.w * 0.75)
  g.addColorStop(0, 'rgba(255,255,255,0)')
  g.addColorStop(1, 'rgba(150,115,70,0.35)')
  ctx.fillStyle = g
  ctx.fillRect(sheet.x, sheet.y, sheet.w, sheet.h)
  ctx.restore()
}

function drawTrees(ctx: CanvasRenderingContext2D, trees: MapModel['trees'], denseAlpha: number) {
  ctx.lineWidth = 0.55
  ctx.strokeStyle = PALETTE.ink
  for (const t of trees) {
    if (t.tier) { if (denseAlpha <= 0) continue; ctx.globalAlpha = denseAlpha; ctx.lineWidth = 0.4 }
    else { ctx.globalAlpha = 1; ctx.lineWidth = 0.55 }
    const s = t.size
    ctx.beginPath()
    if (t.kind === TreeKind.Conifer) {
      ctx.moveTo(t.x, t.y - s * 1.5); ctx.lineTo(t.x + s * 0.6, t.y); ctx.lineTo(t.x - s * 0.6, t.y); ctx.closePath()
      ctx.fillStyle = '#8f9f7c'
    } else {
      ctx.arc(t.x, t.y - s * 0.6, s * (t.kind === TreeKind.Jungle ? 0.75 : 0.62), Math.PI * 0.85, Math.PI * 2.15)
      ctx.closePath()
      ctx.fillStyle = t.kind === TreeKind.Jungle ? '#7f9a6c' : '#9db083'
    }
    ctx.fill(); ctx.stroke()
    ctx.beginPath(); ctx.moveTo(t.x, t.y); ctx.lineTo(t.x, t.y + s * 0.35); ctx.stroke()
  }
  ctx.globalAlpha = 1
}

function drawHills(ctx: CanvasRenderingContext2D, hills: MapModel['hills']) {
  for (const m of hills) {
    const s = m.size, w = s * 1.1
    ctx.beginPath(); ctx.moveTo(m.x - w, m.y); ctx.quadraticCurveTo(m.x, m.y - s * 1.25, m.x + w, m.y); ctx.closePath()
    ctx.fillStyle = '#e3d6b6'
    ctx.fill()
    ctx.strokeStyle = 'rgba(59, 46, 33, 0.45)'
    ctx.lineWidth = 0.4
    ctx.beginPath()
    for (let k = 1; k <= 3; k++) {
      const t = 0.35 + k * 0.17
      const x0 = m.x + w * (2 * t - 1), y0 = m.y - s * 1.25 * 2 * t * (1 - t) * 0.95
      ctx.moveTo(x0, y0); ctx.lineTo(x0 - s * 0.12, m.y - 0.3)
    }
    ctx.stroke()
    ctx.strokeStyle = PALETTE.ink
    ctx.lineWidth = 0.7
    ctx.beginPath(); ctx.moveTo(m.x - w, m.y); ctx.quadraticCurveTo(m.x, m.y - s * 1.25, m.x + w, m.y); ctx.stroke()
  }
}

function drawMarks(ctx: CanvasRenderingContext2D, marks: MapModel['marks'], alpha: number) {
  ctx.strokeStyle = `rgba(59, 46, 33, ${0.5 * alpha})`
  ctx.lineWidth = 0.32
  ctx.beginPath()
  for (const m of marks) {
    const s = m.size, x = m.x, y = m.y
    if (m.kind === MarkKind.Grass) {
      ctx.moveTo(x - s * 0.5, y); ctx.lineTo(x - s * 0.7, y - s * 0.8)
      ctx.moveTo(x, y); ctx.lineTo(x, y - s)
      ctx.moveTo(x + s * 0.5, y); ctx.lineTo(x + s * 0.7, y - s * 0.8)
    } else if (m.kind === MarkKind.Reed) {
      ctx.moveTo(x - s, y); ctx.lineTo(x + s, y)
      for (const dx of [-0.6, 0, 0.6]) { ctx.moveTo(x + dx * s, y); ctx.lineTo(x + dx * s, y - s * (dx ? 0.8 : 1.2)) }
    } else if (m.kind === MarkKind.Dune) {
      ctx.moveTo(x - s * 1.2, y); ctx.quadraticCurveTo(x - s * 0.2, y - s * 0.9, x + s * 1.2, y)
    } else {
      ctx.moveTo(x - s * 0.7, y); ctx.lineTo(x - s * 0.2, y - s * 0.6); ctx.lineTo(x + s * 0.5, y - s * 0.4); ctx.lineTo(x + s * 0.7, y)
    }
  }
  ctx.stroke()
}

function drawMountains(ctx: CanvasRenderingContext2D, mountains: MapModel['mountains']) {
  for (const m of mountains) {
    const s = m.size, w = s * 0.95
    const peakX = m.x + s * 0.08, peakY = m.y - s
    // lit west face
    ctx.beginPath(); ctx.moveTo(m.x - w, m.y); ctx.lineTo(peakX, peakY); ctx.lineTo(m.x + w * 0.15, m.y); ctx.closePath()
    ctx.fillStyle = m.snow ? '#f7f2e6' : '#e6dcc2'
    ctx.fill()
    // shaded east face
    ctx.beginPath(); ctx.moveTo(peakX, peakY); ctx.lineTo(m.x + w, m.y); ctx.lineTo(m.x + w * 0.15, m.y); ctx.closePath()
    ctx.fillStyle = m.snow ? '#d9d6cc' : '#b9a98a'
    ctx.fill()
    // hachure strokes on the shaded side
    ctx.strokeStyle = 'rgba(59, 46, 33, 0.55)'
    ctx.lineWidth = 0.5
    ctx.beginPath()
    for (let k = 1; k <= 4; k++) {
      const t = k / 5
      const x0 = peakX + (m.x + w - peakX) * t, y0 = peakY + (m.y - peakY) * t
      ctx.moveTo(x0, y0); ctx.lineTo(x0 - s * 0.18, m.y - (m.y - y0) * 0.15)
    }
    ctx.stroke()
    // outline
    ctx.strokeStyle = PALETTE.ink
    ctx.lineWidth = 0.9
    ctx.beginPath(); ctx.moveTo(m.x - w, m.y); ctx.lineTo(peakX, peakY); ctx.lineTo(m.x + w, m.y); ctx.stroke()
  }
}

function drawFrame(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.strokeStyle = PALETTE.ink
  ctx.lineWidth = 2.2
  ctx.strokeRect(FRAME, FRAME, w - 2 * FRAME, h - 2 * FRAME)
  ctx.lineWidth = 0.7
  ctx.strokeRect(FRAME + 5, FRAME + 5, w - 2 * FRAME - 10, h - 2 * FRAME - 10)
  // paper outside the frame
  ctx.fillStyle = PALETTE.paper
  ctx.beginPath()
  ctx.rect(-1, -1, w + 2, h + 2)
  ctx.rect(FRAME, FRAME, w - 2 * FRAME, h - 2 * FRAME)
  ctx.fill('evenodd')
  ctx.strokeRect(FRAME, FRAME, w - 2 * FRAME, h - 2 * FRAME)
}

function drawCompass(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.save()
  ctx.translate(x, y)
  ctx.strokeStyle = PALETTE.ink
  ctx.lineWidth = 0.8
  ctx.beginPath(); ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2); ctx.stroke()
  ctx.beginPath(); ctx.arc(0, 0, r * 0.66, 0, Math.PI * 2); ctx.stroke()
  // 16 points: long cardinal, medium intercardinal, short in between
  for (let k = 0; k < 16; k++) {
    const a = (k * Math.PI) / 8 - Math.PI / 2
    const len = k % 4 === 0 ? r : k % 2 === 0 ? r * 0.62 : r * 0.4
    const half = k % 4 === 0 ? r * 0.12 : r * 0.08
    const tipX = Math.cos(a) * len, tipY = Math.sin(a) * len
    const lx = Math.cos(a - Math.PI / 2) * half, ly = Math.sin(a - Math.PI / 2) * half
    // each point is split: one half dark, one half paper
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(tipX, tipY); ctx.lineTo(lx, ly); ctx.closePath()
    ctx.fillStyle = PALETTE.ink; ctx.fill(); ctx.stroke()
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(tipX, tipY); ctx.lineTo(-lx, -ly); ctx.closePath()
    ctx.fillStyle = PALETTE.paper; ctx.fill(); ctx.stroke()
  }
  ctx.fillStyle = PALETTE.ink
  ctx.font = `${r * 0.36}px ${FONTS.title}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.fillText('N', 0, -r - 5)
  ctx.restore()
}

function drawScaleBar(ctx: CanvasRenderingContext2D, x: number, y: number) {
  // 1000 map units = 60 leagues, so 5 leagues = 83.3 units
  const seg = 1000 / 60 * 5 / 2
  ctx.strokeStyle = PALETTE.ink
  ctx.lineWidth = 0.8
  for (let k = 0; k < 4; k++) {
    ctx.fillStyle = k % 2 ? PALETTE.paper : PALETTE.ink
    ctx.fillRect(x + k * seg, y, seg, 5)
    ctx.strokeRect(x + k * seg, y, seg, 5)
  }
  ctx.fillStyle = PALETTE.ink
  ctx.font = `11px ${FONTS.label}`
  ctx.textAlign = 'center'
  ctx.fillText('0', x, y - 4)
  ctx.fillText('5', x + 2 * seg, y - 4)
  ctx.fillText('10 leagues', x + 4 * seg, y - 4)
}

function drawTitle(ctx: CanvasRenderingContext2D, name: string, x: number, y: number): Box {
  ctx.font = `38px ${FONTS.title}`
  const w = ctx.measureText(name).width
  const pad = 26, h = 54
  const x0 = x - w / 2 - pad, y0 = y - h / 2
  // a paper plate with a double rule and notched ends, like a cartouche
  const plate = (inset: number) => {
    const l = x0 + inset, r = x0 + w + 2 * pad - inset, t = y0 + inset, b = y0 + h - inset, n = 10 - inset * 0.5
    ctx.beginPath()
    ctx.moveTo(l + n, t); ctx.lineTo(r - n, t); ctx.lineTo(r, (t + b) / 2); ctx.lineTo(r - n, b)
    ctx.lineTo(l + n, b); ctx.lineTo(l, (t + b) / 2); ctx.closePath()
  }
  plate(0)
  ctx.fillStyle = PALETTE.paper
  ctx.fill()
  ctx.strokeStyle = PALETTE.ink
  ctx.lineWidth = 1.6
  ctx.stroke()
  plate(4)
  ctx.lineWidth = 0.6
  ctx.stroke()
  ctx.fillStyle = PALETTE.ink
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(name, x, y + 2)
  ctx.textBaseline = 'alphabetic'
  return { x0, y0, x1: x0 + w + 2 * pad, y1: y0 + h }
}

const MARKER_PX: Record<Settlement['kind'], number> = { capital: 6.5, town: 4.2, village: 2.4 }

function drawSettlementsAndLabels(ctx: CanvasRenderingContext2D, model: MapModel, u: number, titleBox: Box, visible: Box) {
  const { mesh, settlements } = model.island
  const px = (c: number) => mesh.points[2 * c], py = (c: number) => mesh.points[2 * c + 1]
  const measure = (text: string, font: string, size: number) => {
    ctx.font = `${font.startsWith('italic') ? 'italic ' : ''}${size}px ${font.replace(/^italic /, '')}`
    return ctx.measureText(text).width
  }

  const markers: Box[] = settlements.settlements.map((s) => {
    const r = MARKER_PX[s.kind] * u + 1.5 * u
    return { x0: px(s.cell) - r, y0: py(s.cell) - r, x1: px(s.cell) + r, y1: py(s.cell) + r }
  })
  const edge = 4 * u
  const bounds = {
    x0: Math.max(FRAME + 8, visible.x0 + edge), y0: Math.max(FRAME + 8, visible.y0 + edge),
    x1: Math.min(mesh.width - FRAME - 8, visible.x1 - edge), y1: Math.min(mesh.height - FRAME - 8, visible.y1 - edge),
  }

  const around = (x: number, y: number, r: number, text: string, font: string, size: number) => {
    const w = measure(text, font, size) * u, h = size * u, gap = 4 * u
    return [
      { x: x + r + gap + w / 2, y },
      { x: x - r - gap - w / 2, y },
      { x, y: y - r - gap - h / 2 },
      { x, y: y + r + gap + h / 2 },
    ]
  }

  const sizes = { capital: 17, town: 14, village: 11.5 }
  const fontFor = (kind: Settlement['kind']) => (kind === 'village' ? FONTS.label : FONTS.title)
  const settlementReq = (s: Settlement): LabelRequest => ({
    text: s.name, font: fontFor(s.kind), sizePx: sizes[s.kind],
    spots: around(px(s.cell), py(s.cell), MARKER_PX[s.kind] * u, s.name, fontFor(s.kind), sizes[s.kind]),
  })
  const major: LabelRequest[] = [
    ...settlements.settlements.filter((s) => s.kind !== 'village').map(settlementReq),
    ...settlements.features.filter((f) => f.kind === 'peak').map((f) => ({
      text: f.name, font: `italic ${FONTS.label}`, sizePx: 12,
      spots: [{ x: px(f.cell), y: py(f.cell) + 9 * u + 6 }, { x: px(f.cell), y: py(f.cell) - 28 }],
    })),
    ...settlements.features.filter((f) => f.kind === 'lake').map((f) => ({
      text: f.name, font: `italic ${FONTS.label}`, sizePx: 12,
      spots: [{ x: px(f.cell), y: py(f.cell) }, ...around(px(f.cell), py(f.cell), 8, f.name, `italic ${FONTS.label}`, 12)],
    })),
  ]
  const placed = placeLabels(major, u, measure, [titleBox, ...markers], bounds)
  const taken = [titleBox, ...markers, ...placed.map((p) => p.box)]

  // Curved river names along the river, beside the water.
  const riverDraws: (() => void)[] = []
  for (const f of settlements.features) {
    if (f.kind !== 'river') continue
    const path = model.riverPaths.get(f.cell)
    if (!path) continue
    const draw = layoutOnPath(ctx, f.name, path, 12, u, taken, bounds)
    if (draw) riverDraws.push(draw)
  }

  const villages = placeLabels(settlements.settlements.filter((s) => s.kind === 'village').map(settlementReq), u, measure, taken, bounds)

  // Markers
  for (const s of settlements.settlements) {
    const x = px(s.cell), y = py(s.cell), r = MARKER_PX[s.kind] * u
    ctx.lineWidth = 1.2 * u
    ctx.strokeStyle = PALETTE.ink
    if (s.kind === 'capital') {
      // a small walled town: square with battlements and a flag
      ctx.fillStyle = PALETTE.paper
      ctx.beginPath()
      ctx.rect(x - r, y - r * 0.6, 2 * r, r * 1.4)
      ctx.fill(); ctx.stroke()
      ctx.fillStyle = PALETTE.ink
      for (let k = 0; k < 3; k++) ctx.fillRect(x - r + k * r * 0.8, y - r * 0.95, r * 0.4, r * 0.4)
      ctx.beginPath(); ctx.moveTo(x, y - r * 0.6); ctx.lineTo(x, y - r * 1.9); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(x, y - r * 1.9); ctx.lineTo(x + r * 0.9, y - r * 1.6); ctx.lineTo(x, y - r * 1.3); ctx.fill()
    } else if (s.kind === 'town') {
      ctx.fillStyle = PALETTE.paper
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
      ctx.fillStyle = PALETTE.ink
      ctx.beginPath(); ctx.arc(x, y, r * 0.45, 0, Math.PI * 2); ctx.fill()
    } else {
      ctx.fillStyle = PALETTE.ink
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill()
    }
  }

  // Labels with a paper halo so they read over any terrain.
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  for (const p of [...placed, ...villages]) {
    const italic = p.request.font.startsWith('italic')
    ctx.font = `${italic ? 'italic ' : ''}${p.request.sizePx * u}px ${p.request.font.replace(/^italic /, '')}`
    ctx.lineWidth = 3 * u
    ctx.strokeStyle = 'rgba(240, 230, 205, 0.9)'
    ctx.strokeText(p.request.text, p.x, p.y)
    ctx.fillStyle = italic ? PALETTE.inkSoft : PALETTE.ink
    ctx.fillText(p.request.text, p.x, p.y)
  }
  for (const d of riverDraws) d()
  ctx.textBaseline = 'alphabetic'
}

/**
 * Lay a label along a path, letter by letter, offset to one side. Returns a
 * draw function, or null if it does not fit or would overlap something.
 */
function layoutOnPath(ctx: CanvasRenderingContext2D, text: string, path: Line, sizePx: number, u: number, taken: Box[], bounds: Box): (() => void) | null {
  const font = `italic ${sizePx * u}px ${FONTS.label}`
  ctx.font = font
  // path length table
  const n = path.length / 2
  const dist = [0]
  for (let i = 1; i < n; i++) dist.push(dist[i - 1] + Math.hypot(path[2 * i] - path[2 * i - 2], path[2 * i + 1] - path[2 * i - 1]))
  const total = dist[n - 1]
  const letters = [...text].map((c) => ({ c, w: ctx.measureText(c).width }))
  const textLen = letters.reduce((s, l) => s + l.w, 0) * 1.08
  if (textLen > total * 0.9) return null

  // Read left to right: flip the path if it runs right-to-left overall.
  let pts = path
  if (path[2 * (n - 1)] < path[0]) {
    pts = []
    for (let i = n - 1; i >= 0; i--) pts.push(path[2 * i], path[2 * i + 1])
    for (let i = 1; i < n; i++) dist[i] = dist[i - 1] + Math.hypot(pts[2 * i] - pts[2 * i - 2], pts[2 * i + 1] - pts[2 * i - 1])
  }
  const at = (s: number) => {
    let i = 1
    while (i < n - 1 && dist[i] < s) i++
    const t = (s - dist[i - 1]) / Math.max(1e-9, dist[i] - dist[i - 1])
    const x = pts[2 * i - 2] + (pts[2 * i] - pts[2 * i - 2]) * t
    const y = pts[2 * i - 1] + (pts[2 * i + 1] - pts[2 * i - 1]) * t
    const a = Math.atan2(pts[2 * i + 1] - pts[2 * i - 1], pts[2 * i] - pts[2 * i - 2])
    return { x, y, a }
  }

  const offset = (sizePx * 0.75 + 3) * u
  const tryAt = (start: number) => {
    let s = start
    const glyphs: { c: string; x: number; y: number; a: number }[] = []
    const boxes: Box[] = []
    for (const l of letters) {
      const p = at(s + l.w / 2)
      const x = p.x + Math.sin(p.a) * offset, y = p.y - Math.cos(p.a) * offset
      glyphs.push({ c: l.c, x, y, a: p.a })
      const r = sizePx * u * 0.55
      boxes.push({ x0: x - r, y0: y - r, x1: x + r, y1: y + r })
      s += l.w * 1.08
    }
    // Letters on a sharp bend crash into each other: require a gentle curve.
    for (let i = 1; i < glyphs.length; i++) {
      let d = Math.abs(glyphs[i].a - glyphs[i - 1].a)
      if (d > Math.PI) d = 2 * Math.PI - d
      if (d > 0.35) return null
    }
    let turn = Math.abs(glyphs[glyphs.length - 1].a - glyphs[0].a)
    if (turn > Math.PI) turn = 2 * Math.PI - turn
    if (turn > 1) return null
    const hit = boxes.some((b) => b.x0 < bounds.x0 || b.x1 > bounds.x1 || b.y0 < bounds.y0 || b.y1 > bounds.y1 ||
      taken.some((t) => b.x0 < t.x1 && t.x0 < b.x1 && b.y0 < t.y1 && t.y0 < b.y1))
    return hit ? null : { glyphs, boxes }
  }
  // Centre first, then slide along the river.
  let fit: ReturnType<typeof tryAt> = null
  const slack = total - textLen
  for (const t of [0.5, 0.3, 0.7, 0.15, 0.85, 0.05, 0.95]) if ((fit = tryAt(slack * t))) break
  if (!fit) return null
  const { glyphs, boxes } = fit
  taken.push(...boxes)
  return () => {
    ctx.font = font
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    for (const g of glyphs) {
      ctx.save()
      ctx.translate(g.x, g.y)
      ctx.rotate(g.a)
      ctx.lineWidth = 3 * u
      ctx.strokeStyle = 'rgba(240, 230, 205, 0.85)'
      ctx.strokeText(g.c, 0, 0)
      ctx.fillStyle = PALETTE.river
      ctx.fillText(g.c, 0, 0)
      ctx.restore()
    }
  }
}

/**
 * Texture for the 3D terrain: the map's colours, lakes, rivers and
 * roads, but no coast ink, symbols or labels: in 3D the waterline, the
 * relief and the floating names do that job.
 */
export function renderTerrainTexture(model: MapModel, size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const { mesh } = model.island
  const s = size / mesh.width
  ctx.scale(s, s)
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  const colour = model.tintFlat ?? model.tint
  if (colour) {
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(colour, 0, 0, mesh.width, mesh.height)
  }
  ctx.fillStyle = `rgb(${PALETTE.lake.join(',')})`
  for (const loop of model.lakes) { ctx.beginPath(); tracePath(ctx, loop, true); ctx.fill() }
  ctx.strokeStyle = PALETTE.river
  for (const r of [...model.streams, ...model.rivers]) {
    for (let i = 3; i < r.length; i += 3) {
      ctx.lineWidth = (r[i - 1] + r[i + 2]) / 2
      ctx.beginPath(); ctx.moveTo(r[i - 3], r[i - 2]); ctx.lineTo(r[i], r[i + 1]); ctx.stroke()
    }
  }
  ctx.strokeStyle = PALETTE.road
  ctx.lineWidth = 0.7
  ctx.setLineDash([2.6, 1.8])
  for (const road of model.roads) { ctx.beginPath(); tracePath(ctx, road, false); ctx.stroke() }
  return canvas
}
