/** Shared measurement helpers for the movement checks. */
import { deg, dist, hips, median, mid, shoulders, type Body } from '../body'
import type { CheckContext, Group, Metric, Shot, Status } from '../movement'
import { ANALYSIS_FPS, LM } from '../pose'

export const FPS = ANALYSIS_FPS
/** Rough adult torso length (top of shoulders to hip joints), for showing inches. */
const TORSO_INCHES = 20
export const inches = (fractionOfTorso: number) => `${Math.abs(fractionOfTorso * TORSO_INCHES).toFixed(0)} in`
export const frames = (seconds: number) => Math.round(FPS * seconds)
export const plural = (k: number, word: string) => `${k} ${word}${k === 1 ? '' : 's'}`

export function grade(value: number, good: [number, number], ok: [number, number]): Status {
  if (value >= good[0] && value <= good[1]) return 'good'
  if (value >= ok[0] && value <= ok[1]) return 'ok'
  return 'work'
}

export const worse = (a: Status, b: Status): Status =>
  a === 'work' || b === 'work' ? 'work' : a === 'ok' || b === 'ok' ? 'ok' : 'good'

/** Builds a metric; `feedback` gets the status and returns the wording. */
export function metric(
  m: Omit<Metric, 'feedback'> & { feedback: (s: Status) => string; group: Group },
): Metric {
  return { ...m, feedback: m.feedback(m.status) }
}

/** Scores shots 1 (yes), 0.5 (partly) or 0 and grades the average share. */
export function shareStatus(scores: number[]): { share: number; status: Status } {
  const share = scores.reduce((a, b) => a + b, 0) / Math.max(1, scores.length)
  return { share, status: grade(share, [0.75, 1], [0.5, 1]) }
}

// ---------------------------------------------------------------------------
// Camera-angle gating

/** Shoulder width seen by the camera, relative to torso length. */
export const shoulderRatio = (b: Body) =>
  Math.abs(b[LM.leftShoulder].x - b[LM.rightShoulder].x) / (dist(shoulders(b), hips(b)) || 1)

/** Shoulders within about 30° of facing (or facing away from) the camera. */
export const isFrontal = (b: Body) => shoulderRatio(b) > 0.6
/** Within about 30° of side-on. */
export const isSideOn = (b: Body) => shoulderRatio(b) < 0.42

/** Whether a view's checks should run at all: always, unless the player chose the other view. */
export const viewAllowed = (ctx: CheckContext, view: 'front-back' | 'side') => !ctx.forcedView || ctx.view === view

/**
 * Keeps the frames filmed from a check's angle. With too few, returns all of
 * them if the player chose this view, otherwise none (the check is skipped).
 */
export function inView(ctx: CheckContext, sample: Body[], test: (b: Body) => boolean, min = 5): Body[] {
  const kept = sample.filter(test)
  if (kept.length >= min) return kept
  return ctx.forcedView ? sample : []
}

// ---------------------------------------------------------------------------
// Geometry

/** Which way the player faces along x in a side view: +1 or -1. */
export function facing(b: Body): number {
  const ears = mid(b[LM.leftEar], b[LM.rightEar])
  const toes = mid(b[LM.leftFootIndex], b[LM.rightFootIndex])
  const heels = mid(b[LM.leftHeel], b[LM.rightHeel])
  return b[LM.nose].x - ears.x + (toes.x - heels.x) >= 0 ? 1 : -1
}

/** Forward tilt of the line from `bottom` to `top`, in degrees, positive in the facing direction. */
export function forwardTilt(bottom: { x: number; y: number }, top: { x: number; y: number }, f: number): number {
  return deg(Math.atan2((top.x - bottom.x) * f, bottom.y - top.y))
}

/**
 * Rotation of the line from the right to the left landmark about the vertical
 * axis, in degrees, from the picture's rough depth. Used for analyses saved
 * before 3D tracking; checks read ctx.shoulderTurn and ctx.hipTurn.
 */
export function lineRotation(b: Body, left: number, right: number): number {
  return deg(Math.atan2(b[left].z - b[right].z, b[left].x - b[right].x))
}

/**
 * Wraps an angle difference to -90..90°. A body line (shoulders, hips) has no
 * head or tail, and the tracker sometimes swaps left and right when the
 * player faces away, so differences are taken modulo 180°.
 */
export const wrap = (d: number) => ((((d + 90) % 180) + 180) % 180) - 90

/** Angular speed in degrees per second, with angles unwrapped. */
export function angularSpeed(angles: number[]): number[] {
  return angles.map((a, i) => (i === 0 ? 0 : wrap(a - angles[i - 1]) * FPS))
}

export const shoulderRotation = (b: Body) => lineRotation(b, LM.leftShoulder, LM.rightShoulder)
export const hipRotation = (b: Body) => lineRotation(b, LM.leftHip, LM.rightHip)

/**
 * Signed frontal knee angle in degrees: how far the knee bends inward
 * (toward the other leg) off the straight hip-to-ankle line. Negative means
 * bowed outward.
 */
export function kneeValgus(b: Body, hip: number, knee: number, ankle: number): number {
  const H = b[hip]
  const K = b[knee]
  const A = b[ankle]
  const thigh = { x: K.x - H.x, y: K.y - H.y }
  const shin = { x: A.x - K.x, y: A.y - K.y }
  const angle = Math.abs(deg(Math.atan2(thigh.x * shin.y - thigh.y * shin.x, thigh.x * shin.x + thigh.y * shin.y)))
  const span = A.y - H.y
  const lineX = Math.abs(span) < 1e-6 ? H.x : H.x + ((K.y - H.y) / span) * (A.x - H.x)
  const side = Math.sign(H.x - hips(b).x) || 1
  return (lineX - K.x) * side >= 0 ? angle : -angle
}

/** Thigh angle behind the vertical, in degrees, positive when the knee is behind the hip (side view). */
export function thighBehind(b: Body, hip: number, knee: number, f: number): number {
  return deg(Math.atan2((b[hip].x - b[knee].x) * f, b[knee].y - b[hip].y))
}

/** End of the backswing: the frame in the half second before contact where the shoulders are turned furthest from square. */
export function backswingEnd(ctx: CheckContext, s: Shot, readyRot: number): number {
  let best = s.frame
  let most = -1
  for (let i = Math.max(0, s.frame - frames(0.5)); i <= s.frame; i++) {
    const d = Math.abs(wrap(ctx.shoulderTurn[i] - readyRot))
    if (d > most) {
      most = d
      best = i
    }
  }
  return best
}

/** Typical shoulder rotation when set and waiting, taken as square to the camera's facing direction. */
export function readyRotation(ctx: CheckContext, turns: number[] = ctx.shoulderTurn): number | null {
  if (!ctx.hasReady) return null
  // Average doubled angles on the circle, since a line's direction is only defined modulo 180°.
  const angles = ctx.readyFrames.map((i) => (turns[i] * Math.PI) / 90)
  const x = median(angles.map(Math.cos))
  const y = median(angles.map(Math.sin))
  return deg(Math.atan2(y, x)) / 2
}
