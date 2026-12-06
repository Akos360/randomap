// Turns the island's irregular cells into a regular height grid for a 3D
// terrain mesh: each grid point takes the height of the nearest cell, then a
// light blur rounds off the cell facets.
import { Delaunay } from 'd3-delaunay'
import type { Island } from '../gen/island'

/** World units of height for the highest peak (the map is 1000 units wide). */
export const HEIGHT_SCALE = 75
/** Depth of the open sea floor below the water surface. */
export const SEA_DEPTH = 30

export function cellHeight(island: Island, i: number): number {
  const { land, water, params } = island
  if (land.ocean[i]) {
    // shelf that drops away from the coast
    const t = Math.min(1, -land.coastDistance[i] / 8)
    return -2 - SEA_DEPTH * t * t
  }
  const h = Math.max(0, (water.filled[i] - params.seaLevel) / (1 - params.seaLevel))
  // lakes sit a little below their shores so the texture's water reads as water
  return water.lake[i] ? 0.6 + HEIGHT_SCALE * h - 1.2 : 0.6 + HEIGHT_SCALE * h
}

/** n × n heights, row-major; row 0 is the top (north) edge of the map. */
export function buildHeightfield(island: Island, n: number): Float32Array {
  const { mesh } = island
  const delaunay = new Delaunay(mesh.points)
  const perCell = new Float32Array(mesh.count)
  for (let i = 0; i < mesh.count; i++) perCell[i] = cellHeight(island, i)

  let grid = new Float32Array(n * n)
  let hint = 0
  for (let j = 0; j < n; j++) {
    const y = (j / (n - 1)) * mesh.height
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * mesh.width
      hint = delaunay.find(x, y, hint) // walking from the last hit makes this fast
      grid[j * n + i] = perCell[hint]
    }
  }

  for (let pass = 0; pass < 2; pass++) {
    const next = new Float32Array(n * n)
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        let sum = 0, w = 0
        for (let dj = -1; dj <= 1; dj++) {
          for (let di = -1; di <= 1; di++) {
            const a = i + di, b = j + dj
            if (a < 0 || b < 0 || a >= n || b >= n) continue
            const k = di === 0 && dj === 0 ? 4 : di === 0 || dj === 0 ? 2 : 1
            sum += grid[b * n + a] * k; w += k
          }
        }
        next[j * n + i] = sum / w
      }
    }
    grid = next
  }
  return grid
}
