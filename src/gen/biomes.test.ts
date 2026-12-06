import { describe, expect, it } from 'vitest'
import { Biome, landBiome } from './biomes'
import { DEFAULT_PARAMS, generateIsland } from './island'

const small = { ...DEFAULT_PARAMS, cells: 3000 }
const SEEDS = ['tortuga', 'kraken', 'atlantis', 'randomap', 's1', 's2', 's3']

describe('biomes', () => {
  it('matches water: ocean is Ocean, lakes are Lake, land is a land biome', () => {
    for (const seed of SEEDS) {
      const { mesh, land, water, climate } = generateIsland(seed, small)
      for (let i = 0; i < mesh.count; i++) {
        const b = climate.biome[i]
        if (land.ocean[i]) expect(b).toBe(Biome.Ocean)
        else if (water.lake[i]) expect(b).toBe(Biome.Lake)
        else expect(b).toBeGreaterThanOrEqual(Biome.Beach)
      }
    }
  })

  it('gives every island a varied mix of land biomes', () => {
    for (const seed of SEEDS) {
      const { climate } = generateIsland(seed, small)
      const kinds = new Set(Array.from(climate.biome).filter((b) => b >= Biome.Beach))
      expect(kinds.size, seed).toBeGreaterThanOrEqual(6)
    }
  })

  it('puts snow only up high and beaches only on the shore', () => {
    for (const seed of SEEDS) {
      const { mesh, land, water, climate } = generateIsland(seed, small)
      for (let i = 0; i < mesh.count; i++) {
        if (climate.biome[i] === Biome.Snow) expect(water.filled[i]).toBeGreaterThan(0.5)
        if (climate.biome[i] === Biome.Beach) expect(land.coastDistance[i]).toBe(1)
      }
    }
  })

  it('follows the climate table at its corners', () => {
    expect(landBiome(0.05, 0.9)).toBe(Biome.Snow)
    expect(landBiome(0.05, 0.1)).toBe(Biome.Rock)
    expect(landBiome(0.9, 0.05)).toBe(Biome.Desert)
    expect(landBiome(0.9, 0.95)).toBe(Biome.Rainforest)
    expect(landBiome(0.5, 0.3)).toBe(Biome.Grassland)
  })
})
