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

/**
 * Builds islands in a Web Worker. While a slider is being dragged, requests
 * pile up faster than the worker finishes them; only the newest waiting
 * request is kept, so the map catches up with the slider instead of
 * replaying every step.
 */
export function useIsland(seed: string, params: IslandParams) {
  const [result, setResult] = useState<IslandResult | null>(null)
  const [stage, setStage] = useState<Stage | null>(null)
  const worker = useRef<{ api: Comlink.Remote<GeneratorApi>; busy: boolean; next: { seed: string; params: IslandParams } | null } | null>(null)

  useEffect(() => {
    const w = new Worker(new URL('../gen/worker.ts', import.meta.url), { type: 'module' })
    worker.current = { api: Comlink.wrap<GeneratorApi>(w), busy: false, next: null }
    return () => { w.terminate(); worker.current = null }
  }, [])

  useEffect(() => {
    const w = worker.current
    if (!w) return
    w.next = { seed, params }
    const run = async () => {
      if (w.busy || !w.next) return
      const job = w.next
      w.next = null
      w.busy = true
      try {
        const r = await w.api.generate(job.seed, job.params, Comlink.proxy((s: Stage) => setStage(s)))
        if (worker.current === w) setResult(r)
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
