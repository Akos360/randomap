import { type CSSProperties, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { DEFAULT_PARAMS } from './gen/island'
import { PARAM_SPECS, readState, writeState, type MapState, type ParamSpec } from './gen/params'
import { drawDebugCells } from './render2d/debugCells'
import { drawDebugLand, type DebugView } from './render2d/debugLand'
import { exportPng } from './render2d/exportPng'
import { ErrorBoundary } from './ui/ErrorBoundary'
import { Gallery } from './ui/Gallery'
import { MapView, type Insets } from './ui/MapView'
import { randomSeed } from './ui/seedWords'
import { useIsland } from './ui/useIsland'

const Scene3D = lazy(() => import('./render3d/Scene3D'))

type View = 'map' | '3d' | DebugView | 'cells'

const DEBUG = new URLSearchParams(location.search).has('debug')
const HAS_WEBGL = (() => {
  try { return !!document.createElement('canvas').getContext('webgl2') } catch { return false }
})()
const NARROW = '(max-width: 640px)'
// Space the floating bars take up, so the whole map fits between them at first.
const INSETS_WIDE: Insets = { top: 68, bottom: 88, side: 20 }
const INSETS_NARROW: Insets = { top: 60, bottom: 80, side: 8 }
// with the settings sheet up on a phone, the map refits above it so changes stay visible (sheet is 55dvh)
const insetsSheet = (): Insets => ({ top: 60, bottom: Math.round(innerHeight * 0.55) + 8, side: 8 })

function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const m = matchMedia(query)
      m.addEventListener('change', onChange)
      return () => m.removeEventListener('change', onChange)
    },
    () => matchMedia(query).matches,
  )
}

function initialState(): MapState {
  const state = readState(location.search)
  // A first visit without a link gets its own island instead of the same default every time.
  return new URLSearchParams(location.search).has('seed') ? state : { ...state, seed: randomSeed() }
}

const HISTORY = 10 // islands the back button can return to
const INK_KEY = 'randomap:ink'

// Starting points for the sliders; each keeps the current seed.
const PRESETS: { name: string; params: Partial<MapState['params']> }[] = [
  { name: 'Archipelago', params: { seaLevel: 0.18, roughness: 1.5, rivers: 0.8, towns: 6 } },
  { name: 'Big island', params: { seaLevel: -0.25, roughness: 0.8, rivers: 1.2, towns: 8 } },
  { name: 'Rugged highlands', params: { seaLevel: -0.05, roughness: 1.6, rivers: 1.4, towns: 3 } },
  { name: 'Dry lands', params: { seaLevel: 0.1, roughness: 1, rivers: 0.3, towns: 3 } },
]

function formatValue(spec: ParamSpec, v: number): string {
  if (spec.key === 'towns') return String(v)
  if (spec.key === 'seaLevel') return v === 0 ? '0' : `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}`
  return `${v.toFixed(2)}×`
}

export default function App() {
  const [state, setState] = useState<MapState>(initialState)
  const [view, setView] = useState<View>('map')
  const [flying, setFlying] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [toast, setToast] = useState('')
  const [spins, setSpins] = useState(0)
  const [galleryOpen, setGalleryOpen] = useState(false)
  const [galleryVersion, setGalleryVersion] = useState(0)
  const [saving, setSaving] = useState(false)
  const [past, setPast] = useState<MapState[]>([])
  const [ink, setInk] = useState(() => localStorage.getItem(INK_KEY) === '1')
  const { result, stage } = useIsland(state.seed, state.params)
  const model = result?.model ?? null
  const narrow = useMedia(NARROW)
  const reducedMotion = useMedia('(prefers-reduced-motion: reduce)')
  const debugCanvas = useRef<HTMLCanvasElement>(null)
  const settings = useRef<HTMLDialogElement>(null)
  const toastTimer = useRef(0)
  const islandName = result?.island.settlements.islandName
  const insets = useMemo(() => (!narrow ? INSETS_WIDE : settingsOpen ? insetsSheet() : INSETS_NARROW), [narrow, settingsOpen])

  useEffect(() => {
    history.replaceState(null, '', writeState(state) + (DEBUG ? '&debug' : ''))
  }, [state])

  useEffect(() => {
    document.title = islandName ? `${islandName} · RandoMap` : 'RandoMap'
  }, [islandName])

  useEffect(() => {
    const d = settings.current!
    if (settingsOpen && !d.open) {
      d.show()
      d.querySelector<HTMLInputElement>('input[type=range]')?.focus()
    } else if (!settingsOpen && d.open) d.close()
  }, [settingsOpen])

  useEffect(() => {
    if (!result || view === 'map' || view === '3d') return
    const c = debugCanvas.current!
    c.width = c.height = Math.round(c.clientWidth * devicePixelRatio)
    const ctx = c.getContext('2d')!
    if (view === 'cells') drawDebugCells(ctx, result.island.mesh)
    else drawDebugLand(ctx, result.island, view)
  }, [result, view])

  const notify = useCallback((text: string) => {
    setToast(text)
    clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(''), 2600)
  }, [])

  // Moving to another island remembers the current one for the back button.
  const goTo = useCallback((next: MapState) => {
    setPast((p) => [...p, state].slice(-HISTORY))
    setState(next)
  }, [state])
  const reroll = useCallback(() => {
    goTo({ ...state, seed: randomSeed() })
    setSpins((n) => n + 1)
  }, [goTo, state])
  const back = useCallback(() => {
    if (!past.length) return
    setState(past[past.length - 1])
    setPast((p) => p.slice(0, -1))
    setSpins((n) => n - 1)
  }, [past])

  useEffect(() => { localStorage.setItem(INK_KEY, ink ? '1' : '0') }, [ink])
  const toggleView = useCallback(() => {
    if (!HAS_WEBGL) return
    setView((v) => (v === '3d' ? 'map' : '3d'))
    setFlying(false)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return
      if (e.key === 'Escape') { setSettingsOpen(false); setFlying(false); return }
      // typing a seed must not trigger shortcuts
      if ((e.target as HTMLElement).matches('input:not([type=range]), textarea, select')) return
      if (document.querySelector('dialog.gallery[open]')) return
      const k = e.key.toLowerCase()
      if (k === 'r') reroll()
      else if (k === 'b') back()
      else if (k === 'i') setInk((v) => !v)
      else if (k === 'm') toggleView()
      else if (k === 's') setSettingsOpen((o) => !o)
      else if (k === 'g') setGalleryOpen(true)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [reroll, back, toggleView])

  const share = async () => {
    const url = location.href
    const title = islandName ? `${islandName} · RandoMap` : 'RandoMap'
    // Phones get the system share sheet; desktops get a copied link, which is what people expect there.
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      try { await navigator.share({ title, text: `Explore the island of ${islandName}`, url }); return }
      catch (err) { if ((err as Error).name === 'AbortError') return }
    }
    try {
      await navigator.clipboard.writeText(url)
      notify('Link copied. Anyone who opens it sees this island.')
    } catch {
      notify('Copying was blocked. Copy the link from the address bar.')
    }
  }

  const download = async () => {
    if (!model) return
    notify('Drawing a large map for download…')
    await exportPng(model, ink)
  }

  const save = async () => {
    setSaving(true)
    try {
      const { saveIsland } = await import('./gallery/store')
      const { created } = await saveIsland(state)
      notify(created ? `${islandName} is now in the gallery.` : `${islandName} is already in the gallery.`)
      setGalleryVersion((n) => n + 1)
    } catch {
      notify('Saving failed. Check your connection and try again.')
    } finally {
      setSaving(false)
    }
  }

  const copySeed = async () => {
    try {
      await navigator.clipboard.writeText(state.seed)
      notify(`Seed “${state.seed}” copied.`)
    } catch {
      notify('Copying was blocked. Select the seed and copy it by hand.')
    }
  }

  const setParam = (key: ParamSpec['key'], v: number) => setState((s) => ({ ...s, params: { ...s.params, [key]: v } }))
  const isDefault = PARAM_SPECS.every((p) => state.params[p.key] === DEFAULT_PARAMS[p.key])

  return (
    <div className="app">
      <main className="stage" aria-busy={!!stage}>
        {view === 'map' ? model && <MapView model={model} insets={insets} ink={ink} />
          : view === '3d' ? model && (
            // any touch, drag or scroll on the 3D view hands the camera back to the user
            <div className="scene" onPointerDown={() => setFlying(false)} onWheel={() => setFlying(false)}>
              <ErrorBoundary fallback={(retry) => (
                <p className="notice">
                  The 3D view could not start. Your browser may not support WebGL, or the download failed.{' '}
                  <button type="button" className="btn" onClick={retry}>Try again</button>
                </p>
              )}>
                <Suspense fallback={<p className="notice">Raising the land…</p>}>
                  <Scene3D model={model} flying={flying} onStopFlying={() => setFlying(false)} reducedMotion={reducedMotion} />
                </Suspense>
              </ErrorBoundary>
            </div>
          )
          : <canvas ref={debugCanvas} className="debug-canvas" />}
      </main>

      <header className="bar topbar">
        <h1 className="wordmark">RandoMap</h1>
        <div className="seg" role="group" aria-label="View">
          <button type="button" aria-pressed={view === 'map'} onClick={() => { setView('map'); setFlying(false) }} title="Map view (M)">Map</button>
          <button type="button" aria-pressed={view === '3d'} onClick={() => setView('3d')} disabled={!HAS_WEBGL}
            title={HAS_WEBGL ? '3D view (M)' : '3D needs WebGL, which this browser has turned off'}>3D</button>
        </div>
        <div className="actions">
          {view === '3d' && (
            <button type="button" className="btn" aria-pressed={flying} onClick={() => setFlying((f) => !f)} aria-label={flying ? 'Stop flying' : 'Fly around the island'} title={flying ? 'Stop flying' : 'Fly around the island'}>
              <Icon d="M21 3L3 10.5l7 2.5 2.5 7zM10 13l11-10" />
              <span className="lbl">{flying ? 'Stop' : 'Fly'}</span>
            </button>
          )}
          {view === 'map' && (
            <button type="button" className="btn" aria-pressed={ink} onClick={() => setInk((v) => !v)} aria-label="Ink on dark paper" title="Ink on dark paper (I)">
              <Icon d="M12 3a9 9 0 100 18V3z M12 3a9 9 0 010 18" />
              <span className="lbl">Ink</span>
            </button>
          )}
          <button type="button" className="btn" onClick={share} disabled={!result} aria-label="Share this island" title="Share this island">
            <Icon d="M15 5l-6 4m0 6l6 4M18 7a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM6 14.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM18 22a2.5 2.5 0 100-5 2.5 2.5 0 000 5z" />
            <span className="lbl">Share</span>
          </button>
          <button type="button" className="btn" onClick={download} disabled={!model} aria-label="Download map as PNG" title="Download map as PNG">
            <Icon d="M12 3v12m-5-5l5 5 5-5M4 20h16" />
            <span className="lbl">PNG</span>
          </button>
          <button type="button" className="btn" onClick={() => setGalleryOpen(true)} aria-label="Gallery and island of the day" title="Gallery and island of the day (G)">
            <Icon d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" />
            <span className="lbl">Gallery</span>
          </button>
          <button type="button" className="btn" aria-expanded={settingsOpen} aria-controls="settings" onClick={() => setSettingsOpen((o) => !o)} aria-label="Island settings" title="Island settings (S)">
            <Icon d="M4 6h9m4 0h3M4 12h3m4 0h9M4 18h11m4 0h1M15 4v4M9 10v4M17 16v4" />
            <span className="lbl">Settings</span>
          </button>
        </div>
      </header>

      <footer className="bar seedbar">
        <label className="seed-field">
          <span className="seed-label">Seed</span>
          <input id="seed" value={state.seed} maxLength={64} spellCheck={false} autoComplete="off"
            onChange={(e) => setState((s) => ({ ...s, seed: e.target.value }))} />
        </label>
        <button type="button" className="btn icon" onClick={copySeed} aria-label="Copy seed" title="Copy seed">
          <Icon d="M9 9h11v11H9zM5 15H4V4h11v1" />
        </button>
        <button type="button" className="btn icon" onClick={back} disabled={!past.length} aria-label="Previous island" title="Previous island (B)">
          <Icon d="M9 14L4 9l5-5M4 9h11a5 5 0 010 10h-3" />
        </button>
        <button type="button" className="seal" onClick={reroll} aria-label="New island" title="New island (R)">
          <WaxSeal turn={spins} />
        </button>
        <button type="button" className="btn" onClick={save} disabled={!result || saving || !!stage} aria-label="Save to gallery" title="Save to gallery">
          <Icon d="M6 3h12v18l-6-4-6 4z" />
          <span className="lbl">{saving ? 'Saving…' : 'Save'}</span>
        </button>
        <p id="status" className="status" aria-live="polite">
          {stage ? `${stage}…` : result ? `${result.island.mesh.count.toLocaleString()} cells · ${result.ms.toFixed(0)} ms` : 'Surveying…'}
        </p>
      </footer>

      <dialog id="settings" ref={settings} className="sheet" aria-labelledby="settings-title" onClose={() => setSettingsOpen(false)}>
        <div className="sheet-head">
          <h2 id="settings-title">Island settings</h2>
          <button type="button" className="btn close" onClick={() => setSettingsOpen(false)} aria-label="Close settings">
            <Icon d="M6 6l12 12M18 6L6 18" />
          </button>
        </div>
        <div className="presets" role="group" aria-label="Presets">
          {PRESETS.map((p) => (
            <button type="button" key={p.name} className="btn chip"
              aria-pressed={Object.entries(p.params).every(([k, v]) => state.params[k as ParamSpec['key']] === v)}
              onClick={() => setState((s) => ({ ...s, params: { ...s.params, ...p.params } }))}>{p.name}</button>
          ))}
        </div>
        {PARAM_SPECS.map((spec) => {
          const v = state.params[spec.key]
          return (
            <div className="field" key={spec.key}>
              <label htmlFor={spec.key}>{spec.label}</label>
              <output htmlFor={spec.key}>{formatValue(spec, v)}</output>
              <input id={spec.key} type="range" min={spec.min} max={spec.max} step={spec.step} value={v}
                aria-valuetext={formatValue(spec, v)}
                style={{ '--pct': `${((v - spec.min) / (spec.max - spec.min)) * 100}%` } as CSSProperties}
                onChange={(e) => setParam(spec.key, Number(e.target.value))} />
            </div>
          )
        })}
        <button type="button" className="btn wide" disabled={isDefault} onClick={() => setState((s) => ({ ...s, params: { ...DEFAULT_PARAMS } }))}>
          Reset to defaults
        </button>
        {DEBUG && (
          <label className="field">
            Debug view
            <select id="view" value={view} onChange={(e) => setView(e.target.value as View)}>
              {['map', '3d', 'biomes', 'height', 'moisture', 'cells'].map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          </label>
        )}
        <p className="keys"><span><kbd>R</kbd> new island</span><span><kbd>M</kbd> map / 3D</span><span><kbd>S</kbd> settings</span><span><kbd>G</kbd> gallery</span><span><kbd>B</kbd> back</span><span><kbd>I</kbd> ink</span><span><kbd>←↑→↓</kbd> pan</span><span><kbd>+</kbd><kbd>−</kbd> zoom</span></p>
      </dialog>

      <Gallery open={galleryOpen} onClose={() => setGalleryOpen(false)} version={galleryVersion}
        onPick={(picked) => { goTo(picked); setView((v) => (v === '3d' ? v : 'map')) }} />

      <div className="toasts" role="region" aria-label="Notifications">
        <p role="status" className={toast ? 'toast show' : 'toast'}>{toast}</p>
      </div>
    </div>
  )
}

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  )
}

/** Red sealing wax with a compass star pressed into it; turns a little on every reroll. */
function WaxSeal({ turn }: { turn: number }) {
  // irregular blob edge where the wax spread out
  const blob = Array.from({ length: 24 }, (_, i) => {
    const a = (i / 24) * Math.PI * 2
    const r = 27 + Math.sin(i * 2.7) * 1.6 + Math.cos(i * 1.3) * 1.1
    return `${(32 + Math.cos(a) * r).toFixed(1)},${(32 + Math.sin(a) * r).toFixed(1)}`
  }).join(' ')
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" className="seal-svg" style={{ '--turn': `${turn * 135}deg` } as CSSProperties}>
      <defs>
        <radialGradient id="wax" cx="38%" cy="32%" r="75%">
          <stop offset="0" stopColor="#c0473a" />
          <stop offset="0.55" stopColor="#962d23" />
          <stop offset="1" stopColor="#6b1c16" />
        </radialGradient>
      </defs>
      <polygon points={blob} fill="url(#wax)" />
      <circle cx="32" cy="32" r="19" fill="none" stroke="#6b1c16" strokeWidth="2" opacity="0.7" />
      <circle cx="32" cy="32" r="19" fill="none" stroke="#d9786b" strokeWidth="0.8" opacity="0.6" transform="translate(-0.8 -0.8)" />
      <g className="seal-star">
        <path d="M32 17l3 12 12 3-12 3-3 12-3-12-12-3 12-3z" fill="#7a2018" />
        <path d="M32 17l3 12 12 3-12 3-3 12-3-12-12-3 12-3z" fill="none" stroke="#d9786b" strokeWidth="0.7" opacity="0.7" transform="translate(-0.6 -0.6)" />
      </g>
    </svg>
  )
}
