/**
 * Automatic court finding. Looks for the painted court lines in a video frame
 * and fits the pickleball court to them, so the player doesn't have to tap
 * the corners. No trained model: it is classic line geometry, so it runs in
 * the browser in a few hundred milliseconds and works on any court colour.
 *
 * 1. Line pixels: bright, colourless pixels that are brighter than the
 *    surface a few pixels either side (so a thin white line, not a white
 *    shirt or the sky).
 * 2. Straight lines: a Hough transform finds the strongest straight lines,
 *    each refined with a least-squares fit.
 * 3. Court fit: every pair of near-horizontal lines (baselines, kitchen
 *    lines) and pair of steeper lines (sidelines, centre line) is tried as
 *    each possible pair of real court lines. Each guess gives a perspective
 *    mapping, which is scored by how many of the court's lines land on line
 *    pixels. The centre line stopping at the kitchen, and the sidelines
 *    running the full length, tell the guesses apart.
 * 4. Polish: the best guess is nudged a pixel at a time until the court
 *    lines sit as close to the painted lines as they can.
 *
 * Coordinates follow court.ts: x 0 to 20 ft across, y 0 to 44 ft from the
 * near baseline to the far one.
 */
import { COURT, apply, homography, invert, type Homography, type Pt } from './court'

/** An RGBA image, as from canvas getImageData. */
export type Img = { data: ArrayLike<number>; width: number; height: number }

/** A straight line a·x + b·y + c = 0 in pixels, with (a, b) of length 1. */
export type Line = { a: number; b: number; c: number; votes: number }

export type CourtFit = {
  /** Court feet to image pixels. */
  toImage: Homography
  /** Share (0 to 1) of the visible court lines, by length on screen, that sit on painted lines. */
  confidence: number
  /** How many court-line sample points fell inside the frame. */
  visible: number
  width: number
  height: number
  /** Share of the other frames tried that found the same court (see findCourt). */
  agree: number
  /** True when the fit came from line pixels pooled across frames of a still camera. */
  pooled?: boolean
}

// ---- 1. Line pixels ---------------------------------------------------------

/** Frame width the detector works at; frames are scaled to this first. */
export const WORK_WIDTH = 640

export function lineMask(img: Img): Uint8Array {
  const { data, width: W, height: H } = img
  const lum = new Float32Array(W * H)
  const grey = new Uint8Array(W * H)
  for (let i = 0, j = 0; i < W * H; i++, j += 4) {
    const r = data[j]
    const g = data[j + 1]
    const b = data[j + 2]
    lum[i] = 0.299 * r + 0.587 * g + 0.114 * b
    grey[i] = Math.max(r, g, b) - Math.min(r, g, b) < 75 ? 1 : 0
  }
  // Lines are thinner than twice this, at any distance on a phone-sized frame.
  const tau = Math.max(3, Math.round(W / 110))
  const minLum = 105
  const lift = 22
  const out = new Uint8Array(W * H)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x
      const l = lum[i]
      if (l < minLum || !grey[i]) continue
      const across = x >= tau && x < W - tau && l - lum[i - tau] > lift && l - lum[i + tau] > lift
      const down = y >= tau && y < H - tau && l - lum[i - tau * W] > lift && l - lum[i + tau * W] > lift
      if (across || down) out[i] = across && down ? 3 : across ? 1 : 2
    }
  }
  return dropClutter(out, W, H)
}

/**
 * Clears busy patches: the net mesh, fences and leaves. Each line pixel is
 * typed by which way it stands out: against the pixels beside it (a steep
 * line), above and below it (a flat line), or both (a slanted line). Along a
 * painted line one type dominates, while mesh and leaves mix steep and flat
 * pixels everywhere. Patches that are simply crowded go too.
 */
function dropClutter(mask: Uint8Array, W: number, H: number): Uint8Array {
  const r = Math.max(5, Math.round(W / 80))
  // Summed-area tables for quick box counts: all line pixels, steep-only, flat-only.
  const S = (W + 1) * (H + 1)
  const all = new Int32Array(S)
  const steep = new Int32Array(S)
  const flat = new Int32Array(S)
  for (let y = 0; y < H; y++) {
    let ra = 0
    let rs = 0
    let rf = 0
    for (let x = 0; x < W; x++) {
      const v = mask[y * W + x]
      ra += v ? 1 : 0
      rs += v === 1 ? 1 : 0
      rf += v === 2 ? 1 : 0
      const k = (y + 1) * (W + 1) + x + 1
      const up = y * (W + 1) + x + 1
      all[k] = all[up] + ra
      steep[k] = steep[up] + rs
      flat[k] = flat[up] + rf
    }
  }
  const box = (t: Int32Array, x0: number, y0: number, x1: number, y1: number) =>
    t[y1 * (W + 1) + x1] - t[y0 * (W + 1) + x1] - t[y1 * (W + 1) + x0] + t[y0 * (W + 1) + x0]
  const out = new Uint8Array(W * H)
  for (let y = 0; y < H; y++) {
    const y0 = Math.max(0, y - r)
    const y1 = Math.min(H, y + r + 1)
    for (let x = 0; x < W; x++) {
      const i = y * W + x
      if (!mask[i]) continue
      const x0 = Math.max(0, x - r)
      const x1 = Math.min(W, x + r + 1)
      const n = box(all, x0, y0, x1, y1)
      if (n / ((x1 - x0) * (y1 - y0)) >= CLUTTER) continue
      const mixed = Math.min(box(steep, x0, y0, x1, y1), box(flat, x0, y0, x1, y1)) / n
      if (mixed <= MIXED) out[i] = 1
    }
  }
  return out
}

/** Share of a box around a pixel above which it counts as clutter. */
const CLUTTER = 0.3
/**
 * Share of the box's line pixels that must be of the less common of the steep
 * and flat types to count as mesh or leaves. On the test footage pixels on
 * painted lines sit near 0 and net mesh and trees mostly above 0.15.
 */
const MIXED = 0.12

// ---- 2. Straight lines ------------------------------------------------------

const N_THETA = 360

/** The strongest straight lines in a mask, strongest first. */
export function houghLines(mask: Uint8Array, W: number, H: number, maxLines = 24, minVotes = Math.round(W / 14)): Line[] {
  const cos = new Float32Array(N_THETA)
  const sin = new Float32Array(N_THETA)
  for (let t = 0; t < N_THETA; t++) {
    cos[t] = Math.cos((t * Math.PI) / N_THETA)
    sin[t] = Math.sin((t * Math.PI) / N_THETA)
  }
  const diag = Math.ceil(Math.hypot(W, H))
  const nR = 2 * diag + 1
  const acc = new Int32Array(N_THETA * nR)
  let xs: number[] = []
  let ys: number[] = []
  for (let i = 0; i < W * H; i++) {
    if (mask[i]) {
      xs.push(i % W)
      ys.push((i / W) | 0)
    }
  }
  // Very busy frames: keep an even sample so the vote stays quick.
  const MAX_PTS = 30000
  if (xs.length > MAX_PTS) {
    const keep = MAX_PTS / xs.length
    const fx: number[] = []
    const fy: number[] = []
    for (let k = 0; k < xs.length; k++) {
      if ((k * keep) % 1 < keep) {
        fx.push(xs[k])
        fy.push(ys[k])
      }
    }
    xs = fx
    ys = fy
  }
  const vote = (k: number, d: number) => {
    for (let t = 0; t < N_THETA; t++) {
      const r = Math.round(xs[k] * cos[t] + ys[k] * sin[t]) + diag
      acc[t * nR + r] += d
    }
  }
  for (let k = 0; k < xs.length; k++) vote(k, 1)
  const alive = new Uint8Array(xs.length).fill(1)
  const lines: Line[] = []
  while (lines.length < maxLines) {
    let best = 0
    let at = -1
    for (let i = 0; i < acc.length; i++) {
      if (acc[i] > best) {
        best = acc[i]
        at = i
      }
    }
    if (best < minVotes || at < 0) break
    const t = Math.floor(at / nR)
    const rho = (at % nR) - diag
    // Points close to the peak line, refit by least squares, then removed.
    let support: number[] = []
    for (let k = 0; k < xs.length; k++) {
      if (alive[k] && Math.abs(xs[k] * cos[t] + ys[k] * sin[t] - rho) < 2.5) support.push(k)
    }
    let line = fitLine(support.map((k) => xs[k]), support.map((k) => ys[k]))
    if (line) {
      // Refit on the points that hug the first fit, then take everything near the final line.
      const near = support.filter((k) => Math.abs(line!.a * xs[k] + line!.b * ys[k] + line!.c) < 2)
      if (near.length >= support.length * 0.6) {
        const again = fitLine(near.map((k) => xs[k]), near.map((k) => ys[k]))
        if (again) line = again
      }
      const final = line
      for (let k = 0; k < xs.length; k++) {
        if (alive[k] && Math.abs(final.a * xs[k] + final.b * ys[k] + final.c) < 2.5) support.push(k)
      }
    }
    const removed = new Set(support)
    for (const k of removed) {
      if (!alive[k]) continue
      alive[k] = 0
      vote(k, -1)
    }
    if (line && removed.size >= minVotes * 0.6) lines.push({ ...line, votes: removed.size })
    else acc[at] = 0
  }
  return lines
}

/** Total least squares line through points. */
function fitLine(xs: number[], ys: number[]): Omit<Line, 'votes'> | null {
  const n = xs.length
  if (n < 2) return null
  let mx = 0
  let my = 0
  for (let i = 0; i < n; i++) {
    mx += xs[i]
    my += ys[i]
  }
  mx /= n
  my /= n
  let sxx = 0
  let syy = 0
  let sxy = 0
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx
    const dy = ys[i] - my
    sxx += dx * dx
    syy += dy * dy
    sxy += dx * dy
  }
  // Direction of most spread; the normal is perpendicular to it.
  const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy)
  const a = -Math.sin(angle)
  const b = Math.cos(angle)
  return { a, b, c: -(a * mx + b * my) }
}

/** Angle between a line and the horizontal, 0 to 90 degrees. */
export const tilt = (l: Line) => (Math.atan2(Math.abs(l.a), Math.abs(l.b)) * 180) / Math.PI

function intersect(p: Line, q: Line): Pt | null {
  const d = p.a * q.b - q.a * p.b
  if (Math.abs(d) < 1e-6) return null
  return { x: (p.b * q.c - q.b * p.c) / d, y: (q.a * p.c - p.a * q.c) / d }
}

// ---- 3. Court fit -----------------------------------------------------------

/** Court lines that run across the court (baselines and kitchen lines), by distance from the near baseline. */
const ROWS = [0, COURT.net - COURT.kitchen, COURT.net + COURT.kitchen, COURT.length]
/** Court lines that run its length: the sidelines and the centre line. */
const COLS = [0, COURT.width / 2, COURT.width]

/** Every painted court line, as runs of points half a foot apart. */
const SEGMENTS: Pt[][] = (() => {
  const { width: W, length: L, net, kitchen } = COURT
  const segs: [Pt, Pt][] = [
    ...ROWS.map((y) => [{ x: 0, y }, { x: W, y }] as [Pt, Pt]),
    [{ x: 0, y: 0 }, { x: 0, y: L }],
    [{ x: W, y: 0 }, { x: W, y: L }],
    [{ x: W / 2, y: 0 }, { x: W / 2, y: net - kitchen }],
    [{ x: W / 2, y: net + kitchen }, { x: W / 2, y: L }],
  ]
  return segs.map(([a, b]) => {
    const n = Math.round(Math.hypot(b.x - a.x, b.y - a.y) / 0.5)
    return Array.from({ length: n + 1 }, (_, i) => ({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n }))
  })
})()

/** Every other point, for the quick first pass over many guesses. */
const COARSE = SEGMENTS.map((s) => s.filter((_, i) => i % 2 === 0))

/**
 * Points inside the court away from every line, where the surface should be
 * plain. A guess that puts the court over the net mesh, a fence or trees finds
 * line-like pixels here and loses points.
 */
const INTERIOR: Pt[] = (() => {
  const out: Pt[] = []
  const near = (v: number, list: number[]) => list.some((l) => Math.abs(v - l) < 1.2)
  const { net, kitchen } = COURT
  for (let y = 0.75; y < COURT.length; y += 1.5) {
    for (let x = 0.75; x < COURT.width; x += 1.5) {
      if (near(y, ROWS) || near(x, [0, COURT.width])) continue
      // The centre line only runs outside the kitchen; the net crosses the middle.
      if (Math.abs(x - COURT.width / 2) < 1.2 && (y < net - kitchen + 1 || y > net + kitchen - 1)) continue
      if (Math.abs(y - net) < 4) continue
      out.push({ x, y })
    }
  }
  return out
})()
const INTERIOR_COARSE = INTERIOR.filter((_, i) => i % 3 === 0)

/** Makes the far end of the court sit in front of the camera (positive w). */
function orient(Hm: Homography): Homography {
  const w = Hm[6] * (COURT.width / 2) + Hm[7] * COURT.length + Hm[8]
  return w < 0 ? Hm.map((v) => -v) : Hm
}

type Field = { W: number; H: number; dist: Float32Array }

/**
 * Score of a court guess, roughly in pixels of painted line explained. Each
 * visible stretch of court line earns its on-screen length when it sits on
 * line pixels (less as it strays) and costs a little when no line is near (a
 * player standing on it, or a wrong guess). Line-like pixels where the court
 * should be plain cost too.
 */
function scoreFit(
  Hm: Homography,
  f: Field,
  segs: Pt[][],
  interior: Pt[],
  reach = 3,
): { score: number; hits: number; visible: number; match: number } {
  let score = 0
  let hits = 0
  let visible = 0
  let hitLen = 0
  let visLen = 0
  const proj = (p: Pt): Pt | null => {
    const w = Hm[6] * p.x + Hm[7] * p.y + Hm[8]
    if (w <= 1e-9) return null
    return { x: (Hm[0] * p.x + Hm[1] * p.y + Hm[2]) / w, y: (Hm[3] * p.x + Hm[4] * p.y + Hm[5]) / w }
  }
  const inside = (q: Pt) => q.x >= 0 && q.y >= 0 && q.x < f.W - 1 && q.y < f.H - 1
  for (const seg of segs) {
    let prev: Pt | null = null
    for (const p of seg) {
      const q = proj(p)
      if (!q) {
        prev = null
        continue
      }
      // On-screen length this point stands for, capped so near lines can't swamp the rest.
      const len = prev ? Math.min(Math.hypot(q.x - prev.x, q.y - prev.y), 12) : 0
      prev = q
      if (!inside(q)) continue
      visible++
      visLen += len
      const d = f.dist[(q.y | 0) * f.W + (q.x | 0)]
      if (d <= reach) {
        score += len * (1 - d / (reach + 1))
        hits++
        hitLen += len
      } else score -= len * 0.4
    }
  }
  let clutter = 0
  let seen = 0
  for (const p of interior) {
    const q = proj(p)
    if (!q || !inside(q)) continue
    seen++
    if (f.dist[(q.y | 0) * f.W + (q.x | 0)] < 1) clutter++
  }
  // Scaled to the court's size on screen, so a tiny court over the net mesh pays in full.
  if (seen) score -= (clutter / seen) * Math.max(score, 0) * 1.5
  return { score, hits, visible, match: visLen ? hitLen / visLen : 0 }
}

/** Distance from every pixel to the nearest line pixel (two-pass chamfer). */
export function distanceField(mask: Uint8Array, W: number, H: number): Float32Array {
  const INF = 1e6
  const d = new Float32Array(W * H)
  for (let i = 0; i < W * H; i++) d[i] = mask[i] ? 0 : INF
  const A = 1
  const B = Math.SQRT2
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x
      let v = d[i]
      if (x > 0) v = Math.min(v, d[i - 1] + A)
      if (y > 0) {
        v = Math.min(v, d[i - W] + A)
        if (x > 0) v = Math.min(v, d[i - W - 1] + B)
        if (x < W - 1) v = Math.min(v, d[i - W + 1] + B)
      }
      d[i] = v
    }
  }
  for (let y = H - 1; y >= 0; y--) {
    for (let x = W - 1; x >= 0; x--) {
      const i = y * W + x
      let v = d[i]
      if (x < W - 1) v = Math.min(v, d[i + 1] + A)
      if (y < H - 1) {
        v = Math.min(v, d[i + W] + A)
        if (x < W - 1) v = Math.min(v, d[i + W + 1] + B)
        if (x > 0) v = Math.min(v, d[i + W - 1] + B)
      }
      d[i] = v
    }
  }
  return d
}

/** Court guesses from pairs of detected lines, best first. */
function guesses(lines: Line[], f: Field): { Hm: Homography; img: Pt[]; court: Pt[]; score: number }[] {
  const across = lines.filter((l) => tilt(l) < 32).slice(0, 9)
  const along = lines.filter((l) => tilt(l) > 10).slice(0, 9)
  const out: { Hm: Homography; img: Pt[]; court: Pt[]; score: number }[] = []
  const midX = f.W / 2
  const yAt = (l: Line, x: number) => -(l.a * x + l.c) / l.b
  for (let i = 0; i < across.length; i++) {
    for (let j = i + 1; j < across.length; j++) {
      let [near, far] = [across[i], across[j]]
      if (Math.abs(near.b) < 1e-3 || Math.abs(far.b) < 1e-3) continue
      if (yAt(near, midX) < yAt(far, midX)) [near, far] = [far, near]
      // Two court lines that run across are never this close on screen.
      if (Math.abs(yAt(near, midX) - yAt(far, midX)) < 6) continue
      for (let k = 0; k < along.length; k++) {
        for (let m = k + 1; m < along.length; m++) {
          if (along[k] === near || along[k] === far || along[m] === near || along[m] === far) continue
          const p1 = intersect(near, along[k])
          const p2 = intersect(near, along[m])
          if (!p1 || !p2) continue
          const [left, right] = p1.x < p2.x ? [along[k], along[m]] : [along[m], along[k]]
          const img = [intersect(near, left), intersect(near, right), intersect(far, right), intersect(far, left)]
          if (img.some((p) => !p || Math.abs(p.x - midX) > f.W * 3 || Math.abs(p.y - f.H / 2) > f.H * 4)) continue
          const pts = img as Pt[]
          for (let r1 = 0; r1 < ROWS.length; r1++) {
            for (let r2 = r1 + 1; r2 < ROWS.length; r2++) {
              for (let c1 = 0; c1 < COLS.length; c1++) {
                for (let c2 = c1 + 1; c2 < COLS.length; c2++) {
                  const court = [
                    { x: COLS[c1], y: ROWS[r1] },
                    { x: COLS[c2], y: ROWS[r1] },
                    { x: COLS[c2], y: ROWS[r2] },
                    { x: COLS[c1], y: ROWS[r2] },
                  ]
                  const Hm = homography(court, pts)
                  if (!Hm) continue
                  const H2 = orient(Hm)
                  // All four corners must be in front of the camera, and the court must look like one.
                  if (court.some((p) => H2[6] * p.x + H2[7] * p.y + H2[8] <= 0)) continue
                  if (!plausible(H2)) continue
                  const s = scoreFit(H2, f, COARSE, INTERIOR_COARSE)
                  if (s.visible < 25) continue
                  out.push({ Hm: H2, img: pts, court, score: s.score })
                }
              }
            }
          }
        }
      }
    }
  }
  return out.sort((a, b) => b.score - a.score)
}

/**
 * True when a mapping draws the court the way a camera behind the near
 * baseline sees it: each line across the court is higher on screen and
 * narrower than the one before it, and the left sideline stays on the left.
 */
export function plausible(Hm: Homography): boolean {
  let prev: { y: number; width: number } | null = null
  for (const r of ROWS) {
    const wl = Hm[7] * r + Hm[8]
    const wr = Hm[6] * COURT.width + Hm[7] * r + Hm[8]
    if (wl <= 0 || wr <= 0) continue
    const l = apply(Hm, { x: 0, y: r })
    const rt = apply(Hm, { x: COURT.width, y: r })
    const width = rt.x - l.x
    if (width <= 0) return false
    const y = (l.y + rt.y) / 2
    if (prev && (y >= prev.y || width >= prev.width)) return false
    // Lines across the court tilt, but never past 45 degrees on a usable view.
    if (Math.abs(rt.y - l.y) > width) return false
    prev = { y, width }
  }
  return true
}

/** Nudges the four image points of a guess to fit the painted lines as closely as possible. */
function polish(start: { img: Pt[]; court: Pt[] }, f: Field): Homography | null {
  let img = start.img.map((p) => ({ ...p }))
  const make = (pts: Pt[]) => {
    const Hm = homography(start.court, pts)
    return Hm ? orient(Hm) : null
  }
  const evaluate = (pts: Pt[]) => {
    const Hm = make(pts)
    return Hm ? scoreFit(Hm, f, SEGMENTS, INTERIOR, 2).score : -Infinity
  }
  let best = evaluate(img)
  for (const step of [4, 2, 1, 0.5]) {
    for (let round = 0; round < 25; round++) {
      let improved = false
      for (let k = 0; k < 4; k++) {
        for (const [dx, dy] of [
          [step, 0],
          [-step, 0],
          [0, step],
          [0, -step],
        ]) {
          const trial = img.map((p, i) => (i === k ? { x: p.x + dx, y: p.y + dy } : p))
          const s = evaluate(trial)
          if (s > best) {
            best = s
            img = trial
            improved = true
          }
        }
      }
      if (!improved) break
    }
  }
  const out = make(img)
  return out && plausible(out) ? out : null
}

/** Finds the court in one frame, or null when no court-like set of lines is there. */
export function detectCourt(img: Img): CourtFit | null {
  return fitMask(lineMask(img), img.width, img.height)
}

/** Fits the court to a mask of line pixels. */
export function fitMask(mask: Uint8Array, W: number, H: number): CourtFit | null {
  const lines = houghLines(mask, W, H)
  if (lines.length < 4) return null
  const f: Field = { W, H, dist: distanceField(mask, W, H) }
  const list = guesses(lines, f)
  if (!list.length) return null
  // Polish the few best guesses; the coarse score can rank near-twins in either order.
  let best: CourtFit | null = null
  let bestScore = -Infinity
  for (const g of list.slice(0, 6)) {
    const Hm = polish(g, f)
    if (!Hm) continue
    const s = scoreFit(Hm, f, SEGMENTS, INTERIOR, 2)
    if (s.score > bestScore) {
      bestScore = s.score
      best = { toImage: Hm, confidence: s.match, visible: s.visible, width: W, height: H, agree: 0 }
    }
  }
  return best
}

/** Court points used to compare two fits: the kitchen-line corners and the far baseline. */
const CHECKPOINTS: Pt[] = [
  { x: 0, y: ROWS[1] },
  { x: COURT.width, y: ROWS[1] },
  { x: COURT.width, y: ROWS[2] },
  { x: 0, y: ROWS[2] },
  { x: COURT.width / 2, y: ROWS[3] },
]

/** True when two fits put the court in the same place on screen. */
export function sameCourt(a: CourtFit, b: CourtFit, tolerance = 0.03): boolean {
  let n = 0
  let total = 0
  for (const p of CHECKPOINTS) {
    const wa = a.toImage[6] * p.x + a.toImage[7] * p.y + a.toImage[8]
    const wb = b.toImage[6] * p.x + b.toImage[7] * p.y + b.toImage[8]
    if (wa <= 0 || wb <= 0) return false
    const qa = apply(a.toImage, p)
    const qb = apply(b.toImage, p)
    // Only points near the frame count; far off-screen ones swing wildly with tiny changes.
    if (Math.abs(qa.x - a.width / 2) > a.width || Math.abs(qa.y - a.height / 2) > a.height) continue
    total += Math.hypot((qa.x - qb.x) / a.width, (qa.y - qb.y) / a.width)
    n++
  }
  return n >= 2 && total / n < tolerance
}

/** Share of frames a line pixel must appear in to count when the camera is still. */
const STEADY = 0.3

/**
 * Finds the court across several frames of one clip. Players cover different
 * bits of line in each frame. With the phone still, line pixels that stay put
 * across frames are pooled into one clean picture of the lines; either way
 * each frame is also fitted on its own, and the fit most frames agree with
 * wins. `agree` on the result says what share of frames agreed.
 */
export function findCourt(imgs: Img[]): CourtFit | null {
  if (!imgs.length) return null
  const { width: W, height: H } = imgs[0]
  const masks = imgs.map(lineMask)
  const fits: CourtFit[] = []
  for (const m of masks) {
    const f = fitMask(m, W, H)
    if (f) fits.push(f)
  }
  if (imgs.length >= 3) {
    // Pixels lit in enough frames; on a still camera these are the painted lines.
    const count = new Uint8Array(W * H)
    for (const m of masks) for (let i = 0; i < W * H; i++) count[i] += m[i] ? 1 : 0
    const need = Math.max(2, Math.ceil(imgs.length * STEADY))
    const pooled = new Uint8Array(W * H)
    let kept = 0
    for (let i = 0; i < W * H; i++) {
      if (count[i] >= need) {
        pooled[i] = 1
        kept++
      }
    }
    const perFrame = masks.reduce((s, m) => s + m.reduce((a, v) => a + (v ? 1 : 0), 0), 0) / masks.length
    // A moving camera leaves little in common between frames; only pool a still one.
    if (kept > perFrame * 0.35) {
      const f = fitMask(pooled, W, H)
      if (f) fits.push({ ...f, pooled: true })
    }
  }
  if (!fits.length) return null
  let best: CourtFit | null = null
  let bestRank = -Infinity
  for (const f of fits) {
    const agree = fits.filter((g) => g !== f && sameCourt(f, g)).length
    const rank = agree + f.confidence + (f.pooled ? 0.5 : 0)
    if (rank > bestRank) {
      bestRank = rank
      best = { ...f, agree: fits.length > 1 ? agree / (fits.length - 1) : 0 }
    }
  }
  return best
}

/**
 * True when a found court is good enough to use without asking: its lines
 * sit on painted lines and other frames found the same court.
 */
export function isSure(fit: CourtFit): boolean {
  return fit.confidence >= 0.55 && (fit.agree >= 0.3 || (fit.pooled === true && fit.confidence >= 0.7))
}

/**
 * The court-to-video mapping in the units court.ts uses (x scaled by the
 * aspect ratio, y as a share of the frame height), from a fit in pixels.
 */
export function fitToVideo(fit: CourtFit): { toVideo: Homography; toCourt: Homography } | null {
  const s = 1 / fit.height
  const toVideo = fit.toImage.map((v, i) => (i < 6 ? v * s : v))
  const toCourt = invert(toVideo)
  return toCourt ? { toVideo, toCourt } : null
}

/** Where a court point lands in pixels for a fit (for tests and debugging). */
export const projectFit = (fit: CourtFit, p: Pt) => apply(fit.toImage, p)
