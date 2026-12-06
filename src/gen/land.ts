// Land shape: layered noise gives hills and valleys, a fall-off towards the
// map edge turns it into an island, and a flood from the edge separates the
// open ocean from inland lakes.
import { createNoise2D } from 'simplex-noise'
import type { Mesh } from './mesh'

export interface LandParams {
  /** Raise to drown more of the island (-0.3 … 0.3). */
  seaLevel: number
  /** How rugged the land is (0.5 … 2). */
  roughness: number
}

export const DEFAULT_LAND: LandParams = { seaLevel: 0, roughness: 1 }

export interface Land {
  /** Height per cell: land runs from just above sea level up to 1; water is below sea level. */
  elevation: Float32Array
  /** 1 = water (ocean or lake). */
  water: Uint8Array
  /** 1 = ocean (water connected to the map edge). Water that is not ocean is a lake. */
  ocean: Uint8Array
  /**
   * Steps to the coast: 1 on land touching the ocean, growing inland;
   * -1 in ocean touching land, growing out to sea; 0 is never used.
   */
  coastDistance: Int16Array
}

/** Fractal noise: several octaves of simplex noise, each finer and fainter. */
function fbm(noise: (x: number, y: number) => number, x: number, y: number, octaves: number, roughness: number) {
  let sum = 0, amp = 1, freq = 1, norm = 0
  const gain = 0.5 * roughness
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise(x * freq, y * freq)
    norm += amp
    amp *= gain
    freq *= 2
  }
  return sum / norm
}

export function shapeLand(mesh: Mesh, rng: () => number, params: LandParams = DEFAULT_LAND): Land {
  const { count, points, width, height, neighborStart, neighbors, border } = mesh
  const noise = createNoise2D(rng)
  const warp = createNoise2D(rng)
  const roughness = Math.min(1.6, Math.max(0.6, params.roughness))

  // Per-seed variety: island slightly off-centre, stretched and rotated.
  const cx = 0.5 + (rng() - 0.5) * 0.12, cy = 0.5 + (rng() - 0.5) * 0.12
  const stretch = 0.75 + rng() * 0.5
  const angle = rng() * Math.PI
  const cos = Math.cos(angle), sin = Math.sin(angle)

  const elevation = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    const x = points[2 * i] / width, y = points[2 * i + 1] / height
    // Domain warp: bend the sampling position with another noise field so
    // coasts curl into bays and peninsulas instead of looking like blobs.
    const wx = x + 0.12 * warp(x * 2.2, y * 2.2)
    const wy = y + 0.12 * warp(x * 2.2 + 31.7, y * 2.2 - 17.3)
    const dx = (wx - cx) * 2, dy = (wy - cy) * 2
    const rx = (dx * cos - dy * sin) * stretch
    const ry = (dx * sin + dy * cos) / stretch
    const d = Math.sqrt(rx * rx + ry * ry) // 0 at the centre, ~1 at the edge
    const n = fbm(noise, wx * 3, wy * 3, 6, roughness)
    // Extra fade in the outer 12% of the map so land never runs into the edge.
    const edge = Math.min(x, 1 - x, y, 1 - y)
    const edgeFade = Math.max(0, (0.12 - edge) / 0.12)
    elevation[i] = 0.5 + 0.6 * n - 1.15 * d * d - 1.5 * edgeFade * edgeFade
  }

  const water = new Uint8Array(count)
  for (let i = 0; i < count; i++) {
    if (border[i]) elevation[i] = Math.min(elevation[i], -0.5) // the edge is always open sea
    water[i] = elevation[i] < params.seaLevel ? 1 : 0
  }

  // Raw noise piles the island up into one high plateau. Re-rank the land
  // heights so most of it is lowland and only a few cells are peaks:
  // height = 1 - sqrt(1 - rank) puts 75% of the land below half height.
  const landCells: number[] = []
  for (let i = 0; i < count; i++) if (!water[i]) landCells.push(i)
  landCells.sort((a, b) => elevation[a] - elevation[b])
  const top = 1 - params.seaLevel
  for (let r = 0; r < landCells.length; r++) {
    const h = 1 - Math.sqrt(1 - r / landCells.length)
    elevation[landCells[r]] = params.seaLevel + 0.001 + h * top
  }

  // Ocean = water reachable from the map edge through water.
  const ocean = new Uint8Array(count)
  const queue = new Int32Array(count)
  let head = 0, tail = 0
  for (let i = 0; i < count; i++) if (border[i]) { ocean[i] = 1; queue[tail++] = i }
  while (head < tail) {
    const i = queue[head++]
    for (let k = neighborStart[i]; k < neighborStart[i + 1]; k++) {
      const j = neighbors[k]
      if (water[j] && !ocean[j]) { ocean[j] = 1; queue[tail++] = j }
    }
  }

  // Signed distance (in cells) to the land/ocean boundary, by breadth-first
  // search outwards from both sides of the coast at once.
  const coastDistance = new Int16Array(count)
  head = tail = 0
  for (let i = 0; i < count; i++) {
    for (let k = neighborStart[i]; k < neighborStart[i + 1]; k++) {
      if (ocean[neighbors[k]] !== ocean[i]) {
        coastDistance[i] = ocean[i] ? -1 : 1
        queue[tail++] = i
        break
      }
    }
  }
  while (head < tail) {
    const i = queue[head++]
    const next = coastDistance[i] + Math.sign(coastDistance[i])
    for (let k = neighborStart[i]; k < neighborStart[i + 1]; k++) {
      const j = neighbors[k]
      if (coastDistance[j] === 0 && ocean[j] === ocean[i]) { coastDistance[j] = next; queue[tail++] = j }
    }
  }

  return { elevation, water, ocean, coastDistance }
}
