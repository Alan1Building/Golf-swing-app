/**
 * Body overlays for highlight reels and share cards.
 *
 * A reel draws one overlay on the player in every moment, and the share card
 * draws it once on the best moment's still. Overlays register here, so new
 * looks (such as a flowing colour wave along the body) can join the reel
 * without touching the renderer:
 *
 *   registerReelOverlay({ id: 'wave', label: 'Colour wave', rank: 10, draw: (f) => { ... } })
 *
 * The highest-ranked overlay is the default; the studio lets people switch.
 */
import { BODY_CONNECTIONS, LM, frameAt, type Point, type PoseFrame } from '../../lib/pose'

/** Everything an overlay needs to draw one frame. */
export type OverlayFrame = {
  ctx: CanvasRenderingContext2D
  /** The followed player's frames; times are analysis seconds. */
  frames: PoseFrame[]
  /** Analysis time being shown. */
  t: number
  /** Analysis time of contact for this moment. */
  contact: number
  /** Landmark (0 to 1 video units) to canvas pixels. */
  toPx: (p: Point) => { x: number; y: number }
  /** Rough size of the player on the canvas: shoulder-to-hip length in pixels. */
  torsoPx: number
  hand: 'right' | 'left'
  /** True for a still (the share card), false for video. */
  still: boolean
  /** How far through the moment, 0 to 1 (for entrances and fades). */
  progress: number
}

export type ReelOverlay = {
  id: string
  label: string
  /** Higher wins as the default. */
  rank: number
  draw: (f: OverlayFrame) => void
}

const registry = new Map<string, ReelOverlay>()
const listeners = new Set<() => void>()
/** The sorted list, rebuilt only when an overlay registers, so React sees a stable snapshot. */
let sorted: ReelOverlay[] = []

export function registerReelOverlay(o: ReelOverlay) {
  registry.set(o.id, o)
  sorted = [...registry.values()].sort((a, b) => b.rank - a.rank)
  for (const l of listeners) l()
}

export function reelOverlays(): ReelOverlay[] {
  return sorted
}

export function onOverlaysChange(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

// ---- The built-in overlay: lines and a gold trail ------------------------------------

const seen = (p: Point | undefined): p is Point => !!p && (p.visibility ?? 1) > 0.4
const JOINTS = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]

function skeleton(f: OverlayFrame, lm: Point[], alpha: number, width: number, glow: boolean) {
  const { ctx, toPx } = f
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  if (glow) {
    ctx.shadowColor = 'rgba(146, 148, 255, 0.85)'
    ctx.shadowBlur = width * 3
  }
  ctx.strokeStyle = `rgba(214, 212, 255, ${alpha})`
  ctx.lineWidth = width
  for (const [i, j] of BODY_CONNECTIONS) {
    if (!seen(lm[i]) || !seen(lm[j])) continue
    const a = toPx(lm[i])
    const b = toPx(lm[j])
    ctx.beginPath()
    ctx.moveTo(a.x, a.y)
    ctx.lineTo(b.x, b.y)
    ctx.stroke()
  }
  ctx.restore()
}

/** The paddle hand's path over the last moment: gold, fading into the past. */
function trail(f: OverlayFrame, span: number) {
  const { ctx, frames, t, toPx } = f
  const wrist = f.hand === 'right' ? LM.rightWrist : LM.leftWrist
  const pts = frames.filter((x) => x.t <= t && x.t >= t - span && seen(x.landmarks?.[wrist])).map((x) => toPx(x.landmarks![wrist]))
  if (pts.length < 2) return
  ctx.save()
  ctx.lineCap = 'round'
  ctx.shadowColor = 'rgba(243, 220, 164, 0.7)'
  ctx.shadowBlur = f.torsoPx * 0.08
  for (let i = 1; i < pts.length; i++) {
    const k = i / pts.length
    ctx.strokeStyle = `rgba(246, 226, 176, ${(0.15 + 0.8 * k).toFixed(3)})`
    ctx.lineWidth = Math.max(1.5, f.torsoPx * (0.015 + 0.035 * k))
    ctx.beginPath()
    ctx.moveTo(pts[i - 1].x, pts[i - 1].y)
    ctx.lineTo(pts[i].x, pts[i].y)
    ctx.stroke()
  }
  ctx.restore()
}

function joints(f: OverlayFrame, lm: Point[]) {
  const { ctx, toPx } = f
  const wrist = f.hand === 'right' ? LM.rightWrist : LM.leftWrist
  const r = Math.max(2.5, f.torsoPx * 0.022)
  ctx.save()
  ctx.fillStyle = '#f7e4b2'
  ctx.shadowColor = 'rgba(12, 10, 48, 0.8)'
  ctx.shadowBlur = r
  for (const k of JOINTS) {
    if (!seen(lm[k])) continue
    const q = toPx(lm[k])
    ctx.beginPath()
    ctx.arc(q.x, q.y, k === wrist ? r * 1.6 : r, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

export const LINES_OVERLAY: ReelOverlay = {
  id: 'lines',
  label: 'Lines and trail',
  rank: 0,
  draw(f) {
    const w = Math.max(2, f.torsoPx * 0.028)
    if (f.still) {
      // A motion study: faint bodies through the swing, the moment of contact on top.
      // Only bodies near the contact pose, so a tracking slip onto someone else never shows.
      const now = frameAt(f.frames, f.t)?.landmarks
      const hip = (lm: Point[]) => f.toPx({ x: (lm[23].x + lm[24].x) / 2, y: (lm[23].y + lm[24].y) / 2 })
      for (const dt of [-0.45, -0.3, -0.15]) {
        const lm = frameAt(f.frames, f.t + dt)?.landmarks
        if (!lm || !now) continue
        const a = hip(lm)
        const b = hip(now)
        if (Math.hypot(a.x - b.x, a.y - b.y) > f.torsoPx * 0.6) continue
        skeleton(f, lm, 0.1 + (0.45 + dt) * 0.4, w * 0.7, false)
      }
      trail(f, 0.6)
    } else {
      trail(f, 0.45)
    }
    const lm = frameAt(f.frames, f.t)?.landmarks
    if (!lm) return
    skeleton(f, lm, 0.95, w, true)
    joints(f, lm)
  },
}

registerReelOverlay(LINES_OVERLAY)
