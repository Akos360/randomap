import * as Comlink from 'comlink'
import { useEffect, useRef, useState } from 'react'
import type { Island, IslandParams, Stage } from '../gen/island'
import type { GeneratorApi } from '../gen/worker'
import type { MapModel } from '../render2d/model'

export interface IslandResult {
  island: Island
  model: MapModel
  ms: number
}

interface Job { seed: string; params: IslandParams; preview: boolean }

/**
 * Builds islands in a Web Worker. While a slider is being dragged, requests
 * pile up faster than the worker finishes them; only the newest waiting
 * request is kept, so the map catches up with the slider instead of
 * replaying every step. Changes to the same seed (slider moves) first get a
 * quick preview; the full-detail version follows once the requests stop.
 */
export function useIsland(seed: string, params: IslandParams) {
  const [result, setResult] = useState<IslandResult | null>(null)
  const [stage, setStage] = useState<Stage | null>(null)
  const worker = useRef<{ api: Comlink.Remote<GeneratorApi>; busy: boolean; next: Job | null; lastSeed: string | null } | null>(null)

  useEffect(() => {
    const w = new Worker(new URL('../gen/worker.ts', import.meta.url), { type: 'module' })
    worker.current = { api: Comlink.wrap<GeneratorApi>(w), busy: false, next: null, lastSeed: null }
    return () => { w.terminate(); worker.current = null }
  }, [])

  useEffect(() => {
    const w = worker.current
    if (!w) return
    w.next = { seed, params, preview: w.lastSeed === seed }
    w.lastSeed = seed
    const run = async () => {
      if (w.busy || !w.next) return
      const job = w.next
      w.next = null
      w.busy = true
      try {
        const r = await w.api.generate(job.seed, job.params, Comlink.proxy((s: Stage) => setStage(s)), job.preview)
        if (worker.current === w) setResult(r)
        // the slider has settled on this preview: now build it in full
        if (job.preview && !w.next) w.next = { ...job, preview: false }
      } finally {
        w.busy = false
        if (worker.current === w) {
          if (w.next) void run()
          else setStage(null)
        }
      }
    }
    void run()
  }, [seed, params])

  return { result, stage }
}
