// The user-facing settings: one list drives the sliders and the URL, so a
// shared link always rebuilds exactly the same island.
import { DEFAULT_PARAMS, type IslandParams } from './island'

export interface ParamSpec {
  key: keyof IslandParams
  /** Short name used in the URL. */
  url: string
  label: string
  min: number
  max: number
  step: number
}

export const PARAM_SPECS: ParamSpec[] = [
  { key: 'seaLevel', url: 'sea', label: 'Sea level', min: -0.3, max: 0.3, step: 0.01 },
  { key: 'roughness', url: 'rough', label: 'Ruggedness', min: 0.6, max: 1.6, step: 0.05 },
  { key: 'rivers', url: 'rivers', label: 'Rivers', min: 0.3, max: 2, step: 0.05 },
  { key: 'towns', url: 'towns', label: 'Towns', min: 0, max: 8, step: 1 },
]

export const DEFAULT_SEED = 'randomap'

export interface MapState {
  seed: string
  params: IslandParams
}

/** Snap to the slider's step and range; anything unreadable falls back to the default. */
function clean(spec: ParamSpec, raw: string | null): number {
  const fallback = DEFAULT_PARAMS[spec.key]
  if (raw === null || raw.trim() === '') return fallback
  const n = Number(raw)
  if (!Number.isFinite(n)) return fallback
  const snapped = Math.round((n - spec.min) / spec.step) * spec.step + spec.min
  return Number(Math.min(spec.max, Math.max(spec.min, snapped)).toFixed(4))
}

export function readState(search: string): MapState {
  const q = new URLSearchParams(search)
  const seed = (q.get('seed') ?? '').trim().slice(0, 64) || DEFAULT_SEED
  const params = { ...DEFAULT_PARAMS }
  for (const spec of PARAM_SPECS) params[spec.key] = clean(spec, q.get(spec.url))
  return { seed, params }
}

/** Query string with the seed and only the settings that differ from the defaults. */
export function writeState({ seed, params }: MapState): string {
  const q = new URLSearchParams({ seed })
  for (const spec of PARAM_SPECS) {
    if (params[spec.key] !== DEFAULT_PARAMS[spec.key]) q.set(spec.url, String(params[spec.key]))
  }
  return `?${q}`
}
