import { useEffect, useMemo, useRef, useState } from 'react'
import { DEFAULT_PARAMS, generateIsland } from './gen/island'
import { drawDebugCells } from './render2d/debugCells'
import { drawDebugLand, type DebugView } from './render2d/debugLand'

function generate(seed: string, seaLevel: number) {
  const t = performance.now()
  const island = generateIsland(seed, { ...DEFAULT_PARAMS, seaLevel })
  return { island, ms: performance.now() - t }
}

// Debug view of the generator stages so far (cells, land, water, biomes).
// The real map renderer and UI replace this in later phases.
export default function App() {
  const [seed, setSeed] = useState(() => new URLSearchParams(location.search).get('seed') ?? 'randomap')
  const [seaLevel, setSeaLevel] = useState(0)
  const [view, setView] = useState<DebugView | 'cells'>('biomes')
  const canvas = useRef<HTMLCanvasElement>(null)

  const { island, ms } = useMemo(() => generate(seed, seaLevel), [seed, seaLevel])
  const { mesh } = island

  useEffect(() => {
    const c = canvas.current!
    const px = Math.round(c.clientWidth * devicePixelRatio)
    c.width = c.height = px
    const ctx = c.getContext('2d')!
    if (view === 'cells') drawDebugCells(ctx, mesh)
    else drawDebugLand(ctx, island, view)
    history.replaceState(null, '', `?seed=${encodeURIComponent(seed)}`)
  }, [island, mesh, seed, view])

  return (
    <main style={{ display: 'grid', gap: 12, justifyItems: 'center', padding: '24px 16px' }}>
      <h1 style={{ margin: 0 }}>RandoMap</h1>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        Seed
        <input id="seed" value={seed} onChange={(e) => setSeed(e.target.value)} style={{ font: 'inherit', padding: '4px 8px' }} />
        <button type="button" onClick={() => setSeed(Math.random().toString(36).slice(2, 8))} style={{ font: 'inherit' }}>Random</button>
      </label>
      <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'center' }}>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          Sea level
          <input id="seaLevel" type="range" min={-0.3} max={0.3} step={0.01} value={seaLevel} onChange={(e) => setSeaLevel(Number(e.target.value))} />
        </label>
        <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          View
          <select id="view" value={view} onChange={(e) => setView(e.target.value as DebugView | 'cells')} style={{ font: 'inherit' }}>
            <option value="biomes">Biomes</option>
            <option value="height">Height</option>
            <option value="moisture">Moisture</option>
            <option value="cells">Cells</option>
          </select>
        </label>
      </div>
      <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--ink-soft)' }}>
        {mesh.count.toLocaleString()} cells in {ms.toFixed(0)} ms
      </p>
      <canvas ref={canvas} style={{ width: 'min(90vw, 80dvh)', aspectRatio: '1', background: 'rgba(255,255,255,0.25)' }} />
    </main>
  )
}
