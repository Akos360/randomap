// Climate and biomes. Temperature falls with height and towards the north;
// the biome is then looked up from temperature and moisture, like the
// Whittaker climate diagram used in geography.
import type { Land } from './land'
import type { Mesh } from './mesh'
import type { Water } from './water'

export const Biome = {
  Ocean: 0,
  Lake: 1,
  Beach: 2,
  Marsh: 3,
  Desert: 4,
  Grassland: 5,
  Shrubland: 6,
  Forest: 7,
  Rainforest: 8,
  Taiga: 9,
  Tundra: 10,
  Rock: 11,
  Snow: 12,
} as const
export type Biome = (typeof Biome)[keyof typeof Biome]

export const BIOME_NAMES: Record<Biome, string> = {
  0: 'Ocean', 1: 'Lake', 2: 'Beach', 3: 'Marsh', 4: 'Desert', 5: 'Grassland', 6: 'Shrubland',
  7: 'Forest', 8: 'Rainforest', 9: 'Taiga', 10: 'Tundra', 11: 'Rock', 12: 'Snow',
}

export interface Climate {
  /** 0 (freezing) … 1 (hot). */
  temperature: Float32Array
  biome: Uint8Array
}

/** Whittaker-style lookup for ordinary land. */
export function landBiome(temperature: number, moisture: number): Biome {
  if (temperature < 0.2) return moisture < 0.35 ? Biome.Rock : Biome.Snow
  if (temperature < 0.38) return moisture < 0.4 ? Biome.Tundra : Biome.Taiga
  if (temperature < 0.7) {
    if (moisture < 0.14) return Biome.Desert
    if (moisture < 0.45) return Biome.Grassland
    if (moisture < 0.85) return Biome.Forest
    return Biome.Rainforest
  }
  if (moisture < 0.2) return Biome.Desert
  if (moisture < 0.4) return Biome.Shrubland
  if (moisture < 0.7) return Biome.Forest
  return Biome.Rainforest
}

export function computeClimate(mesh: Mesh, land: Land, water: Water, seaLevel: number): Climate {
  const { count, points, height } = mesh
  const temperature = new Float32Array(count)
  const biome = new Uint8Array(count)
  const top = 1 - seaLevel

  for (let i = 0; i < count; i++) {
    const h = Math.max(0, (water.filled[i] - seaLevel) / top) // 0 at the shore, 1 on the highest peak
    const north = points[2 * i + 1] / height // 0 at the top of the map
    temperature[i] = Math.min(1, Math.max(0, 1.05 - 0.95 * h - 0.2 * (1 - north)))

    if (land.ocean[i]) biome[i] = Biome.Ocean
    else if (water.lake[i]) biome[i] = Biome.Lake
    else if (land.coastDistance[i] === 1 && h < 0.06) biome[i] = Biome.Beach
    else if (h < 0.12 && water.moisture[i] > 0.9) biome[i] = Biome.Marsh
    else biome[i] = landBiome(temperature[i], water.moisture[i])
  }
  return { temperature, biome }
}
