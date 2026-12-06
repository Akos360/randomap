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
export interface Tree { x: number; y: number; kind: number; size: number }
/** River as flat triples: x, y, width. */
export type RiverLine = number[]

export interface MapModel {
  island: Island
  coast: Line[]
  lakes: Line[]
  rivers: RiverLine[]
  roads: Line[]
  mountains: Mountain[]
  trees: Tree[]
  /** Upstream path from each named river's mouth (for curved labels), keyed by mouth cell. */
  riverPaths: Map<number, Line>
  /** Centre of the sea corner for the compass rose. */
  compass: { x: number; y: number }
  /** Soft colour layer (biome tints with hill shading), drawn scaled over the whole map. */
  tint: HTMLCanvasElement | null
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

export function buildMapModel(island: Island): MapModel {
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
  const rivers: RiverLine[] = []
  for (const s of sources) {
    const line: number[] = [px(s), py(s), 0.3] // taper in from nothing
    let c = s
    for (;;) {
      visited[c] = 1
      const d = water.downslope[c]
      if (d < 0) break
      if (!isRiver(d)) {
        // into the sea or a lake: stop halfway, at the shore
        line.push((px(c) + px(d)) / 2, (py(c) + py(d)) / 2, widthOf(c))
        break
      }
      line.push(px(d), py(d), widthOf(d))
      if (visited[d]) break // joined an existing river
      c = d
    }
    if (line.length >= 9) rivers.push(chaikin(line, 2, false, 3))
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
    for (let t = 0; t < 2; t++) treeCandidates.push({ x: px(i) + (rng() - 0.5) * 9, y: py(i) + (rng() - 0.5) * 9, kind, size: 3.2 + rng() * 1.6 })
  }
  const trees = spaced(treeCandidates, () => 6.5).sort((a, b) => a.y - b.y)

  // --- Compass: the corner with the least land ----------------------------------
  const corners = [{ x: 115, y: 885 }, { x: 885, y: 885 }, { x: 115, y: 115 }, { x: 885, y: 115 }]
  let compass = corners[0], least = Infinity
  for (const c of corners) {
    let n = 0
    for (let i = 0; i < count; i++) if (!land.ocean[i] && Math.hypot(px(i) - c.x, py(i) - c.y) < 110) n++
    if (n < least) { least = n; compass = c }
  }

  return { island, coast, lakes, rivers, roads, mountains, trees, riverPaths, compass, tint: buildTint(island) }
}

/** Low-resolution colour layer: biome tint, hill shading and sea depth, softened by upscaling. */
function buildTint(island: Island): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null
  const { mesh, land, water, climate, params } = island
  const { count, points, neighborStart, neighbors, polygonStart, polygonXY } = mesh
  const res = 0.5 // canvas pixels per map unit
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(mesh.width * res)
  canvas.height = Math.round(mesh.height * res)
  const ctx = canvas.getContext('2d')!
  ctx.scale(res, res)

  for (let i = 0; i < count; i++) {
    let rgb: number[]
    if (land.ocean[i]) {
      const t = Math.min(1, -land.coastDistance[i] / 10)
      rgb = PALETTE.seaNear.map((v, k) => v + (PALETTE.seaFar[k] - v) * t)
    } else if (water.lake[i]) {
      rgb = PALETTE.lake
    } else {
      // Hill shading: light from the north-west. Estimate the slope from the
      // height differences to the neighbours.
      let gx = 0, gy = 0
      for (let k = neighborStart[i]; k < neighborStart[i + 1]; k++) {
        const j = neighbors[k]
        const dx = points[2 * j] - points[2 * i], dy = points[2 * j + 1] - points[2 * i + 1]
        const dh = (Math.max(params.seaLevel, water.filled[j]) - water.filled[i]) / (dx * dx + dy * dy)
        gx += dh * dx; gy += dh * dy
      }
      const shade = Math.max(-1, Math.min(1, (gx + gy) * 40))
      const base = PALETTE.biome[climate.biome[i]] ?? PALETTE.biome[Biome.Grassland]
      rgb = base.map((v) => v * (1 + 0.22 * shade))
    }
    ctx.fillStyle = `rgb(${rgb.map((v) => Math.round(Math.max(0, Math.min(255, v)))).join(',')})`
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
  const soft = document.createElement('canvas')
  soft.width = canvas.width
  soft.height = canvas.height
  const sctx = soft.getContext('2d')!
  sctx.filter = 'blur(2px)'
  sctx.drawImage(canvas, 0, 0)
  return soft
}
