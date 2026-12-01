/**
 * Draws highlight reel frames and share cards on a canvas, in the brand look.
 *
 * Two shapes: 'story' (1080 x 1920, for stories and reels) and 'square'
 * (1080 x 1080, for the feed). The reel is a title, the moments in slow
 * motion with the body overlay, and the movement score; the card is one
 * still: the best moment as a motion study beside the score.
 */
import type { GroupScore, MovementScore } from '../../lib/sessionSummary'
import { GROUP_SHORT } from '../../lib/sessionSummary'
import { REEL, segmentsAt, sourceTime, type Moment, type ReelPlan, type ReelSegment } from '../../lib/reel'
import { LM, frameAt, type Point, type PoseFrame } from '../../lib/pose'
import { BODY, C, HEAD, drawBackdrop, drawLogo, easeOut, hairline, panel, paragraph, partBar, scoreRing, text, type Art } from './art'
import type { ReelOverlay } from './overlays'

export type Format = 'story' | 'square'
export const SIZE: Record<Format, { w: number; h: number }> = { story: { w: 1080, h: 1920 }, square: { w: 1080, h: 1080 } }
export const FORMAT_LABEL: Record<Format, string> = { story: 'Story and reel, 9:16', square: 'Square, 1:1' }

/** What the renderer needs to know about each clip in the reel. */
export type ClipTrack = { frames: PoseFrame[]; offset: number; aspect: number; hand: 'right' | 'left' }

export type ReelData = {
  plan: ReelPlan
  score: MovementScore | null
  /** For example "Sunday, Nov 30". */
  day: string
  clips: Record<string, ClipTrack>
  overlay: ReelOverlay
}

type Box = { x: number; y: number; w: number; h: number }
type Crop = Box

/** Where the picture sits in each shape. */
const PANEL: Record<Format, Box> = {
  story: { x: 64, y: 236, w: 952, h: 1268 },
  square: { x: 40, y: 40, w: 560, h: 1000 },
}

// ---- Cropping to the player ----------------------------------------------------------

/** Room around the player, as a share of their size. */
const PAD = 1.5

/**
 * The part of the video to show for a moment: a box of the panel's shape around
 * the player through the whole window, in 0 to 1 video units.
 */
export function cropFor(frames: PoseFrame[], from: number, to: number, videoAspect: number, boxAspect: number): Crop {
  let x0 = 1
  let x1 = 0
  let y0 = 1
  let y1 = 0
  for (const f of frames) {
    if (f.t < from || f.t > to || !f.landmarks) continue
    for (const p of f.landmarks) {
      if ((p.visibility ?? 1) < 0.4) continue
      x0 = Math.min(x0, p.x)
      x1 = Math.max(x1, p.x)
      y0 = Math.min(y0, p.y)
      y1 = Math.max(y1, p.y)
    }
  }
  if (x1 <= x0 || y1 <= y0) return fitWhole(videoAspect, boxAspect)
  let h = Math.max((y1 - y0) * PAD, ((x1 - x0) * PAD * videoAspect) / boxAspect, 0.22)
  let w = (h * boxAspect) / videoAspect
  if (w > 1) {
    w = 1
    h = videoAspect / boxAspect
  }
  if (h > 1) {
    h = 1
    w = boxAspect / videoAspect
  }
  const cx = (x0 + x1) / 2
  const cy = (y0 + y1) / 2 + h * 0.02
  return { x: clamp(cx - w / 2, 0, 1 - w), y: clamp(cy - h / 2, 0, 1 - h), w, h }
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

function fitWhole(videoAspect: number, boxAspect: number): Crop {
  if (videoAspect > boxAspect) {
    const w = boxAspect / videoAspect
    return { x: (1 - w) / 2, y: 0, w, h: 1 }
  }
  const h = videoAspect / boxAspect
  return { x: 0, y: (1 - h) / 2, w: 1, h }
}

/** Zooms a crop in about its centre by `k` (1 = unchanged). */
function zoom(c: Crop, k: number): Crop {
  const w = c.w / k
  const h = c.h / k
  return { x: c.x + (c.w - w) / 2, y: c.y + (c.h - h) / 2, w, h }
}

const cropCache = new WeakMap<Moment, Partial<Record<Format, Crop>>>()

function momentCrop(m: Moment, track: ClipTrack, fmt: Format): Crop {
  let byFmt = cropCache.get(m)
  if (!byFmt) cropCache.set(m, (byFmt = {}))
  const box = PANEL[fmt]
  return (byFmt[fmt] ??= cropFor(track.frames, m.t - track.offset - REEL.before, m.t - track.offset + REEL.after, track.aspect, box.w / box.h))
}

/** The video and the overlay, in the panel. */
function paintPicture(ctx: CanvasRenderingContext2D, video: HTMLVideoElement, box: Box, crop: Crop, f: { track: ClipTrack; t: number; contact: number; overlay: ReelOverlay; still: boolean; progress: number }) {
  const vw = video.videoWidth || 1280
  const vh = video.videoHeight || 720
  ctx.drawImage(video, crop.x * vw, crop.y * vh, crop.w * vw, crop.h * vh, box.x, box.y, box.w, box.h)
  // A whisper of indigo over the picture, so footage sits inside the brand rather than on it.
  ctx.save()
  ctx.globalCompositeOperation = 'soft-light'
  ctx.fillStyle = 'rgba(60, 56, 160, 0.35)'
  ctx.fillRect(box.x, box.y, box.w, box.h)
  ctx.restore()
  const toPx = (p: Point) => ({ x: box.x + ((p.x - crop.x) / crop.w) * box.w, y: box.y + ((p.y - crop.y) / crop.h) * box.h })
  const lm = frameAt(f.track.frames, f.contact)?.landmarks
  let torsoPx = box.h * 0.12
  if (lm) {
    const s = toPx({ x: (lm[LM.leftShoulder].x + lm[LM.rightShoulder].x) / 2, y: (lm[LM.leftShoulder].y + lm[LM.rightShoulder].y) / 2 })
    const h = toPx({ x: (lm[LM.leftHip].x + lm[LM.rightHip].x) / 2, y: (lm[LM.leftHip].y + lm[LM.rightHip].y) / 2 })
    torsoPx = Math.max(20, Math.hypot(s.x - h.x, s.y - h.y))
  }
  f.overlay.draw({ ctx, frames: f.track.frames, t: f.t, contact: f.contact, toPx, torsoPx, hand: f.track.hand, still: f.still, progress: f.progress })
}

// ---- Reel frames ---------------------------------------------------------------------

/** The video element to read for a moment segment, already at the right time. */
export type VideoFor = (seg: Extract<ReelSegment, { kind: 'moment' }>) => HTMLVideoElement | null

/** Draws reel frame at time t (seconds). */
export function drawReelFrame(ctx: CanvasRenderingContext2D, fmt: Format, data: ReelData, art: Art, t: number, videoFor: VideoFor) {
  const { w: W, h: H } = SIZE[fmt]
  drawBackdrop(ctx, W, H, art, t)
  const active = segmentsAt(data.plan, t)
  for (const { seg, p } of active) {
    const local = t - seg.start
    // Each segment fades in over the one before it.
    ctx.save()
    ctx.globalAlpha = seg.start === 0 ? 1 : easeOut(local / REEL.fade)
    if (seg.kind === 'intro') drawIntro(ctx, fmt, data, art, local)
    else if (seg.kind === 'outro') drawOutro(ctx, fmt, data, art, local)
    else {
      const video = videoFor(seg)
      if (video) drawMomentFrame(ctx, fmt, data, art, seg, video, t, p)
    }
    ctx.restore()
  }
}

function drawIntro(ctx: CanvasRenderingContext2D, fmt: Format, data: ReelData, art: Art, local: number) {
  const { w: W, h: H } = SIZE[fmt]
  const a = easeOut(local / 0.7)
  const drift = (1 - a) * 24
  const cy = fmt === 'story' ? H * 0.4 : H * 0.36
  const lw = fmt === 'story' ? 780 : 720
  const lh = drawLogo(ctx, art, W / 2, cy - 120 + drift, lw, a)
  hairline(ctx, W / 2, cy - 120 + lh + 48, lw * 0.55, easeOut((local - 0.2) / 0.6), clamp(local / 1.6, 0, 1))
  const b = easeOut((local - 0.35) / 0.7)
  text(ctx, 'MOVEMENT HIGHLIGHTS', W / 2, cy + lh + 6 + (1 - b) * 18, { font: `500 30px ${BODY}`, color: C.gold2, align: 'center', spacing: 7, alpha: b })
  text(ctx, data.score?.word ?? 'Your best moments', W / 2, cy + lh + 120 + (1 - b) * 24, { font: `400 ${fmt === 'story' ? 104 : 92}px ${HEAD}`, color: C.text, align: 'center', alpha: b, maxWidth: W - 120 })
  text(ctx, data.day, W / 2, cy + lh + 190 + (1 - b) * 24, { font: `300 34px ${BODY}`, color: C.text2, align: 'center', alpha: b })
}

function drawMomentFrame(ctx: CanvasRenderingContext2D, fmt: Format, data: ReelData, art: Art, seg: Extract<ReelSegment, { kind: 'moment' }>, video: HTMLVideoElement, t: number, p: number) {
  const { w: W } = SIZE[fmt]
  const track = data.clips[seg.moment.clipId]
  if (!track) return
  const box = PANEL[fmt]
  // A slow push in through the moment.
  const crop = zoom(momentCrop(seg.moment, track, fmt), 1 + 0.06 * p)
  const src = sourceTime(seg, t)
  const local = t - seg.start
  const alpha = ctx.globalAlpha
  panel(ctx, box.x, box.y, box.w, box.h, 34, () =>
    paintPicture(ctx, video, box, crop, { track, t: src - track.offset, contact: seg.moment.t - track.offset, overlay: data.overlay, still: false, progress: p }),
  )
  // The pace, top right of the picture.
  const pace = `${seg.rate}× SPEED`
  ctx.save()
  ctx.font = `500 22px ${BODY}`
  ctx.letterSpacing = '4px'
  const pw = ctx.measureText(pace).width + 36
  ctx.restore()
  ctx.save()
  ctx.fillStyle = 'rgba(9, 10, 34, 0.62)'
  ctx.beginPath()
  ctx.roundRect(box.x + box.w - pw - 22, box.y + 22, pw, 44, 22)
  ctx.fill()
  ctx.restore()
  text(ctx, pace, box.x + box.w - pw / 2 - 22, box.y + 52, { font: `500 22px ${BODY}`, color: C.gold2, align: 'center', spacing: 4, alpha })

  const c = easeOut((local - 0.15) / 0.6)
  const rise = (1 - c) * 20
  const eyebrow = seg.best ? 'BEST MOMENT' : `MOMENT ${seg.n}`
  const count = data.plan.segments.filter((s) => s.kind === 'moment').length
  if (fmt === 'story') {
    drawLogo(ctx, art, W / 2, 96, 470, alpha)
    const y = box.y + box.h + 96
    text(ctx, eyebrow, 84, y + rise, { font: `500 28px ${BODY}`, color: C.gold2, spacing: 6, alpha: alpha * c })
    text(ctx, seg.moment.title, 84, y + 92 + rise, { font: `400 78px ${HEAD}`, color: C.text, alpha: alpha * c, maxWidth: W - 168 })
    paragraph(ctx, seg.moment.line, 84, y + 160 + rise, 880, 46, { font: `300 34px ${BODY}`, color: C.text2, alpha: alpha * c, maxLines: 2 })
    dots(ctx, W - 84, y - 10, count, seg.n, alpha, 'right')
  } else {
    const x = 644
    const cw = W - x - 44
    drawLogo(ctx, art, x + cw / 2, 92, cw, alpha)
    const y = 520
    dots(ctx, x, y - 150, count, seg.n, alpha, 'left')
    text(ctx, eyebrow, x, y - 70 + rise, { font: `500 24px ${BODY}`, color: C.gold2, spacing: 5, alpha: alpha * c })
    const lines = paragraphLines(ctx, seg.moment.title, `400 62px ${HEAD}`, cw)
    lines.forEach((l, i) => text(ctx, l, x, y + i * 70 + rise, { font: `400 62px ${HEAD}`, color: C.text, alpha: alpha * c }))
    paragraph(ctx, seg.moment.line, x, y + lines.length * 70 + 36 + rise, cw, 40, { font: `300 29px ${BODY}`, color: C.text2, alpha: alpha * c, maxLines: 4 })
    if (data.score) text(ctx, `Movement score ${data.score.score}`, x, 1000, { font: `500 26px ${BODY}`, color: C.gold2, alpha: alpha * c })
  }
}

function paragraphLines(ctx: CanvasRenderingContext2D, s: string, font: string, width: number) {
  ctx.save()
  ctx.font = font
  const out: string[] = []
  let line = ''
  for (const w of s.split(' ')) {
    const next = line ? `${line} ${w}` : w
    if (ctx.measureText(next).width > width && line) {
      out.push(line)
      line = w
    } else line = next
  }
  if (line) out.push(line)
  ctx.restore()
  return out
}

/** Progress through the moments: small pearl dots, the current one gold and long. */
function dots(ctx: CanvasRenderingContext2D, x: number, y: number, n: number, at: number, alpha: number, align: 'left' | 'right') {
  const gap = 14
  const widths = Array.from({ length: n }, (_, i) => (i + 1 === at ? 44 : 12))
  const total = widths.reduce((s, w) => s + w, 0) + gap * (n - 1)
  let cx = align === 'right' ? x - total : x
  ctx.save()
  ctx.globalAlpha = alpha
  widths.forEach((w, i) => {
    ctx.fillStyle = i + 1 === at ? C.gold : 'rgba(217, 211, 236, 0.35)'
    ctx.beginPath()
    ctx.roundRect(cx, y, w, 12, 6)
    ctx.fill()
    cx += w + gap
  })
  ctx.restore()
}

function drawOutro(ctx: CanvasRenderingContext2D, fmt: Format, data: ReelData, art: Art, local: number) {
  const { w: W, h: H } = SIZE[fmt]
  const s = data.score
  const fill = easeOut((local - 0.15) / 1.3)
  const b = easeOut((local - 0.5) / 0.8)
  if (!s) {
    drawLogo(ctx, art, W / 2, H * 0.42, 760, easeOut(local / 0.6))
    return
  }
  if (fmt === 'story') {
    drawLogo(ctx, art, W / 2, 140, 520)
    scoreRing(ctx, W / 2, 640, 270, s.score, fill)
    text(ctx, s.word, W / 2, 1080 + (1 - b) * 20, { font: `400 92px ${HEAD}`, color: C.text, align: 'center', alpha: b, maxWidth: W - 140 })
    paragraph(ctx, s.line, W / 2, 1150 + (1 - b) * 20, 820, 46, { font: `300 34px ${BODY}`, color: C.text2, align: 'center', alpha: b, maxLines: 2 })
    groupBars(ctx, s.groups, 190, 1340, W - 380, 32, 84, b)
    text(ctx, `${data.day} · measured from one camera`, W / 2, H - 90, { font: `300 26px ${BODY}`, color: C.text3, align: 'center', alpha: b })
  } else {
    drawLogo(ctx, art, W / 2, 70, 560)
    scoreRing(ctx, 300, 520, 200, s.score, fill)
    const x = 580
    text(ctx, s.word, x, 360 + (1 - b) * 16, { font: `400 64px ${HEAD}`, color: C.text, alpha: b, maxWidth: W - x - 70 })
    groupBars(ctx, s.groups, x, 450, W - x - 70, 27, 70, b)
    text(ctx, `${data.day} · measured from one camera`, W / 2, H - 56, { font: `300 24px ${BODY}`, color: C.text3, align: 'center', alpha: b })
  }
}

function groupBars(ctx: CanvasRenderingContext2D, groups: GroupScore[], x: number, y: number, w: number, size: number, step: number, a: number) {
  ctx.save()
  ctx.globalAlpha *= a
  groups.forEach((g, i) => partBar(ctx, x, y + i * step, w, GROUP_SHORT[g.group], g.score, size, easeOut(a * 1.2 - i * 0.08)))
  ctx.restore()
}

// ---- The share card --------------------------------------------------------------------

export type CardData = {
  score: MovementScore | null
  day: string
  moment: Moment | null
  track: ClipTrack | null
  overlay: ReelOverlay
}

/** The still card: the best moment as a motion study, the score, its parts and the wordmark. */
export function drawCard(ctx: CanvasRenderingContext2D, fmt: Format, data: CardData, art: Art, video: HTMLVideoElement | null) {
  const { w: W, h: H } = SIZE[fmt]
  drawBackdrop(ctx, W, H, art, 1.2)
  const s = data.score
  const m = data.moment
  const box: Box = fmt === 'story' ? { x: 90, y: 236, w: 900, h: 1000 } : { x: 40, y: 40, w: 520, h: 1000 }
  if (m && data.track && video) {
    const crop = cropFor(data.track.frames, m.t - data.track.offset - 0.7, m.t - data.track.offset + 0.4, data.track.aspect, box.w / box.h)
    const contact = m.t - data.track.offset
    panel(ctx, box.x, box.y, box.w, box.h, 34, () => paintPicture(ctx, video, box, crop, { track: data.track!, t: contact, contact, overlay: data.overlay, still: true, progress: 1 }))
    // The moment's name, on the picture.
    text(ctx, 'BEST MOMENT', box.x + 40, box.y + box.h - 92, { font: `500 ${fmt === 'story' ? 26 : 20}px ${BODY}`, color: C.gold2, spacing: 5, shadow: true })
    text(ctx, m.title, box.x + 40, box.y + box.h - 40, { font: `400 ${fmt === 'story' ? 54 : 40}px ${HEAD}`, color: C.text, maxWidth: box.w - 80 })
  }
  if (fmt === 'story') {
    drawLogo(ctx, art, W / 2, 96, 520)
    if (s) {
      scoreRing(ctx, 290, 1520, 170, s.score)
      const x = 520
      text(ctx, s.word, x, 1390, { font: `400 60px ${HEAD}`, color: C.text, maxWidth: W - x - 90 })
      groupBars(ctx, s.groups, x, 1460, W - x - 90, 26, 62, 1)
    }
    hairline(ctx, W / 2, 1790, 520, 0.9, 0.62)
    text(ctx, `${data.day} · measured from one camera`, W / 2, 1860, { font: `300 26px ${BODY}`, color: C.text3, align: 'center' })
  } else {
    const x = 600
    const cw = W - x - 44
    drawLogo(ctx, art, x + cw / 2, 78, cw)
    text(ctx, data.day.toUpperCase(), x + cw / 2, 190, { font: `500 20px ${BODY}`, color: C.gold2, align: 'center', spacing: 4 })
    if (s) {
      scoreRing(ctx, x + cw / 2, 370, 140, s.score)
      text(ctx, s.word, x + cw / 2, 590, { font: `400 50px ${HEAD}`, color: C.text, align: 'center', maxWidth: cw })
      groupBars(ctx, s.groups, x + 10, 660, cw - 20, 23, 64, 1)
    }
    text(ctx, 'Measured from one camera', x + cw / 2, 1030, { font: `300 20px ${BODY}`, color: C.text3, align: 'center' })
  }
}
