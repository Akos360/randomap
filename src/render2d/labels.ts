// Greedy label placement: labels are tried in priority order, each at a few
// candidate spots, and a label is only kept where it overlaps nothing placed
// before it. Less important labels simply drop out when the map is crowded,
// which works as automatic level of detail when zoomed out.

export interface Box { x0: number; y0: number; x1: number; y1: number }

export interface LabelRequest {
  text: string
  /** CSS font for canvas, without the size: e.g. "italic 400 X". The size is added from sizePx. */
  font: string
  sizePx: number
  /** Candidate centres in map units, best first. */
  spots: { x: number; y: number }[]
}

export interface PlacedLabel {
  request: LabelRequest
  x: number
  y: number
  box: Box
}

const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1

/**
 * @param unit   map units per screen pixel at the current zoom
 * @param measure width in screen pixels of `text` set in `font` at `sizePx`
 * @param obstacles boxes already taken (markers, title)
 * @param bounds  labels must stay fully inside this box
 */
export function placeLabels(
  requests: LabelRequest[], unit: number,
  measure: (text: string, font: string, sizePx: number) => number,
  obstacles: Box[], bounds: Box,
): PlacedLabel[] {
  const taken = obstacles.slice()
  const placed: PlacedLabel[] = []
  const pad = 2 * unit
  for (const request of requests) {
    const w = measure(request.text, request.font, request.sizePx) * unit
    const h = request.sizePx * unit
    for (const { x, y } of request.spots) {
      const box = { x0: x - w / 2 - pad, y0: y - h / 2 - pad, x1: x + w / 2 + pad, y1: y + h / 2 + pad }
      if (box.x0 < bounds.x0 || box.y0 < bounds.y0 || box.x1 > bounds.x1 || box.y1 > bounds.y1) continue
      if (taken.some((t) => overlaps(t, box))) continue
      taken.push(box)
      placed.push({ request, x, y, box })
      break
    }
  }
  return placed
}
