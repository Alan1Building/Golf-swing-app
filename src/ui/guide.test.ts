import { describe, expect, it } from 'vitest'
import { dockCard, placeCard } from './guide'

const view = { w: 1440, h: 900 }
const card = { w: 340, h: 180 }

describe('placeCard', () => {
  it('puts the card to the right of a target with room there', () => {
    const p = placeCard({ x: 400, y: 70, w: 330, h: 470 }, card, view)
    expect(p.side).toBe('right')
    expect(p.x).toBe(746)
  })

  it('falls back to the left near the right edge', () => {
    const p = placeCard({ x: 1130, y: 60, w: 300, h: 830 }, card, view)
    expect(p.side).toBe('left')
    expect(p.x + card.w).toBeLessThanOrEqual(1130)
  })

  it('sits above a wide target low on the screen', () => {
    const p = placeCard({ x: 10, y: 600, w: 1420, h: 290 }, card, view)
    expect(p.side).toBe('above')
    expect(p.y + card.h).toBeLessThanOrEqual(600)
  })

  it('overlaps a target that fills the screen, staying inside the view', () => {
    const p = placeCard({ x: 0, y: 0, w: 1440, h: 900 }, card, view)
    expect(p.side).toBe('over')
    expect(p.x).toBeGreaterThanOrEqual(12)
    expect(p.y + card.h).toBeLessThanOrEqual(view.h - 12)
  })

  it('keeps a side card on screen vertically', () => {
    const p = placeCard({ x: 100, y: 860, w: 200, h: 40 }, card, view)
    expect(p.y + card.h).toBeLessThanOrEqual(view.h - 12)
  })
})

describe('dockCard', () => {
  it('docks away from the target on a phone', () => {
    expect(dockCard({ x: 0, y: 600, w: 390, h: 100 }, { h: 844 })).toBe('top')
    expect(dockCard({ x: 0, y: 100, w: 390, h: 200 }, { h: 844 })).toBe('bottom')
    expect(dockCard(null, { h: 844 })).toBe('bottom')
  })
})
