// Water: where rain goes and how wet each place is.
// 1. Priority flood from the ocean fills every dip, so water can always drain,
//    and gives each land cell the neighbour it drains into.
// 2. Rain collected along that drainage tree is the flow; big flows are rivers.
// 3. Dips that had to be filled deeply become lakes.
// 4. Moisture comes from nearby water, minus the dry "rain shadow" behind
//    mountains, as seen from a per-seed wind direction.
import type { Land } from './land'
import type { Mesh } from './mesh'

export interface WaterParams {
  /** More or fewer rivers (0.3 … 2). */
  rivers: number
}

export const DEFAULT_WATER: WaterParams = { rivers: 1 }

export interface Water {
  /** Land height with every dip filled up to its spill point (flat lakes, rivers always run downhill). */
  filled: Float32Array
  /** The cell each cell drains into; -1 for ocean. */
  downslope: Int32Array
  /** Rain collected by each cell, counting itself (1 per land cell). */
  flow: Float32Array
  /** Flow at which a cell counts as a river. */
  riverThreshold: number
  /** 1 = lake (inland water). */
  lake: Uint8Array
  /** 0 (desert dry) … 1 (soaked), evenly spread across the land. */
  moisture: Float32Array
  /** Direction the wind blows towards, in radians. */
  wind: number
}

/** Min-heap of cell indices keyed by height, for the priority flood. */
class MinHeap {
  private keys: Float64Array
  private vals: Int32Array
  size = 0
  constructor(capacity: number) {
    this.keys = new Float64Array(capacity)
    this.vals = new Int32Array(capacity)
  }
  push(key: number, val: number) {
    let i = this.size++
    while (i > 0) {
      const p = (i - 1) >> 1
      if (this.keys[p] <= key) break
      this.keys[i] = this.keys[p]; this.vals[i] = this.vals[p]; i = p
    }
    this.keys[i] = key; this.vals[i] = val
  }
  pop(): number {
    const top = this.vals[0]
    const key = this.keys[--this.size], val = this.vals[this.size]
    let i = 0
    for (;;) {
      let c = 2 * i + 1
      if (c >= this.size) break
      if (c + 1 < this.size && this.keys[c + 1] < this.keys[c]) c++
      if (this.keys[c] >= key) break
      this.keys[i] = this.keys[c]; this.vals[i] = this.vals[c]; i = c
    }
    this.keys[i] = key; this.vals[i] = val
    return top
  }
}

const LAKE_DEPTH = 0.02 // a filled dip deeper than this becomes a lake

export function computeWater(mesh: Mesh, land: Land, rng: () => number, params: WaterParams = DEFAULT_WATER): Water {
  const { count, points, neighborStart, neighbors } = mesh
  const { elevation, ocean } = land

  // 1. Priority flood, starting from every ocean cell next to land.
  const filled = Float32Array.from(elevation)
  const downslope = new Int32Array(count).fill(-1)
  const done = new Uint8Array(count)
  const order = new Int32Array(count) // land cells, lowest (nearest the sea) first
  let n = 0
  const heap = new MinHeap(count + 1)
  for (let i = 0; i < count; i++) {
    if (!ocean[i]) continue
    done[i] = 1
    if (land.coastDistance[i] === -1) heap.push(filled[i], i)
  }
  while (heap.size) {
    const i = heap.pop()
    for (let k = neighborStart[i]; k < neighborStart[i + 1]; k++) {
      const j = neighbors[k]
      if (done[j]) continue
      done[j] = 1
      // A tiny step keeps filled heights strictly decreasing towards the sea.
      filled[j] = Math.max(filled[j], filled[i] + 1e-5)
      downslope[j] = i
      order[n++] = j
      heap.push(filled[j], j)
    }
  }

  // 2. Lakes: dips that were filled deeply, plus inland water from the land stage.
  //    Tiny pools (a cell or two) look like noise on the map, so lakes need
  //    a minimum size; smaller dips stay filled, dry land.
  const lake = new Uint8Array(count)
  for (let i = 0; i < count; i++) {
    if (!ocean[i] && (land.water[i] || filled[i] - elevation[i] > LAKE_DEPTH)) lake[i] = 1
  }
  const minLake = Math.max(3, Math.round(count / 1200))
  const seen = new Uint8Array(count)
  const group: number[] = []
  for (let s = 0; s < count; s++) {
    if (!lake[s] || seen[s]) continue
    group.length = 0
    group.push(s); seen[s] = 1
    for (let g = 0; g < group.length; g++) {
      const i = group[g]
      for (let k = neighborStart[i]; k < neighborStart[i + 1]; k++) {
        const j = neighbors[k]
        if (lake[j] && !seen[j]) { seen[j] = 1; group.push(j) }
      }
    }
    if (group.length < minLake) for (const i of group) lake[i] = 0
  }

  // 3. Flow: walk from the highest cell down, passing collected rain on.
  const flow = new Float32Array(count)
  for (let r = 0; r < n; r++) flow[order[r]] = 1
  for (let r = n - 1; r >= 0; r--) {
    const i = order[r], d = downslope[i]
    if (d >= 0) flow[d] += flow[i]
  }
  const rivers = Math.min(2, Math.max(0.3, params.rivers))
  const riverThreshold = Math.max(8, (n * 0.012) / rivers)

  // 4. Moisture. First, closeness to water: breadth-first steps from any
  //    ocean, lake or river cell.
  const dist = new Int32Array(count).fill(-1)
  const queue = new Int32Array(count)
  let head = 0, tail = 0
  for (let i = 0; i < count; i++) {
    if (ocean[i] || lake[i] || flow[i] >= riverThreshold) { dist[i] = 0; queue[tail++] = i }
  }
  while (head < tail) {
    const i = queue[head++]
    for (let k = neighborStart[i]; k < neighborStart[i + 1]; k++) {
      const j = neighbors[k]
      if (dist[j] < 0) { dist[j] = dist[i] + 1; queue[tail++] = j }
    }
  }

  // Then the rain shadow: sweep cells in wind order, each one remembering the
  // highest ground upwind of it (slowly forgotten with distance).
  const wind = rng() * Math.PI * 2
  const wx = Math.cos(wind), wy = Math.sin(wind)
  const proj = new Float64Array(count)
  for (let i = 0; i < count; i++) proj[i] = points[2 * i] * wx + points[2 * i + 1] * wy
  const sweep = Int32Array.from({ length: count }, (_, i) => i).sort((a, b) => proj[a] - proj[b])
  const upwindPeak = new Float32Array(count)
  for (const i of sweep) {
    let peak = 0
    for (let k = neighborStart[i]; k < neighborStart[i + 1]; k++) {
      const j = neighbors[k]
      if (proj[j] < proj[i]) peak = Math.max(peak, upwindPeak[j] * 0.97, ocean[j] ? 0 : filled[j])
    }
    upwindPeak[i] = peak
  }

  const raw = new Float32Array(count)
  const landCells: number[] = []
  for (let i = 0; i < count; i++) {
    if (ocean[i]) { raw[i] = 1; continue }
    const nearWater = Math.exp(-dist[i] / 6)
    const shadow = Math.max(0, upwindPeak[i] - filled[i])
    raw[i] = nearWater - 1.2 * shadow
    if (!lake[i]) landCells.push(i)
  }

  // Two blur passes over land neighbours: smooth wet and dry regions
  // instead of speckle.
  for (let pass = 0; pass < 2; pass++) {
    const prev = raw.slice()
    for (const i of landCells) {
      let sum = prev[i], w = 1
      for (let k = neighborStart[i]; k < neighborStart[i + 1]; k++) {
        const j = neighbors[k]
        if (!ocean[j]) { sum += prev[j]; w++ }
      }
      raw[i] = sum / w
    }
  }

  // Re-rank so every island gets the full range from dry to wet, which keeps
  // the biome mix varied.
  const moisture = new Float32Array(count)
  for (let i = 0; i < count; i++) if (ocean[i] || lake[i]) moisture[i] = 1
  landCells.sort((a, b) => raw[a] - raw[b])
  for (let r = 0; r < landCells.length; r++) moisture[landCells[r]] = landCells.length > 1 ? r / (landCells.length - 1) : 0.5

  return { filled, downslope, flow, riverThreshold, lake, moisture, wind }
}
