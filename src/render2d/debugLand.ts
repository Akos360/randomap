import type { Island } from '../gen/island'

// Placeholder palette for checking the generator; the styled map palette comes in Phase 7.
const BIOME_COLOURS = ['#4a78a0', '#78afcd', '#e6d7a8', '#7f9b78', '#dcc896', '#a8c27a', '#b9b77e', '#5f8f4e', '#3f7543', '#6f8f6a', '#b5b9a0', '#9a958c', '#f2f2f2']

export type DebugView = 'biomes' | 'height' | 'moisture'

// Debug view for the land and water stages: height or moisture as colour,
// lakes and rivers on top, the ocean shaded by distance from the coast.
function colour(island: Island, i: number, view: DebugView): string {
  const { ocean, coastDistance } = island.land
  const { filled, lake, moisture } = island.water
  if (ocean[i]) {
    const t = Math.min(1, -coastDistance[i] / 12)
    return `rgb(${Math.round(150 - 80 * t)}, ${Math.round(185 - 70 * t)}, ${Math.round(200 - 40 * t)})`
  }
  if (lake[i]) return 'rgb(120, 175, 205)'
  if (view === 'biomes') return BIOME_COLOURS[island.climate.biome[i]]
  if (view === 'moisture') {
    const m = moisture[i] // sand to deep green
    return `rgb(${Math.round(222 - 160 * m)}, ${Math.round(196 - 60 * m)}, ${Math.round(140 - 70 * m)})`
  }
  const t = Math.min(1, (filled[i] - island.params.seaLevel) / (1 - island.params.seaLevel))
  if (t < 0.5) {
    const u = t / 0.5 // lowland green to upland olive
    return `rgb(${Math.round(120 + 70 * u)}, ${Math.round(160 + 10 * u)}, ${Math.round(95 - 10 * u)})`
  }
  const u = (t - 0.5) / 0.5 // upland brown to rocky light grey
  return `rgb(${Math.round(190 + 45 * u)}, ${Math.round(170 + 60 * u)}, ${Math.round(85 + 140 * u)})`
}

export function drawDebugLand(ctx: CanvasRenderingContext2D, island: Island, view: DebugView = 'biomes') {
  const { mesh, land, water } = island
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
    ctx.fillStyle = ctx.strokeStyle = colour(island, i, view)
    ctx.fill()
    ctx.stroke() // same colour: hides hairline gaps between cells
  }

  // Rivers: a segment from each river cell to the cell it drains into,
  // thicker as the flow grows.
  ctx.strokeStyle = 'rgb(70, 125, 175)'
  ctx.lineCap = 'round'
  for (let i = 0; i < mesh.count; i++) {
    const f = water.flow[i], d = water.downslope[i]
    if (land.ocean[i] || water.lake[i] || f < water.riverThreshold || d < 0) continue
    ctx.lineWidth = Math.min(7, 0.8 + 1.1 * Math.sqrt(f / water.riverThreshold))
    ctx.beginPath()
    ctx.moveTo(mesh.points[2 * i], mesh.points[2 * i + 1])
    ctx.lineTo(mesh.points[2 * d], mesh.points[2 * d + 1])
    ctx.stroke()
  }

  // Roads, then settlements and labels on top.
  const { settlements, roads, features, islandName } = island.settlements
  const px = (c: number) => mesh.points[2 * c], py = (c: number) => mesh.points[2 * c + 1]
  ctx.strokeStyle = 'rgba(110, 70, 40, 0.85)'
  ctx.lineWidth = 1.6
  ctx.setLineDash([5, 3])
  for (const road of roads) {
    ctx.beginPath()
    ctx.moveTo(px(road[0]), py(road[0]))
    for (let k = 1; k < road.length; k++) ctx.lineTo(px(road[k]), py(road[k]))
    ctx.stroke()
  }
  ctx.setLineDash([])

  ctx.textAlign = 'center'
  ctx.lineJoin = 'round'
  const label = (text: string, x: number, y: number, size: number, style = '') => {
    ctx.font = `${style} ${size}px Georgia, serif`
    ctx.lineWidth = 3
    ctx.strokeStyle = 'rgba(245, 236, 215, 0.85)'
    ctx.strokeText(text, x, y)
    ctx.fillStyle = 'rgb(45, 35, 25)'
    ctx.fillText(text, x, y)
  }
  for (const t of settlements) {
    const x = px(t.cell), y = py(t.cell)
    const r = t.kind === 'capital' ? 7 : t.kind === 'town' ? 5 : 3
    ctx.fillStyle = 'rgb(45, 35, 25)'
    ctx.beginPath()
    if (t.kind === 'capital') ctx.rect(x - r, y - r, 2 * r, 2 * r)
    else ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
    if (t.kind !== 'village') label(t.name, x, y - r - 5, t.kind === 'capital' ? 18 : 14)
    else label(t.name, x, y - r - 4, 11)
  }
  for (const f of features) label(f.name, px(f.cell), py(f.cell) + (f.kind === 'peak' ? 18 : 4), 12, 'italic')
  label(islandName, mesh.width / 2, 50, 34, 'bold')

  if (view === 'moisture') {
    // wind arrow in the corner
    const cx = 60, cy = 60, wx = Math.cos(water.wind), wy = Math.sin(water.wind)
    ctx.strokeStyle = ctx.fillStyle = 'rgb(59, 47, 34)'
    ctx.lineWidth = 3
    ctx.beginPath(); ctx.moveTo(cx - 30 * wx, cy - 30 * wy); ctx.lineTo(cx + 30 * wx, cy + 30 * wy); ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(cx + 38 * wx, cy + 38 * wy)
    ctx.lineTo(cx + 24 * wx - 9 * wy, cy + 24 * wy + 9 * wx)
    ctx.lineTo(cx + 24 * wx + 9 * wy, cy + 24 * wy - 9 * wx)
    ctx.fill()
  }
  ctx.restore()
}
