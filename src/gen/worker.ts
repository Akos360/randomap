// Runs the generator off the main thread so the page never freezes while an
// island is being built. The finished typed arrays are transferred, not copied.
import * as Comlink from 'comlink'
import { buildMapModel } from '../render2d/model'
import { drawThumbnail } from '../render2d/thumbnail'
import { buildHeightfield } from '../render3d/heightfield'
import { generateIsland, islandBuffers, type IslandParams, type Stage } from './island'

const api = {
  generate(seed: string, params: IslandParams, onStage?: (stage: Stage) => void) {
    const t = performance.now()
    const island = generateIsland(seed, params, onStage)
    onStage?.('Carving relief')
    island.relief = buildHeightfield(island)
    onStage?.('Inking the map')
    // The whole map model, colour layers included, is built here so the page never blocks.
    const model = buildMapModel(island)
    const bitmaps: ImageBitmap[] = []
    for (const key of ['tint', 'tintFlat'] as const) {
      const c = model[key]
      if (c instanceof OffscreenCanvas) { const bmp = c.transferToImageBitmap(); model[key] = bmp; bitmaps.push(bmp) }
    }
    const result = { island, model, ms: performance.now() - t }
    return Comlink.transfer(result, [...islandBuffers(island), ...bitmaps])
  },
  /** A small WebP picture of the island plus its name, for the gallery. */
  async thumbnail(seed: string, params: IslandParams, size: number) {
    const island = generateIsland(seed, params)
    const canvas = new OffscreenCanvas(size, size)
    drawThumbnail(canvas.getContext('2d')!, island, size)
    const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.85 })
    return { blob, name: island.settlements.islandName }
  },
}

export type GeneratorApi = typeof api

Comlink.expose(api)
