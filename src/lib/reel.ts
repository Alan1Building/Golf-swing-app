/**
 * Highlight reels: which moments of a session to show, and in what order.
 *
 * A reel here is not "the longest rally". It is the player's most beautiful
 * movement: the reps where the whole body moved as one smooth piece, the
 * swing travelled up from the ground, and the head stayed quiet. Each shot of
 * the followed player gets a beauty score from three parts:
 *
 * - wave: for a drive, how cleanly the swing built from the hips up (the
 *   sequencing score); for a soft shot, how calm the trunk stayed;
 * - smooth: how free of jerks the body's path was through the shot (a
 *   jerk-based smoothness measure on the hips, chest and paddle hand);
 * - quiet: how still the head stayed relative to the body;
 * - rooted: how the body loaded from the ground just before contact: one
 *   long whole-body bow from heels to head when filmed side-on, ankles
 *   stacked over the heels when filmed from the front or behind (see
 *   checks/ground.ts). Shots the camera can't judge for it sit in the middle.
 *
 * Parts are ranked against the session's other shots, so the reel always
 * shows the day's best, whatever the level.
 */
import { dist, median, prepareFrames, shoulders, hips, torso, type Body, type P } from './body'
import { rootedScore, type Rooted } from './checks/ground'
import type { MovementReport, Shot } from './movement'
import { ANALYSIS_FPS, LM, type PoseFrame } from './pose'
import type { ShotSequence } from './sequencing'

/** One clip's analysis of the followed player. */
export type ReelSource = {
  clipId: string
  report: MovementReport
  /** The followed player's frames; frame times are seconds after `offset`. */
  frames: PoseFrame[]
  /** Source time of analysis frame 0. */
  offset: number
  aspect: number
}

export type BeautyParts = { wave: number; smooth: number; quiet: number; rooted: number }

export type Moment = {
  clipId: string
  /** Index of the shot in its clip's report. */
  index: number
  shot: Shot
  seq: ShotSequence | null
  /** Source time of contact. */
  t: number
  /** 0 to 1: how beautiful the movement was, relative to the session. */
  beauty: number
  parts: BeautyParts
  /** What the rooted part read: the whole-body bow (side-on) or the ankles (front or behind); null when neither showed. */
  rootedKind: Rooted['kind'] | null
  /** Short title for the reel's caption. */
  title: string
  /** One plain, positive sentence about what made it good. */
  line: string
  /** Other fitting names, used when two picked moments would share a title. */
  alts: Words[]
}

/** Seconds around contact judged for smoothness: the wind-up, the swing and the finish. */
export const JUDGE_BEFORE = 0.8
export const JUDGE_AFTER = 0.5
/** Two moments of one clip must be at least this far apart, so reel windows don't overlap. */
export const MIN_GAP = 2.4

const WEIGHTS = {
  power: { wave: 0.38, smooth: 0.3, quiet: 0.15, rooted: 0.17 },
  soft: { wave: 0.25, smooth: 0.37, quiet: 0.2, rooted: 0.18 },
}
/** Seconds before contact read for how the body loaded from the ground. */
const LOAD_BEFORE = 0.35
/** Full swings read better on video than dinks; among similar reps, show the drive. */
const POWER_BONUS = 0.06

// ---- Raw measures -----------------------------------------------------------------

/** A light moving average, so tracking jitter doesn't read as jerky motion. */
function smoothPath(path: P[], k = 2): P[] {
  return path.map((_, i) => {
    let x = 0
    let y = 0
    let z = 0
    let n = 0
    for (let j = Math.max(0, i - k); j <= Math.min(path.length - 1, i + k); j++) {
      x += path[j].x
      y += path[j].y
      z += path[j].z
      n++
    }
    return { x: x / n, y: y / n, z: z / n }
  })
}

const diff = (path: P[], dt: number): P[] =>
  path.slice(1).map((p, i) => ({ x: (p.x - path[i].x) / dt, y: (p.y - path[i].y) / dt, z: (p.z - path[i].z) / dt }))
const mag = (p: P) => Math.hypot(p.x, p.y)

/**
 * Smoothness of one path: the negative log of its dimensionless jerk (how much
 * the acceleration changes, scaled by duration and peak speed so a big swing
 * and a small one compare fairly). Higher is smoother. Null when the path
 * barely moved, since a still point has no smoothness to judge.
 */
export function pathSmoothness(path: P[], scale: number, fps = ANALYSIS_FPS): number | null {
  if (path.length < 8) return null
  const dt = 1 / fps
  const p = smoothPath(path.map((q) => ({ x: q.x / scale, y: q.y / scale, z: 0 })))
  const v = diff(p, dt)
  const peak = Math.max(...v.map(mag))
  if (peak < 0.4) return null
  const j = diff(diff(v, dt), dt)
  const T = path.length * dt
  const cost = (j.reduce((s, q) => s + mag(q) ** 2, 0) * dt * T ** 3) / peak ** 2
  return -Math.log(Math.max(cost, 1e-9))
}

/** Head travel relative to the chest, in torso lengths per second: low is a quiet head. */
export function headTravel(bodies: Body[], scale: number, fps = ANALYSIS_FPS): number {
  let sum = 0
  for (let i = 1; i < bodies.length; i++) {
    const a = bodies[i - 1]
    const b = bodies[i]
    const ra = { x: a[LM.nose].x - shoulders(a).x, y: a[LM.nose].y - shoulders(a).y }
    const rb = { x: b[LM.nose].x - shoulders(b).x, y: b[LM.nose].y - shoulders(b).y }
    sum += dist(ra, rb)
  }
  return bodies.length > 1 ? (sum / scale) * (fps / (bodies.length - 1)) : 0
}

type Raw = {
  src: ReelSource
  index: number
  shot: Shot
  seq: ShotSequence | null
  /** Wave quality (drive) or calm (soft), before ranking. */
  wave: number
  smooth: number | null
  head: number
  rooted: Rooted | null
}

/** The trunk's peak turning speed in a shot. */
const trunkTurn = (seq: ShotSequence | null) =>
  seq ? Math.max(0, ...seq.links.filter((l) => l.link === 'hips' || l.link === 'chest').map((l) => l.speed)) : 0

function measure(src: ReelSource): Raw[] {
  const bodies = prepareFrames(src.frames, src.aspect, 0.1)
  if (!bodies) return []
  const scale = median(bodies.map(torso)) || 1
  const hand = src.report.hand === 'left' ? LM.leftWrist : LM.rightWrist
  const out: Raw[] = []
  src.report.shots.forEach((shot, index) => {
    const seq = src.report.sequences[index] ?? null
    const a = Math.max(0, Math.round(shot.frame - JUDGE_BEFORE * ANALYSIS_FPS))
    const b = Math.min(bodies.length, Math.round(shot.frame + JUDGE_AFTER * ANALYSIS_FPS) + 1)
    const win = bodies.slice(a, b)
    if (win.length < 10) return
    const paths = [win.map(hips), win.map(shoulders), win.map((w) => w[hand])]
    const scores = paths.map((p) => pathSmoothness(p, scale)).filter((s): s is number => s !== null)
    const smooth = scores.length ? scores.reduce((s, x) => s + x, 0) / scores.length : null
    // A drive is judged by its ground-up wave, and a little by how much the trunk joined in.
    // A soft shot by how calm the trunk stayed (negative, so calmer ranks higher).
    const wave = shot.power ? (seq?.score ?? 0) + Math.min(trunkTurn(seq), 600) / 6000 : -trunkTurn(seq)
    const load = bodies.slice(Math.max(0, Math.round(shot.frame - LOAD_BEFORE * ANALYSIS_FPS)), shot.frame + 1)
    out.push({ src, index, shot, seq, wave, smooth, head: headTravel(win, scale), rooted: rootedScore(load, scale) })
  })
  return out
}

/** Each value's place among the others, 0 (lowest) to 1 (highest); ties share a place. */
export function ranks(values: number[]): number[] {
  if (values.length < 2) return values.map(() => 1)
  const sorted = [...values].sort((a, b) => a - b)
  return values.map((v) => {
    const lo = sorted.indexOf(v)
    const hi = sorted.lastIndexOf(v)
    return (lo + hi) / 2 / (values.length - 1)
  })
}

// ---- Words ------------------------------------------------------------------------

type Words = { title: string; line: string }

/** Ways to name a moment, most fitting first. The reel takes the first one not already used. */
function wordings(m: Omit<Moment, 'title' | 'line' | 'alts'>): Words[] {
  const seq = m.seq
  const out: Words[] = []
  if (m.shot.power && seq?.verdict === 'wave') {
    const spread = seq.spread !== null ? ` ${seq.spread.toFixed(2)} s from hips to paddle.` : ''
    out.push({ title: 'One wave, ground up', line: `Hips, then chest, then arm, each one handing on to the next.${spread}` })
  }
  if (m.shot.power && seq?.verdict === 'together') out.push({ title: 'The whole body as one', line: 'Everything turned together into the ball, nothing left behind.' })
  // Then by whichever part stood out most.
  const keys: ('smooth' | 'quiet' | 'wave' | 'rooted')[] = ['smooth', 'quiet', 'wave']
  if (m.rootedKind) keys.push('rooted')
  const parts = keys.sort((a, b) => m.parts[b] - m.parts[a])
  const rooted: Words[] =
    m.rootedKind === 'bow'
      ? [
          { title: 'Drawn like a bow', line: 'Heels, hips, spine and head loaded as one long line before the shot.' },
          { title: 'One long line', line: 'Shins and trunk leaned in together, the head riding on the spine.' },
        ]
      : [
          { title: 'Rooted through the feet', line: 'Ankles stacked over the heels, the shot grew up out of the court.' },
          { title: 'Springy, lifted feet', line: 'The inner ankles stayed high as the legs took the load.' },
        ]
  const by: Record<(typeof parts)[number], Words[]> = m.shot.power
    ? {
        smooth: [{ title: 'Long, smooth swing', line: 'An unbroken path from the wind-up to the finish.' }],
        quiet: [{ title: 'Quiet head, free swing', line: 'The head stayed still while the body turned freely beneath it.' }],
        wave: [{ title: 'Full, connected swing', line: 'The swing grew out of the body, not just the arm.' }],
        rooted,
      }
    : {
        smooth: [
          { title: 'Smooth from the ground', line: 'One unhurried motion, the legs doing the lifting.' },
          { title: 'Unbroken flow', line: 'No stops and starts: the body moved through the shot in one piece.' },
        ],
        quiet: [
          { title: 'Still head, soft hands', line: 'The head stayed quiet while the body moved underneath it.' },
          { title: 'Eyes level, body loose', line: 'A level head over a relaxed, springy body.' },
        ],
        wave: [
          { title: 'Calm and compact', line: 'A quiet chest and a short swing: touch, not effort.' },
          { title: 'Touch, not effort', line: 'The trunk stayed calm and let the paddle do the work.' },
        ],
        rooted,
      }
  for (const k of parts) out.push(by[k][0])
  for (const k of parts) if (by[k][1]) out.push(by[k][1])
  return out
}

// ---- Picking ----------------------------------------------------------------------

/**
 * Every shot of the followed player, scored for beauty and ranked best first.
 * Shots whose window couldn't be read (the player out of frame) are left out.
 */
export function scoreMoments(sources: ReelSource[]): Moment[] {
  const raw = sources.flatMap(measure)
  if (!raw.length) return []
  // Rank drives and soft shots separately for the wave part: the two are judged differently.
  const waveRank = new Map<Raw, number>()
  for (const power of [true, false]) {
    const group = raw.filter((r) => r.shot.power === power)
    ranks(group.map((r) => r.wave)).forEach((v, i) => waveRank.set(group[i], v))
  }
  const smoothVals = raw.map((r) => r.smooth ?? -Infinity)
  const known = smoothVals.filter(Number.isFinite)
  const floor = known.length ? Math.min(...known) : 0
  const smoothRank = ranks(smoothVals.map((v) => (Number.isFinite(v) ? v : floor - 1)))
  const quietRank = ranks(raw.map((r) => -r.head))
  // Rooted is ranked among the shots the camera could judge; the rest sit in the middle.
  const judged = raw.filter((r) => r.rooted)
  const rootedRank = new Map<Raw, number>()
  ranks(judged.map((r) => r.rooted!.score)).forEach((v, i) => rootedRank.set(judged[i], v))
  const moments = raw.map((r, i) => {
    const parts: BeautyParts = { wave: waveRank.get(r)!, smooth: smoothRank[i], quiet: quietRank[i], rooted: rootedRank.get(r) ?? 0.5 }
    const w = r.shot.power ? WEIGHTS.power : WEIGHTS.soft
    // With nothing to judge rootedness on in the whole session, the other parts share its weight.
    const rw = judged.length ? w.rooted : 0
    const sum = w.wave * parts.wave + w.smooth * parts.smooth + w.quiet * parts.quiet + rw * parts.rooted
    const beauty = Math.min(1, sum / (w.wave + w.smooth + w.quiet + rw) + (r.shot.power ? POWER_BONUS : 0))
    const rootedKind = r.rooted?.kind ?? null
    const base = { clipId: r.src.clipId, index: r.index, shot: r.shot, seq: r.seq, t: r.src.offset + r.shot.t, beauty, parts, rootedKind }
    const [first, ...alts] = wordings(base)
    return { ...base, ...first, alts }
  })
  return moments.sort((a, b) => b.beauty - a.beauty || b.shot.speed - a.shot.speed)
}

/**
 * The reel's moments: the most beautiful, at most `max`, never two from one
 * clip closer than MIN_GAP seconds. Best first.
 */
export function pickMoments(sources: ReelSource[], max = 3): Moment[] {
  return pickFrom(scoreMoments(sources), max)
}

/** The same pick, from moments already scored (best first). */
export function pickFrom(scored: Moment[], max = 3): Moment[] {
  const picked: Moment[] = []
  for (const m of scored) {
    if (picked.length >= max) break
    if (picked.some((p) => p.clipId === m.clipId && Math.abs(p.t - m.t) < MIN_GAP)) continue
    // Give each picked moment its own name.
    const used = new Set(picked.map((p) => p.title))
    const name = [{ title: m.title, line: m.line }, ...m.alts].find((w) => !used.has(w.title))
    picked.push(name && name.title !== m.title ? { ...m, ...name } : m)
  }
  return picked
}

// ---- The reel's running order -------------------------------------------------------

export type ReelSegment =
  | { kind: 'intro'; start: number; dur: number }
  | {
      kind: 'moment'
      start: number
      dur: number
      moment: Moment
      /** Source seconds shown. */
      from: number
      to: number
      /** Playback speed. */
      rate: number
      best: boolean
      /** Position among the moments, from 1. */
      n: number
    }
  | { kind: 'outro'; start: number; dur: number }

export type ReelPlan = { segments: ReelSegment[]; duration: number }

export const REEL = {
  intro: 1.8,
  outro: 2.8,
  /** Source seconds shown before and after contact. */
  before: 1.15,
  after: 0.85,
  /** Slow motion, so the flow can be seen; the best moment slowest of all. */
  rate: 0.6,
  bestRate: 0.4,
  /** Overlap between segments for the cross-fade. */
  fade: 0.3,
}

/**
 * The running order: a title, the moments building up to the best one (shown
 * last and slowest), then the score. Moments come in best first, as
 * pickMoments returns them.
 */
export function reelPlan(moments: Moment[], opts: Partial<typeof REEL> = {}): ReelPlan {
  const o = { ...REEL, ...opts }
  const segments: ReelSegment[] = []
  let t = 0
  segments.push({ kind: 'intro', start: 0, dur: o.intro })
  t = o.intro - o.fade
  const order = [...moments].reverse()
  order.forEach((moment, k) => {
    const best = k === order.length - 1
    const rate = best ? o.bestRate : o.rate
    const from = moment.t - o.before
    const to = moment.t + o.after
    const dur = (to - from) / rate
    segments.push({ kind: 'moment', start: t, dur, moment, from, to, rate, best, n: k + 1 })
    t += dur - o.fade
  })
  segments.push({ kind: 'outro', start: t, dur: o.outro })
  return { segments, duration: t + o.outro }
}

/** The segments showing at time t (two during a cross-fade), each with how far through it is, 0 to 1. */
export function segmentsAt(plan: ReelPlan, t: number): { seg: ReelSegment; p: number }[] {
  return plan.segments.filter((s) => t >= s.start && t < s.start + s.dur).map((seg) => ({ seg, p: (t - seg.start) / seg.dur }))
}

/** Source time shown at reel time t within a moment segment. */
export const sourceTime = (seg: Extract<ReelSegment, { kind: 'moment' }>, t: number) => Math.min(seg.to, seg.from + (t - seg.start) * seg.rate)
