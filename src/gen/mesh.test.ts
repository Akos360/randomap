import { describe, expect, it } from 'vitest'
import { buildMesh, poissonPoints, spacingFor } from './mesh'
import { rngFromSeed } from './random'

const W = 1000, H = 1000, TARGET = 4000
const make = (seed: string) => buildMesh(poissonPoints(rngFromSeed(seed), W, H, spacingFor(W, H, TARGET)), W, H)

describe('mesh', () => {
  it('is identical for the same seed', () => {
    const a = make('tortuga'), b = make('tortuga')
    expect(a.count).toBe(b.count)
    expect(a.points).toEqual(b.points)
    expect(a.neighbors).toEqual(b.neighbors)
  })

  it('differs for different seeds', () => {
    expect(make('tortuga').points).not.toEqual(make('tortugb').points)
  })

  it('has roughly the requested number of cells, all inside the map', () => {
    const m = make('count')
    expect(m.count).toBeGreaterThan(TARGET * 0.85)
    expect(m.count).toBeLessThan(TARGET * 1.15)
    for (let i = 0; i < m.count; i++) {
      const x = m.points[2 * i], y = m.points[2 * i + 1]
      expect(x >= 0 && x < W && y >= 0 && y < H).toBe(true)
    }
  })

  it('keeps points at least the minimum distance apart', () => {
    const d = spacingFor(W, H, 1000)
    const p = poissonPoints(rngFromSeed('spacing'), W, H, d)
    const n = p.length / 2
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const dx = p[2 * i] - p[2 * j], dy = p[2 * i + 1] - p[2 * j + 1]
        expect(dx * dx + dy * dy).toBeGreaterThanOrEqual(d * d * 0.999)
      }
    }
  })

  it('gives every cell neighbours, symmetrically', () => {
    const m = make('neighbours')
    const has = (i: number, j: number) => {
      for (let k = m.neighborStart[i]; k < m.neighborStart[i + 1]; k++) if (m.neighbors[k] === j) return true
      return false
    }
    for (let i = 0; i < m.count; i++) {
      const deg = m.neighborStart[i + 1] - m.neighborStart[i]
      expect(deg).toBeGreaterThanOrEqual(2)
      for (let k = m.neighborStart[i]; k < m.neighborStart[i + 1]; k++) expect(has(m.neighbors[k], i)).toBe(true)
    }
  })

  it('gives every cell a polygon and marks edge cells as border', () => {
    const m = make('polys')
    let borders = 0
    for (let i = 0; i < m.count; i++) {
      expect(m.polygonStart[i + 1] - m.polygonStart[i]).toBeGreaterThanOrEqual(3)
      borders += m.border[i]
    }
    // Roughly the perimeter's worth of cells, nowhere near all of them.
    expect(borders).toBeGreaterThan(50)
    expect(borders).toBeLessThan(m.count * 0.15)
  })
})
