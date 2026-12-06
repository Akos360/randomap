import { useEffect, useMemo, useRef, useState } from 'react'
import { buildMesh, poissonPoints, spacingFor } from './gen/mesh'
import { rngFromSeed } from './gen/random'
import { drawDebugCells } from './render2d/debugCells'

const SIZE = 1000
const CELLS = 8000

function generate(seed: string) {
  const t = performance.now()
  const mesh = buildMesh(poissonPoints(rngFromSeed(seed), SIZE, SIZE, spacingFor(SIZE, SIZE, CELLS)), SIZE, SIZE)
  return { mesh, ms: performance.now() - t }
}

// Phase 1 debug view: seed -> evenly scattered points -> Voronoi cells.
// The real map renderer and UI replace this in later phases.
export default function App() {
  const [seed, setSeed] = useState(() => new URLSearchParams(location.search).get('seed') ?? 'randomap')
  const canvas = useRef<HTMLCanvasElement>(null)

  const { mesh, ms } = useMemo(() => generate(seed), [seed])

  useEffect(() => {
    const c = canvas.current!
    const px = Math.round(c.clientWidth * devicePixelRatio)
    c.width = c.height = px
    drawDebugCells(c.getContext('2d')!, mesh)
    history.replaceState(null, '', `?seed=${encodeURIComponent(seed)}`)
  }, [mesh, seed])

  return (
    <main style={{ display: 'grid', gap: 12, justifyItems: 'center', padding: '24px 16px' }}>
      <h1 style={{ margin: 0 }}>RandoMap</h1>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        Seed
        <input id="seed" value={seed} onChange={(e) => setSeed(e.target.value)} style={{ font: 'inherit', padding: '4px 8px' }} />
        <button type="button" onClick={() => setSeed(Math.random().toString(36).slice(2, 8))} style={{ font: 'inherit' }}>Random</button>
      </label>
      <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--ink-soft)' }}>
        {mesh.count.toLocaleString()} cells in {ms.toFixed(0)} ms
      </p>
      <canvas ref={canvas} style={{ width: 'min(90vw, 80dvh)', aspectRatio: '1', background: 'rgba(255,255,255,0.25)' }} />
    </main>
  )
}
