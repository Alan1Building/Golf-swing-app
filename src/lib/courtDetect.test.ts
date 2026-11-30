import { describe, expect, it } from 'vitest'
import { COURT, apply, homography, type Pt } from './court'
import { findCourt, fitToVideo, isSure, projectFit, sameCourt, type CourtFit, type Img } from './courtDetect'

const W = 640
const H = 360

/** A court-to-pixel mapping like a phone behind the near baseline: the near corners just off the bottom of the frame. */
const TRUE = homography(
  [
    { x: 0, y: 0 },
    { x: COURT.width, y: 0 },
    { x: COURT.width, y: COURT.length },
    { x: 0, y: COURT.length },
  ],
  [
    { x: -40, y: 400 },
    { x: 680, y: 400 },
    { x: 430, y: 120 },
    { x: 210, y: 120 },
  ],
)!

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296
    return seed / 4294967296
  }
}

/**
 * Renders a synthetic frame: a teal court with white lines through `Hm`,
 * noise, a white net tape, a patch of fence mesh and a few "players" covering
 * bits of line.
 */
function render(Hm: number[], seed = 1): Img {
  const rand = rng(seed)
  const data = new Uint8ClampedArray(W * H * 4)
  const toCourt = (() => {
    // Pixel to court: invert by solving with the four corners.
    const corners = [
      { x: 0, y: 0 },
      { x: COURT.width, y: 0 },
      { x: COURT.width, y: COURT.length },
      { x: 0, y: COURT.length },
    ]
    return homography(corners.map((p) => apply(Hm, p)), corners)!
  })()
  const lineAt = (c: Pt, px: number) => {
    const half = px / 2
    const rows = [0, 15, 29, 44]
    if (c.x < -half || c.x > COURT.width + half || c.y < -half || c.y > COURT.length + half) return false
    if (rows.some((r) => Math.abs(c.y - r) < half)) return true
    if (Math.abs(c.x) < half || Math.abs(c.x - COURT.width) < half) return true
    if (Math.abs(c.x - COURT.width / 2) < half && (c.y < 15 || c.y > 29)) return true
    return false
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4
      const c = apply(toCourt, { x, y })
      const n = (rand() - 0.5) * 18
      let rgb = y < 90 ? [150 + n, 180 + n, 210 + n] : [40 + n, 95 + n, 100 + n]
      // Line width of 2 inches in feet, widened a touch so far lines still show.
      if (y >= 90 && lineAt(c, 0.25)) rgb = [225 + n, 228 + n, 226 + n]
      // Net tape across the middle of the court, in the air.
      if (Math.abs(y - 205) < 2 && x > 150 && x < 500) rgb = [235, 235, 235]
      // Fence mesh, top left.
      if (y > 60 && y < 110 && x < 200 && (x % 6 === 0 || y % 6 === 0)) rgb = [200, 200, 200]
      data[i] = rgb[0]
      data[i + 1] = rgb[1]
      data[i + 2] = rgb[2]
      data[i + 3] = 255
    }
  }
  // Players: dark blocks that hide parts of the lines, in a different place each frame.
  for (let k = 0; k < 4; k++) {
    const px = Math.floor(rand() * (W - 40))
    const py = 150 + Math.floor(rand() * 150)
    for (let y = py; y < Math.min(H, py + 70); y++) {
      for (let x = px; x < px + 26; x++) {
        const i = (y * W + x) * 4
        data[i] = 70
        data[i + 1] = 40
        data[i + 2] = 50
      }
    }
  }
  return { data, width: W, height: H }
}

const truth: CourtFit = { toImage: TRUE, confidence: 1, visible: 1, width: W, height: H, agree: 1 }

describe('court finding', () => {
  it('finds a court from a still camera to within a few pixels', () => {
    const frames = [1, 2, 3, 4].map((s) => render(TRUE, s))
    const fit = findCourt(frames)
    expect(fit).not.toBeNull()
    expect(sameCourt(fit!, truth, 0.01)).toBe(true)
    for (const p of [
      { x: 0, y: 15 },
      { x: 20, y: 29 },
      { x: 10, y: 44 },
    ]) {
      const a = projectFit(fit!, p)
      const b = apply(TRUE, p)
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(4)
    }
    expect(fit!.confidence).toBeGreaterThan(0.7)
    expect(isSure(fit!)).toBe(true)
  })

  it('finds nothing usable in a frame with no court', () => {
    const rand = rng(7)
    const data = new Uint8ClampedArray(W * H * 4)
    for (let i = 0; i < W * H * 4; i += 4) {
      const v = 90 + rand() * 30
      data[i] = v
      data[i + 1] = v * 0.9
      data[i + 2] = v * 0.8
      data[i + 3] = 255
    }
    const fit = findCourt([{ data, width: W, height: H }])
    expect(fit === null || !isSure(fit)).toBe(true)
  })

  it('converts a fit to the units court.ts uses', () => {
    const m = fitToVideo(truth)!
    const p = apply(m.toVideo, { x: COURT.width / 2, y: COURT.length })
    const px = apply(TRUE, { x: COURT.width / 2, y: COURT.length })
    expect(p.x).toBeCloseTo(px.x / H, 6)
    expect(p.y).toBeCloseTo(px.y / H, 6)
  })
})
