import { useEffect, useRef, useState } from 'react'
import type { MapModel } from './render2d/model'
import { exportPng } from './render2d/exportPng'
import { MapView } from './ui/MapView'
import { PARAM_SPECS, readState, writeState, type MapState } from './gen/params'
import { drawDebugCells } from './render2d/debugCells'
import { drawDebugLand, type DebugView } from './render2d/debugLand'
import { useIsland } from './ui/useIsland'

// Debug view of the generator until the styled map (Phase 7) and UI (Phase 9) land.
export default function App() {
  const [state, setState] = useState<MapState>(() => readState(location.search))
  const [view, setView] = useState<DebugView | 'cells' | 'map'>('map')
  const [model, setModel] = useState<MapModel | null>(null)
  const { result, stage } = useIsland(state.seed, state.params)
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    history.replaceState(null, '', writeState(state))
  }, [state])

  useEffect(() => {
    if (!result || view === 'map') return
    const c = canvas.current!
    const px = Math.round(c.clientWidth * devicePixelRatio)
    c.width = c.height = px
    const ctx = c.getContext('2d')!
    if (view === 'cells') drawDebugCells(ctx, result.island.mesh)
    else drawDebugLand(ctx, result.island, view)
  }, [result, view])

  const set = (patch: Partial<MapState['params']>) => setState((s) => ({ ...s, params: { ...s.params, ...patch } }))

  return (
    <main style={{ display: 'grid', gap: 12, justifyItems: 'center', padding: '24px 16px' }}>
      <h1 style={{ margin: 0 }}>RandoMap</h1>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        Seed
        <input id="seed" value={state.seed} maxLength={64} onChange={(e) => setState((s) => ({ ...s, seed: e.target.value }))} style={{ font: 'inherit', padding: '4px 8px' }} />
        <button type="button" onClick={() => setState((s) => ({ ...s, seed: Math.random().toString(36).slice(2, 8) }))} style={{ font: 'inherit' }}>Random</button>
      </label>
      <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'center' }}>
        {PARAM_SPECS.map((spec) => (
          <label key={spec.key} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {spec.label}
            <input id={spec.key} type="range" min={spec.min} max={spec.max} step={spec.step} value={state.params[spec.key]}
              onChange={(e) => set({ [spec.key]: Number(e.target.value) })} />
          </label>
        ))}
        <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          View
          <select id="view" value={view} onChange={(e) => setView(e.target.value as DebugView | 'cells' | 'map')} style={{ font: 'inherit' }}>
            <option value="map">Map</option>
            <option value="biomes">Biomes</option>
            <option value="height">Height</option>
            <option value="moisture">Moisture</option>
            <option value="cells">Cells</option>
          </select>
        </label>
        <button type="button" disabled={!model} onClick={() => model && exportPng(model)} style={{ font: 'inherit' }}>Download PNG</button>
      </div>
      <p id="status" style={{ margin: 0, fontSize: '0.85rem', color: 'var(--ink-soft)' }} aria-live="polite">
        {stage ? `${stage}…` : result ? `${result.island.mesh.count.toLocaleString()} cells in ${result.ms.toFixed(0)} ms` : 'Starting…'}
      </p>
      <div style={{ width: 'min(92vw, 82dvh)', aspectRatio: '1', opacity: stage ? 0.75 : 1, transition: 'opacity 150ms' }}>
        {view === 'map'
          ? result && <MapView island={result.island} onModel={setModel} />
          : <canvas ref={canvas} style={{ width: '100%', height: '100%', background: 'rgba(255,255,255,0.25)' }} />}
      </div>
    </main>
  )
}
