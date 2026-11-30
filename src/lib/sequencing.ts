/**
 * Ground-up sequencing: for each shot, when each link of the chain reaches
 * its top speed.
 *
 * A fluid power stroke is one wave travelling up and out through the body:
 * the hips reach peak turning speed first, then the chest, then the upper
 * arm, the forearm and finally the paddle, each link peaking just after the
 * one below it and handing its speed on. When a link fires early (the arm
 * before the chest, say) the wave breaks and the arm ends up doing work the
 * body should have done.
 *
 * Only the timing matters here, so each link uses whatever speed best shows
 * its motion (turning speed for the hips, chest and arm segments, travel
 * speed for the paddle) and the curves are drawn normalised to their own
 * peak.
 *
 * Switching to 3D joints: every measure below is taken on full x, y, z
 * vectors through `chainJoints`, so better depth from a 3D pose model makes
 * the turns more accurate with no other change. If a new model names joints
 * differently, only `chainJoints` needs to change.
 */
import type { Body, P } from './body'
import { ANALYSIS_FPS, LM } from './pose'

export type Link = 'hips' | 'chest' | 'shoulder' | 'arm' | 'paddle'

/** The chain from the ground up. */
export const LINKS: Link[] = ['hips', 'chest', 'shoulder', 'arm', 'paddle']

export const LINK_LABEL: Record<Link, string> = {
  hips: 'Hips',
  chest: 'Chest',
  shoulder: 'Shoulder',
  arm: 'Arm',
  paddle: 'Paddle',
}

/** Lower-case names for sentences. */
const NAME: Record<Link, string> = { hips: 'hips', chest: 'chest', shoulder: 'shoulder', arm: 'arm', paddle: 'paddle' }

export type LinkTiming = {
  link: Link
  /** Speed through the window, 0 to 1 of this link's own peak. */
  curve: number[]
  /** Seconds from contact to this link's peak (negative is before contact), to a fraction of a frame. */
  peak: number
  /** Peak speed: degrees per second for turns, torso lengths per second for the paddle. */
  speed: number
  /** Too little motion to time (for example hips that didn't turn). */
  quiet: boolean
  /**
   * False when the speed has no clear peak near contact (it only rises or
   * falls through the window, usually from shaky tracking), so it can't be timed.
   */
  clear: boolean
}

export type Verdict =
  /** Each link peaks after the one below it: a clean ground-up wave. */
  | 'wave'
  /** Everything peaks at about the same moment: one lump rather than a wave. */
  | 'together'
  /** A link higher up peaks before one below it. */
  | 'broken'
  /** The hips and chest barely turn, so the arm does the work. */
  | 'arm-only'
  /** A soft shot (dink, reset, block), where a compact swing is right. */
  | 'soft'
  /** Too few links could be timed to say. */
  | 'unclear'

export type ShotSequence = {
  /** Frame of contact (the shot's fastest paddle-hand moment). */
  frame: number
  power: boolean
  /** Window start and end, in seconds from contact. */
  from: number
  to: number
  links: LinkTiming[]
  verdict: Verdict
  /** For a broken chain, the first pair that fired out of order: `upper` peaked before `lower`. */
  breakAt: { lower: Link; upper: Link } | null
  /** Seconds from the hips' peak to the paddle's, when both moved. */
  spread: number | null
  /** One plain sentence about the shot. */
  line: string
  /** 1 for a clean wave, 0.5 for partly there, 0 otherwise. Used by the "sequence" check. */
  score: number
}

/** Window around contact: the forward swing and a little of the follow-through. */
export const WINDOW_BEFORE = 0.5
export const WINDOW_AFTER = 0.15
/** Peaks are looked for from this long before contact: earlier motion is the backswing. */
const SEARCH_BEFORE = 0.4
/** Peaks closer than this count as together (one analysis frame). */
const TOGETHER = 1 / ANALYSIS_FPS + 1e-6
/** A clean wave spreads at least this far from the hips to the paddle. */
const MIN_SPREAD = 2 / ANALYSIS_FPS
/** Below these peak speeds a link hasn't really moved. */
const QUIET_TURN = 150 // degrees per second, hips and chest
const QUIET_SWING = 200 // degrees per second, upper arm and forearm
const QUIET_PADDLE = 4 // torso lengths per second
/** Paddle length from the hand, in torso lengths (a 16 in paddle against a 20 in torso). */
const PADDLE_LENGTH = 0.8

// ---- Joints -----------------------------------------------------------------

/** The joints the chain is measured on, for the paddle side. */
export type ChainJoints = {
  hipL: P
  hipR: P
  shoulderL: P
  shoulderR: P
  /** Shoulder, elbow and wrist of the paddle arm. */
  shoulder: P
  elbow: P
  wrist: P
}

/** Reads the chain's joints from one frame. The only place that knows landmark numbers. */
export function chainJoints(b: Body, hand: 'right' | 'left'): ChainJoints {
  const r = hand === 'right'
  const shoulder = b[r ? LM.rightShoulder : LM.leftShoulder]
  const elbow = b[r ? LM.rightElbow : LM.leftElbow]
  const wrist = b[r ? LM.rightWrist : LM.leftWrist]
  return {
    hipL: b[LM.leftHip],
    hipR: b[LM.rightHip],
    shoulderL: b[LM.leftShoulder],
    shoulderR: b[LM.rightShoulder],
    shoulder,
    elbow,
    wrist,
  }
}

// ---- Vector helpers ---------------------------------------------------------

const sub = (a: P, b: P): P => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })
const len = (a: P) => Math.hypot(a.x, a.y, a.z)
const unit = (a: P): P => {
  const l = len(a) || 1
  return { x: a.x / l, y: a.y / l, z: a.z / l }
}

/** Angle between two directions, in degrees. */
function angleBetween(a: P, b: P): number {
  const u = unit(a)
  const v = unit(b)
  const dot = Math.min(1, Math.max(-1, u.x * v.x + u.y * v.y + u.z * v.z))
  return (Math.acos(dot) * 180) / Math.PI
}

/**
 * Turning speed of a body line in degrees per second. Hip and shoulder lines
 * have no head or tail (and the tracker can swap left and right), so they
 * are compared both ways round.
 */
function turnSpeed(dirs: P[], undirected: boolean): number[] {
  return dirs.map((d, i) => {
    if (i === 0) return 0
    const a = angleBetween(d, dirs[i - 1])
    return (undirected ? Math.min(a, 180 - a) : a) * ANALYSIS_FPS
  })
}

/** Symmetric smoothing (so peaks don't shift), so one jittery frame can't make a peak. */
function smooth(v: number[], weights = [1, 2, 1]): number[] {
  const r = (weights.length - 1) / 2
  return v.map((_, i) => {
    let s = 0
    let w = 0
    for (let k = -r; k <= r; k++) {
      const x = v[i + k]
      if (x === undefined) continue
      s += x * weights[k + r]
      w += weights[k + r]
    }
    return s / w
  })
}
/** The hips and chest turn more slowly and jitter more, so they get a wider window. */
const WIDE = [1, 2, 3, 2, 1]

/** Per-frame speed curves for every link across the whole clip. `depth` is true for a 3D body, whose z can be trusted. */
export function linkSpeeds(bodies: Body[], hand: 'right' | 'left', L: number, depth = false): Record<Link, number[]> {
  const j = bodies.map((b) => chainJoints(b, hand))
  // The paddle carries on from the forearm. Hand points are too jittery at court distances to steer it.
  const paddleHead = j.map((x) => {
    const along = unit(sub(x.wrist, x.elbow))
    const w = x.wrist
    return { x: w.x + along.x * PADDLE_LENGTH * L, y: w.y + along.y * PADDLE_LENGTH * L, z: w.z + along.z * PADDLE_LENGTH * L }
  })
  // With a 3D body the paddle's travel counts depth too; the picture's rough depth is left out.
  const travel = paddleHead.map((p, i) => {
    if (i === 0) return 0
    const q = paddleHead[i - 1]
    return (Math.hypot(p.x - q.x, p.y - q.y, depth ? p.z - q.z : 0) / L) * ANALYSIS_FPS
  })
  return {
    hips: smooth(turnSpeed(j.map((x) => sub(x.hipL, x.hipR)), true), WIDE),
    chest: smooth(turnSpeed(j.map((x) => sub(x.shoulderL, x.shoulderR)), true), WIDE),
    shoulder: smooth(turnSpeed(j.map((x) => sub(x.elbow, x.shoulder)), false)),
    arm: smooth(turnSpeed(j.map((x) => sub(x.wrist, x.elbow)), false)),
    paddle: smooth(travel),
  }
}

// ---- Timing one shot ----------------------------------------------------------

/** Sub-frame position of a peak at frame i, from the parabola through it and its neighbours. */
function refine(v: number[], i: number): number {
  if (i <= 0 || i >= v.length - 1) return i
  const a = v[i - 1]
  const b = v[i]
  const c = v[i + 1]
  const d = a - 2 * b + c
  return d < 0 ? i + Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / d)) : i
}

/** Peak speed below which a link hasn't really moved, per link (same units as `linkSpeeds`). */
export const QUIET: Record<Link, number> = { hips: QUIET_TURN, chest: QUIET_TURN, shoulder: QUIET_SWING, arm: QUIET_SWING, paddle: QUIET_PADDLE }

/**
 * Times every link of the chain for one shot. `speeds` comes from
 * `linkSpeeds`, worked out once for the clip.
 */
export function shotSequence(speeds: Record<Link, number[]>, shot: { frame: number; power: boolean }): ShotSequence {
  const n = speeds.paddle.length
  const f0 = Math.max(1, shot.frame - Math.round(WINDOW_BEFORE * ANALYSIS_FPS))
  const f1 = Math.min(n - 1, shot.frame + Math.round(WINDOW_AFTER * ANALYSIS_FPS))
  // Peaks are looked for up to a couple of frames past contact: later than that is follow-through.
  const s0 = Math.max(1, shot.frame - Math.round(SEARCH_BEFORE * ANALYSIS_FPS))
  const s1 = Math.min(n - 2, shot.frame + 2)
  const links: LinkTiming[] = LINKS.map((link) => {
    const v = speeds[link]
    // The highest true peak (higher than both neighbours), not just the highest value at the window's edge.
    let best = -1
    for (let i = s0; i <= s1; i++) if (v[i] >= v[i - 1] && v[i] >= v[i + 1] && (best < 0 || v[i] > v[best])) best = i
    const clear = best >= 0
    if (!clear) for (let i = s0, top = -1; i <= s1; i++) if (v[i] > top) [best, top] = [i, v[i]]
    const peakV = v[best] || 0
    const curve: number[] = []
    for (let i = f0; i <= f1; i++) curve.push(peakV > 0 ? Math.min(1, Math.max(0, v[i] / peakV)) : 0)
    return {
      link,
      curve,
      peak: (refine(v, best) - shot.frame) / ANALYSIS_FPS,
      speed: peakV,
      quiet: peakV < QUIET[link],
      clear,
    }
  })
  const from = (f0 - shot.frame) / ANALYSIS_FPS
  const to = (f1 - shot.frame) / ANALYSIS_FPS
  return { frame: shot.frame, power: shot.power, from, to, links, ...judge(links, shot.power) }
}

/** Reads the order of the peaks into a verdict and one plain sentence. */
export function judge(
  links: LinkTiming[],
  power: boolean,
): Pick<ShotSequence, 'verdict' | 'breakAt' | 'spread' | 'line' | 'score'> {
  const by = Object.fromEntries(links.map((l) => [l.link, l])) as Record<Link, LinkTiming>
  const timed = (l: LinkTiming) => !l.quiet && l.clear
  const moving = links.filter(timed)
  const spread = timed(by.hips) && timed(by.paddle) ? by.paddle.peak - by.hips.peak : null

  let breakAt: ShotSequence['breakAt'] = null
  for (let i = 0; i < moving.length && !breakAt; i++) {
    for (let k = i + 1; k < moving.length; k++) {
      if (moving[k].peak < moving[i].peak - TOGETHER) {
        breakAt = { lower: moving[i].link, upper: moving[k].link }
        break
      }
    }
  }

  if (!power) {
    return {
      verdict: 'soft',
      breakAt: null,
      spread,
      score: 0,
      line: 'A soft shot, so a short, quiet swing is right here. Save the full wave from the hips for drives and serves.',
    }
  }
  if (by.hips.quiet && by.chest.quiet) {
    return {
      verdict: 'arm-only',
      breakAt: null,
      spread,
      score: 0,
      line: 'Your hips and chest barely turned, so the arm did the work. Let the swing start with a turn of the hips.',
    }
  }
  if (moving.length < 3) {
    return {
      verdict: 'unclear',
      breakAt: null,
      spread,
      score: 0,
      line: 'The tracking was too shaky around this shot to time each part. A closer, steadier camera helps.',
    }
  }
  if (breakAt) {
    const { lower, upper } = breakAt
    return {
      verdict: 'broken',
      breakAt,
      spread,
      score: 0,
      line: `The wave broke at the ${NAME[upper]}: it hit top speed before your ${NAME[lower]}. Let the ${NAME[lower]} lead and the ${NAME[upper]} follow, so speed keeps building up through the body.`,
    }
  }
  const first = moving[0]
  const last = moving[moving.length - 1]
  const span = first && last ? last.peak - first.peak : 0
  if (span < MIN_SPREAD) {
    return {
      verdict: 'together',
      breakAt: null,
      spread,
      score: 0.5,
      line: 'Everything reached top speed at about the same moment, so the swing came as one push rather than a wave. Start the turn a beat earlier, from the hips.',
    }
  }
  const missing = links.filter((l) => l.quiet && l.link !== 'paddle').map((l) => NAME[l.link])
  return {
    verdict: 'wave',
    breakAt: null,
    spread,
    score: missing.includes('hips') || missing.includes('chest') ? 0.5 : 1,
    line:
      missing.length === 0
        ? 'A clean ground-up wave: hips, then chest, shoulder, arm and paddle, each peaking just after the one below.'
        : `A ground-up wave, in order from the bottom, though your ${missing.join(' and ')} barely moved.`,
  }
}

const VERDICT: Record<Verdict, { label: string; tone: 'good' | 'ok' | 'work' | 'soft' }> = {
  wave: { label: 'Ground-up wave', tone: 'good' },
  together: { label: 'All at once', tone: 'ok' },
  broken: { label: 'Chain broke', tone: 'work' },
  'arm-only': { label: 'Arm only', tone: 'work' },
  soft: { label: 'Soft shot', tone: 'soft' },
  unclear: { label: 'Hard to read', tone: 'soft' },
}

/** A short label and tone for a shot's verdict, for chips and dots. */
export function verdictOf(q: ShotSequence): { label: string; tone: 'good' | 'ok' | 'work' | 'soft' } {
  const v = VERDICT[q.verdict]
  return q.verdict === 'broken' && q.breakAt ? { ...v, label: `Broke at the ${LINK_LABEL[q.breakAt.upper].toLowerCase()}` } : v
}

/**
 * The shot that best shows a player's sequencing, for the feedback cards: the
 * first broken power shot when the check is flagged, otherwise the cleanest.
 */
export function representative(seqs: ShotSequence[], want: 'problem' | 'best'): ShotSequence | null {
  const power = seqs.filter((s) => s.power)
  if (!power.length) return null
  if (want === 'problem') return power.find((s) => s.score < 1) ?? power[0]
  return [...power].sort((a, b) => b.score - a.score)[0]
}
