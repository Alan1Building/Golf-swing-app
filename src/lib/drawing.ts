import { BODY_CONNECTIONS, LM, frameAt, type Point, type PoseFrame } from './pose'

export type Tool = 'none' | 'line' | 'angle' | 'circle'

/** Shapes are stored in video coordinates from 0 to 1 so they survive resizing. */
export type Shape =
  | { kind: 'line'; a: Point; b: Point; color: string }
  | { kind: 'circle'; center: Point; edge: Point; color: string }
  | { kind: 'angle'; a: Point; vertex: Point; c: Point; color: string }

export const COLORS = ['#f3dca4', '#ff8ea4', '#a5a8ff', '#ffffff']

type Size = { w: number; h: number }

const px = (p: Point, s: Size) => ({ x: p.x * s.w, y: p.y * s.h })

/** Angle at the vertex, in degrees, measured on screen. */
export function angleDegrees(a: Point, vertex: Point, c: Point, s: Size): number {
  const A = px(a, s)
  const V = px(vertex, s)
  const C = px(c, s)
  const a1 = Math.atan2(A.y - V.y, A.x - V.x)
  const a2 = Math.atan2(C.y - V.y, C.x - V.x)
  let d = Math.abs(a1 - a2) * (180 / Math.PI)
  if (d > 180) d = 360 - d
  return d
}

function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string) {
  ctx.font = `600 ${Math.max(13, Math.round(ctx.canvas.width / 60))}px system-ui, sans-serif`
  const w = ctx.measureText(text).width
  ctx.fillStyle = 'rgba(0,0,0,0.65)'
  ctx.fillRect(x - 4, y - 16, w + 8, 22)
  ctx.fillStyle = color
  ctx.fillText(text, x, y)
}

export function drawShapes(ctx: CanvasRenderingContext2D, shapes: Shape[], s: Size) {
  const lw = Math.max(2, s.w / 300)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const shape of shapes) {
    ctx.strokeStyle = shape.color
    ctx.lineWidth = lw
    ctx.beginPath()
    if (shape.kind === 'line') {
      const a = px(shape.a, s)
      const b = px(shape.b, s)
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
      ctx.stroke()
    } else if (shape.kind === 'circle') {
      const c = px(shape.center, s)
      const e = px(shape.edge, s)
      ctx.arc(c.x, c.y, Math.hypot(e.x - c.x, e.y - c.y), 0, Math.PI * 2)
      ctx.stroke()
    } else {
      const a = px(shape.a, s)
      const v = px(shape.vertex, s)
      const c = px(shape.c, s)
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(v.x, v.y)
      ctx.lineTo(c.x, c.y)
      ctx.stroke()
      const deg = angleDegrees(shape.a, shape.vertex, shape.c, s)
      label(ctx, `${deg.toFixed(0)}°`, v.x + 8, v.y - 8, shape.color)
    }
  }
}

/** Points tapped so far for an angle that isn't finished yet. */
export function drawPendingPoints(ctx: CanvasRenderingContext2D, points: Point[], color: string, s: Size) {
  ctx.fillStyle = color
  ctx.strokeStyle = color
  ctx.lineWidth = Math.max(2, s.w / 300)
  points.forEach((p, i) => {
    const q = px(p, s)
    ctx.beginPath()
    ctx.arc(q.x, q.y, Math.max(4, s.w / 160), 0, Math.PI * 2)
    ctx.fill()
    if (i > 0) {
      const prev = px(points[i - 1], s)
      ctx.beginPath()
      ctx.moveTo(prev.x, prev.y)
      ctx.lineTo(q.x, q.y)
      ctx.stroke()
    }
  })
}

const visible = (p: Point) => (p.visibility ?? 1) > 0.4

/** Draws a skeleton. Other players are drawn faintly so the chosen one stands out. */
function drawSkeleton(ctx: CanvasRenderingContext2D, lm: Point[], s: Size, main: boolean, quiet = false) {
  ctx.lineWidth = quiet ? Math.max(1.5, s.w / 500) : main ? Math.max(3, s.w / 200) : Math.max(2, s.w / 350)
  ctx.strokeStyle = quiet ? 'rgba(198, 196, 255, 0.2)' : main ? 'rgba(178, 180, 255, 0.95)' : 'rgba(255, 255, 255, 0.35)'
  ctx.lineCap = 'round'
  // A soft dark halo keeps the light lines readable over bright courts and shirts.
  ctx.save()
  ctx.shadowColor = main && !quiet ? 'rgba(12, 10, 48, 0.75)' : 'transparent'
  ctx.shadowBlur = main ? Math.max(3, s.w / 260) : 0
  for (const [i, j] of BODY_CONNECTIONS) {
    const a = lm[i]
    const b = lm[j]
    if (!a || !b || !visible(a) || !visible(b)) continue
    const A = px(a, s)
    const B = px(b, s)
    ctx.beginPath()
    ctx.moveTo(A.x, A.y)
    ctx.lineTo(B.x, B.y)
    ctx.stroke()
  }
  ctx.restore()
  if (!main || quiet) return
  ctx.fillStyle = '#f7e4b2'
  const r = Math.max(3, s.w / 220)
  const joints = [LM.nose, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]
  for (const k of joints) {
    const p = lm[k]
    if (!p || !visible(p)) continue
    const q = px(p, s)
    ctx.beginPath()
    ctx.arc(q.x, q.y, r, 0, Math.PI * 2)
    ctx.fill()
  }
}

/**
 * Draws the chosen player's skeleton, faint skeletons for everyone else, and
 * optionally the path of the paddle hand over the last moment.
 */
export function drawPlayers(
  ctx: CanvasRenderingContext2D,
  main: PoseFrame[],
  others: PoseFrame[][],
  t: number,
  s: Size,
  trailHand: number | null,
  /** A short tag over the chosen player's head, such as "YOU". */
  tag: string | null = null,
  /** Draws the chosen player's skeleton faintly, under the movement wave. */
  quiet = false,
) {
  for (const track of others) {
    const lm = frameAt(track, t)?.landmarks
    if (lm) drawSkeleton(ctx, lm, s, false)
  }
  if (trailHand !== null) {
    ctx.strokeStyle = 'rgba(243, 220, 164, 0.95)'
    ctx.lineWidth = Math.max(2, s.w / 250)
    ctx.beginPath()
    let started = false
    for (const f of main) {
      if (f.t > t) break
      if (f.t < t - 0.7 || !f.landmarks) continue
      const m = px(f.landmarks[trailHand], s)
      if (started) ctx.lineTo(m.x, m.y)
      else ctx.moveTo(m.x, m.y)
      started = true
    }
    ctx.stroke()
  }
  const lm = frameAt(main, t)?.landmarks
  if (lm) {
    drawSkeleton(ctx, lm, s, true, quiet)
    if (tag) drawTag(ctx, lm, s, tag)
  }
}

/** A small gold pill floating just above a player's head. */
function drawTag(ctx: CanvasRenderingContext2D, lm: Point[], s: Size, text: string) {
  const head = [LM.nose, LM.leftEar, LM.rightEar].map((k) => lm[k]).filter((p) => p && visible(p))
  if (!head.length) return
  const x = (head.reduce((a, p) => a + p.x, 0) / head.length) * s.w
  const top = Math.min(...head.map((p) => p.y)) * s.h
  const shoulder = ((lm[LM.leftShoulder].y + lm[LM.rightShoulder].y) / 2) * s.h
  const size = Math.max(10, Math.round(s.w / 95))
  const y = top - Math.max(size * 1.6, (shoulder - top) * 0.9)
  ctx.save()
  ctx.font = `700 ${size}px 'Hanken Grotesk Variable', system-ui, sans-serif`
  ctx.letterSpacing = `${size * 0.14}px`
  const w = ctx.measureText(text).width + size * 1.2
  const h = size * 1.7
  ctx.fillStyle = 'rgba(14, 12, 44, 0.78)'
  ctx.strokeStyle = 'rgba(220, 184, 108, 0.9)'
  ctx.lineWidth = Math.max(1, s.w / 900)
  ctx.beginPath()
  ctx.roundRect(x - w / 2, y - h / 2, w, h, h / 2)
  ctx.fill()
  ctx.stroke()
  // A tiny pointer down to the head.
  ctx.beginPath()
  ctx.moveTo(x - size * 0.35, y + h / 2)
  ctx.lineTo(x, y + h / 2 + size * 0.4)
  ctx.lineTo(x + size * 0.35, y + h / 2)
  ctx.fillStyle = 'rgba(220, 184, 108, 0.9)'
  ctx.fill()
  ctx.fillStyle = '#f3dca4'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x + size * 0.07, y + 1)
  ctx.restore()
}

/** Court lines projected onto the video, plus the player's spot on the ground. */
export function drawCourt(
  ctx: CanvasRenderingContext2D,
  lines: [Point, Point][],
  net: [Point, Point],
  s: Size,
  feet: Point | null,
) {
  ctx.lineCap = 'round'
  ctx.lineWidth = Math.max(2, s.w / 400)
  ctx.strokeStyle = 'rgba(243, 220, 164, 0.8)'
  for (const [a, b] of lines) {
    const A = px(a, s)
    const B = px(b, s)
    ctx.beginPath()
    ctx.moveTo(A.x, A.y)
    ctx.lineTo(B.x, B.y)
    ctx.stroke()
  }
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)'
  ctx.setLineDash([8, 6])
  ctx.beginPath()
  const A = px(net[0], s)
  const B = px(net[1], s)
  ctx.moveTo(A.x, A.y)
  ctx.lineTo(B.x, B.y)
  ctx.stroke()
  ctx.setLineDash([])
  if (feet) {
    const q = px(feet, s)
    ctx.fillStyle = 'rgba(178, 180, 255, 0.95)'
    ctx.beginPath()
    ctx.ellipse(q.x, q.y, Math.max(6, s.w / 90), Math.max(3, s.w / 220), 0, 0, Math.PI * 2)
    ctx.fill()
  }
}
