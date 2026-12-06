// The island is built on irregular cells instead of a square grid: points are
// scattered evenly (Poisson disc), then each point owns the area closest to it
// (Voronoi). Irregular cells give natural-looking coasts and rivers.
// Everything is stored in flat typed arrays so a Web Worker can hand the whole
// mesh to the main thread without copying.
import { Delaunay } from 'd3-delaunay'

export interface Mesh {
  width: number
  height: number
  count: number
  /** Cell centres: x0, y0, x1, y1, â€¦ */
  points: Float64Array
  /** Neighbours of cell i are neighbors[neighborStart[i] .. neighborStart[i + 1]). */
  neighborStart: Int32Array
  neighbors: Int32Array
  /** Polygon of cell i is polygonXY[2 * polygonStart[i] .. 2 * polygonStart[i + 1]). */
  polygonStart: Int32Array
  polygonXY: Float64Array
  /** 1 if the cell touches the map edge. */
  border: Uint8Array
}

/**
 * Bridson's Poisson-disc sampling: random points, but no two closer than
 * `minDist`, so the cells come out roughly the same size.
 */
export function poissonPoints(rng: () => number, width: number, height: number, minDist: number, tries = 30): Float64Array {
  const cell = minDist / Math.SQRT2
  const cols = Math.ceil(width / cell), rows = Math.ceil(height / cell)
  const grid = new Int32Array(cols * rows).fill(-1)
  const xs: number[] = [], ys: number[] = [], active: number[] = []
  const r2 = minDist * minDist

  const add = (x: number, y: number) => {
    const i = xs.length
    xs.push(x); ys.push(y); active.push(i)
    grid[Math.floor(y / cell) * cols + Math.floor(x / cell)] = i
  }
  const farEnough = (x: number, y: number) => {
    const gx = Math.floor(x / cell), gy = Math.floor(y / cell)
    for (let j = Math.max(0, gy - 2); j <= Math.min(rows - 1, gy + 2); j++) {
      for (let i = Math.max(0, gx - 2); i <= Math.min(cols - 1, gx + 2); i++) {
        const k = grid[j * cols + i]
        if (k >= 0) {
          const dx = xs[k] - x, dy = ys[k] - y
          if (dx * dx + dy * dy < r2) return false
        }
      }
    }
    return true
  }

  add(rng() * width, rng() * height)
  while (active.length) {
    const a = Math.floor(rng() * active.length)
    const p = active[a]
    let placed = false
    for (let t = 0; t < tries; t++) {
      const ang = rng() * Math.PI * 2, rad = minDist * (1 + rng())
      const x = xs[p] + Math.cos(ang) * rad, y = ys[p] + Math.sin(ang) * rad
      if (x >= 0 && x < width && y >= 0 && y < height && farEnough(x, y)) {
        add(x, y); placed = true; break
      }
    }
    if (!placed) { active[a] = active[active.length - 1]; active.pop() }
  }

  const out = new Float64Array(xs.length * 2)
  for (let i = 0; i < xs.length; i++) { out[2 * i] = xs[i]; out[2 * i + 1] = ys[i] }
  return out
}

/** Minimum point spacing that gives roughly `count` cells on the map. */
export const spacingFor = (width: number, height: number, count: number) => Math.sqrt((width * height) / count) * 0.79

/** Voronoi cells, their polygons and neighbour lists for a set of points. */
export function buildMesh(points: Float64Array, width: number, height: number): Mesh {
  const count = points.length / 2
  const delaunay = new Delaunay(points)
  const voronoi = delaunay.voronoi([0, 0, width, height])

  const neighborStart = new Int32Array(count + 1)
  const nb: number[] = []
  const polygonStart = new Int32Array(count + 1)
  const poly: number[] = []
  const border = new Uint8Array(count)

  for (let i = 0; i < count; i++) {
    neighborStart[i] = nb.length
    for (const j of voronoi.neighbors(i)) nb.push(j)

    polygonStart[i] = poly.length / 2
    const ring = voronoi.cellPolygon(i)
    // d3 closes the ring by repeating the first vertex; drop the repeat.
    for (let k = 0; k < ring.length - 1; k++) {
      const [x, y] = ring[k]
      poly.push(x, y)
      if (x <= 0 || y <= 0 || x >= width || y >= height) border[i] = 1
    }
  }
  neighborStart[count] = nb.length
  polygonStart[count] = poly.length / 2

  return {
    width, height, count, points,
    neighborStart, neighbors: Int32Array.from(nb),
    polygonStart, polygonXY: Float64Array.from(poly),
    border,
  }
}
