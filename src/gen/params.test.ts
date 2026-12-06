import { describe, expect, it } from 'vitest'
import { DEFAULT_PARAMS, generateIsland, islandBuffers } from './island'
import { DEFAULT_SEED, readState, writeState } from './params'

describe('URL state', () => {
  it('round-trips seed and settings', () => {
    const state = { seed: 'tortuga bay', params: { ...DEFAULT_PARAMS, seaLevel: 0.12, towns: 6, rivers: 1.5 } }
    expect(readState(writeState(state))).toEqual(state)
  })

  it('keeps links short: only non-default settings are written', () => {
    expect(writeState({ seed: 'abc', params: DEFAULT_PARAMS })).toBe('?seed=abc')
  })

  it('falls back or clamps on bad input', () => {
    const s = readState('?seed=&sea=banana&towns=99&rivers=-5&rough=1.23')
    expect(s.seed).toBe(DEFAULT_SEED)
    expect(s.params.seaLevel).toBe(DEFAULT_PARAMS.seaLevel)
    expect(s.params.towns).toBe(8)
    expect(s.params.rivers).toBe(0.3)
    expect(s.params.roughness).toBe(1.25) // snapped to the 0.05 step
  })

  it('limits the seed length', () => {
    expect(readState('?seed=' + 'x'.repeat(500)).seed).toHaveLength(64)
  })
})

describe('worker transfer', () => {
  it('lists every typed-array buffer exactly once', () => {
    const island = generateIsland('t', { ...DEFAULT_PARAMS, cells: 500 })
    const buffers = islandBuffers(island)
    expect(new Set(buffers).size).toBe(buffers.length)
    expect(buffers).toContain(island.mesh.points.buffer)
    expect(buffers).toContain(island.water.moisture.buffer)
    expect(buffers).toContain(island.climate.biome.buffer)
  })
})
