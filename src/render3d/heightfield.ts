// Turns the island's irregular cells into a regular, detailed height grid
// ("relief"): each grid point takes the height of the nearest cell, a blur
// rounds off the cell facets, then ridged fractal noise adds the fine relief
// (gullies, spurs, crags) that cells are too coarse to carry. Built once per
// island in the worker; the 2D hill shading and the 3D terrain both use it.
import { Delaunay } from 'd3-delaunay'
import { createNoise2D } from 'simplex-noise'
import type { Island } from '../gen/island'
import { rngFromSeed } from '../gen/random'

/** World units of height for the highest peak (the map is 1000 units wide). */
export const HEIGHT_SCALE = 75
/** Depth of the open sea floor below the water surface. */
export const SEA_DEPTH = 30
/** Grid points per side of the relief. */
export const RELIEF_SIZE = 1025
const SHORE = 0.6 // height of land at the waterline

export function cellHeight(island: Island, i: number): number {
  const { land, water, params } = island
  if (land.ocean[i]) {
    // shelf that drops away from the coast
    const t = Math.min(1, -land.coastDistance[i] / 8)
    return -2 - SEA_DEPTH * t * t
  }
  const h = Math.max(0, (water.filled[i] - params.seaLevel) / (1 - params.seaLevel))
  // lakes sit a little below their shores so the texture's water reads as water
  return water.lake[i] ? SHORE + HEIGHT_SCALE * h - 1.2 : SHORE + HEIGHT_SCALE * h
}

/** Separable box blur, `passes` times: close to a Gaussian, cost independent of radius. */
function blur(grid: Float32Array, n: number, radius: number, passes: number) {
  const tmp = new Float32Array(n)
  for (let p = 0; p < passes; p++) {
    for (const horizontal of [true, false]) {
      for (let line = 0; line < n; line++) {
        const at = (k: number) => (horizontal ? line * n + k : k * n + line)
        let sum = 0
        for (let k = -radius; k <= radius; k++) sum += grid[at(Math.min(n - 1, Math.max(0, k)))]
        for (let k = 0; k < n; k++) {
          tmp[k] = sum / (2 * radius + 1)
          sum += grid[at(Math.min(n - 1, k + radius + 1))] - grid[at(Math.max(0, k - radius))]
        }
        for (let k = 0; k < n; k++) grid[at(k)] = tmp[k]
      }
    }
  }
}

/** n × n heights, row-major; row 0 is the top (north) edge of the map. */
export function buildHeightfield(island: Island, n: number = RELIEF_SIZE): Float32Array {
  const { mesh, water } = island
  const delaunay = new Delaunay(mesh.points)
  const perCell = new Float32Array(mesh.count)
  for (let i = 0; i < mesh.count; i++) perCell[i] = cellHeight(island, i)

  const grid = new Float32Array(n * n)
  const lake = new Uint8Array(n * n)
  let hint = 0
  for (let j = 0; j < n; j++) {
    const y = (j / (n - 1)) * mesh.height
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * mesh.width
      hint = delaunay.find(x, y, hint) // walking from the last hit makes this fast
      grid[j * n + i] = perCell[hint]
      lake[j * n + i] = water.lake[hint]
    }
  }
  blur(grid, n, Math.max(1, Math.round(n / 220)), 3)

  // Fine relief: ridged noise, stronger the higher the ground, faded out
  // near the shore (so coastlines stay where the map draws them) and on lakes.
  const noise = createNoise2D(rngFromSeed(`${island.seed}:relief`))
  const ridged = (x: number, y: number) => {
    let sum = 0, amp = 0.5, f = 1 / 38
    for (let o = 0; o < 5; o++) {
      const r = 1 - Math.abs(noise(x * f, y * f))
      sum += r * r * amp
      amp *= 0.5; f *= 2.1
    }
    return sum - 0.42
  }
  for (let j = 1; j < n - 1; j++) {
    for (let i = 1; i < n - 1; i++) {
      const k = j * n + i
      const h = grid[k]
      if (h <= SHORE || lake[k] || lake[k - 1] || lake[k + 1] || lake[k - n] || lake[k + n]) continue
      const fade = Math.min(1, (h - SHORE) / 4)
      const amp = fade * (1.5 + 13 * ((h - SHORE) / HEIGHT_SCALE))
      grid[k] = h + amp * ridged((i / (n - 1)) * mesh.width, (j / (n - 1)) * mesh.height)
    }
  }
  return grid
}

/** Height at map point (x, y), bilinear between grid points. */
export function sampleRelief(relief: Float32Array, size: number, x: number, y: number): number {
  const n = Math.round(Math.sqrt(relief.length))
  const fx = Math.min(n - 1.001, Math.max(0, (x / size) * (n - 1)))
  const fy = Math.min(n - 1.001, Math.max(0, (y / size) * (n - 1)))
  const i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j
  const k = j * n + i
  const top = relief[k] * (1 - tx) + relief[k + 1] * tx
  const bottom = relief[k + n] * (1 - tx) + relief[k + n + 1] * tx
  return top * (1 - ty) + bottom * ty
}
