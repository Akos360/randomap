import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { buildMapModel } from './render2d/model'
import { exportPng } from './render2d/exportPng'
import { ErrorBoundary } from './ui/ErrorBoundary'
import { MapView } from './ui/MapView'

const Scene3D = lazy(() => import('./render3d/Scene3D'))
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches
import { PARAM_SPECS, readState, writeState, type MapState } from './gen/params'
import { drawDebugCells } from './render2d/debugCells'
import { drawDebugLand, type DebugView } from './render2d/debugLand'
import { useIsland } from './ui/useIsland'

// Debug view of the generator until the styled map (Phase 7) and UI (Phase 9) land.
export default function App() {
  const [state, setState] = useState<MapState>(() => readState(location.search))
  const [view, setView] = useState<DebugView | 'cells' | 'map' | '3d'>('map')
  const [flying, setFlying] = useState(false)
  const { result, stage } = useIsland(state.seed, state.params)
  const canvas = useRef<HTMLCanvasElement>(null)
  const model = useMemo(() => (result ? buildMapModel(result.island) : null), [result])

  useEffect(() => {
    history.replaceState(null, '', writeState(state))
  }, [state])

  useEffect(() => {
    if (!result || view === 'map' || view === '3d') return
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
          <select id="view" value={view} onChange={(e) => setView(e.target.value as DebugView | 'cells' | 'map' | '3d')} style={{ font: 'inherit' }}>
            <option value="map">Map</option>
            <option value="3d">3D</option>
            <option value="biomes">Biomes</option>
            <option value="height">Height</option>
            <option value="moisture">Moisture</option>
            <option value="cells">Cells</option>
          </select>
        </label>
        <button type="button" disabled={!model} onClick={() => model && exportPng(model)} style={{ font: 'inherit' }}>Download PNG</button>
        {view === '3d' && <button type="button" aria-pressed={flying} onClick={() => setFlying((f) => !f)} style={{ font: 'inherit' }}>{flying ? 'Stop flying' : 'Fly around'}</button>}
      </div>
      <p id="status" style={{ margin: 0, fontSize: '0.85rem', color: 'var(--ink-soft)' }} aria-live="polite">
        {stage ? `${stage}…` : result ? `${result.island.mesh.count.toLocaleString()} cells in ${result.ms.toFixed(0)} ms` : 'Starting…'}
      </p>
      <div style={{ width: 'min(92vw, 82dvh)', aspectRatio: '1', opacity: stage ? 0.75 : 1, transition: 'opacity 150ms' }}>
        {view === 'map' ? model && <MapView model={model} />
          : view === '3d' ? model && (
            // any touch, drag or scroll on the 3D view hands the camera back to the user
            <div style={{ width: '100%', height: '100%' }} onPointerDown={() => setFlying(false)} onWheel={() => setFlying(false)}>
              <ErrorBoundary fallback={(retry) => (
                <p style={{ textAlign: 'center' }}>
                  The 3D view could not start. Your browser may not support WebGL, or the download failed.{' '}
                  <button type="button" onClick={retry} style={{ font: 'inherit' }}>Try again</button>
                </p>
              )}>
                <Suspense fallback={<p style={{ textAlign: 'center' }}>Loading 3D…</p>}>
                  <Scene3D model={model} flying={flying} onStopFlying={() => setFlying(false)} reducedMotion={reducedMotion} />
                </Suspense>
              </ErrorBoundary>
            </div>
          )
          : <canvas ref={canvas} style={{ width: '100%', height: '100%', background: 'rgba(255,255,255,0.25)' }} />}
      </div>
    </main>
  )
}
