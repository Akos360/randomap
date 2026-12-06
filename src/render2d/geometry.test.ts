import { describe, expect, it } from 'vitest'
import { DEFAULT_PARAMS, generateIsland } from '../gen/island'
import { area, boundaryLoops, chaikin, densify } from './geometry'

const small = { ...DEFAULT_PARAMS, cells: 3000 }

describe('boundaryLoops', () => {
  it('traces closed coastlines around all the land', () => {
    const { mesh, land } = generateIsland('tortuga', small)
    const loops = boundaryLoops(mesh, (i) => !land.ocean[i])
    expect(loops.length).toBeGreaterThan(0)
    // every loop closes: its last point sits next to its first
    for (const l of loops) {
      const n = l.length / 2
      expect(Math.hypot(l[0] - l[2 * n - 2], l[1] - l[2 * n - 1])).toBeLessThan(40)
    }
    // the loops' total area roughly matches the land cells' area
    const loopArea = loops.reduce((s, l) => s + Math.abs(area(l)), 0)
    let cellArea = 0
    for (let i = 0; i < mesh.count; i++) {
      if (land.ocean[i]) continue
      const ring: number[] = []
      for (let k = mesh.polygonStart[i]; k < mesh.polygonStart[i + 1]; k++) ring.push(mesh.polygonXY[2 * k], mesh.polygonXY[2 * k + 1])
      cellArea += Math.abs(area(ring))
    }
    expect(loopArea / cellArea).toBeGreaterThan(0.97)
    expect(loopArea / cellArea).toBeLessThan(1.03)
  })

  it('returns nothing for an empty region', () => {
    const { mesh } = generateIsland('tortuga', small)
    expect(boundaryLoops(mesh, () => false)).toEqual([])
  })
})

describe('line helpers', () => {
  it('chaikin doubles points per pass and keeps open ends fixed', () => {
    const line = [0, 0, 10, 0, 10, 10]
    const out = chaikin(line, 1, false)
    expect(out.slice(0, 2)).toEqual([0, 0])
    expect(out.slice(-2)).toEqual([10, 10])
    expect(out.length / 2).toBe(2 + 2 * 2)
    expect(chaikin([0, 0, 10, 0, 10, 10, 0, 10], 2, true).length / 2).toBe(16)
  })

  it('densify caps segment length', () => {
    const out = densify([0, 0, 100, 0], 10, false)
    for (let i = 2; i < out.length; i += 2) expect(out[i] - out[i - 2]).toBeLessThanOrEqual(10 + 1e-9)
    expect(out.slice(-2)).toEqual([100, 0])
  })
})
