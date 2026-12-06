// Runs the generator off the main thread so the page never freezes while an
// island is being built. The finished typed arrays are transferred, not copied.
import * as Comlink from 'comlink'
import { generateIsland, islandBuffers, type IslandParams, type Stage } from './island'

const api = {
  generate(seed: string, params: IslandParams, onStage?: (stage: Stage) => void) {
    const t = performance.now()
    const island = generateIsland(seed, params, onStage)
    const result = { island, ms: performance.now() - t }
    return Comlink.transfer(result, islandBuffers(island))
  },
}

export type GeneratorApi = typeof api

Comlink.expose(api)
