import { describe, expect, it } from 'vitest'
import { paneBoxes, phonePaneBoxes, placeSports, placeSportsPhone, wordsBox, type StageGeo } from './stagePlaces'

// The empty workspace's stage in a 1600 x 960 window, as measured in the browser.
const geo = (W: number, H: number, words = { w: 280, h: 280, dy: 30 }): StageGeo => ({
  W,
  H,
  panes: { x: 12, y: 12, w: W - 76, h: H - 82 },
  gap: 10,
  words,
})

describe('paneBoxes', () => {
  it('lays panes out like the CSS grid', () => {
    const p = { x: 12, y: 12, w: 810, h: 510 }
    expect(paneBoxes(p, 10, 1)).toEqual([p])
    const [a, b] = paneBoxes(p, 10, 2)
    expect(a).toEqual({ x: 12, y: 12, w: 400, h: 510 })
    expect(b.x).toBe(422)
    const grid = paneBoxes(p, 10, 4)
    expect(grid[3]).toEqual({ x: 422, y: 272, w: 400, h: 250 })
  })
})

describe('placeSports', () => {
  it('stands the paddle in the gap between the two panes’ words', () => {
    const g = geo(886, 590)
    const [a, b] = paneBoxes(g.panes, g.gap, 2).map((p) => wordsBox(p, g.words))
    const { pickleball } = placeSports(g, 2)
    // The throat sits a little left of the face's middle, since the paddle leans right.
    expect(pickleball.x).toBeGreaterThan(a.x + a.w - 40)
    expect(pickleball.x).toBeLessThan(b.x)
    expect(pickleball.scale).toBeGreaterThan(0.4)
  })

  it('keeps the hoop inside the right-hand pane, clear of the tool pill', () => {
    for (const W of [700, 886, 1200]) {
      const g = geo(W, 590)
      const b = paneBoxes(g.panes, g.gap, 2)[1]
      const { hoop } = placeSports(g, 2)
      expect(hoop.x + 118 * hoop.scale).toBeLessThanOrEqual(b.x + b.w)
      expect(hoop.y - 168 * hoop.scale).toBeGreaterThanOrEqual(b.y)
    }
  })

  it('keeps the golf flag clear of the words, or hides it', () => {
    for (const [W, H, layout] of [
      [886, 590, 2],
      [700, 520, 2],
      [886, 640, 1],
      [886, 706, 4],
      [700, 560, 4],
    ] as const) {
      const g = geo(W, H)
      const panes = paneBoxes(g.panes, g.gap, layout)
      const p = layout === 4 ? panes[2] : panes[0]
      const w = wordsBox(p, g.words)
      const { golf } = placeSports(g, layout)
      if (golf.hidden) continue
      const [l, r] = golf.flip ? [golf.x - 158 * golf.scale, golf.x] : [golf.x, golf.x + 158 * golf.scale]
      const top = golf.y - 214 * golf.scale
      const overText = r > w.x && l < w.x + w.w && top < w.y + w.h - 48
      expect(overText).toBe(false)
    }
  })

  it('never lets the ball fly out of the top of the panes', () => {
    for (const layout of [1, 2, 4] as const) {
      const g = geo(886, 590)
      const { pickleball: p } = placeSports(g, layout)
      const t = (p.turn * Math.PI) / 180
      // The ball, from the throat: (150, -380) turned and scaled.
      const ballY = p.y + (150 * Math.sin(t) - 380 * Math.cos(t)) * p.scale
      expect(ballY - 27 * p.scale).toBeGreaterThan(g.panes.y)
    }
  })
})

describe('placeSportsPhone', () => {
  const geo: StageGeo = { W: 372, H: 640, panes: { x: 8, y: 8, w: 356, h: 520 }, gap: 10, words: { w: 330, h: 300, dy: 20 } }
  it('stacks one and two panes in a column', () => {
    const [a, b] = phonePaneBoxes(geo.panes, geo.gap, 2)
    expect(a.x).toBe(b.x)
    expect(b.y).toBeGreaterThan(a.y + a.h)
  })
  it('keeps all three sports inside the first pane, above the words', () => {
    for (const layout of [1, 2] as const) {
      const at = placeSportsPhone(geo, layout)
      const first = phonePaneBoxes(geo.panes, geo.gap, layout)[0]
      const words = wordsBox(first, geo.words)
      for (const p of [at.pickleball, at.hoop, at.golf]) {
        expect(p.hidden).toBeFalsy()
        expect(p.x).toBeGreaterThanOrEqual(first.x)
        expect(p.x).toBeLessThanOrEqual(first.x + first.w)
        expect(p.y).toBeLessThan(words.y + words.h / 2)
      }
    }
  })
  it('keeps only the paddle with four small panes', () => {
    const at = placeSportsPhone(geo, 4)
    expect(at.pickleball.hidden).toBeFalsy()
    expect(at.hoop.hidden).toBe(true)
    expect(at.golf.hidden).toBe(true)
  })
})
