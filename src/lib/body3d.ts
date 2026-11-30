/**
 * The body in 3D.
 *
 * The pose model also gives each body as a 3D skeleton in metres, centred
 * between the hips (MediaPipe's "world landmarks"): x runs to the right of
 * the picture, y down and z away from the camera. Turns of the hips and chest,
 * side bends and joint angles measured on that skeleton hold up from any
 * camera angle, where the flat picture only works square-on or side-on.
 *
 * Depth is still an estimate from one camera, so the checks lean on the 3D
 * body for turns and angles between body parts (which it gets well) and keep
 * using the picture for things the picture shows best.
 */
import { clamp, deg, type Body, type P } from './body'
import { LM, type PoseFrame } from './pose'

const FOOT_POINTS = new Set<number>([LM.leftHeel, LM.rightHeel, LM.leftFootIndex, LM.rightFootIndex])

/** Left/right pairs, for undoing frames where the tracker swapped the two sides. */
const PAIRS: [number, number][] = [
  [1, 4], [2, 5], [3, 6], [7, 8], [9, 10], [11, 12], [13, 14], [15, 16], [17, 18], [19, 20], [21, 22],
  [23, 24], [25, 26], [27, 28], [29, 30], [31, 32],
]

const sub = (a: P, b: P): P => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })
const dot = (a: P, b: P) => a.x * b.x + a.y * b.y + a.z * b.z
const cross = (a: P, b: P): P => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x })
const norm = (a: P) => Math.hypot(a.x, a.y, a.z)
const unit = (a: P): P => {
  const l = norm(a) || 1
  return { x: a.x / l, y: a.y / l, z: a.z / l }
}
const mid3 = (a: P, b: P): P => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 })

/** Straight up (y runs down in the pose model's coordinates). */
const UP: P = { x: 0, y: -1, z: 0 }

/** Turn of the line from the right to the left landmark about the vertical axis, in degrees. */
export function yaw(b: Body, left: number, right: number): number {
  return deg(Math.atan2(b[left].z - b[right].z, b[left].x - b[right].x))
}
export const shoulderYaw = (b: Body) => yaw(b, LM.leftShoulder, LM.rightShoulder)
export const hipYaw = (b: Body) => yaw(b, LM.leftHip, LM.rightHip)

/** Angle between two body lines, wrapped to -180..180°. */
const wrap360 = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180

/**
 * The player's own axes, from the hips: `side` points to their left, `up` is
 * straight up and `forward` is the way the hips face.
 */
export function bodyAxes(b: Body): { side: P; up: P; forward: P } {
  const across = sub(b[LM.leftHip], b[LM.rightHip])
  const side = unit({ x: across.x, y: 0, z: across.z })
  return { side, up: UP, forward: cross(side, UP) }
}

/** Lean of the segment from `bottom` to `top`: forward (+) or back, and toward the left (+) or right, in degrees. */
export function segmentLean(b: Body, bottom: P, top: P): { forward: number; side: number } {
  const { side, up, forward } = bodyAxes(b)
  const v = sub(top, bottom)
  const u = dot(v, up)
  return { forward: deg(Math.atan2(dot(v, forward), u)), side: deg(Math.atan2(dot(v, side), u)) }
}

export const shoulders3 = (b: Body) => mid3(b[LM.leftShoulder], b[LM.rightShoulder])
export const hips3 = (b: Body) => mid3(b[LM.leftHip], b[LM.rightHip])

/** Trunk lean from mid-hip to mid-shoulder: forward (+) and sideways, in degrees. */
export const trunkLean = (b: Body) => segmentLean(b, hips3(b), shoulders3(b))

/** Interior angle at b formed by a-b-c in 3D, in degrees (0 to 180). */
export function jointAngle3(a: P, b: P, c: P): number {
  const v1 = sub(a, b)
  const v2 = sub(c, b)
  return deg(Math.acos(clamp(dot(v1, v2) / (norm(v1) * norm(v2) || 1), -1, 1)))
}

/** Average knee angle (hip-knee-ankle) of both legs, in degrees. */
export const kneeAngle3 = (b: Body) =>
  (jointAngle3(b[LM.leftHip], b[LM.leftKnee], b[LM.leftAnkle]) + jointAngle3(b[LM.rightHip], b[LM.rightKnee], b[LM.rightAnkle])) / 2

/** Trunk length in metres. */
export const torso3 = (b: Body) => norm(sub(shoulders3(b), hips3(b)))

/** How far the ears sit ahead of the shoulders, along the way the player faces, in trunk lengths. */
export function headForward3(b: Body): number {
  const ears = mid3(b[LM.leftEar], b[LM.rightEar])
  return dot(sub(ears, shoulders3(b)), bodyAxes(b).forward) / (torso3(b) || 1)
}

/**
 * Puts left and right back where the tracker swapped them, which it does now
 * and then for a player facing away. Swapping the sides turns the hip and
 * shoulder lines half a turn in one frame, which no body can do, so a frame
 * whose lines jump by more than 120° from the last one is swapped back.
 */
function unflip(bodies: (Body | null)[]): (Body | null)[] {
  let prev: { hip: number; sh: number } | null = null
  return bodies.map((b) => {
    if (!b) return null
    let out = b
    if (prev) {
      const jump = (Math.abs(wrap360(hipYaw(b) - prev.hip)) + Math.abs(wrap360(shoulderYaw(b) - prev.sh))) / 2
      if (jump > 120) {
        out = [...b]
        for (const [l, r] of PAIRS) {
          out[l] = b[r]
          out[r] = b[l]
        }
      }
    }
    prev = { hip: hipYaw(out), sh: shoulderYaw(out) }
    return out
  })
}

/**
 * The 3D body for every frame, lined up with prepareFrames' bodies: frames
 * the tracker missed or got wrong (already cleared from `frames` by
 * rejectOutliers) are filled in between neighbours, sides swapped for a
 * single frame are put back, and jitter is smoothed. Returns null when the
 * analysis has no 3D bodies (saved before 3D tracking) or too few of them.
 */
export function prepareWorld(frames: PoseFrame[], minCoverage = 0.35): Body[] | null {
  const n = frames.length
  const seen = frames.map((f) =>
    f.landmarks && f.world ? f.world.map((p) => ({ x: p.x, y: p.y, z: p.z ?? 0 })) : null,
  )
  const fixed = unflip(seen)
  const known = fixed.map((b, i) => (b ? i : -1)).filter((i) => i >= 0)
  const withPose = frames.filter((f) => f.landmarks).length
  if (known.length < Math.max(8, n * minCoverage) || known.length < withPose * 0.8) return null

  const raw: Body[] = []
  let k0 = 0
  for (let i = 0; i < n; i++) {
    const b = fixed[i]
    if (b) {
      raw.push(b)
      continue
    }
    while (k0 < known.length && known[k0] < i) k0++
    const prev = k0 > 0 ? known[k0 - 1] : undefined
    const next = k0 < known.length ? known[k0] : undefined
    const a = fixed[(prev ?? next)!]!
    const c = next !== undefined ? fixed[next]! : a
    const t = prev !== undefined && next !== undefined ? (i - prev) / (next - prev) : 0
    raw.push(a.map((p, k) => ({ x: p.x + (c[k].x - p.x) * t, y: p.y + (c[k].y - p.y) * t, z: p.z + (c[k].z - p.z) * t })))
  }

  // Same centred average as the flat landmarks: 3 frames, 5 for heel and toe points.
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
