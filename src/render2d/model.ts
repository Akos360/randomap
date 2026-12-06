// Everything the drawn map needs that depends only on the island, computed
// once per island: outlines, river and road lines, symbol positions and a
// soft colour layer. Drawing (draw.ts) then only depends on zoom and pan.
import { createNoise2D } from 'simplex-noise'
import { Biome } from '../gen/biomes'
import type { Island } from '../gen/island'
import { rngFromSeed } from '../gen/random'
import { boundaryLoops, chaikin, densify, wobble, type Line } from './geometry'

export interface Mountain { x: number; y: number; size: number; snow: boolean }
export const TreeKind = { Broadleaf: 0, Conifer: 1, Jungle: 2 } as const
/** tier 0 is always drawn; tier 1 fills the forest in when zoomed in. */
export interface Tree { x: number; y: number; kind: number; size: number; tier: number }
/** A canvas on the page, or an OffscreenCanvas / ImageBitmap from the worker. */
export type TintImage = HTMLCanvasElement | OffscreenCanvas | ImageBitmap

function makeCanvas(w: number, h: number): HTMLCanvasElement | OffscreenCanvas | null {
  if (typeof document !== 'undefined') return Object.assign(document.createElement('canvas'), { width: w, height: h })
  return typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : null
}
type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

export const MarkKind = { Grass: 0, Reed: 1, Dune: 2, Rock: 3 } as const
/** Small ground marks that only appear close up. */
export interface Mark { x: number; y: number; kind: number; size: number }
export interface Contour { line: Line; index: boolean }
/** River as flat triples: x, y, width. */
export type RiverLine = number[]

export interface MapModel {
  island: Island
  coast: Line[]
  lakes: Line[]
  rivers: RiverLine[]
  /** Smaller streams, shown when zoomed in. */
  streams: RiverLine[]
  /** Elevation contour lines; every third is an index contour. */
  contours: Contour[]
  roads: Line[]
  mountains: Mountain[]
  trees: Tree[]
  /** Low rounded hills, shown when zoomed in. */
  hills: Mountain[]
  marks: Mark[]
  /** Upstream path from each named river's mouth (for curved labels), keyed by mouth cell. */
  riverPaths: Map<number, Line>
  /** Centre of the sea corner for the compass rose. */
  compass: { x: number; y: number }
  /** Soft colour layer (biome tints with hill shading), drawn scaled over the whole map. */
  tint: TintImage | null
  /** The same colours without shading, for the lit 3D terrain. */
  tintFlat: TintImage | null
}

// Muted watercolour tints, chosen to sit on parchment.
export const PALETTE = {
  paper: '#ecdfc3',
  ink: '#3b2e21',
  inkSoft: '#6a5641',
  river: '#4f7590',
  road: '#7b5636',
  seaNear: [186, 201, 190],
  seaFar: [160, 180, 177],
  lake: [168, 192, 193],
  biome: {
    [Biome.Beach]: [229, 214, 168],
    [Biome.Marsh]: [182, 191, 152],
    [Biome.Desert]: [226, 206, 156],
    [Biome.Grassland]: [212, 208, 156],
    [Biome.Shrubland]: [205, 192, 145],
    [Biome.Forest]: [172, 185, 135],
    [Biome.Rainforest]: [148, 171, 122],
    [Biome.Taiga]: [168, 178, 150],
    [Biome.Tundra]: [204, 201, 178],
    [Biome.Rock]: [186, 174, 154],
    [Biome.Snow]: [244, 239, 227],
  } as Record<number, number[]>,
}

/** preview skips the close-up layers (contours, streams, hills, marks, dense forest) for speed. */
export function buildMapModel(island: Island, preview = false): MapModel {
  const { mesh, land, water, climate, settlements, params } = island
  const { count, points, neighborStart, neighbors } = mesh
  const rng = rngFromSeed(`${island.seed}:map`)
  const noise = createNoise2D(rng)
  const px = (c: number) => points[2 * c], py = (c: number) => points[2 * c + 1]
  const isRiver = (i: number) => !land.ocean[i] && !water.lake[i] && water.flow[i] >= water.riverThreshold
  const height = (i: number) => Math.max(0, (water.filled[i] - params.seaLevel) / (1 - params.seaLevel))

  // --- Outlines ------------------------------------------------------------
  const ink = (loop: Line, amp: number) => wobble(chaikin(densify(chaikin(loop, 1, true), 4, true), 1, true), noise, amp, 0.05)
  const coast = boundaryLoops(mesh, (i) => !land.ocean[i]).map((l) => ink(l, 1.6))
  const lakes = boundaryLoops(mesh, (i) => water.lake[i] === 1).map((l) => ink(l, 0.9))

  // --- Rivers ----------------------------------------------------------------
  // Chains run from each source downhill until they reach the sea, a lake or
  // a river already drawn (where they join it).
  const widthOf = (i: number) => Math.min(4.5, 0.45 + 0.85 * Math.sqrt(water.flow[i] / water.riverThreshold))
  const hasUpstream = new Uint8Array(count)
  for (let i = 0; i < count; i++) if (isRiver(i) && water.downslope[i] >= 0 && isRiver(water.downslope[i])) hasUpstream[water.downslope[i]] = 1
  const sources = []
  for (let i = 0; i < count; i++) if (isRiver(i) && !hasUpstream[i]) sources.push(i)
  sources.sort((a, b) => water.flow[b] - water.flow[a] || a - b)
  const visited = new Uint8Array(count)
  const rivers = chains(sources, isRiver, widthOf)
  // Streams: smaller flows, ending where they meet a river.
  const isStream = (i: number) => !land.ocean[i] && !water.lake[i] && water.flow[i] >= water.riverThreshold * 0.3
  const streamWidth = (i: number) => Math.min(0.75, 0.22 + 0.3 * Math.sqrt(water.flow[i] / (water.riverThreshold * 0.3)))
  const streamUp = new Uint8Array(count)
  for (let i = 0; i < count; i++) if (isStream(i) && water.downslope[i] >= 0 && isStream(water.downslope[i])) streamUp[water.downslope[i]] = 1
  const streamSources = []
  for (let i = 0; i < count; i++) if (isStream(i) && !isRiver(i) && !streamUp[i]) streamSources.push(i)
  const streams = preview ? [] : chains(streamSources, isStream, streamWidth)

  function chains(starts: number[], isR: (i: number) => boolean, widthOf: (i: number) => number): RiverLine[] {
  const out: RiverLine[] = []
  for (const s of starts) {
    const line: number[] = [px(s), py(s), 0.3] // taper in from nothing
    let c = s
    for (;;) {
      visited[c] = 1
      const d = water.downslope[c]
      if (d < 0) break
      if (!isR(d)) {
        // into the sea or a lake: stop halfway, at the shore
        line.push((px(c) + px(d)) / 2, (py(c) + py(d)) / 2, widthOf(c))
        break
      }
      line.push(px(d), py(d), widthOf(d))
      if (visited[d]) break // joined an existing river
      c = d
    }
    if (line.length >= 9) out.push(chaikin(line, 2, false, 3))
  }
  return out
  }

  // Paths for curved river names: from the mouth, walk upstream along the
  // biggest tributary.
  const riverPaths = new Map<number, Line>()
  for (const f of settlements.features) {
    if (f.kind !== 'river') continue
    const path: number[] = []
    let c = f.cell
    for (let steps = 0; steps < 40 && c >= 0; steps++) {
      path.push(px(c), py(c))
      let up = -1
      for (let k = neighborStart[c]; k < neighborStart[c + 1]; k++) {
        const j = neighbors[k]
        if (water.downslope[j] === c && isRiver(j) && (up < 0 || water.flow[j] > water.flow[up])) up = j
      }
      c = up
    }
    if (path.length >= 8) riverPaths.set(f.cell, chaikin(path, 3, false))
  }

  // --- Roads -----------------------------------------------------------------
  const roads = settlements.roads.map((r) => wobble(chaikin(r.flatMap((c) => [px(c), py(c)]), 2, false), noise, 0.8, 0.08))

  // --- Contours ------------------------------------------------------------
  const contours: Contour[] = []
  for (let level = 1; level <= (preview ? 0 : 9); level++) {
    const L = level / 10
    for (const loop of boundaryLoops(mesh, (i) => !land.ocean[i] && !water.lake[i] && height(i) >= L)) {
      if (loop.length < 16) continue
      contours.push({ line: wobble(chaikin(loop, 2, true), noise, 0.6, 0.07), index: level % 3 === 0 })
    }
  }

  // --- Symbols ---------------------------------------------------------------
  const busy = new Uint8Array(count) // cells where symbols would clutter: roads, towns, rivers
  for (const r of settlements.roads) for (const c of r) busy[c] = 1
  for (const s of settlements.settlements) {
    busy[s.cell] = 1
    for (let k = neighborStart[s.cell]; k < neighborStart[s.cell + 1]; k++) busy[neighbors[k]] = 1
  }
  for (let i = 0; i < count; i++) if (isRiver(i)) busy[i] = 1

  const spaced = <T extends { x: number; y: number }>(items: T[], minDist: (a: T) => number) => {
    const kept: T[] = []
    const cell = 12, grid = new Map<number, T[]>()
    const key = (gx: number, gy: number) => gy * 1000 + gx
    for (const it of items) {
      const r = minDist(it), gx = Math.floor(it.x / cell), gy = Math.floor(it.y / cell), reach = Math.ceil(r / cell) + 1
      let ok = true
      for (let y = gy - reach; y <= gy + reach && ok; y++) {
        for (let x = gx - reach; x <= gx + reach && ok; x++) {
          for (const o of grid.get(key(x, y)) ?? []) if (Math.hypot(o.x - it.x, o.y - it.y) < Math.max(r, minDist(o))) { ok = false; break }
        }
      }
      if (!ok) continue
      kept.push(it)
      const k = key(gx, gy)
      if (!grid.has(k)) grid.set(k, [])
      grid.get(k)!.push(it)
    }
    return kept
  }

  // Mountain symbols are tall, so keep them two cells clear of any water or
  // road: otherwise their outlines cover rivers and lake shores.
  const nearWater = new Uint8Array(count)
  for (let i = 0; i < count; i++) if (busy[i] || water.lake[i] || land.ocean[i]) nearWater[i] = 1
  for (let ring = 0; ring < 2; ring++) {
    const prev = nearWater.slice()
    for (let i = 0; i < count; i++) {
      if (prev[i]) continue
      for (let k = neighborStart[i]; k < neighborStart[i + 1]; k++) if (prev[neighbors[k]]) { nearWater[i] = 1; break }
    }
  }
  const mountainCandidates: Mountain[] = []
  for (let i = 0; i < count; i++) {
    const h = height(i)
    if (nearWater[i] || h < 0.5) continue
    mountainCandidates.push({ x: px(i) + (rng() - 0.5) * 5, y: py(i) + (rng() - 0.5) * 5, size: (8 + 12 * h) * (0.85 + rng() * 0.3), snow: climate.biome[i] === Biome.Snow })
  }
  mountainCandidates.sort((a, b) => b.size - a.size)
  // Draw back to front (top of the map first) so lower peaks overlap higher ones correctly.
  const mountains = spaced(mountainCandidates, (m) => m.size * 1.45).sort((a, b) => a.y - b.y)

  const treeCandidates: Tree[] = []
  for (let i = 0; i < count; i++) {
    if (busy[i] || height(i) >= 0.42) continue
    const b = climate.biome[i]
    const kind = b === Biome.Forest ? TreeKind.Broadleaf : b === Biome.Taiga ? TreeKind.Conifer : b === Biome.Rainforest ? TreeKind.Jungle : -1
    if (kind < 0) continue
    for (let t = 0; t < 2; t++) treeCandidates.push({ x: px(i) + (rng() - 0.5) * 9, y: py(i) + (rng() - 0.5) * 9, kind, size: 3.2 + rng() * 1.6, tier: 0 })
  }
  const trees0 = spaced(treeCandidates, () => 6.5)
  // Dense fill between the tier-0 trees (kept first, so they win every overlap).
  const fill: Tree[] = []
  for (const t of preview ? [] : treeCandidates) {
    for (let k = 0; k < 3; k++) fill.push({ x: t.x + (rng() - 0.5) * 8, y: t.y + (rng() - 0.5) * 8, kind: t.kind, size: 2.1 + rng() * 1.1, tier: 1 })
  }
  const trees = spaced([...trees0, ...fill], (t) => (t.tier ? 3.3 : 6.5)).sort((a, b) => a.y - b.y)

  const forested = (b: number) => b === Biome.Forest || b === Biome.Taiga || b === Biome.Rainforest
  const hillCandidates: Mountain[] = []
  for (let i = 0; i < (preview ? 0 : count); i++) {
    const h = height(i)
    if (nearWater[i] || h < 0.26 || h >= 0.5 || forested(climate.biome[i])) continue
    hillCandidates.push({ x: px(i) + (rng() - 0.5) * 6, y: py(i) + (rng() - 0.5) * 6, size: (4.5 + 7 * h) * (0.85 + rng() * 0.3), snow: false })
  }
  const hills = spaced([...mountains, ...hillCandidates.sort((a, b) => b.size - a.size)], (m) => m.size * 1.7)
    .filter((m) => !mountains.includes(m)).sort((a, b) => a.y - b.y)

  const markCandidates: Mark[] = []
  for (let i = 0; i < (preview ? 0 : count); i++) {
    // below hill height, so marks never sit under hill or mountain symbols
    if (busy[i] || land.ocean[i] || water.lake[i] || height(i) >= 0.26) continue
    const b = climate.biome[i]
    const kind = b === Biome.Grassland || b === Biome.Shrubland ? MarkKind.Grass : b === Biome.Marsh ? MarkKind.Reed
      : b === Biome.Desert ? MarkKind.Dune : b === Biome.Tundra || b === Biome.Rock ? MarkKind.Rock : -1
    if (kind < 0) continue
    for (let t = 0; t < 2; t++) markCandidates.push({ x: px(i) + (rng() - 0.5) * 8, y: py(i) + (rng() - 0.5) * 8, kind, size: 1.6 + rng() * 1.2 })
  }
  const marks = spaced(markCandidates, () => 4.5)

  // --- Compass: the corner with the least land ----------------------------------
  const corners = [{ x: 115, y: 885 }, { x: 885, y: 885 }, { x: 115, y: 115 }, { x: 885, y: 115 }]
  let compass = corners[0], least = Infinity
  for (const c of corners) {
    let n = 0
    for (let i = 0; i < count; i++) if (!land.ocean[i] && Math.hypot(px(i) - c.x, py(i) - c.y) < 110) n++
    if (n < least) { least = n; compass = c }
  }

  const { tint, tintFlat } = buildTint(island, preview ? 1 : 2) ?? { tint: null, tintFlat: null }
  return { island, coast, lakes, rivers, streams, contours, roads, mountains, trees, hills, marks, riverPaths, compass, tint, tintFlat }
}

/**
 * Colour layer at RES pixels per map unit (2 keeps close zooms sharp, previews use 1): biome tints and sea depth per cell,
 * softened by a blur, then shaded per pixel from the detailed relief so every
 * ridge and gully reads. Also returns the unshaded colours for the 3D view.
 */
function buildTint(island: Island, RES: number): { tint: HTMLCanvasElement | OffscreenCanvas; tintFlat: HTMLCanvasElement | OffscreenCanvas } | null {
  const { mesh, land, water, climate, relief } = island
  const { count, polygonStart, polygonXY } = mesh
  const W = mesh.width * RES, H = mesh.height * RES
  const canvas = makeCanvas(W, H)
  if (!canvas) return null
  const ctx = canvas.getContext('2d') as Ctx2D
  ctx.scale(RES, RES)
  for (let i = 0; i < count; i++) {
    let rgb: number[]
    if (land.ocean[i]) {
      const t = Math.min(1, -land.coastDistance[i] / 14)
      rgb = PALETTE.seaNear.map((v, k) => v + (PALETTE.seaFar[k] - v) * t)
    } else if (water.lake[i]) rgb = PALETTE.lake
    else rgb = PALETTE.biome[climate.biome[i]] ?? PALETTE.biome[Biome.Grassland]
    ctx.fillStyle = `rgb(${rgb.map((v) => Math.round(v)).join(',')})`
    ctx.strokeStyle = ctx.fillStyle
    ctx.lineWidth = 1.2
    const a = polygonStart[i], b = polygonStart[i + 1]
    ctx.beginPath()
    ctx.moveTo(polygonXY[2 * a], polygonXY[2 * a + 1])
    for (let k = a + 1; k < b; k++) ctx.lineTo(polygonXY[2 * k], polygonXY[2 * k + 1])
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
  }
  // Blur away the cell facets (browsers without canvas filters just skip this).
  const flat = makeCanvas(W, H)!
  const fctx = flat.getContext('2d') as Ctx2D
  fctx.filter = `blur(${3 * RES}px)`
  fctx.drawImage(canvas, 0, 0)
  fctx.filter = 'none'

  const tint = makeCanvas(W, H)!
  const tctx = tint.getContext('2d') as Ctx2D
  tctx.drawImage(flat, 0, 0)
  if (!relief) return { tint, tintFlat: flat }

  // Hill shading, light from the north-west: a brightness factor per relief
  // grid point, then interpolated smoothly to every pixel.
  const n = Math.round(Math.sqrt(relief.length))
  const g = mesh.width / (n - 1) // map units between grid points
  const exaggerate = 2
  const lx = -0.55, ly = -0.55, lz = 0.63
  const shade = new Float32Array(n * n).fill(1)
  for (let j = 1; j < n - 1; j++) {
    for (let i = 1; i < n - 1; i++) {
      const k = j * n + i
      if (relief[k] <= 0.3) continue // water
      const dx = ((relief[k + 1] - relief[k - 1]) / (2 * g)) * exaggerate
      const dy = ((relief[k + n] - relief[k - n]) / (2 * g)) * exaggerate
      const lit = (-dx * lx - dy * ly + lz) / Math.hypot(dx, dy, 1) / lz // 1 on flat ground
      shade[k] = Math.max(0.66, Math.min(1.22, 1 + 0.4 * (lit - 1)))
    }
  }
  const img = tctx.getImageData(0, 0, W, H)
  const d = img.data
  for (let y = 0; y < H; y++) {
    const fy = (y / (H - 1)) * (n - 1), j = Math.min(n - 2, Math.floor(fy)), ty = fy - j
    for (let x = 0; x < W; x++) {
      const fx = (x / (W - 1)) * (n - 1), i = Math.min(n - 2, Math.floor(fx)), tx = fx - i
      const k = j * n + i
      const f = (shade[k] * (1 - tx) + shade[k + 1] * tx) * (1 - ty) + (shade[k + n] * (1 - tx) + shade[k + n + 1] * tx) * ty
      if (f === 1) continue
      const o = 4 * (y * W + x)
      d[o] *= f; d[o + 1] *= f; d[o + 2] *= f
    }
  }
  tctx.putImageData(img, 0, 0)
  return { tint, tintFlat: flat }
}
