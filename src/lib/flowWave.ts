/**
 * The movement wave: what the flowing overlay shows at each moment.
 *
 * One continuous line runs through the player's body the way force travels
 * through it in a whole-body stroke: up from the far foot, through the knee
 * and hip, across the trunk on a diagonal to the paddle-side shoulder (the
 * long spiral line that wraps the torso), then out along the arm to the
 * paddle. A second, fainter strand rises from the other foot and joins at the
 * middle of the trunk, so both legs feed the same line.
 *
 * Two things light the line:
 *
 * - Its own speed, all the time. Each part glows as hard as that part of the
 *   body is moving (from the sequencing speeds), so a connected swing reads
 *   as light pouring upward on its own.
 * - A crest at each shot. A bright bead rides up the line on the timing the
 *   sequencing found: at the feet just before the hips peak, at the hips when
 *   they peak, at the chest when it peaks, and so on to the paddle. A clean
 *   chain sends one unbroken crest from the ground to the paddle and finishes
 *   in a gold flourish. When a link fires early, the crest dies where the
 *   chain broke and the line visibly fractures there.
 *
 * This file is pure: positions and brightness only. waveDrawing.ts paints it.
 *
 * Positions are in video-height units (x times the aspect ratio, y down), so
 * distances are true on screen whatever the pane's shape.
 */
import type { MovementReport } from './movement'
import { ANALYSIS_FPS, LM, type Point, type PoseFrame } from './pose'
import { LINKS, QUIET, verdictOf, type Link, type ShotSequence, type Verdict } from './sequencing'

export type V2 = { x: number; y: number }

/** Where each part of the chain sits along the line, from 0 at the foot to 1 at the paddle. */
export const ALONG = {
  foot: 0,
  knee: 0.13,
  hip: 0.27,
  trunk: 0.43,
  shoulder: 0.58,
  elbow: 0.72,
  wrist: 0.86,
  paddle: 1,
} as const

/** Where the crest sits when each link reaches its top speed: the middle of the part that link moves. */
export const CREST_AT: Record<Link | 'legs', number> = {
  legs: 0.08,
  hips: ALONG.hip,
  chest: ALONG.trunk,
  shoulder: (ALONG.shoulder + ALONG.elbow) / 2,
  arm: (ALONG.elbow + ALONG.wrist) / 2,
  paddle: 0.95,
}

/** How long before the hips peak the legs drive, in seconds. */
const LEGS_LEAD = 0.09
/** Paddle length past the wrist, in torso lengths. */
const PADDLE_LENGTH = 0.62
/** How far back the silk trail behind the paddle reaches, in seconds. */
export const TRAIL_SECONDS = 0.3
const TRAIL_STEP = 1 / 60

export type WaveNode = { p: V2; s: number; e: number }

export type ShotState = {
  verdict: Verdict
  label: string
  tone: 'good' | 'ok' | 'work' | 'soft'
  /** Crest position along the line (0 to 1), or null when there is none right now. */
  crest: number | null
  /** 0 to 1: how strongly the crest shows (it fades in and out). */
  crestPower: number
  /** Everything lights at once (a swing that comes as one push). */
  flash: number
  /** 0 to 1: dims the legs and hips when they barely took part. */
  lowDim: number
  /** A break in the chain: where along the line, how strongly it shows, and seconds since it happened. */
  fracture: { s: number; power: number; age: number } | null
  /** The part above a break, lit early in the warning tone. */
  early: { from: number; power: number } | null
  /** 0 to 1 progress of the gold flourish after a clean chain reaches the paddle; null when none. */
  burst: number | null
  /** 0 to 1 opacity of the verdict label. */
  labelPower: number
  /** Seed for the small random details (sparks), stable for this shot. */
  seed: number
}

export type WaveFrame = {
  /** The main line from the far foot to the paddle. */
  main: WaveNode[]
  /** The near leg, joining the main line at the trunk. */
  support: WaveNode[]
  /** Paddle-side wrist and paddle head over the last moment, oldest first, with how hard the paddle was moving. */
  trail: { wrist: V2; head: V2; e: number; age: number }[]
  /** Torso length, for sizing. */
  L: number
  /** Middle of the torso, and which side of it the paddle is on (+1 right of the picture, -1 left). */
  centre: V2
  side: number
  /** The shot nearest this moment, if one is close. */
  shot: ShotState | null
  /** Video time, for the gentle drift of the silk threads. */
  t: number
}

type ShotPlan = {
  seq: ShotSequence
  /** Contact time, in seconds into the analysis. */
  contact: number
  start: number
  end: number
  /** Crest keyframes: time and position along the line, in order. */
  keys: { t: number; s: number }[]
  fracture: { t: number; s: number } | null
  early: { t: number; from: number } | null
  flashAt: number | null
  burstAt: number | null
}

export type WaveModel = {
  hand: 'right' | 'left'
  /** Per-frame glow of each link, 0 to 1. */
  energy: Record<Link, number[]>
  plans: ShotPlan[]
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const smoothstep = (v: number) => {
  const x = clamp01(v)
  return x * x * (3 - 2 * x)
}

function percentile(values: number[], q: number): number {
  const s = values.filter(Number.isFinite).sort((a, b) => a - b)
  return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0
}

/** Turns raw link speeds into a 0 to 1 glow: dark below "barely moving", full at the clip's fast moments. */
export function linkEnergy(speeds: number[], link: Link): number[] {
  const floor = QUIET[link] * 0.4
  const top = Math.max(QUIET[link] * 2, percentile(speeds, 0.95))
  return speeds.map((v) => Math.pow(smoothstep((v - floor) / (top - floor)), 0.85))
}

/** Plans the crest for one shot from its timing. */
export function planShot(seq: ShotSequence, contact: number): ShotPlan {
  const by = Object.fromEntries(seq.links.map((l) => [l.link, l])) as Record<Link, ShotSequence['links'][number]>
  const timed = LINKS.filter((k) => !by[k].quiet && by[k].clear)
  const at = (k: Link) => contact + by[k].peak
  const peaks = timed.map(at)
  const first = peaks.length ? Math.min(...peaks) : contact - 0.15
  const last = peaks.length ? Math.max(...peaks) : contact
  const plan: ShotPlan = {
    seq,
    contact,
    start: Math.min(first, contact) - 0.2,
    end: Math.max(last, contact) + 0.75,
    keys: [],
    fracture: null,
    early: null,
    flashAt: null,
    burstAt: null,
  }
  /** Keyframes through the given links, kept in order in time so the crest never runs backwards. */
  const ride = (links: Link[], fromGround: boolean) => {
    const keys: { t: number; s: number }[] = []
    let clock = -Infinity
    for (const k of links) {
      clock = Math.max(clock, at(k))
      keys.push({ t: clock, s: CREST_AT[k] })
    }
    if (fromGround && keys.length) keys.unshift({ t: keys[0].t - LEGS_LEAD, s: CREST_AT.legs })
    if (fromGround && keys.length) keys.unshift({ t: keys[0].t - 0.05, s: 0 })
    return keys
  }
  switch (seq.verdict) {
    case 'wave': {
      plan.keys = ride(timed, timed[0] === 'hips' || timed[0] === 'chest')
      const tail = plan.keys[plan.keys.length - 1]
      if (tail) {
        plan.keys.push({ t: tail.t + 0.06, s: 1 })
        plan.burstAt = tail.t + 0.04
      }
      break
    }
    case 'broken': {
      const upper = seq.breakAt!.upper
      const lower = seq.breakAt!.lower
      const ui = LINKS.indexOf(upper)
      // The crest climbs from the ground through every link below the one that fired early, and dies at the gap.
      const below = timed.filter((k) => LINKS.indexOf(k) < ui)
      plan.keys = ride(below, true)
      const prev = LINKS[ui - 1]
      const gap = (CREST_AT[prev] + CREST_AT[upper]) / 2
      const reach = plan.keys.length ? plan.keys[plan.keys.length - 1].t : at(lower)
      plan.keys.push({ t: reach + 0.05, s: gap })
      plan.fracture = { t: Math.min(at(upper), reach), s: gap }
      plan.early = { t: at(upper), from: gap }
      break
    }
    case 'together':
      plan.flashAt = peaks.reduce((a, b) => a + b, 0) / (peaks.length || 1)
      break
    case 'arm-only':
      plan.keys = ride(
        timed.filter((k) => k !== 'hips' && k !== 'chest'),
        false,
      )
      break
    default:
      break
  }
  return plan
}

export function buildWave(report: MovementReport, frames: PoseFrame[]): WaveModel {
  const energy = Object.fromEntries(LINKS.map((k) => [k, linkEnergy(report.speeds[k], k)])) as Record<Link, number[]>
  const plans = report.sequences.map((seq) => planShot(seq, frames[seq.frame]?.t ?? seq.frame / ANALYSIS_FPS))
  return { hand: report.hand, energy, plans }
}

/** Value of a per-frame series at time t, read between frames. */
function sample(v: number[], t: number): number {
  if (!v.length) return 0
  const f = Math.min(Math.max(t * ANALYSIS_FPS, 0), v.length - 1)
  const i = Math.floor(f)
  const k = f - i
  return (v[i] ?? 0) * (1 - k) + (v[Math.min(i + 1, v.length - 1)] ?? 0) * k
}

/** Crest position from keyframes at time t. */
function crestAt(keys: { t: number; s: number }[], t: number): number | null {
  if (!keys.length || t < keys[0].t - 0.06 || t > keys[keys.length - 1].t + 0.04) return null
  if (t <= keys[0].t) return keys[0].s
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1]
    const b = keys[i]
    if (t <= b.t) {
      const k = b.t > a.t ? (t - a.t) / (b.t - a.t) : 1
      // Ease within each hand-off so the crest surges rather than ticks.
      return a.s + (b.s - a.s) * (k * k * (3 - 2 * k))
    }
  }
  return keys[keys.length - 1].s
}

/** What the shot nearest time t contributes, if any is close. */
export function shotStateAt(plans: ShotPlan[], t: number): ShotState | null {
  const plan = plans.find((p) => t >= p.start && t <= p.end)
  if (!plan) return null
  const { seq } = plan
  const v = verdictOf(seq)
  const crest = crestAt(plan.keys, t)
  const first = plan.keys[0]?.t ?? plan.contact
  const last = plan.keys[plan.keys.length - 1]?.t ?? plan.contact
  const crestPower = crest === null ? 0 : Math.min(smoothstep((t - first + 0.06) / 0.08), smoothstep((last + 0.04 - t) / 0.08))
  const flash = plan.flashAt === null ? 0 : Math.exp(-(((t - plan.flashAt) / 0.07) ** 2))
  const fade = smoothstep((plan.end - t) / 0.3)
  const fracture =
    plan.fracture && t >= plan.fracture.t
      ? { s: plan.fracture.s, power: Math.min(smoothstep((t - plan.fracture.t) / 0.06), fade), age: t - plan.fracture.t }
      : null
  const early = plan.early ? { from: plan.early.from, power: Math.exp(-(((t - plan.early.t) / 0.09) ** 2)) } : null
  const burst = plan.burstAt !== null && t >= plan.burstAt && t <= plan.burstAt + 0.6 ? (t - plan.burstAt) / 0.6 : null
  const lowDim = seq.verdict === 'arm-only' ? 0.7 * smoothstep((t - plan.start) / 0.15) * fade : 0
  const labelPower = Math.min(smoothstep((t - plan.contact + 0.12) / 0.12), fade)
  return {
    verdict: seq.verdict,
    label: v.label,
    tone: v.tone,
    crest,
    crestPower,
    flash,
    lowDim,
    fracture,
    early,
    burst,
    labelPower,
    seed: seq.frame,
  }
}

// ---- Body positions ---------------------------------------------------------------

const visible = (p: Point | undefined) => !!p && (p.visibility ?? 1) > 0.35

/**
 * Landmarks at time t, read between frames and lightly smoothed over the
 * frames either side, so the line glides at the screen's frame rate instead
 * of stepping at the analysis rate.
 */
export function bodyAt(frames: PoseFrame[], t: number, aspect: number): Point[] | null {
  const f = t * ANALYSIS_FPS
  const acc: Point[] = []
  let total = 0
  for (const [d, w] of [
    [-1, 1],
    [0, 2],
    [1, 1],
  ] as const) {
    const g = Math.min(Math.max(f + d, 0), frames.length - 1)
    const i = Math.floor(g)
    const k = g - i
    const a = frames[i]?.landmarks
    const b = frames[Math.min(i + 1, frames.length - 1)]?.landmarks ?? a
    if (!a || !b) continue
    for (let j = 0; j < a.length; j++) {
      const p = a[j]
      const q = b[j]
      const x = (p.x * (1 - k) + q.x * k) * aspect
      const y = p.y * (1 - k) + q.y * k
      const vis = Math.min(p.visibility ?? 1, q.visibility ?? 1)
      if (!acc[j]) acc[j] = { x: 0, y: 0, visibility: 1 }
      acc[j].x += x * w
      acc[j].y += y * w
      acc[j].visibility = Math.min(acc[j].visibility!, vis)
    }
    total += w
  }
  // The middle frame must be there: never draw a body the tracker didn't see.
  const mid = frames[Math.min(Math.max(Math.round(f), 0), frames.length - 1)]?.landmarks
  if (!total || !mid) return null
  return acc.map((p) => ({ x: p.x / total, y: p.y / total, visibility: p.visibility }))
}

const lerp = (a: V2, b: V2, k: number): V2 => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k })
const avg = (...ps: V2[]): V2 => ({ x: ps.reduce((s, p) => s + p.x, 0) / ps.length, y: ps.reduce((s, p) => s + p.y, 0) / ps.length })

/** Middle of the foot: ankle, heel and toe together. */
function footOf(b: Point[], left: boolean): V2 | null {
  const pts = (left ? [LM.leftAnkle, LM.leftHeel, LM.leftFootIndex] : [LM.rightAnkle, LM.rightHeel, LM.rightFootIndex]).map((k) => b[k]).filter(visible)
  return pts.length ? avg(...pts) : null
}

function paddleHead(elbow: V2, wrist: V2, L: number): V2 {
  const dx = wrist.x - elbow.x
  const dy = wrist.y - elbow.y
  const l = Math.hypot(dx, dy) || 1
  return { x: wrist.x + (dx / l) * PADDLE_LENGTH * L, y: wrist.y + (dy / l) * PADDLE_LENGTH * L }
}

/** Everything the overlay needs to paint the wave at time t, or null when the player isn't in view. */
export function waveAt(model: WaveModel, frames: PoseFrame[], t: number, aspect: number): WaveFrame | null {
  const b = bodyAt(frames, t, aspect)
  if (!b) return null
  const right = model.hand === 'right'
  const P = (k: number): V2 => ({ x: b[k].x, y: b[k].y })
  const sh = P(right ? LM.rightShoulder : LM.leftShoulder)
  const shOther = P(right ? LM.leftShoulder : LM.rightShoulder)
  const elbow = P(right ? LM.rightElbow : LM.leftElbow)
  const wrist = P(right ? LM.rightWrist : LM.leftWrist)
  // The far leg is the one opposite the paddle: its line crosses the trunk to the paddle shoulder.
  const farHip = P(right ? LM.leftHip : LM.rightHip)
  const nearHip = P(right ? LM.rightHip : LM.leftHip)
  const farKnee = b[right ? LM.leftKnee : LM.rightKnee]
  const nearKnee = b[right ? LM.rightKnee : LM.leftKnee]
  const farFoot = footOf(b, right)
  const nearFoot = footOf(b, !right)
  const hipMid = avg(farHip, nearHip)
  const shMid = avg(sh, shOther)
  const L = Math.hypot(shMid.x - hipMid.x, shMid.y - hipMid.y) || 0.1
  const centre = avg(hipMid, shMid)
  // The diagonal bows toward the middle of the trunk, so it wraps the body rather than cutting a straight chord.
  const trunk = lerp(lerp(farHip, sh, 0.5), centre, 0.45)

  const E = (k: Link, dt = 0) => sample(model.energy[k], t + dt)
  const legs = Math.max(E('hips', LEGS_LEAD), E('hips', LEGS_LEAD / 2) * 0.9)
  const main: WaveNode[] = []
  if (farFoot && visible(farKnee)) {
    main.push({ p: farFoot, s: ALONG.foot, e: legs })
    main.push({ p: P(right ? LM.leftKnee : LM.rightKnee), s: ALONG.knee, e: Math.max(legs, E('hips', LEGS_LEAD / 2)) * 0.95 })
  }
  main.push(
    { p: farHip, s: ALONG.hip, e: E('hips') },
    { p: trunk, s: ALONG.trunk, e: Math.max(E('chest'), E('hips') * 0.6) },
    { p: sh, s: ALONG.shoulder, e: Math.max(E('shoulder'), E('chest') * 0.7) },
    { p: elbow, s: ALONG.elbow, e: Math.max(E('arm'), E('shoulder') * 0.8) },
    { p: wrist, s: ALONG.wrist, e: Math.max(E('paddle') * 0.7 + E('arm') * 0.3, E('arm') * 0.8) },
    { p: paddleHead(elbow, wrist, L), s: ALONG.paddle, e: E('paddle') },
  )
  const support: WaveNode[] = []
  if (nearFoot && visible(nearKnee)) {
    support.push(
      { p: nearFoot, s: ALONG.foot, e: legs * 0.85 },
      { p: P(right ? LM.rightKnee : LM.leftKnee), s: ALONG.knee, e: legs * 0.85 },
      { p: nearHip, s: ALONG.hip, e: E('hips') * 0.9 },
      { p: trunk, s: ALONG.trunk, e: Math.max(E('chest'), E('hips') * 0.6) },
    )
  }

  const trail: WaveFrame['trail'] = []
  for (let age = TRAIL_SECONDS; age >= -1e-6; age -= TRAIL_STEP) {
    const bb = age < 1e-6 ? b : bodyAt(frames, t - age, aspect)
    if (!bb) continue
    const w = { x: bb[right ? LM.rightWrist : LM.leftWrist].x, y: bb[right ? LM.rightWrist : LM.leftWrist].y }
    const e = { x: bb[right ? LM.rightElbow : LM.leftElbow].x, y: bb[right ? LM.rightElbow : LM.leftElbow].y }
    trail.push({ wrist: w, head: paddleHead(e, w, L), e: sample(model.energy.paddle, t - age), age: Math.max(0, age) / TRAIL_SECONDS })
  }

  return { main, support, trail, L, centre, side: sh.x >= centre.x ? 1 : -1, shot: shotStateAt(model.plans, t), t }
}
