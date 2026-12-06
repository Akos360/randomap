import { describe, expect, it } from 'vitest'
import { placeLabels, type LabelRequest } from './labels'

const measure = (text: string, _font: string, size: number) => text.length * size * 0.5
const bounds = { x0: 0, y0: 0, x1: 1000, y1: 1000 }
const req = (text: string, spots: { x: number; y: number }[]): LabelRequest => ({ text, font: 'X', sizePx: 10, spots })

describe('placeLabels', () => {
  it('never lets two labels overlap and keeps earlier (more important) ones', () => {
    const placed = placeLabels([req('Capital', [{ x: 500, y: 500 }]), req('Village', [{ x: 505, y: 502 }])], 1, measure, [], bounds)
    expect(placed.map((p) => p.request.text)).toEqual(['Capital'])
  })

  it('falls back to the next candidate spot', () => {
    const placed = placeLabels([req('Aaaa', [{ x: 500, y: 500 }]), req('Bbbb', [{ x: 500, y: 500 }, { x: 500, y: 540 }])], 1, measure, [], bounds)
    expect(placed).toHaveLength(2)
    expect(placed[1].y).toBe(540)
  })

  it('respects obstacles and the map bounds', () => {
    const obstacle = { x0: 480, y0: 480, x1: 520, y1: 520 }
    expect(placeLabels([req('Hidden', [{ x: 500, y: 500 }])], 1, measure, [obstacle], bounds)).toHaveLength(0)
    expect(placeLabels([req('Edge', [{ x: 2, y: 500 }])], 1, measure, [], bounds)).toHaveLength(0)
  })

  it('drops more labels when zoomed out (bigger unit)', () => {
    const many = Array.from({ length: 30 }, (_, i) => req(`Town${i}`, [{ x: 100 + (i % 6) * 150, y: 100 + Math.floor(i / 6) * 150 }]))
    const near = placeLabels(many, 1, measure, [], bounds).length
    const far = placeLabels(many, 6, measure, [], bounds).length
    expect(far).toBeLessThan(near)
  })
})
