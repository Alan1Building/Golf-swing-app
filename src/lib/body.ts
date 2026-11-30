/**
 * Geometry helpers and landmark clean-up shared by the movement checks.
 *
 * Landmarks come from a single phone camera, so everything is a 2D estimate
 * (plus MediaPipe's rough depth). Distances are expressed relative to the
 * player's torso length (shoulders to hips) so they don't depend on how far
 * away the camera was.
 */
import { LM, type PoseFrame } from './pose'

export type P = { x: number; y: number; z: number }
/** Landmarks scaled so x, y and z share units (video heights). */
export type Body = P[]

export const mid = (a: P, b: P): P => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 })
export const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y)
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
export const deg = (rad: number) => (rad * 180) / Math.PI

/** Interior angle at b formed by a-b-c, in degrees (0 to 180). */
export function jointAngle(a: { x: number; y: number }, b: { x: number; y: number }, c: { x: number; y: number }): number {
  const v1 = { x: a.x - b.x, y: a.y - b.y }
  const v2 = { x: c.x - b.x, y: c.y - b.y }
  const cos = (v1.x * v2.x + v1.y * v2.y) / (Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y) || 1)
  return deg(Math.acos(clamp(cos, -1, 1)))
}

/**
 * Tilt of the line from `bottom` to `top` away from vertical, in degrees.
 * Positive when the top is further along +x than the bottom.
 */
export function tiltFromVertical(bottom: { x: number; y: number }, top: { x: number; y: number }): number {
  return deg(Math.atan2(top.x - bottom.x, bottom.y - top.y))
}

export function median(values: number[]): number {
  const s = values.filter(Number.isFinite).sort((a, b) => a - b)
  return s.length ? s[Math.floor(s.length / 2)] : NaN
}

export function percentile(values: number[], q: number): number {
  const s = values.filter(Number.isFinite).sort((a, b) => a - b)
  return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : NaN
}

const FOOT_POINTS = new Set<number>([LM.leftHeel, LM.rightHeel, LM.leftFootIndex, LM.rightFootIndex])

export const shoulders = (b: Body) => mid(b[LM.leftShoulder], b[LM.rightShoulder])
export const hips = (b: Body) => mid(b[LM.leftHip], b[LM.rightHip])
export const feet = (b: Body) => mid(b[LM.leftAnkle], b[LM.rightAnkle])
export const torso = (b: Body) => dist(shoulders(b), hips(b))

/**
 * Fills frames where the player wasn't found by interpolating between
 * neighbours, scales x and z by the video's aspect ratio, and lightly smooths
 * jitter. Returns null when the player is missing from most of the clip.
 */
export function prepareFrames(frames: PoseFrame[], aspect: number, minCoverage = 0.5): Body[] | null {
  const n = frames.length
  const known = frames.map((f, i) => (f.landmarks ? i : -1)).filter((i) => i >= 0)
  if (known.length < Math.max(8, n * minCoverage)) return null

  const scaled = (p: { x: number; y: number; z?: number }): P => ({ x: p.x * aspect, y: p.y, z: (p.z ?? 0) * aspect })
  const raw: Body[] = []
  let k0 = 0
  for (let i = 0; i < n; i++) {
    const lm = frames[i].landmarks
    if (lm) {
      raw.push(lm.map(scaled))
      continue
    }
    while (k0 < known.length && known[k0] < i) k0++
    const prev = k0 > 0 ? known[k0 - 1] : undefined
    const next = k0 < known.length ? known[k0] : undefined
    const a = frames[(prev ?? next)!].landmarks!.map(scaled)
    const b = next !== undefined ? frames[next].landmarks!.map(scaled) : a
    const t = prev !== undefined && next !== undefined ? (i - prev) / (next - prev) : 0
    raw.push(a.map((p, k) => ({ x: p.x + (b[k].x - p.x) * t, y: p.y + (b[k].y - p.y) * t, z: p.z + (b[k].z - p.z) * t })))
  }

  // Centered 3-frame average: removes jitter without blurring fast strokes much.
  // Heel and toe points jitter more and move less, so they get 5 frames.
  return raw.map((body, i) =>
    body.map((_, k) => {
      const r = FOOT_POINTS.has(k) ? 2 : 1
      let sx = 0
      let sy = 0
      let sz = 0
      let c = 0
      for (let j = Math.max(0, i - r); j <= Math.min(n - 1, i + r); j++) {
        sx += raw[j][k].x
        sy += raw[j][k].y
        sz += raw[j][k].z
        c++
      }
      return { x: sx / c, y: sy / c, z: sz / c }
    }),
  )
}

/**
 * Drops frames where the tracker clearly got the body wrong (for example a
 * motion-blurred swing read as a horizontal trunk): torso length far from the
 * player's typical size, or the hips jumping further than a body can move in
 * one frame. Dropped frames become gaps that prepareFrames fills in.
 */
const EDGE_POINTS = [LM.leftShoulder, LM.rightShoulder, LM.leftHip, LM.rightHip, LM.leftAnkle, LM.rightAnkle]

/** Part of the body is outside the frame (often the feet at the bottom edge), so its landmarks are guesses. */
const cutOff = (lm: NonNullable<PoseFrame['landmarks']>) =>
  EDGE_POINTS.some((k) => lm[k].y > 0.99 || lm[k].y < 0.01 || lm[k].x < 0.005 || lm[k].x > 0.995)

export function rejectOutliers(frames: PoseFrame[], aspect: number): PoseFrame[] {
  const torsoOf = (lm: NonNullable<PoseFrame['landmarks']>) => {
    const sx = ((lm[LM.leftShoulder].x + lm[LM.rightShoulder].x) / 2) * aspect
    const sy = (lm[LM.leftShoulder].y + lm[LM.rightShoulder].y) / 2
    const hx = ((lm[LM.leftHip].x + lm[LM.rightHip].x) / 2) * aspect
    const hy = (lm[LM.leftHip].y + lm[LM.rightHip].y) / 2
    return { len: Math.hypot(sx - hx, sy - hy), hip: { x: hx, y: hy }, upright: hy - sy }
  }
  const info = frames.map((f) => (f.landmarks ? torsoOf(f.landmarks) : null))
  const typical = median(info.filter((t) => t !== null).map((t) => t!.len))
  if (!(typical > 0)) return frames
  let last: { x: number; y: number } | null = null
  let lastIndex = -1
  return frames.map((f, i) => {
    const t = info[i]
    if (!t) return f
    // Shoulders well below the line of the hips, or a squashed or stretched torso, is a misread.
    const bad = t.len < typical * 0.6 || t.len > typical * 1.6 || t.upright < typical * 0.4 || cutOff(f.landmarks!)
    const jump = last !== null && Math.hypot(t.hip.x - last.x, t.hip.y - last.y) > typical * 0.5 * (i - lastIndex)
    if (bad || jump) return { t: f.t, landmarks: null }
    last = t.hip
    lastIndex = i
    return f
  })
}

/** False for frames inside a gap longer than `maxGap` frames, where filled-in values are guesses. */
export function validMask(frames: PoseFrame[], maxGap = 10): boolean[] {
  const n = frames.length
  const valid = frames.map((f) => f.landmarks !== null)
  for (let i = 0; i < n; ) {
    if (valid[i]) {
      i++
      continue
    }
    let j = i
    while (j < n && !valid[j]) j++
    const short = j - i <= maxGap && i > 0 && j < n
    for (let k = i; k < j; k++) valid[k] = short
    i = j
  }
  return valid
}
