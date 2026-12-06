import { describe, expect, it } from 'vitest'
import { DEFAULT_PARAMS, generateIsland } from './island'
import { isTrainingWord, NameGen } from './names'
import { rngFromSeed } from './random'

const small = { ...DEFAULT_PARAMS, cells: 3000 }
const SEEDS = ['tortuga', 'kraken', 'atlantis', 'randomap', 's1', 's2', 's3']

describe('names', () => {
  it('are new, unique, capitalised words', () => {
    const gen = new NameGen(rngFromSeed('names'))
    const seen = new Set<string>()
    for (let i = 0; i < 300; i++) {
      const n = gen.next()
      expect(n).toMatch(/^[A-Z][a-z]{3,8}$/)
      expect(isTrainingWord(n)).toBe(false)
      expect(seen.has(n)).toBe(false)
      seen.add(n)
    }
  })
})

describe('settlements', () => {
  it('is identical for the same seed', () => {
    expect(generateIsland('tortuga', small).settlements).toEqual(generateIsland('tortuga', small).settlements)
  })

  it('places one capital, the towns and villages on dry buildable land, spread apart', () => {
    for (const seed of SEEDS) {
      const { mesh, land, water, settlements } = generateIsland(seed, small)
      const s = settlements.settlements
      expect(s.filter((x) => x.kind === 'capital')).toHaveLength(1)
      expect(s.filter((x) => x.kind === 'town').length, seed).toBe(small.towns)
      for (const t of s) {
        expect(land.ocean[t.cell]).toBe(0)
        expect(water.lake[t.cell]).toBe(0)
      }
      for (const a of s) for (const b of s) {
        if (a === b) continue
        const dx = mesh.points[2 * a.cell] - mesh.points[2 * b.cell], dy = mesh.points[2 * a.cell + 1] - mesh.points[2 * b.cell + 1]
        expect(Math.hypot(dx, dy)).toBeGreaterThan(mesh.width * 0.08 - 1e-6)
      }
    }
  })

  it('builds roads as unbroken paths over land between settlements', () => {
    for (const seed of SEEDS) {
      const { mesh, land, water, settlements } = generateIsland(seed, small)
      const towns = new Set(settlements.settlements.map((s) => s.cell))
      expect(settlements.roads.length, seed).toBeGreaterThan(0)
      for (const road of settlements.roads) {
        expect(towns.has(road[0])).toBe(true)
        expect(towns.has(road[road.length - 1])).toBe(true)
        for (let k = 0; k < road.length; k++) {
          expect(land.ocean[road[k]]).toBe(0)
          expect(water.lake[road[k]]).toBe(0)
          if (k === 0) continue
          const a = road[k - 1], b = road[k]
          let adjacent = false
          for (let n = mesh.neighborStart[a]; n < mesh.neighborStart[a + 1]; n++) if (mesh.neighbors[n] === b) adjacent = true
          expect(adjacent).toBe(true)
        }
      }
    }
  })

  it('names the island, peaks, lakes and rivers without repeats', () => {
    for (const seed of SEEDS) {
      const { settlements } = generateIsland(seed, small)
      const all = [settlements.islandName, ...settlements.settlements.map((s) => s.name), ...settlements.features.map((f) => f.name)]
      expect(new Set(all).size, seed).toBe(all.length)
      expect(settlements.features.some((f) => f.kind === 'river'), seed).toBe(true)
    }
  })
})
