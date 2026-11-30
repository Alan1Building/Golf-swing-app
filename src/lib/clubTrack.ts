/**
 * Turns raw per-frame club detections into a clean club track.
 *
 * The detector finds three things in a frame: the shaft, the club head and the
 * hands, each as a box. The head is small and blurs out at the top of the
 * backswing and through impact, so it is often missed exactly where it matters.
 * This module:
 *
 * 1. Picks a grip point per frame (MediaPipe's wrists when we have them, else
 *    the detector's hands box).
 * 2. Places the club head: the head box when found, otherwise the end of the
 *    shaft box furthest from the grip (the shaft runs corner to corner).
 * 3. Throws out detections that jump impossibly far between frames.
 * 4. Bridges short gaps with a cubic spline and lightly smooths the result.
 *
 * Everything is pure (no browser APIs) so it can be unit tested. Points are in
 * video coordinates from 0 to 1, like the pose landmarks.
 */
import type { Point } from './pose'

export type Box = { x1: number; y1: number; x2: number; y2: number; score: number }

/** What the detector found in one analysed frame. */
export type ClubDetection = {
  t: number
  shaft: Box | null
  head: Box | null
  hands: Box | null
}

/** Where the club-head point for a frame came from. */
export type HeadSource = 'head' | 'shaft' | 'filled'

export type ClubFrame = {
  t: number
  /** Club head, or null where we couldn't place it. */
  head: Point | null
  /** Top of the grip (where the hands hold the club), or null. */
  grip: Point | null
  source: HeadSource | null
}

export type TrackOptions = {
  /** Video width ÷ height, so distances use the same units in x and y. */
  aspect: number
  /** Grip point per frame from body tracking (same length as detections), if available. */
  gripFromPose?: (Point | null)[]
  /** Minimum detector confidence to trust a box. */
  minScore?: number
  /** Longest gap (in frames) to fill by interpolation. */
  maxGap?: number
}

const DEFAULTS = { minScore: 0.3, maxGap: 12 }

export const center = (b: Box): Point => ({ x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 })

function distA(a: Point, b: Point, aspect: number) {
  return Math.hypot((a.x - b.x) * aspect, a.y - b.y)
}

/**
 * The club-head end of a shaft box. The shaft runs along one of the box's
 * diagonals; the head is the corner furthest from the grip. Without a grip,
 * fall back to the corner nearest the last known head.
 */
export function shaftHeadEnd(shaft: Box, grip: Point | null, lastHead: Point | null, aspect: number): Point {
  const corners: Point[] = [
    { x: shaft.x1, y: shaft.y1 },
    { x: shaft.x2, y: shaft.y1 },
    { x: shaft.x1, y: shaft.y2 },
    { x: shaft.x2, y: shaft.y2 },
  ]
  if (grip) {
    let best = corners[0]
    for (const c of corners) if (distA(c, grip, aspect) > distA(best, grip, aspect)) best = c
    return best
  }
  if (lastHead) {
    let best = corners[0]
    for (const c of corners) if (distA(c, lastHead, aspect) < distA(best, lastHead, aspect)) best = c
    return best
  }
  return corners[3]
}

function median(values: number[]): number {
  if (!values.length) return 0
  const s = [...values].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]
}

/** Natural cubic spline through (xs, ys), evaluated at x. xs must be increasing. */
export function naturalSpline(xs: number[], ys: number[]): (x: number) => number {
  const n = xs.length
  if (n === 1) return () => ys[0]
  if (n === 2) return (x) => ys[0] + ((ys[1] - ys[0]) * (x - xs[0])) / (xs[1] - xs[0])
  const h = xs.slice(1).map((x, i) => x - xs[i])
  const alpha = new Array(n).fill(0)
  for (let i = 1; i < n - 1; i++) {
    alpha[i] = (3 / h[i]) * (ys[i + 1] - ys[i]) - (3 / h[i - 1]) * (ys[i] - ys[i - 1])
  }
  const l = new Array(n).fill(1)
  const mu = new Array(n).fill(0)
  const z = new Array(n).fill(0)
  for (let i = 1; i < n - 1; i++) {
    l[i] = 2 * (xs[i + 1] - xs[i - 1]) - h[i - 1] * mu[i - 1]
    mu[i] = h[i] / l[i]
    z[i] = (alpha[i] - h[i - 1] * z[i - 1]) / l[i]
  }
  const c = new Array(n).fill(0)
  const b = new Array(n - 1).fill(0)
  const d = new Array(n - 1).fill(0)
  for (let j = n - 2; j >= 0; j--) {
    c[j] = z[j] - mu[j] * c[j + 1]
    b[j] = (ys[j + 1] - ys[j]) / h[j] - (h[j] * (c[j + 1] + 2 * c[j])) / 3
    d[j] = (c[j + 1] - c[j]) / (3 * h[j])
  }
  return (x) => {
    let j = 0
    while (j < n - 2 && x > xs[j + 1]) j++
    const dx = x - xs[j]
    return ys[j] + b[j] * dx + c[j] * dx * dx + d[j] * dx * dx * dx
  }
}

/** Savitzky–Golay (quadratic, 5 points): smooths jitter but keeps the arc's curvature. */
function smoothRun(points: Point[]): Point[] {
  const n = points.length
  if (n < 5) return points
  const w = [-3, 12, 17, 12, -3]
  return points.map((p, i) => {
    if (i < 2 || i > n - 3) return p
    let x = 0
    let y = 0
    for (let k = -2; k <= 2; k++) {
      x += w[k + 2] * points[i + k].x
      y += w[k + 2] * points[i + k].y
    }
    return { x: x / 35, y: y / 35 }
  })
}

/** Build the club track from raw detections. */
export function buildClubTrack(dets: ClubDetection[], opts: TrackOptions): ClubFrame[] {
  const { aspect } = opts
  const minScore = opts.minScore ?? DEFAULTS.minScore
  const maxGap = opts.maxGap ?? DEFAULTS.maxGap
  const n = dets.length
  const ok = (b: Box | null) => (b && b.score >= minScore ? b : null)

  // 1. Grip per frame.
  const grip: (Point | null)[] = dets.map((d, i) => {
    const fromPose = opts.gripFromPose?.[i]
    if (fromPose) return fromPose
    const hb = ok(d.hands)
    return hb ? center(hb) : null
  })

  // Typical club length on screen (grip to head when the head box is found),
  // used to reject heads that are too far from or too close to the hands.
  const lengths: number[] = []
  dets.forEach((d, i) => {
    const hb = ok(d.head)
    if (hb && grip[i]) lengths.push(distA(center(hb), grip[i]!, aspect))
  })
  const clubLen = median(lengths)

  // 2. Raw head point per frame.
  const raw: (Point | null)[] = new Array(n).fill(null)
  const src: (HeadSource | null)[] = new Array(n).fill(null)
  let last: Point | null = null
  for (let i = 0; i < n; i++) {
    const d = dets[i]
    const hb = ok(d.head)
    const sb = ok(d.shaft)
    let p: Point | null = null
    let s: HeadSource | null = null
    if (hb) {
      p = center(hb)
      s = 'head'
      // A head box much further from the hands than a club is long is a false hit.
      if (clubLen > 0 && grip[i] && distA(p, grip[i]!, aspect) > clubLen * 1.6) {
        p = null
        s = null
      }
    }
    if (!p && sb) {
      p = shaftHeadEnd(sb, grip[i], last, aspect)
      s = 'shaft'
      // A shaft box that is tiny next to the club length is probably foreshortened
      // or a partial hit; its corner is not a reliable head position.
      if (clubLen > 0 && grip[i] && distA(p, grip[i]!, aspect) < clubLen * 0.35) {
        p = null
        s = null
      }
    }
    raw[i] = p
    src[i] = s
    if (p) last = p
  }

  // 3. Reject single-frame jumps: a point far from both neighbours while the
  //    neighbours agree with each other.
  const jumpLimit = clubLen > 0 ? clubLen * 0.9 : 0.25
  for (let i = 1; i < n - 1; i++) {
    const a = raw[i - 1]
    const p = raw[i]
    const b = raw[i + 1]
    if (!a || !p || !b) continue
    const dpa = distA(p, a, aspect)
    const dpb = distA(p, b, aspect)
    const dab = distA(a, b, aspect)
    if (dpa > jumpLimit && dpb > jumpLimit && dab < jumpLimit) {
      raw[i] = null
      src[i] = null
    }
  }

  // 4. Fill gaps up to maxGap frames with a spline through nearby known points,
  //    then smooth each continuous run.
  const head: (Point | null)[] = [...raw]
  const source = [...src]
  const known = raw.map((p, i) => (p ? i : -1)).filter((i) => i >= 0)
  for (let k = 0; k < known.length - 1; k++) {
    const a = known[k]
    const b = known[k + 1]
    const gap = b - a - 1
    if (gap <= 0 || gap > maxGap) continue
    // Up to 3 known points either side shape the curve through the gap.
    const ctrl = known.slice(Math.max(0, k - 2), Math.min(known.length, k + 4))
    const fx = naturalSpline(ctrl, ctrl.map((i) => raw[i]!.x))
    const fy = naturalSpline(ctrl, ctrl.map((i) => raw[i]!.y))
    for (let i = a + 1; i < b; i++) {
      head[i] = { x: fx(i), y: fy(i) }
      source[i] = 'filled'
    }
  }

  const smoothed: (Point | null)[] = new Array(n).fill(null)
  let i = 0
  while (i < n) {
    if (!head[i]) {
      i++
      continue
    }
    let j = i
    while (j < n && head[j]) j++
    const run = smoothRun(head.slice(i, j) as Point[])
    run.forEach((p, k) => (smoothed[i + k] = p))
    i = j
  }

  return dets.map((d, k) => ({ t: d.t, head: smoothed[k], grip: grip[k], source: smoothed[k] ? source[k] : null }))
}

/** Share of frames in [from, to] where the club head was placed. */
export function coverage(track: ClubFrame[], from = 0, to = track.length - 1): number {
  let c = 0
  let total = 0
  for (let i = Math.max(0, from); i <= Math.min(track.length - 1, to); i++) {
    total++
    if (track[i].head) c++
  }
  return total ? c / total : 0
}
