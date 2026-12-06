// Towns, roads and names.
// Towns go where people would settle: flat ground near rivers and coasts,
// with good farmland, spread apart. Roads are the cheapest walking routes
// between them (A* search), avoiding slopes and water and reusing earlier
// roads so the network merges. Names come from the Markov generator.
import { Biome, type Climate } from './biomes'
import { MinHeap } from './heap'
import type { Land } from './land'
import type { Mesh } from './mesh'
import { NameGen } from './names'
import type { Water } from './water'

export interface SettlementParams {
  /** Number of towns besides the capital (0 … 8). Villages scale with it. */
  towns: number
}

export const DEFAULT_SETTLEMENTS: SettlementParams = { towns: 4 }

export type SettlementKind = 'capital' | 'town' | 'village'

export interface Settlement {
  cell: number
  kind: SettlementKind
  name: string
}

export type FeatureKind = 'peak' | 'lake' | 'river'

export interface Feature {
  kind: FeatureKind
  /** Peak: the summit; lake: its deepest cell; river: its mouth. */
  cell: number
  name: string
}

export interface Settlements {
  islandName: string
  settlements: Settlement[]
  /** Each road is a list of consecutive neighbouring cells. */
  roads: number[][]
  features: Feature[]
}

const GOOD_LAND = new Set<number>([Biome.Grassland, Biome.Forest, Biome.Shrubland, Biome.Beach])
const NO_BUILD = new Set<number>([Biome.Ocean, Biome.Lake, Biome.Snow, Biome.Rock, Biome.Marsh])

function dist(mesh: Mesh, a: number, b: number) {
  const dx = mesh.points[2 * a] - mesh.points[2 * b], dy = mesh.points[2 * a + 1] - mesh.points[2 * b + 1]
  return Math.sqrt(dx * dx + dy * dy)
}

export function placeSettlements(
  mesh: Mesh, land: Land, water: Water, climate: Climate, rng: () => number,
  params: SettlementParams = DEFAULT_SETTLEMENTS,
): Settlements {
  const { count, neighborStart, neighbors } = mesh
  const { filled, flow, riverThreshold, lake } = water
  const names = new NameGen(rng)
  const isRiver = (i: number) => !land.ocean[i] && !lake[i] && flow[i] >= riverThreshold

  // --- Score every buildable cell -----------------------------------------
  const score = new Float32Array(count).fill(-Infinity)
  for (let i = 0; i < count; i++) {
    if (NO_BUILD.has(climate.biome[i])) continue
    let slope = 0, nearRiver = isRiver(i), nearLake = false
    for (let k = neighborStart[i]; k < neighborStart[i + 1]; k++) {
      const j = neighbors[k]
      slope = Math.max(slope, Math.abs(filled[i] - filled[j]))
      if (isRiver(j)) nearRiver = true
      if (lake[j]) nearLake = true
    }
    const coast = land.coastDistance[i] <= 2 ? 1 : 0
    score[i] =
      1.2 * (nearRiver ? 1 : 0) + 0.8 * coast + 0.6 * (nearLake ? 1 : 0) +
      0.7 * (GOOD_LAND.has(climate.biome[i]) ? 1 : 0) -
      25 * slope - 0.8 * filled[i] +
      0.3 * rng() // a little luck, so placements are not too predictable
  }

  // --- Greedy placement with minimum spacing -------------------------------
  const order = Array.from({ length: count }, (_, i) => i).filter((i) => score[i] > -Infinity).sort((a, b) => score[b] - score[a])
  const settlements: Settlement[] = []
  const towns = Math.min(8, Math.max(0, Math.round(params.towns)))
  const place = (kind: SettlementKind, howMany: number, spacing: number) => {
    let placed = 0
    for (const c of order) {
      if (placed >= howMany) break
      if (settlements.some((s) => dist(mesh, s.cell, c) < spacing)) continue
      settlements.push({ cell: c, kind, name: names.next() })
      placed++
    }
  }
  const size = mesh.width
  place('capital', 1, 0)
  place('town', towns, size * 0.16)
  place('village', towns * 2, size * 0.08)

  // --- Roads -----------------------------------------------------------------
  // Which pairs to join: a minimum spanning tree over straight-line distance
  // (Prim's), so every town is reachable with the least total road.
  const roads: number[][] = []
  const onRoad = new Uint8Array(count)
  const n = settlements.length
  const inTree = new Uint8Array(n)
  const best = new Float64Array(n).fill(Infinity)
  const from = new Int32Array(n).fill(-1)
  if (n) { inTree[0] = 1; for (let j = 1; j < n; j++) { best[j] = dist(mesh, settlements[0].cell, settlements[j].cell); from[j] = 0 } }
  const edges: [number, number][] = []
  for (let added = 1; added < n; added++) {
    let pick = -1
    for (let j = 0; j < n; j++) if (!inTree[j] && (pick < 0 || best[j] < best[pick])) pick = j
    inTree[pick] = 1
    edges.push([from[pick], pick])
    for (let j = 0; j < n; j++) {
      const d = dist(mesh, settlements[pick].cell, settlements[j].cell)
      if (!inTree[j] && d < best[j]) { best[j] = d; from[j] = pick }
    }
  }
  // Short edges first: early roads become trunks that later ones reuse.
  edges.sort((a, b) => dist(mesh, settlements[a[0]].cell, settlements[a[1]].cell) - dist(mesh, settlements[b[0]].cell, settlements[b[1]].cell))

  const cost = new Float64Array(count)
  const prev = new Int32Array(count)
  const closed = new Uint8Array(count)
  for (const [a, b] of edges) {
    const start = settlements[a].cell, goal = settlements[b].cell
    cost.fill(Infinity); prev.fill(-1); closed.fill(0)
    cost[start] = 0
    // Each directed edge can improve a cell at most once, so this capacity is enough.
    const heap = new MinHeap(neighbors.length + 1)
    heap.push(0, start)
    while (heap.size) {
      const i = heap.pop()
      if (closed[i]) continue
      closed[i] = 1
      if (i === goal) break
      for (let k = neighborStart[i]; k < neighborStart[i + 1]; k++) {
        const j = neighbors[k]
        if (land.ocean[j] || lake[j] || closed[j]) continue
        const climb = Math.abs(filled[j] - filled[i])
        let step = dist(mesh, i, j) * (1 + 60 * climb)
        if (isRiver(j) && !onRoad[j]) step *= 3 // bridges are expensive
        if (onRoad[j]) step *= 0.4 // follow existing roads
        const c = cost[i] + step
        if (c < cost[j]) {
          cost[j] = c; prev[j] = i
          heap.push(c + dist(mesh, j, goal), j) // A*: add straight-line distance still to go
        }
      }
    }
    if (prev[goal] < 0) continue // on different islands: no road
    const path = [goal]
    while (path[path.length - 1] !== start) path.push(prev[path[path.length - 1]])
    path.reverse()
    for (const c of path) onRoad[c] = 1
    roads.push(path)
  }

  // --- Named features ------------------------------------------------------
  const features: Feature[] = []

  // Peaks: the highest summits, spread apart.
  const peaks = Array.from({ length: count }, (_, i) => i)
    .filter((i) => !land.ocean[i] && !lake[i])
    .sort((a, b) => filled[b] - filled[a])
  const chosenPeaks: number[] = []
  for (const p of peaks) {
    if (chosenPeaks.length >= 3 || filled[p] < 0.6) break
    if (chosenPeaks.some((q) => dist(mesh, p, q) < size * 0.2)) continue
    chosenPeaks.push(p)
    features.push({ kind: 'peak', cell: p, name: `Mount ${names.next(4, 7)}` })
  }

  // Lakes: every connected lake gets a name, labelled at its lowest cell.
  const seen = new Uint8Array(count)
  for (let s = 0; s < count; s++) {
    if (!lake[s] || seen[s]) continue
    const group = [s]; seen[s] = 1
    let deepest = s
    for (let g = 0; g < group.length; g++) {
      const i = group[g]
      if (land.elevation[i] < land.elevation[deepest]) deepest = i
      for (let k = neighborStart[i]; k < neighborStart[i + 1]; k++) {
        const j = neighbors[k]
        if (lake[j] && !seen[j]) { seen[j] = 1; group.push(j) }
      }
    }
    features.push({ kind: 'lake', cell: deepest, name: `Lake ${names.next(4, 8)}` })
  }

  // Rivers: the three biggest, by flow at the mouth (the last land cell before the sea).
  const mouths = Array.from({ length: count }, (_, i) => i)
    .filter((i) => isRiver(i) && land.ocean[water.downslope[i]])
    .sort((a, b) => flow[b] - flow[a])
    .slice(0, 3)
  for (const m of mouths) features.push({ kind: 'river', cell: m, name: `${names.next(4, 8)} River` })

  return { islandName: names.next(5, 9), settlements, roads, features }
}
