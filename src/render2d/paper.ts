// Parchment texture: faint fibres, specks and blotches, generated once and
// tiled over the map with a multiply blend.
import { createNoise4D } from 'simplex-noise'
import { rngFromSeed } from '../gen/random'

let cached: HTMLCanvasElement | null = null

export function paperTexture(): HTMLCanvasElement {
  if (cached) return cached
  const size = 512
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const rng = rngFromSeed('paper')
  const noise = createNoise4D(rng)
  const img = ctx.createImageData(size, size)
  // Tileable blotches: sample noise on a torus so the texture repeats seamlessly.
  const R = size / (2 * Math.PI)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const ax = (x / size) * 2 * Math.PI, ay = (y / size) * 2 * Math.PI
      const nx = R * Math.cos(ax), ny = R * Math.sin(ax), nz = R * Math.cos(ay), nw = R * Math.sin(ay)
      const blotch = noise(nx / 45, ny / 45, nz / 45, nw / 45) * 0.6 + noise(nx / 12, ny / 12, nz / 12, nw / 12) * 0.4
      const v = 255 - Math.max(0, blotch) * 26 - rng() * 3
      const o = 4 * (y * size + x)
      img.data[o] = v; img.data[o + 1] = v - 4; img.data[o + 2] = v - 12; img.data[o + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  // fibres
  ctx.strokeStyle = 'rgba(120, 95, 60, 0.07)'
  ctx.lineWidth = 0.7
  for (let i = 0; i < 260; i++) {
    const x = rng() * size, y = rng() * size, a = rng() * Math.PI, l = 4 + rng() * 14
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke()
  }
  cached = canvas
  return canvas
}
