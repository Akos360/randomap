import { describe, expect, it } from 'vitest'
import { DEFAULT_PARAMS, generateIsland } from '../gen/island'
import { buildHeightfield, HEIGHT_SCALE } from './heightfield'

describe('heightfield', () => {
  const island = generateIsland('tortuga', { ...DEFAULT_PARAMS, cells: 3000 })
  const n = 96
  const grid = buildHeightfield(island, n)

  it('has the requested size and finite values', () => {
    expect(grid).toHaveLength(n * n)
    expect(grid.every(Number.isFinite)).toBe(true)
  })

  it('is under water at the map edge and reaches mountain height inland', () => {
    for (let i = 0; i < n; i++) {
      expect(grid[i]).toBeLessThan(0)
      expect(grid[(n - 1) * n + i]).toBeLessThan(0)
    }
    expect(Math.max(...grid)).toBeGreaterThan(HEIGHT_SCALE * 0.5)
  })

  it('has roughly as much land above water as the island has land', () => {
    let above = 0
    for (const h of grid) if (h > 0) above++
    let landCells = 0
    for (let i = 0; i < island.mesh.count; i++) if (!island.land.ocean[i]) landCells++
    const ratio = above / grid.length / (landCells / island.mesh.count)
    expect(ratio).toBeGreaterThan(0.8)
    expect(ratio).toBeLessThan(1.2)
  })
})
