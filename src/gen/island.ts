// The whole generation pipeline, one stage after another. Each stage draws
// from its own random stream (seed + stage name), so changing one stage's
// settings never reshuffles the stages before it.
import { computeClimate, type Climate } from './biomes'
import { DEFAULT_LAND, shapeLand, type Land, type LandParams } from './land'
import { buildMesh, poissonPoints, spacingFor, type Mesh } from './mesh'
import { rngFromSeed } from './random'
import { computeWater, DEFAULT_WATER, type Water, type WaterParams } from './water'

export const MAP_SIZE = 1000

export interface IslandParams extends LandParams, WaterParams {
  cells: number
}

export const DEFAULT_PARAMS: IslandParams = { cells: 8000, ...DEFAULT_LAND, ...DEFAULT_WATER }

export interface Island {
  seed: string
  params: IslandParams
  mesh: Mesh
  land: Land
  water: Water
  climate: Climate
}

export function generateIsland(seed: string, params: IslandParams = DEFAULT_PARAMS): Island {
  const stage = (name: string) => rngFromSeed(`${seed}:${name}`)
  const mesh = buildMesh(poissonPoints(stage('mesh'), MAP_SIZE, MAP_SIZE, spacingFor(MAP_SIZE, MAP_SIZE, params.cells)), MAP_SIZE, MAP_SIZE)
  const land = shapeLand(mesh, stage('land'), params)
  const water = computeWater(mesh, land, stage('water'), params)
  const climate = computeClimate(mesh, land, water, params.seaLevel)
  return { seed, params, mesh, land, water, climate }
}
