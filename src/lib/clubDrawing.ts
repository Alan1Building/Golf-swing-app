import type { ClubFrame } from './clubTrack'
import type { Point } from './pose'

type Size = { w: number; h: number }
const px = (p: Point, s: Size) => ({ x: p.x * s.w, y: p.y * s.h })

/**
 * Draws the club: the club-head path from `trailFrom` up to the current frame,
 * the shaft (grip to head) and the head itself. Optional plane lines are drawn
 * underneath for the down-the-line plane check.
 */
export function drawClub(
  ctx: CanvasRenderingContext2D,
  track: ClubFrame[],
  current: number,
  s: Size,
  opts: { trailFrom?: number; showPath?: boolean; planeLines?: { shaft: [Point, Point]; shoulder: [Point, Point] } },
) {
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  if (opts.planeLines) {
    ctx.setLineDash([Math.max(6, s.w / 80), Math.max(4, s.w / 120)])
    ctx.lineWidth = Math.max(1.5, s.w / 400)
    for (const [line, color] of [
      [opts.planeLines.shaft, 'rgba(255, 214, 10, 0.85)'],
      [opts.planeLines.shoulder, 'rgba(255, 77, 109, 0.85)'],
    ] as const) {
      const a = px(line[0], s)
      const b = px(line[1], s)
      ctx.strokeStyle = color
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
      ctx.stroke()
    }
    ctx.setLineDash([])
  }

  if (opts.showPath !== false) {
    // Club-head path, broken where the head couldn't be placed.
    ctx.strokeStyle = 'rgba(57, 255, 136, 0.95)'
    ctx.lineWidth = Math.max(2, s.w / 220)
    ctx.beginPath()
    let pen = false
    for (let i = Math.max(0, opts.trailFrom ?? 0); i <= current && i < track.length; i++) {
      const h = track[i].head
      if (!h) {
        pen = false
        continue
      }
      const p = px(h, s)
      if (pen) ctx.lineTo(p.x, p.y)
      else ctx.moveTo(p.x, p.y)
      pen = true
    }
    ctx.stroke()
  }

  const f = track[current]
  if (!f?.head) return
  const head = px(f.head, s)
  if (f.grip) {
    const grip = px(f.grip, s)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)'
    ctx.lineWidth = Math.max(2, s.w / 260)
    ctx.beginPath()
    ctx.moveTo(grip.x, grip.y)
    ctx.lineTo(head.x, head.y)
    ctx.stroke()
  }
  ctx.fillStyle = f.source === 'filled' ? 'rgba(57, 255, 136, 0.5)' : 'rgba(57, 255, 136, 1)'
  ctx.beginPath()
  ctx.arc(head.x, head.y, Math.max(4, s.w / 120), 0, Math.PI * 2)
  ctx.fill()
}
