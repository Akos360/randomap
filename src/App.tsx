import { hashSeed } from './gen/random'

// Placeholder until the generator and renderers land (plan phases 1–9).
export default function App() {
  const seed = 'randomap'
  return (
    <main style={{ display: 'grid', placeItems: 'center', minHeight: '100dvh', padding: '0 16px', textAlign: 'center' }}>
      <div>
        <h1 style={{ fontSize: '3rem', margin: 0 }}>RandoMap</h1>
        <p style={{ color: 'var(--ink-soft)' }}>Type a seed, get an island. Under construction.</p>
        <p style={{ fontSize: '0.8rem', color: 'var(--ink-soft)' }}>
          seed “{seed}” → {hashSeed(seed)}
        </p>
      </div>
    </main>
  )
}
