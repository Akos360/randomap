import type { Island } from '../gen/island'

// Debug view for the land stage: height as colour, lakes in a lighter blue,
// the ocean shaded by distance from the coast.
function colour(island: Island, i: number): string {
  const { elevation, ocean, water, coastDistance } = island.land
  const e = elevation[i] - island.params.seaLevel
  if (ocean[i]) {
    const t = Math.min(1, -coastDistance[i] / 12)
    return `rgb(${Math.round(150 - 80 * t)}, ${Math.round(185 - 70 * t)}, ${Math.round(200 - 40 * t)})`
  }
  if (water[i]) return 'rgb(120, 175, 205)'
  const t = Math.min(1, e / (1 - island.params.seaLevel))
  if (t < 0.5) {
    const u = t / 0.5 // lowland green to upland olive
    return `rgb(${Math.round(120 + 70 * u)}, ${Math.round(160 + 10 * u)}, ${Math.round(95 - 10 * u)})`
  }
  const u = (t - 0.5) / 0.5 // upland brown to rocky light grey
  return `rgb(${Math.round(190 + 45 * u)}, ${Math.round(170 + 60 * u)}, ${Math.round(85 + 140 * u)})`
}

export function drawDebugLand(ctx: CanvasRenderingContext2D, island: Island) {
  const { mesh } = island
  const { width, height } = ctx.canvas
  const s = Math.min(width / mesh.width, height / mesh.height)
  ctx.save()
  ctx.clearRect(0, 0, width, height)
  ctx.scale(s, s)
  ctx.lineWidth = 0.5 / s
  for (let i = 0; i < mesh.count; i++) {
    const a = mesh.polygonStart[i], b = mesh.polygonStart[i + 1]
    ctx.beginPath()
    ctx.moveTo(mesh.polygonXY[2 * a], mesh.polygonXY[2 * a + 1])
    for (let k = a + 1; k < b; k++) ctx.lineTo(mesh.polygonXY[2 * k], mesh.polygonXY[2 * k + 1])
    ctx.closePath()
    ctx.fillStyle = ctx.strokeStyle = colour(island, i)
    ctx.fill()
    ctx.stroke() // same colour: hides hairline gaps between cells
  }
  ctx.restore()
}
