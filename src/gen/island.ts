// The whole generation pipeline, one stage after another. Each stage draws
// from its own random stream (seed + stage name), so changing one stage's
// settings never reshuffles the stages before it.
import { computeClimate, type Climate } from './biomes'
import { DEFAULT_LAND, shapeLand, type Land, type LandParams } from './land'
import { buildMesh, poissonPoints, spacingFor, type Mesh } from './mesh'
import { rngFromSeed } from './random'
import { DEFAULT_SETTLEMENTS, placeSettlements, type SettlementParams, type Settlements } from './settlements'
import { computeWater, DEFAULT_WATER, type Water, type WaterParams } from './water'

export const MAP_SIZE = 1000

export interface IslandParams extends LandParams, WaterParams, SettlementParams {
  cells: number
}

export const DEFAULT_PARAMS: IslandParams = { cells: 16000, ...DEFAULT_LAND, ...DEFAULT_WATER, ...DEFAULT_SETTLEMENTS }

export interface Island {
  seed: string
  params: IslandParams
  mesh: Mesh
  land: Land
  water: Water
  climate: Climate
  settlements: Settlements
  /** Detailed height grid (see render3d/heightfield), added in the worker. */
  relief?: Float32Array
}

export const STAGES = ['Scattering points', 'Raising land', 'Running rivers', 'Growing biomes', 'Founding towns', 'Carving relief', 'Inking the map'] as const
export type Stage = (typeof STAGES)[number]

export function generateIsland(seed: string, params: IslandParams = DEFAULT_PARAMS, onStage?: (stage: Stage) => void): Island {
  const rng = (name: string) => rngFromSeed(`${seed}:${name}`)
  onStage?.('Scattering points')
  const mesh = buildMesh(poissonPoints(rng('mesh'), MAP_SIZE, MAP_SIZE, spacingFor(MAP_SIZE, MAP_SIZE, params.cells)), MAP_SIZE, MAP_SIZE)
  onStage?.('Raising land')
  const land = shapeLand(mesh, rng('land'), params)
  onStage?.('Running rivers')
  const water = computeWater(mesh, land, rng('water'), params)
  onStage?.('Growing biomes')
  const climate = computeClimate(mesh, land, water, params.seaLevel)
  onStage?.('Founding towns')
  const settlements = placeSettlements(mesh, land, water, climate, rng('settlements'), params)
  return { seed, params, mesh, land, water, climate, settlements }
}

/**
 * Every typed-array buffer in an island, each once, so a worker can transfer
 * them to the page instead of copying.
 */
export function islandBuffers(island: Island): ArrayBuffer[] {
  const found = new Set<ArrayBuffer>()
  for (const part of [island.mesh, island.land, island.water, island.climate]) {
    for (const v of Object.values(part)) if (ArrayBuffer.isView(v)) found.add(v.buffer as ArrayBuffer)
  }
  if (island.relief) found.add(island.relief.buffer as ArrayBuffer)
  return [...found]
}
