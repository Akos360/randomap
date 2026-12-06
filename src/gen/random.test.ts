import { describe, expect, it } from 'vitest'
import { hashSeed, rngFromSeed } from './random'

describe('seeded randomness', () => {
  it('same seed gives the same sequence', () => {
    const a = rngFromSeed('tortuga'), b = rngFromSeed('tortuga')
    for (let i = 0; i < 1000; i++) expect(a()).toBe(b())
  })

  it('different seeds give different sequences', () => {
    expect(hashSeed('tortuga')).not.toBe(hashSeed('tortugb'))
    expect(rngFromSeed('a')()).not.toBe(rngFromSeed('b')())
  })

  it('stays in [0, 1) and is roughly uniform', () => {
    const r = rngFromSeed('uniform')
    const buckets = new Array(10).fill(0)
    for (let i = 0; i < 100_000; i++) {
      const x = r()
      expect(x).toBeGreaterThanOrEqual(0)
      expect(x).toBeLessThan(1)
      buckets[Math.floor(x * 10)]++
    }
    for (const n of buckets) expect(Math.abs(n - 10_000)).toBeLessThan(500)
  })
})
