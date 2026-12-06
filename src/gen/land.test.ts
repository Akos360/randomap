import { describe, expect, it } from 'vitest'
import { DEFAULT_PARAMS, generateIsland } from './island'

const SEEDS = ['tortuga', 'kraken', 'atlantis', 'randomap', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
const small = { ...DEFAULT_PARAMS, cells: 3000 }

describe('land', () => {
  it('is identical for the same seed', () => {
    const a = generateIsland('tortuga', small).land, b = generateIsland('tortuga', small).land
    expect(a.elevation).toEqual(b.elevation)
    expect(a.ocean).toEqual(b.ocean)
  })

  it('keeps the map edge as open ocean', () => {
    const { mesh, land } = generateIsland('edge', small)
    for (let i = 0; i < mesh.count; i++) if (mesh.border[i]) expect(land.ocean[i]).toBe(1)
  })

  it('gives every seed a real island: not empty, not wall-to-wall', () => {
    for (const seed of SEEDS) {
      const { mesh, land } = generateIsland(seed, small)
      let landCells = 0
      for (let i = 0; i < mesh.count; i++) landCells += 1 - land.water[i]
      const frac = landCells / mesh.count
      expect(frac, seed).toBeGreaterThan(0.15)
      expect(frac, seed).toBeLessThan(0.6)
    }
  })

  it('separates lakes from the ocean', () => {
    for (const seed of SEEDS) {
      const { mesh, land } = generateIsland(seed, small)
      for (let i = 0; i < mesh.count; i++) {
        if (land.ocean[i]) expect(land.water[i]).toBe(1)
        // a lake cell never touches the ocean, or the flood would have reached it
        if (land.water[i] && !land.ocean[i]) {
          for (let k = mesh.neighborStart[i]; k < mesh.neighborStart[i + 1]; k++) expect(land.ocean[mesh.neighbors[k]]).toBe(0)
        }
      }
    }
  })

  it('has a consistent signed coast distance', () => {
    const { mesh, land } = generateIsland('coast', small)
    const d = land.coastDistance
    for (let i = 0; i < mesh.count; i++) {
      expect(d[i]).not.toBe(0)
      expect(d[i] < 0).toBe(land.ocean[i] === 1)
      for (let k = mesh.neighborStart[i]; k < mesh.neighborStart[i + 1]; k++) {
        const j = mesh.neighbors[k]
        if (land.ocean[i] === land.ocean[j]) expect(Math.abs(d[i] - d[j])).toBeLessThanOrEqual(1)
      }
    }
  })

  it('raising the sea level drowns land', () => {
    const count = (seaLevel: number) => {
      const { land } = generateIsland('flood', { ...small, seaLevel })
      return land.water.reduce((s, w) => s + (1 - w), 0)
    }
    expect(count(0.2)).toBeLessThan(count(0))
    expect(count(0)).toBeLessThan(count(-0.2))
  })
})
