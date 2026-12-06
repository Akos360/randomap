// Geometry helpers for the drawn map: tracing region outlines out of the cell
// mesh, smoothing them, and giving lines a hand-inked wobble.
import type { Mesh } from '../gen/mesh'

/** A polyline as flat coordinates: x0, y0, x1, y1, … */
export type Line = number[]

const vertexKey = (x: number, y: number) => `${Math.round(x * 1000)}_${Math.round(y * 1000)}`

/**
 * Closed outlines of a region of cells (e.g. all land), traced along the
 * Voronoi edges between cells inside and outside it. Each loop is a closed
 * ring (the first point is not repeated at the end).
 */
export function boundaryLoops(mesh: Mesh, inside: (cell: number) => boolean): Line[] {
  const { count, polygonStart, polygonXY } = mesh
  const vid = new Map<string, number>()
  const vx: number[] = [], vy: number[] = []
  const vertex = (x: number, y: number) => {
    const k = vertexKey(x, y)
    let id = vid.get(k)
    if (id === undefined) { id = vx.length; vid.set(k, id); vx.push(x); vy.push(y) }
    return id
  }

  // Every Voronoi edge is shared by two cells; an edge whose two cells
  // disagree about `inside` is part of the outline.
  const open = new Map<string, { cell: number; a: number; b: number }>()
  const edges: [number, number][] = []
  for (let i = 0; i < count; i++) {
    const s = polygonStart[i], e = polygonStart[i + 1]
    for (let k = s; k < e; k++) {
      const n = k + 1 < e ? k + 1 : s
      const a = vertex(polygonXY[2 * k], polygonXY[2 * k + 1])
      const b = vertex(polygonXY[2 * n], polygonXY[2 * n + 1])
      if (a === b) continue
      const key = a < b ? `${a}|${b}` : `${b}|${a}`
      const other = open.get(key)
      if (other) {
        open.delete(key)
        if (inside(other.cell) !== inside(i)) edges.push([a, b])
      } else {
        open.set(key, { cell: i, a, b })
      }
    }
  }
  // Edges seen once lie on the map border; they close regions that reach it.
  for (const { cell, a, b } of open.values()) if (inside(cell)) edges.push([a, b])

  // Chain the edges into loops by walking from vertex to vertex.
  const adj = new Map<number, number[]>()
  edges.forEach(([a, b], idx) => {
    if (!adj.has(a)) adj.set(a, [])
    if (!adj.has(b)) adj.set(b, [])
    adj.get(a)!.push(idx); adj.get(b)!.push(idx)
  })
  const used = new Uint8Array(edges.length)
  const loops: Line[] = []
  for (let start = 0; start < edges.length; start++) {
    if (used[start]) continue
    used[start] = 1
    const first = edges[start][0]
    let at = edges[start][1]
    const line: Line = [vx[first], vy[first]]
    while (at !== first) {
      line.push(vx[at], vy[at])
      const next = adj.get(at)!.find((e) => !used[e])
      if (next === undefined) break // an open chain; should not happen on a valid mesh
      used[next] = 1
      at = edges[next][0] === at ? edges[next][1] : edges[next][0]
    }
    if (line.length >= 6) loops.push(line)
  }
  return loops
}

/** Chaikin corner cutting: each pass rounds every corner. `closed` rings wrap around. */
export function chaikin(line: Line, passes: number, closed: boolean, stride = 2): Line {
  let pts = line
  for (let p = 0; p < passes; p++) {
    const n = pts.length / stride
    if (n < 3) return pts
    const out: number[] = []
    if (!closed) for (let d = 0; d < stride; d++) out.push(pts[d])
    const last = closed ? n : n - 1
    for (let i = 0; i < last; i++) {
      const j = (i + 1) % n
      for (const t of [0.25, 0.75]) {
        for (let d = 0; d < stride; d++) out.push(pts[i * stride + d] * (1 - t) + pts[j * stride + d] * t)
      }
    }
    if (!closed) for (let d = 0; d < stride; d++) out.push(pts[(n - 1) * stride + d])
    pts = out
  }
  return pts
}

/** Insert points so no segment is longer than `maxLen`. */
export function densify(line: Line, maxLen: number, closed: boolean): Line {
  const n = line.length / 2
  const out: number[] = []
  const last = closed ? n : n - 1
  for (let i = 0; i < last; i++) {
    const j = (i + 1) % n
    const x0 = line[2 * i], y0 = line[2 * i + 1], x1 = line[2 * j], y1 = line[2 * j + 1]
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / maxLen))
    for (let s = 0; s < steps; s++) out.push(x0 + ((x1 - x0) * s) / steps, y0 + ((y1 - y0) * s) / steps)
  }
  if (!closed) out.push(line[2 * (n - 1)], line[2 * (n - 1) + 1])
  return out
}

/** Push each point sideways by a smooth noise amount, like a hand-inked line. */
export function wobble(line: Line, noise: (x: number, y: number) => number, amp: number, freq: number): Line {
  const out = line.slice()
  for (let i = 0; i < line.length; i += 2) {
    const x = line[i], y = line[i + 1]
    out[i] = x + amp * noise(x * freq, y * freq)
    out[i + 1] = y + amp * noise(x * freq + 91.3, y * freq - 47.1)
  }
  return out
}

/** Trace a line onto the current canvas path. */
export function tracePath(ctx: CanvasRenderingContext2D, line: Line, closed: boolean) {
  ctx.moveTo(line[0], line[1])
  for (let i = 2; i < line.length; i += 2) ctx.lineTo(line[i], line[i + 1])
  if (closed) ctx.closePath()
}

/** Signed area of a closed ring (shoelace formula); the sign depends on winding. */
export function area(line: Line): number {
  let a = 0
  const n = line.length / 2
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    a += line[2 * i] * line[2 * j + 1] - line[2 * j] * line[2 * i + 1]
  }
  return a / 2
}
