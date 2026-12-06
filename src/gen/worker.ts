// Runs the generator off the main thread so the page never freezes while an
// island is being built. Stages are cached between runs, so their arrays are
// copied to the page, not transferred (transferring would empty the cache).
import * as Comlink from 'comlink'
import { buildMapModel } from '../render2d/model'
import { drawThumbnail } from '../render2d/thumbnail'
import { buildHeightfield } from '../render3d/heightfield'
import { generateIsland, waterKey, type IslandParams, type StageCache, type Stage } from './island'

const cache: StageCache = {}
let reliefCache: { key: string; value: Float32Array } | null = null

const api = {
  /**
   * preview: a quick version for while a slider is moving: no relief, contours,
   * streams or fine symbols. The page asks for the full version once it settles.
   */
  generate(seed: string, params: IslandParams, onStage?: (stage: Stage) => void, preview = false) {
    const t = performance.now()
    const island = generateIsland(seed, params, onStage, cache)
    const rKey = waterKey(seed, params)
    if (reliefCache?.key === rKey) island.relief = reliefCache.value
    // a preview borrows the last relief of the same island: its shading is close enough while dragging
    else if (preview) { if (reliefCache?.key.startsWith(`${seed}|${params.cells}|`)) island.relief = reliefCache.value }
    else {
      onStage?.('Carving relief')
      island.relief = buildHeightfield(island)
      reliefCache = { key: rKey, value: island.relief }
    }
    onStage?.('Inking the map')
    // The whole map model, colour layers included, is built here so the page never blocks.
    const model = buildMapModel(island, preview)
    const bitmaps: ImageBitmap[] = []
    for (const key of ['tint', 'tintFlat'] as const) {
      const c = model[key]
      if (c instanceof OffscreenCanvas) { const bmp = c.transferToImageBitmap(); model[key] = bmp; bitmaps.push(bmp) }
    }
    const result = { island, model, ms: performance.now() - t, preview }
    return Comlink.transfer(result, bitmaps)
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
