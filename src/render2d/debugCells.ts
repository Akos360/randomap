import type { Mesh } from '../gen/mesh'

/** Debug view: every cell outlined, centres dotted, border cells shaded. */
export function drawDebugCells(ctx: CanvasRenderingContext2D, mesh: Mesh) {
  const { width, height } = ctx.canvas
  const s = Math.min(width / mesh.width, height / mesh.height)
  ctx.save()
  ctx.clearRect(0, 0, width, height)
  ctx.scale(s, s)
  ctx.lineWidth = 0.6 / s
  ctx.strokeStyle = 'rgba(59, 47, 34, 0.45)'

  for (let i = 0; i < mesh.count; i++) {
    const a = mesh.polygonStart[i], b = mesh.polygonStart[i + 1]
    ctx.beginPath()
    ctx.moveTo(mesh.polygonXY[2 * a], mesh.polygonXY[2 * a + 1])
    for (let k = a + 1; k < b; k++) ctx.lineTo(mesh.polygonXY[2 * k], mesh.polygonXY[2 * k + 1])
    ctx.closePath()
    if (mesh.border[i]) { ctx.fillStyle = 'rgba(70, 110, 140, 0.25)'; ctx.fill() }
    ctx.stroke()
  }

  ctx.fillStyle = 'rgba(59, 47, 34, 0.7)'
  const r = 1.1 / s
  for (let i = 0; i < mesh.count; i++) ctx.fillRect(mesh.points[2 * i] - r, mesh.points[2 * i + 1] - r, 2 * r, 2 * r)
  ctx.restore()
}
