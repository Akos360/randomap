// Small gallery picture of an island: cells filled with the map's colours and
// a thin ink coast. Runs in the worker on an OffscreenCanvas.
import { Biome } from '../gen/biomes'
import type { Island } from '../gen/island'
import { boundaryLoops } from './geometry'
import { PALETTE } from './model'

export function drawThumbnail(ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D, island: Island, size: number) {
  const { mesh, land, climate } = island
  const s = size / mesh.width
  ctx.save()
  ctx.scale(s, s)
  ctx.lineWidth = 1.2 / s // overlap neighbours so no seams show between cells
  for (let i = 0; i < mesh.count; i++) {
    const b = climate.biome[i]
    let rgb: number[]
    if (b === Biome.Ocean) {
      const t = Math.min(1, (-land.coastDistance[i] - 1) / 6)
      rgb = PALETTE.seaNear.map((v, k) => Math.round(v + (PALETTE.seaFar[k] - v) * t))
    } else rgb = b === Biome.Lake ? PALETTE.lake : PALETTE.biome[b]
    const colour = `rgb(${rgb.join(',')})`
    ctx.fillStyle = ctx.strokeStyle = colour
    const a = mesh.polygonStart[i], e = mesh.polygonStart[i + 1]
    ctx.beginPath()
    ctx.moveTo(mesh.polygonXY[2 * a], mesh.polygonXY[2 * a + 1])
    for (let k = a + 1; k < e; k++) ctx.lineTo(mesh.polygonXY[2 * k], mesh.polygonXY[2 * k + 1])
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
  }
  ctx.strokeStyle = PALETTE.ink
  ctx.lineWidth = 0.9 / s
  ctx.lineJoin = 'round'
  for (const loop of boundaryLoops(mesh, (i) => !land.ocean[i])) {
    ctx.beginPath()
    ctx.moveTo(loop[0], loop[1])
    for (let k = 2; k < loop.length; k += 2) ctx.lineTo(loop[k], loop[k + 1])
    ctx.closePath()
    ctx.stroke()
  }
  ctx.restore()
}
