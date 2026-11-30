/**
 * Court mapping. The player taps four court corners on a still camera's video;
 * a homography (perspective transform) then maps any point on the ground in
 * the video to real court positions in feet.
 *
 * Court coordinates: x runs 0 to 20 ft across the court (left to right as seen
 * from the near baseline), y runs 0 to 44 ft from the near baseline to the far
 * baseline. The net is at y = 22 and the kitchen (non-volley zone) lines at
 * y = 15 and y = 29.
 */

export const COURT = { width: 20, length: 44, net: 22, kitchen: 7 } as const

export type Pt = { x: number; y: number }
/** 3x3 matrix in row-major order. */
export type Homography = number[]

/**
 * Which four points the player taps, in order. "full" uses the outer corners
 * of the whole court; "near-half" uses the near baseline corners and the ends
 * of the near kitchen line, for when the far end is hard to see.
 */
export type CourtMode = 'full' | 'near-half'

export const CORNER_PROMPTS: Record<CourtMode, string[]> = {
  full: ['near baseline, left corner', 'near baseline, right corner', 'far baseline, right corner', 'far baseline, left corner'],
  'near-half': ['near baseline, left corner', 'near baseline, right corner', 'near kitchen line, right end', 'near kitchen line, left end'],
}

export function courtTargets(mode: CourtMode): Pt[] {
  const far = mode === 'full' ? COURT.length : COURT.net - COURT.kitchen
  return [
    { x: 0, y: 0 },
    { x: COURT.width, y: 0 },
    { x: COURT.width, y: far },
    { x: 0, y: far },
  ]
}

/** Solves A x = b by Gaussian elimination with partial pivoting. */
function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length
  const M = A.map((row, i) => [...row, b[i]])
  for (let c = 0; c < n; c++) {
    let piv = c
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r
    if (Math.abs(M[piv][c]) < 1e-12) return null
    ;[M[c], M[piv]] = [M[piv], M[c]]
    for (let r = 0; r < n; r++) {
      if (r === c) continue
      const f = M[r][c] / M[c][c]
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]
    }
  }
  return M.map((row, i) => row[n] / row[i])
}

/** Homography mapping each of four `from` points onto the matching `to` point. */
export function homography(from: Pt[], to: Pt[]): Homography | null {
  if (from.length !== 4 || to.length !== 4) return null
  const A: number[][] = []
  const b: number[] = []
  for (let i = 0; i < 4; i++) {
    const { x, y } = from[i]
    const { x: u, y: v } = to[i]
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y])
    b.push(u)
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y])
    b.push(v)
  }
  const h = solve(A, b)
  return h ? [...h, 1] : null
}

export function apply(H: Homography, p: Pt): Pt {
  const w = H[6] * p.x + H[7] * p.y + H[8]
  return { x: (H[0] * p.x + H[1] * p.y + H[2]) / w, y: (H[3] * p.x + H[4] * p.y + H[5]) / w }
}

export function invert(H: Homography): Homography | null {
  const [a, b, c, d, e, f, g, h, i] = H
  const A = e * i - f * h
  const B = -(d * i - f * g)
  const C = d * h - e * g
  const det = a * A + b * B + c * C
  if (Math.abs(det) < 1e-12) return null
  return [
    A / det, -(b * i - c * h) / det, (b * f - c * e) / det,
    B / det, (a * i - c * g) / det, -(a * f - c * d) / det,
    C / det, -(a * h - b * g) / det, (a * e - b * d) / det,
  ]
}

/**
 * Builds the video-to-court mapping from four tapped points (0 to 1 video
 * coordinates). Returns null if the points don't form a usable quadrilateral.
 */
export type CourtMap = { toCourt: Homography; toVideo: Homography; mode: CourtMode }

export function makeCourtMap(taps: Pt[], aspect: number, mode: CourtMode): CourtMap | null {
  if (taps.length !== 4) return null
  // Work in units where x and y share a scale, for better conditioning.
  const pts = taps.map((p) => ({ x: p.x * aspect, y: p.y }))
  if (!isConvex(pts)) return null
  const toCourt = homography(pts, courtTargets(mode))
  if (!toCourt) return null
  const toVideo = invert(toCourt)
  if (!toVideo) return null
  return { toCourt, toVideo, mode }
}

function isConvex(p: Pt[]): boolean {
  let sign = 0
  for (let i = 0; i < p.length; i++) {
    const a = p[i]
    const b = p[(i + 1) % p.length]
    const c = p[(i + 2) % p.length]
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)
    if (Math.abs(cross) < 1e-9) return false
    const s = Math.sign(cross)
    if (sign === 0) sign = s
    else if (s !== sign) return false
  }
  return true
}

/** A court map from a court-to-video homography (as found by courtDetect.ts). */
export function courtMapFrom(toVideo: Homography): CourtMap | null {
  const toCourt = invert(toVideo)
  return toCourt ? { toCourt, toVideo, mode: 'full' } : null
}

/**
 * A court line in 0 to 1 video coordinates, cut where it passes behind the
 * camera (possible when the phone stands on the court, or with a found court
 * whose near end is out of view). Null when none of it is in front.
 */
export function courtSegmentToVideo(map: CourtMap, a: Pt, b: Pt, aspect: number): [Pt, Pt] | null {
  const H = map.toVideo
  const w = (p: Pt) => H[6] * p.x + H[7] * p.y + H[8]
  // Keep the far court in front (positive w) whichever sign the matrix was solved with.
  const sign = w({ x: COURT.width / 2, y: COURT.length }) < 0 ? -1 : 1
  const MIN = 1e-3
  const wa = w(a) * sign
  const wb = w(b) * sign
  if (wa < MIN && wb < MIN) return null
  const cut = (p: Pt, q: Pt, wp: number, wq: number): Pt => {
    const k = (MIN - wp) / (wq - wp)
    return { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k }
  }
  const A = wa < MIN ? cut(a, b, wa, wb) : a
  const B = wb < MIN ? cut(b, a, wb, wa) : b
  return [courtToVideo(map, A, aspect), courtToVideo(map, B, aspect)]
}

/** A video point (0 to 1 coordinates) in court feet. */
export function videoToCourt(map: CourtMap, p: Pt, aspect: number): Pt {
  return apply(map.toCourt, { x: p.x * aspect, y: p.y })
}

/** A court point (feet) in 0 to 1 video coordinates. */
export function courtToVideo(map: CourtMap, p: Pt, aspect: number): Pt {
  const q = apply(map.toVideo, p)
  return { x: q.x / aspect, y: q.y }
}

/** Court lines as pairs of court points, for drawing. */
export function courtLines(): [Pt, Pt][] {
  const { width: W, length: L, net, kitchen } = COURT
  const k1 = net - kitchen
  const k2 = net + kitchen
  return [
    [{ x: 0, y: 0 }, { x: W, y: 0 }],
    [{ x: 0, y: L }, { x: W, y: L }],
    [{ x: 0, y: 0 }, { x: 0, y: L }],
    [{ x: W, y: 0 }, { x: W, y: L }],
    [{ x: 0, y: k1 }, { x: W, y: k1 }],
    [{ x: 0, y: k2 }, { x: W, y: k2 }],
    // Centre lines run from each baseline to its kitchen line.
    [{ x: W / 2, y: 0 }, { x: W / 2, y: k1 }],
    [{ x: W / 2, y: k2 }, { x: W / 2, y: L }],
  ]
}

export const NET_LINE: [Pt, Pt] = [{ x: -1, y: COURT.net }, { x: COURT.width + 1, y: COURT.net }]

export type Zone = 'kitchen' | 'kitchen line' | 'transition' | 'baseline' | 'off court'

/**
 * Where a court position is, relative to that side's net. "Kitchen line" is
 * the area within 3 ft behind the kitchen line, where players want to be.
 */
export function zoneOf(p: Pt): Zone {
  const { width: W, length: L, net, kitchen } = COURT
  if (p.x < -6 || p.x > W + 6 || p.y < -15 || p.y > L + 15) return 'off court'
  const fromNet = Math.abs(p.y - net)
  if (fromNet < kitchen) return 'kitchen'
  if (fromNet < kitchen + 3) return 'kitchen line'
  if (fromNet < net - 5) return 'transition'
  return 'baseline'
}

export type CourtStats = {
  /** Feet covered across the analysed clip. */
  distance: number
  /** Fastest movement over half a second, feet per second. */
  topSpeed: number
  /** Share of time in each zone (0 to 1). */
  zones: Record<Zone, number>
  /** Court position for each analysed frame (null where not found). */
  path: (Pt | null)[]
}

/**
 * Movement stats from per-frame ground positions (court feet). Positions are
 * averaged over short windows first so tracking jitter doesn't add distance.
 */
export function courtStats(path: (Pt | null)[], fps: number): CourtStats {
  const zones: Record<Zone, number> = { kitchen: 0, 'kitchen line': 0, transition: 0, baseline: 0, 'off court': 0 }
  const found = path.filter((p): p is Pt => p !== null)
  for (const p of found) zones[zoneOf(p)]++
  for (const z of Object.keys(zones) as Zone[]) zones[z] = found.length ? zones[z] / found.length : 0

  const win = Math.max(1, Math.round(fps / 5))
  const samples: Pt[] = []
  for (let i = 0; i + win <= path.length; i += win) {
    const chunk = path.slice(i, i + win).filter((p): p is Pt => p !== null)
    if (chunk.length) {
      samples.push({ x: chunk.reduce((s, p) => s + p.x, 0) / chunk.length, y: chunk.reduce((s, p) => s + p.y, 0) / chunk.length })
    }
  }
  let distance = 0
  for (let i = 1; i < samples.length; i++) {
    const d = Math.hypot(samples[i].x - samples[i - 1].x, samples[i].y - samples[i - 1].y)
    if (d > 0.3) distance += d // ignore sub-4-inch wobble
  }
  const span = Math.max(1, Math.round((fps / 2) / win))
  let topSpeed = 0
  for (let i = span; i < samples.length; i++) {
    const d = Math.hypot(samples[i].x - samples[i - span].x, samples[i].y - samples[i - span].y)
    topSpeed = Math.max(topSpeed, d / ((span * win) / fps))
  }
  return { distance, topSpeed, zones, path }
}
