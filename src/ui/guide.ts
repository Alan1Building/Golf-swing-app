/**
 * The first-run guide: whether someone has seen it, and where its coach card sits
 * next to the part of the screen it points at. Kept apart from the component so the
 * placement can be tested without a browser.
 */

const SEEN_KEY = 'pk-guide-seen'

/** True once the guide has been finished or skipped on this device. */
export function guideSeen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === '1'
  } catch {
    return false
  }
}

export function markGuideSeen() {
  try {
    localStorage.setItem(SEEN_KEY, '1')
  } catch {
    // Private windows can refuse storage; the guide just shows again next time.
  }
}

/** Open the guide on first visit, unless the URL turns it off (?noguide) for tests and demos. */
export function shouldAutoOpen(search: string): boolean {
  const q = new URLSearchParams(search)
  if (q.has('guide')) return true
  if (q.has('noguide') || q.has('debug')) return false
  return !guideSeen()
}

export type Box = { x: number; y: number; w: number; h: number }
export type Side = 'right' | 'left' | 'below' | 'above' | 'over'
export type Placement = { x: number; y: number; side: Side }

const GAP = 16
const EDGE = 12

/**
 * Put a card of size `card` beside `target` inside a `view`, trying the right, then
 * the left, then below, then above. When the target fills too much of the screen for
 * any of those (a big panel), the card sits over the target's lower edge instead.
 */
export function placeCard(target: Box, card: { w: number; h: number }, view: { w: number; h: number }): Placement {
  const clampX = (x: number) => Math.min(Math.max(x, EDGE), view.w - card.w - EDGE)
  const clampY = (y: number) => Math.min(Math.max(y, EDGE), view.h - card.h - EDGE)
  const midY = target.y + target.h / 2 - card.h / 2
  const midX = target.x + target.w / 2 - card.w / 2

  if (view.w - (target.x + target.w) - GAP - EDGE >= card.w) return { x: target.x + target.w + GAP, y: clampY(midY), side: 'right' }
  if (target.x - GAP - EDGE >= card.w) return { x: target.x - GAP - card.w, y: clampY(midY), side: 'left' }
  if (view.h - (target.y + target.h) - GAP - EDGE >= card.h) return { x: clampX(midX), y: target.y + target.h + GAP, side: 'below' }
  if (target.y - GAP - EDGE >= card.h) return { x: clampX(midX), y: target.y - GAP - card.h, side: 'above' }
  return { x: clampX(target.x + target.w - card.w - GAP), y: clampY(target.y + target.h - card.h - GAP), side: 'over' }
}

/**
 * On a phone the card spans the width and docks to the top or bottom edge, whichever
 * leaves the target visible.
 */
export function dockCard(target: Box | null, view: { h: number }): 'top' | 'bottom' {
  if (!target) return 'bottom'
  return target.y + target.h / 2 > view.h * 0.55 ? 'top' : 'bottom'
}
