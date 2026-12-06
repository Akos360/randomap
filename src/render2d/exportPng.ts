import { FONTS, INK_FILTER, renderMap } from './draw'
import type { MapModel } from './model'

// Load the map fonts before the first real draw; canvas text silently falls
// back to Georgia otherwise.
export const fontsReady = Promise.all([
  document.fonts.load(`20px ${FONTS.title}`),
  document.fonts.load(`20px ${FONTS.label}`),
  document.fonts.load(`italic 20px ${FONTS.label}`),
]).catch(() => [])

/** Render the whole map to a PNG file at `size` × `size` pixels. */
export async function exportPng(model: MapModel, ink = false, size = 2400) {
  await fontsReady
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  renderMap(canvas.getContext('2d')!, model, { scale: size / model.island.mesh.width, ox: 0, oy: 0, labelScale: size / 1000, detail: 3 }, size, size)
  let out = canvas
  if (ink) {
    out = document.createElement('canvas')
    out.width = out.height = size
    const o = out.getContext('2d')!
    o.filter = INK_FILTER
    o.drawImage(canvas, 0, 0)
  }
  const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, 'image/png'))
  if (!blob) return
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `${model.island.settlements.islandName}-${model.island.seed}.png`.replace(/[^\w.-]+/g, '_')
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
