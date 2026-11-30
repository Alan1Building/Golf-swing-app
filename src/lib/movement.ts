/**
 * Whole-body movement checks for a pickleball player.
 *
 * The checks look at form as fluid, whole-body motion. They follow a few
 * principles from movement schools that think in terms of connected chains
 * of muscle and fascia rather than isolated joints: power starts from the
 * ground and flows up and across the body (feet, hips, trunk, then arm and
 * paddle); motion should be one continuous wave rather than stop-start
 * pieces; the head stays stacked over the trunk and the trunk over a stable
 * base; the hips extend when you push off, as in walking and running; knees
 * track over the feet; and you get back to a ready position after every shot.
 *
 * Everything comes from 2D landmarks from one phone camera, so the numbers
 * are estimates. Some checks only make sense from one camera angle and are
 * left out otherwise.
 */
import { dist, hips, median, percentile, prepareFrames, rejectOutliers, torso, validMask, type Body, type P } from './body'
import { CHECKS, PRIORITY } from './checks/index'
import { ANALYSIS_FPS, LM, type PoseFrame } from './pose'
import { linkSpeeds, shotSequence, type ShotSequence } from './sequencing'

export type View = 'front-back' | 'side'
export type Hand = 'right' | 'left'
export type Status = 'good' | 'ok' | 'work'
export type Group = 'Flow' | 'Posture' | 'Base and feet' | 'Power from the ground up' | 'Recovery'

export type Metric = {
  id: string
  group: Group
  label: string
  value: number
  display: string
  target: string
  status: Status
  feedback: string
  /**
   * Which way the measure is off, for checks that can miss in more than one
   * direction (a stance too narrow or too wide). The coaching copy uses it.
   */
  variant?: string
}

export type Shot = {
  /** Frame index of the fastest paddle-hand movement, close to contact. */
  frame: number
  t: number
  /** A drive, serve or other full swing (as opposed to a dink, block or reset). */
  power: boolean
  /** Peak paddle-hand speed in torso lengths per second. */
  speed: number
}

export type MovementReport = {
  view: View
  autoView: View
  hand: Hand
  autoHand: Hand
  shots: Shot[]
  /** When each link of the chain peaked, one per shot, in the same order as `shots`. */
  sequences: ShotSequence[]
  metrics: Metric[]
  /** The most useful thing to work on, if anything stands out. */
  focus: Metric | null
  warnings: string[]
}

export type MovementOptions = { view?: View; hand?: Hand }

/**
 * Everything a movement check can look at. Built once per analysis so each
 * check stays a small, independent function.
 */
export type CheckContext = {
  /** Cleaned-up landmarks for every analysed frame (see body.ts). */
  bodies: Body[]
  n: number
  /** Typical torso length on screen; divide distances by it. */
  L: number
  shots: Shot[]
  power: Shot[]
  /** Ground-up timing for each shot, in the same order as `shots` (see sequencing.ts). */
  sequences: ShotSequence[]
  view: View
  /** Frames where the player is set and waiting between shots. */
  ready: Body[]
  hasReady: boolean
  /** Paddle-hand speed per frame, torso lengths per second. */
  v: number[]
  hipCenters: P[]
  /** Sideways hip speed per frame, torso lengths per second. */
  hipSpeed: number[]
  /** True for frames within a shot's wind-up or follow-through. */
  nearShot: boolean[]
  /**
   * True when the player chose the camera view. Then only that view's checks
   * run, on all frames. Otherwise every check runs on just the frames filmed
   * from its angle, so a clip that mixes angles gets both kinds of feedback.
   */
  forcedView: boolean
  /** Landmark indices of the paddle wrist and the free (non-paddle) wrist. */
  paddleWrist: number
  freeWrist: number
}

/**
 * A movement check: looks at the context and returns zero or more metrics.
 * New checks go in checks.ts and are added to CHECKS there.
 */
export type Check = (ctx: CheckContext) => Metric[]

const FPS = ANALYSIS_FPS

/** Paddle-hand speeds, in torso lengths per second. */
export const SHOT_MIN_SPEED = 5
export const POWER_SPEED = 12
/** Faster than this is a tracking glitch (the wrist jumping), not a swing. */
const GLITCH_SPEED = 45
/** Shots closer together than this are one shot. */
const SHOT_GAP = Math.round(FPS * 0.6)

/** Per-frame speed of one landmark, in torso lengths per second. */
function speedOf(bodies: Body[], k: number, L: number): number[] {
  return bodies.map((b, i) => (i === 0 ? 0 : (dist(b[k], bodies[i - 1][k]) / L) * FPS))
}

/** Peaks in paddle-hand speed, at least SHOT_GAP apart, fastest first wins. */
export function detectShots(speed: number[]): Shot[] {
  const n = speed.length
  const peaks: number[] = []
  for (let i = 2; i < n - 2; i++) {
    const v = speed[i]
    if (v >= SHOT_MIN_SPEED && v < GLITCH_SPEED && v >= speed[i - 1] && v > speed[i + 1]) peaks.push(i)
  }
  peaks.sort((a, b) => speed[b] - speed[a])
  const kept: number[] = []
  for (const p of peaks) if (kept.every((k) => Math.abs(k - p) >= SHOT_GAP)) kept.push(p)
  return kept
    .sort((a, b) => a - b)
    .map((frame) => ({ frame, t: frame / FPS, power: speed[frame] >= POWER_SPEED, speed: speed[frame] }))
}

/** Shoulder width seen by the camera, relative to torso length. Wide means front or back view. */
export function shoulderWidthRatio(b: Body): number {
  return Math.abs(b[LM.leftShoulder].x - b[LM.rightShoulder].x) / (torso(b) || 1)
}

export function detectView(bodies: Body[]): View {
  return median(bodies.map(shoulderWidthRatio)) > 0.45 ? 'front-back' : 'side'
}

export function analyzeMovement(frames: PoseFrame[], aspect: number, opts: MovementOptions = {}): MovementReport | null {
  const cleaned = rejectOutliers(frames, aspect)
  const bodies = prepareFrames(cleaned, aspect, 0.35)
  if (!bodies || bodies.length < 10) return null
  // Frames inside long gaps (player out of view) are filled-in guesses: no shots, speeds or ready moments there.
  const valid = validMask(cleaned)
  const n = bodies.length
  const L = median(bodies.map(torso)) || 1
  const warnings: string[] = []

  const vLeft = speedOf(bodies, LM.leftWrist, L).map((x, i) => (valid[i] ? x : 0))
  const vRight = speedOf(bodies, LM.rightWrist, L).map((x, i) => (valid[i] ? x : 0))
  const autoHand: Hand = percentile(vRight, 0.95) >= percentile(vLeft, 0.95) ? 'right' : 'left'
  const hand = opts.hand ?? autoHand
  const v = hand === 'right' ? vRight : vLeft
  const shots = detectShots(v)
  const power = shots.filter((s) => s.power)

  const autoView = detectView(bodies)
  const view = opts.view ?? autoView

  const hipCenters = bodies.map(hips)
  const hipSpeed = hipCenters.map((h, i) => (i === 0 || !valid[i] ? 0 : (Math.abs(h.x - hipCenters[i - 1].x) / L) * FPS))

  // Ready frames: between shots, paddle hand quiet, not running.
  const nearShot = new Array<boolean>(n).fill(false)
  for (const s of shots) {
    for (let i = Math.max(0, s.frame - Math.round(FPS * 0.6)); i <= Math.min(n - 1, s.frame + Math.round(FPS * 0.8)); i++) {
      nearShot[i] = true
    }
  }
  // Skip the moment just after a run stops: braking pulls the weight back, which isn't a ready stance.
  const braking = new Array<boolean>(n).fill(false)
  for (let i = 0; i < n; i++) {
    if (hipSpeed[i] < 1.5) continue
    for (let j = i + 1; j <= Math.min(n - 1, i + Math.round(FPS * 0.3)); j++) braking[j] = true
  }
  const ready = bodies.filter((_, i) => valid[i] && !nearShot[i] && !braking[i] && v[i] < 3 && hipSpeed[i] < 1.5)
  const hasReady = ready.length >= 10

  if (shots.length === 0) {
    warnings.push('No shots found in this clip, so the checks that look at your strokes are left out.')
  }
  if (!hasReady) {
    warnings.push('We could not find a moment where you are set and waiting, so ready-position checks are left out.')
  }

  const speeds = linkSpeeds(bodies, hand, L)
  const sequences = shots.map((s) => shotSequence(speeds, s))

  const paddleWrist = hand === 'right' ? LM.rightWrist : LM.leftWrist
  const freeWrist = hand === 'right' ? LM.leftWrist : LM.rightWrist
  const ctx: CheckContext = {
    bodies,
    n,
    L,
    shots,
    power,
    sequences,
    view,
    ready,
    hasReady,
    v,
    hipCenters,
    hipSpeed,
    nearShot,
    forcedView: opts.view !== undefined,
    paddleWrist,
    freeWrist,
  }
  const metrics = CHECKS.flatMap((check) => check(ctx))

  const rank = (id: string) => (PRIORITY.includes(id) ? PRIORITY.indexOf(id) : PRIORITY.length)
  const byPriority = [...metrics].sort((a, b) => rank(a.id) - rank(b.id))
  const focus = byPriority.find((m) => m.status === 'work') ?? byPriority.find((m) => m.status === 'ok') ?? null

  return { view, autoView, hand, autoHand, shots, sequences, metrics, focus, warnings }
}
