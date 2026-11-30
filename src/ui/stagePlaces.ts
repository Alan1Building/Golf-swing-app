import type { Layout } from './model'

/**
 * Where the three sports in the stage art sit, in CSS pixels from the stage's top left.
 *
 * The art is measured against the real panes, so each piece lands in the open space
 * around the empty panes' words at any window size, and it never slides under the
 * tool pill, which sits outside the panes.
 */

export type Box = { x: number; y: number; w: number; h: number }
/** The stage size, the panes' box inside it, the gap between panes, and the size of an empty pane's words. */
export type StageGeo = { W: number; H: number; panes: Box; gap: number; words: { w: number; h: number; dy: number } }
/** An anchor point, a turn in degrees, a scale, and whether to mirror the piece left to right. */
export type Place = { x: number; y: number; turn: number; scale: number; flip?: boolean; hidden?: boolean }
export type SportPlaces = { pickleball: Place; hoop: Place; golf: Place }

// Measurements of the drawings, in their own units (see StageArt).
const FACE = 115 // from the paddle's throat up to the middle of its face
const BALL = { x: 150, y: -265, r: 27 } // the ball, from the middle of the face
const BUTT = 247 // from the middle of the face down to the end of the handle
const BOARD = { half: 118, top: 168 } // the backboard, from the middle of the rim
const FLAG = { long: 158, top: 214 } // the flag's length, and its top above the hole
const BUTTON = { half: 64, h: 48 } // half the width of an empty pane's Add video button, and its row's height

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const rad = (deg: number) => (deg * Math.PI) / 180

/** The panes' boxes for a layout, laid out as the CSS grid does. */
export function paneBoxes(p: Box, gap: number, layout: Layout): Box[] {
  if (layout === 1) return [p]
  const w = (p.w - gap) / 2
  if (layout === 2) return [0, 1].map((i) => ({ x: p.x + i * (w + gap), y: p.y, w, h: p.h }))
  const h = (p.h - gap) / 2
  return [0, 1, 2, 3].map((i) => ({ x: p.x + (i % 2) * (w + gap), y: p.y + Math.floor(i / 2) * (h + gap), w, h }))
}

/** The box an empty pane's words take up, centred in the pane. */
export function wordsBox(pane: Box, words: StageGeo['words']): Box {
  const w = Math.min(words.w, pane.w)
  return { x: pane.x + (pane.w - w) / 2, y: pane.y + pane.h / 2 + words.dy - words.h / 2, w, h: words.h }
}

/**
 * Shrinks the golf flag until it clears the empty pane's words: it must sit below the
 * lines of text, and beside the Add video button. Hides it when even a small flag won't fit.
 */
function fitGolf(p: Place, words: Box): Place {
  const textBottom = words.y + words.h - BUTTON.h
  const mid = words.x + words.w / 2
  const clear = (s: number) => {
    const [l, r] = p.flip ? [p.x - FLAG.long * s, p.x] : [p.x, p.x + FLAG.long * s]
    const top = p.y - FLAG.top * s
    const besideText = r < words.x || l > words.x + words.w
    const besideButton = r < mid - BUTTON.half || l > mid + BUTTON.half
    return (besideText || top > textBottom + 4) && (besideButton || top > words.y + words.h + 4)
  }
  let s = p.scale
  while (s > 0.26 && !clear(s)) s -= 0.02
  return clear(s) ? { ...p, scale: s } : { ...p, hidden: true }
}

/**
 * Places the paddle by the middle of its face, then shrinks it if the ball would fly
 * out of the top of the panes or the handle would run out of the bottom of the stage.
 */
function paddle(fx: number, fy: number, turn: number, scale: number, geo: StageGeo): Place {
  const t = rad(turn)
  const ballY = BALL.x * Math.sin(t) + BALL.y * Math.cos(t) - BALL.r * 1.6
  const buttY = BUTT * Math.cos(t)
  let s = Math.min(scale, (fy - geo.panes.y - 6) / -ballY, (geo.H - 8 - fy) / buttY)
  s = Math.max(s, 0.3)
  return { x: fx - FACE * s * Math.sin(t), y: fy + FACE * s * Math.cos(t), turn, scale: s }
}

export function placeSports(geo: StageGeo, layout: Layout): SportPlaces {
  const panes = paneBoxes(geo.panes, geo.gap, layout)
  const words = panes.map((p) => wordsBox(p, geo.words))

  if (layout === 1) {
    // One pane: the paddle swings up on the left of the words, the hoop and the flag
    // share the right, the flag streaming in from the right-hand edge.
    const [a] = panes
    const [w] = words
    const left = w.x - a.x
    const right = a.x + a.w - (w.x + w.w)
    const hs = clamp(Math.min(right / 260, a.h / 700), 0.4, 1)
    const gs = clamp(Math.min(right / 240, a.h / 760), 0.38, 0.9)
    return {
      pickleball: paddle(a.x + left * 0.5, w.y + w.h * 0.5 + a.h * 0.06, 15, clamp(Math.min(left / 240, (a.h * 0.6) / 347), 0.4, 1.2), geo),
      hoop: { x: a.x + a.w - 18 - BOARD.half * hs, y: a.y + 16 + BOARD.top * hs, turn: 0, scale: hs },
      golf: fitGolf({ x: a.x + a.w - 30, y: a.y + a.h - 20, turn: 0, scale: gs, flip: true }, w),
    }
  }

  if (layout === 2) {
    // Two panes: the paddle stands in the gap between the two panes' words, the hoop
    // is high on the right above them, and the flag is low on the left below them.
    const [a, b] = panes
    const [wa, wb] = words
    const gapL = wa.x + wa.w
    const gapR = wb.x
    const hs = clamp(b.w / 520, 0.4, 1)
    const gs = clamp(a.w / 660, 0.38, 0.85)
    return {
      pickleball: paddle((gapL + gapR) / 2, wa.y + wa.h * 0.5, 10, clamp(Math.min((gapR - gapL + 30) / 175, (a.h * 0.7) / 347), 0.4, 1.05), geo),
      hoop: { x: b.x + b.w - 18 - BOARD.half * hs, y: b.y + 16 + BOARD.top * hs, turn: 0, scale: hs },
      golf: fitGolf({ x: a.x + 40, y: a.y + a.h - 18, turn: 0, scale: gs }, wa),
    }
  }

  // Four panes: everything smaller. The paddle sits in the gap between the columns,
  // the hoop is high on the right, and the flag is in the corner beside the controls.
  const [a, b, c] = panes
  const [wa, wb, wc] = words
  const gapL = wa.x + wa.w
  const gapR = wb.x
  const hs = clamp(b.w / 700, 0.35, 0.75)
  const gs = clamp(c.w / 900, 0.32, 0.6)
  return {
    pickleball: paddle((gapL + gapR) / 2 - 10, a.y + a.h * 0.86, 6, clamp(Math.min((gapR - gapL + 40) / 175, (a.h * 1.1) / 347), 0.35, 0.85), geo),
    hoop: { x: b.x + b.w - 18 - BOARD.half * hs, y: b.y + 16 + BOARD.top * hs, turn: 0, scale: hs },
    golf: fitGolf({ x: c.x + 34, y: geo.H - 16, turn: 0, scale: gs }, wc),
  }
}


/** The panes' boxes on a phone, where one and two panes stack in a single column. */
export function phonePaneBoxes(p: Box, gap: number, layout: Layout): Box[] {
  if (layout === 4) return paneBoxes(p, gap, 4)
  if (layout === 1) return [p]
  const h = (p.h - gap) / 2
  return [0, 1].map((i) => ({ x: p.x, y: p.y + i * (h + gap), w: p.w, h }))
}

/**
 * On a phone the panes are narrow and tall, so the words fill their width and the
 * only open space is the band across the top of the first pane, above the words.
 * The three sports sit there as a row of small jewels: the paddle on the left
 * sending its lob up and across, the flag in the middle, and the hoop on the right.
 * With four small panes, only the paddle stays, in the gap between the columns.
 */
export function placeSportsPhone(geo: StageGeo, layout: Layout): SportPlaces {
  const panes = phonePaneBoxes(geo.panes, geo.gap, layout)
  const first = panes[0]
  const unit = clamp(first.w / 380, 0.75, 1.3)
  if (layout === 4) {
    return {
      pickleball: paddle(geo.panes.x + geo.panes.w / 2, first.y + first.h * 0.8, 6, 0.24 * unit, geo),
      hoop: { x: 0, y: 0, turn: 0, scale: 0.3, hidden: true },
      golf: { x: 0, y: 0, turn: 0, scale: 0.3, hidden: true },
    }
  }
  const s = (layout === 1 ? 1 : 0.85) * unit
  const hs = 0.3 * s
  const gs = 0.3 * s
  return {
    pickleball: paddle(first.x + 46 * s, first.y + 116 * s, 14, 0.32 * s, geo),
    golf: { x: first.x + first.w * 0.5 + 8 * s, y: first.y + 92 * s, turn: 0, scale: gs },
    hoop: { x: first.x + first.w - 16 - BOARD.half * hs, y: first.y + 14 + BOARD.top * hs, turn: 0, scale: hs },
  }
}
