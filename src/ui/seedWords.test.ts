import { describe, expect, it } from 'vitest'
import { dailySeed, randomSeed, utcDay } from './seedWords'

describe('seed words', () => {
  it('makes word-word seeds', () => {
    expect(randomSeed()).toMatch(/^[a-z]+-[a-z]+$/)
  })
  it('gives everyone the same island on one day and a new one the next', () => {
    expect(dailySeed('2026-12-06')).toBe(dailySeed('2026-12-06'))
    const week = ['01', '02', '03', '04', '05', '06', '07'].map((d) => dailySeed(`2026-12-${d}`))
    expect(new Set(week).size).toBeGreaterThan(5)
  })
  it('uses the UTC date', () => {
    expect(utcDay(new Date('2026-12-06T23:30:00Z'))).toBe('2026-12-06')
  })
})
