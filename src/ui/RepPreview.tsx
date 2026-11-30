/**
 * One rep, up close: the video around a shot, cropped to the player and
 * looped in slow motion with their skeleton and the paddle hand's path drawn
 * on top. Used for the best and worst reps on the session summary.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { BODY_CONNECTIONS, LM, frameAt, type Point, type PoseFrame } from '../lib/pose'

/** Seconds shown before and after contact. */
const BEFORE = 1.0
const AFTER = 0.7
/** Width over height of the preview box. */
const BOX = 4 / 5
/** Room around the player, as a share of their size. */
const PAD = 1.55

type Props = {
  url: string
  /** Source time of contact. */
  t: number
  /** The player's frames; frame times are seconds after `offset`. */
  frames: PoseFrame[]
  offset: number
  aspect: number
  hand: 'right' | 'left'
  label: string
}

/** The part of the picture to show: a box around the player through the swing, in 0 to 1 video units. */
function cropFor(frames: PoseFrame[], from: number, to: number, aspect: number): Crop {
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
  if (x1 <= x0 || y1 <= y0) return { x: 0, y: 0, w: 1, h: 1 }
  // Height of the crop, as a share of the video height, wide enough for the player too.
  let h = Math.max((y1 - y0) * PAD, (((x1 - x0) * PAD) * aspect) / BOX, 0.18)
  let w = (h * BOX) / aspect
  if (w > 1) {
    w = 1
    h = aspect / BOX
  }
  h = Math.min(h, 1)
  w = Math.min((h * BOX) / aspect, 1)
  const cx = (x0 + x1) / 2
  // Sit the player a touch high, so the feet have floor under them.
  const cy = (y0 + y1) / 2 + h * 0.02
  const x = Math.min(Math.max(cx - w / 2, 0), 1 - w)
  const y = Math.min(Math.max(cy - h / 2, 0), 1 - h)
  return { x, y, w, h }
}

type Crop = { x: number; y: number; w: number; h: number }

const JOINTS = [LM.nose, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]
const seen = (p: Point | undefined): p is Point => !!p && (p.visibility ?? 1) > 0.4

/** The player's skeleton and the paddle hand's path over the last moment, in the crop's frame, at a weight that suits a small card. */
function drawRep(ctx: CanvasRenderingContext2D, frames: PoseFrame[], t: number, crop: Crop, w: number, h: number, wrist: number) {
  const at = (p: Point) => ({ x: ((p.x - crop.x) / crop.w) * w, y: ((p.y - crop.y) / crop.h) * h })
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  // The paddle hand's path: gold, fading toward the past.
  const trail = frames.filter((f) => f.t <= t && f.t >= t - 0.45 && seen(f.landmarks?.[wrist]))
  for (let i = 1; i < trail.length; i++) {
    const a = at(trail[i - 1].landmarks![wrist])
    const b = at(trail[i].landmarks![wrist])
    ctx.strokeStyle = `rgba(243, 220, 164, ${(0.2 + (0.75 * i) / trail.length).toFixed(3)})`
    ctx.lineWidth = 1.5 + (2 * i) / trail.length
    ctx.beginPath()
    ctx.moveTo(a.x, a.y)
    ctx.lineTo(b.x, b.y)
    ctx.stroke()
  }
  const lm = frameAt(frames, t)?.landmarks
  if (!lm) return
  ctx.save()
  ctx.shadowColor = 'rgba(12, 10, 48, 0.8)'
  ctx.shadowBlur = 4
  ctx.strokeStyle = 'rgba(192, 191, 255, 0.95)'
  ctx.lineWidth = 2.2
  for (const [i, j] of BODY_CONNECTIONS) {
    const a = lm[i]
    const b = lm[j]
    if (!seen(a) || !seen(b)) continue
    const A = at(a)
    const B = at(b)
    ctx.beginPath()
    ctx.moveTo(A.x, A.y)
    ctx.lineTo(B.x, B.y)
    ctx.stroke()
  }
  ctx.restore()
  ctx.fillStyle = '#f7e4b2'
  for (const k of JOINTS) {
    const p = lm[k]
    if (!seen(p)) continue
    const q = at(p)
    ctx.beginPath()
    ctx.arc(q.x, q.y, k === wrist ? 3.4 : 2.2, 0, Math.PI * 2)
    ctx.fill()
  }
}

export default function RepPreview({ url, t, frames, offset, aspect, hand, label }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [ready, setReady] = useState(false)
  const from = t - BEFORE
  const to = t + AFTER
  const crop = useMemo(() => cropFor(frames, from - offset, to - offset, aspect), [frames, from, to, offset, aspect])
  // The video and its drawing are scaled and shifted so the crop fills the box.
  const fill: CSSProperties = {
    width: `${100 / crop.w}%`,
    height: `${100 / crop.h}%`,
    left: `${(-crop.x / crop.w) * 100}%`,
    top: `${(-crop.y / crop.h) * 100}%`,
  }

  useEffect(() => {
    const v = videoRef.current
    const c = canvasRef.current
    if (!v || !c) return
    let raf = 0
    const start = () => {
      v.currentTime = Math.max(0, from)
      v.playbackRate = 0.5
      void v.play().catch(() => undefined)
    }
    const onMeta = () => {
      start()
      setReady(true)
    }
    v.addEventListener('loadedmetadata', onMeta)
    if (v.readyState >= 1) onMeta()
    const wrist = hand === 'right' ? LM.rightWrist : LM.leftWrist
    const draw = () => {
      if (v.currentTime >= to || v.currentTime < from - 0.5) start()
      const w = c.clientWidth
      const h = c.clientHeight
      const dpr = window.devicePixelRatio || 1
      if (c.width !== Math.round(w * dpr)) c.width = Math.round(w * dpr)
      if (c.height !== Math.round(h * dpr)) c.height = Math.round(h * dpr)
      const ctx = c.getContext('2d')
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        ctx.clearRect(0, 0, w, h)
        drawRep(ctx, frames, v.currentTime - offset, crop, w, h, wrist)
      }
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(raf)
      v.removeEventListener('loadedmetadata', onMeta)
    }
  }, [from, to, frames, offset, hand, crop])

  return (
    <div className={ready ? 'rep-video ready' : 'rep-video'} style={{ aspectRatio: `${BOX}` }}>
      <video ref={videoRef} src={url} muted playsInline preload="auto" style={fill} aria-label={label} />
      <canvas ref={canvasRef} aria-hidden />
      <span className="rep-slow">½ speed</span>
    </div>
  )
}
