import { describe, expect, it } from 'vitest'
import { DEFAULT_PARAMS, generateIsland } from './island'

const small = { ...DEFAULT_PARAMS, cells: 3000 }
const SEEDS = ['tortuga', 'kraken', 'atlantis', 'randomap', 's1', 's2', 's3']

describe('water', () => {
  it('is identical for the same seed', () => {
    const a = generateIsland('tortuga', small).water, b = generateIsland('tortuga', small).water
    expect(a.flow).toEqual(b.flow)
    expect(a.moisture).toEqual(b.moisture)
  })

  it('drains every land cell to the ocean, never uphill', () => {
    for (const seed of SEEDS) {
      const { mesh, land, water } = generateIsland(seed, small)
      for (let i = 0; i < mesh.count; i++) {
        if (land.ocean[i]) { expect(water.downslope[i]).toBe(-1); continue }
        let c = i, steps = 0
        while (!land.ocean[c]) {
          const d = water.downslope[c]
          expect(d, `${seed} cell ${c} has no outlet`).toBeGreaterThanOrEqual(0)
          expect(water.filled[d]).toBeLessThan(water.filled[c])
          c = d
          expect(++steps).toBeLessThan(mesh.count)
        }
      }
    }
  })

  it('delivers all the rain to the sea', () => {
    for (const seed of SEEDS) {
      const { mesh, land, water } = generateIsland(seed, small)
      let landCells = 0, intoSea = 0
      for (let i = 0; i < mesh.count; i++) {
        if (land.ocean[i]) intoSea += water.flow[i]
        else landCells++
      }
      expect(intoSea).toBeCloseTo(landCells, 3)
    }
  })

  it('makes rivers on every island, and more with a higher setting', () => {
    const riverCells = (rivers: number) => {
      const { mesh, land, water } = generateIsland('rivers', { ...small, rivers })
      let n = 0
      for (let i = 0; i < mesh.count; i++) if (!land.ocean[i] && !water.lake[i] && water.flow[i] >= water.riverThreshold) n++
      return n
    }
    for (const seed of SEEDS) {
      const { mesh, land, water } = generateIsland(seed, small)
      let n = 0
      for (let i = 0; i < mesh.count; i++) if (!land.ocean[i] && water.flow[i] >= water.riverThreshold) n++
      expect(n, seed).toBeGreaterThan(10)
    }
    expect(riverCells(2)).toBeGreaterThan(riverCells(0.5))
  })

  it('keeps lakes inland', () => {
    for (const seed of SEEDS) {
      const { mesh, land, water } = generateIsland(seed, small)
      for (let i = 0; i < mesh.count; i++) {
        if (!water.lake[i]) continue
        expect(land.ocean[i]).toBe(0)
      }
    }
  })

  it('spreads moisture over the whole 0..1 range on land', () => {
    const { mesh, land, water } = generateIsland('wet', small)
    let lo = 1, hi = 0
    for (let i = 0; i < mesh.count; i++) {
      if (land.ocean[i] || water.lake[i]) continue
      lo = Math.min(lo, water.moisture[i]); hi = Math.max(hi, water.moisture[i])
    }
    expect(lo).toBe(0)
    expect(hi).toBe(1)
  })
})
