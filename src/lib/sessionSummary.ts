/**
 * The session summary: one look at a whole session, before any tools.
 *
 * A session is one or more analysed clips (a single clip, the clips on
 * screen, or every rally cut from a full session). This puts their movement
 * reports together into:
 *
 * - one merged report, so the session leads with the same one or two fixes
 *   the focus cards use (see coaching.ts), judged across every clip;
 * - a movement score for the day, from how the checks came out, group by
 *   group, so no single part of the body outweighs the rest;
 * - the best rep and the rep most worth working on, by how cleanly the swing
 *   travelled up through the body as one wave (see sequencing.ts);
 * - a short read of the ground-up timing across every power shot.
 *
 * Everything is an estimate from one camera, and the screen says so.
 */
import { coachingFor, strengthFor, type Coaching } from './coaching'
import type { Group, Metric, MovementReport, Shot, Status } from './movement'
import { LINK_LABEL, type Link, type ShotSequence, type Verdict } from './sequencing'

/** One clip's report, tagged with where it came from. */
export type ClipReport = { clipId: string; report: MovementReport; offset: number }

/** Points per status for the movement score. Gentle at the bottom: "work on" is a direction, not a failure. */
const POINTS: Record<Status, number> = { good: 100, ok: 72, work: 42 }

export const SCORE_GROUPS: Group[] = ['Flow', 'Power from the ground up', 'Posture', 'Base and feet', 'Recovery']

/** Short names for the score's parts. */
export const GROUP_SHORT: Record<Group, string> = {
  Flow: 'Flow',
  'Power from the ground up': 'Ground-up power',
  Posture: 'Posture',
  'Base and feet': 'Base and feet',
  Recovery: 'Recovery',
}

const statusFrom = (points: number): Status => (points >= 88 ? 'good' : points >= 58 ? 'ok' : 'work')

/** Every clip's measures, gathered by check id. */
function byId(reports: ClipReport[]): Map<string, Metric[]> {
  const out = new Map<string, Metric[]>()
  for (const { report } of reports) {
    for (const m of report.metrics) {
      const list = out.get(m.id)
      if (list) list.push(m)
      else out.set(m.id, [m])
    }
  }
  return out
}

const meanPoints = (ms: Metric[]) => ms.reduce((s, m) => s + POINTS[m.status], 0) / ms.length

/**
 * One report standing for the whole session. Each check takes the status it
 * had across the clips (on average), and keeps the wording of a clip where it
 * came out that way, so the coaching copy and variant still match. Shots and
 * timings from every clip are kept; a warning stays only if every clip had it.
 */
export function mergeReports(reports: ClipReport[]): MovementReport | null {
  if (!reports.length) return null
  if (reports.length === 1) return reports[0].report
  const first = reports[0].report
  const metrics: Metric[] = []
  for (const [, list] of byId(reports)) {
    const want = statusFrom(meanPoints(list))
    const order: Status[] = want === 'good' ? ['good', 'ok', 'work'] : want === 'ok' ? ['ok', 'work', 'good'] : ['work', 'ok', 'good']
    const pick = order.map((s) => list.find((m) => m.status === s)).find(Boolean) ?? list[0]
    metrics.push({ ...pick, status: want })
  }
  const shots: Shot[] = reports.flatMap((r) => r.report.shots)
  const sequences = reports.flatMap((r) => r.report.sequences)
  const warnings = first.warnings.filter((w) => reports.every((r) => r.report.warnings.includes(w)))
  return {
    ...first,
    shots,
    sequences,
    metrics,
    focus: null,
    warnings,
    threeD: reports.every((r) => r.report.threeD),
  }
}

export type GroupScore = { group: Group; score: number; checks: number }

export type MovementScore = {
  /** 0 to 100. */
  score: number
  /** A few words for the score. */
  word: string
  /** One line on what the score means today. */
  line: string
  groups: GroupScore[]
}

/**
 * The day's movement score. Each check scores by how it came out in each
 * clip; each part of the body (flow, ground-up power, posture, base, recovery)
 * is the average of its checks, and the score is the average of the parts.
 */
export function movementScore(reports: ClipReport[]): MovementScore | null {
  const ids = byId(reports)
  if (!ids.size) return null
  const groups: GroupScore[] = []
  for (const group of SCORE_GROUPS) {
    const lists = [...ids.values()].filter((l) => l[0].group === group)
    if (!lists.length) continue
    groups.push({ group, score: Math.round(lists.reduce((s, l) => s + meanPoints(l), 0) / lists.length), checks: lists.length })
  }
  const score = Math.round(groups.reduce((s, g) => s + g.score, 0) / groups.length)
  const best = [...groups].sort((a, b) => b.score - a.score)[0]
  const low = [...groups].sort((a, b) => a.score - b.score)[0]
  const word = score >= 88 ? 'Flowing' : score >= 76 ? 'Smooth, a few catches' : score >= 64 ? 'Coming together' : 'Laying the foundation'
  const line =
    groups.length < 2 || best.score === low.score
      ? 'An even day across everything we could measure.'
      : `${GROUP_SHORT[best.group]} led the way today. ${GROUP_SHORT[low.group]} has the most room to grow.`
  return { score, word, line, groups }
}

/** One shot, with where to find it. */
export type Rep = {
  clipId: string
  /** Index of the shot in its clip's report. */
  index: number
  shot: Shot
  seq: ShotSequence
  /** Source time of contact. */
  t: number
}

export type RepPair = {
  /** Drives ranked by the ground-up wave, or (in a session of only soft shots) dinks and resets ranked by how quiet the body stayed. */
  kind: 'power' | 'soft'
  best: Rep
  /** The rep most worth working on; null with only one rep to show. */
  worst: Rep | null
  /** True when the two read the same, so they differ only in pace. */
  same: boolean
}

/** Verdicts we can rank a rep by. */
const RANKABLE: Verdict[] = ['wave', 'together', 'broken', 'arm-only']
/** Among equally scored reps, which one shows the problem most clearly. */
const WORSE: Record<Verdict, number> = { 'arm-only': 0, broken: 1, together: 2, wave: 3, soft: 4, unclear: 5 }

/**
 * The best rep and the one most worth working on, from every power shot that
 * could be timed. Best is the cleanest wave (fastest paddle among equals);
 * the other is the most broken chain (slowest among equals).
 */
export function pickReps(reports: ClipReport[]): RepPair | null {
  const reps: Rep[] = []
  for (const { clipId, report, offset } of reports) {
    report.shots.forEach((shot, index) => {
      const seq = report.sequences[index]
      if (seq && shot.power && RANKABLE.includes(seq.verdict)) reps.push({ clipId, index, shot, seq, t: offset + shot.t })
    })
  }
  if (!reps.length) return pickSoftReps(reports)
  const best = [...reps].sort((a, b) => b.seq.score - a.seq.score || b.shot.speed - a.shot.speed)[0]
  if (reps.length < 2) return { kind: 'power', best, worst: null, same: false }
  const worst = [...reps].filter((r) => r !== best).sort((a, b) => a.seq.score - b.seq.score || WORSE[a.seq.verdict] - WORSE[b.seq.verdict] || a.shot.speed - b.shot.speed)[0]
  return { kind: 'power', best, worst, same: worst.seq.score === best.seq.score && worst.seq.verdict === best.seq.verdict }
}

/** How much the trunk turned in a shot: the faster of the hips' and chest's peak turning speeds. */
export const trunkTurn = (seq: ShotSequence) => Math.max(0, ...seq.links.filter((l) => l.link === 'hips' || l.link === 'chest').map((l) => l.speed))

/** Two soft shots only count as different when one turned the trunk this much more than the other. */
const SOFT_DIFFERENT = 1.3

/**
 * With no drives to time, soft shots stand in: the best is the one where the
 * body stayed quietest (a short swing, chest still), the other the one with
 * the most trunk turn, which a dink or reset doesn't need.
 */
function pickSoftReps(reports: ClipReport[]): RepPair | null {
  const reps: Rep[] = []
  for (const { clipId, report, offset } of reports) {
    report.shots.forEach((shot, index) => {
      const seq = report.sequences[index]
      if (seq && !shot.power && seq.verdict === 'soft' && seq.links.length) reps.push({ clipId, index, shot, seq, t: offset + shot.t })
    })
  }
  if (!reps.length) return null
  const sorted = [...reps].sort((a, b) => trunkTurn(a.seq) - trunkTurn(b.seq))
  const best = sorted[0]
  if (reps.length < 2) return { kind: 'soft', best, worst: null, same: false }
  const worst = sorted[sorted.length - 1]
  return { kind: 'soft', best, worst, same: trunkTurn(worst.seq) < trunkTurn(best.seq) * SOFT_DIFFERENT + 20 }
}

export type ChainRead = {
  /** Power shots that could be timed. */
  timed: number
  waves: number
  together: number
  broken: number
  armOnly: number
  /** Where the wave broke most often, if it broke more than once. */
  commonBreak: Link | null
  /** One plain sentence about the day's sequencing. */
  line: string
}

/** How the ground-up wave held up across every power shot. */
export function chainRead(reports: ClipReport[]): ChainRead | null {
  const seqs = reports.flatMap((r) => r.report.sequences).filter((s) => s.power && RANKABLE.includes(s.verdict))
  if (!seqs.length) return null
  const n = (v: Verdict) => seqs.filter((s) => s.verdict === v).length
  const waves = n('wave')
  const breaks = new Map<Link, number>()
  for (const s of seqs) if (s.breakAt) breaks.set(s.breakAt.upper, (breaks.get(s.breakAt.upper) ?? 0) + 1)
  const top = [...breaks.entries()].sort((a, b) => b[1] - a[1])[0]
  const commonBreak = top && top[1] > 1 ? top[0] : null
  const timed = seqs.length
  const share = waves / timed
  let line: string
  if (share >= 0.75) line = 'Most of your drives travelled up through the body as one smooth wave.'
  else if (commonBreak) line = `The wave broke most often at the ${LINK_LABEL[commonBreak].toLowerCase()}, which fired before the part below it. Let it wait its turn.`
  else if (n('arm-only') >= timed / 2) line = 'Many drives came mostly from the arm. Let a turn of the hips start the swing.'
  else if (n('together') >= timed / 2) line = 'Many drives fired all at once. Start the turn a beat earlier, from the hips, and let it build.'
  else if (share >= 0.4) line = 'About half your drives built up from the ground. The rest is timing, and it comes with reps.'
  else line = 'The ground-up wave is still forming. Feel the hips start, and let everything else follow.'
  return { timed, waves, together: n('together'), broken: n('broken'), armOnly: n('arm-only'), commonBreak, line }
}

// ---- From the feet up ----------------------------------------------------------------

export type GroundRow = {
  id: string
  label: string
  /** How it came out, or null when this session's footage couldn't show it. */
  status: Status | null
  /** The measure in words, when read. */
  display: string | null
  /** When not read: how to film so it can be. */
  needs: string | null
  /** When it needs work or is close: what to do, and a practice for it. */
  advice: Coaching | null
  /** When it's going well: what to keep doing. */
  keep: string | null
}

/**
 * The feet and the whole-body bow, read together: how the body meets the
 * ground and loads from it. Each line is either how it came out today or,
 * when the footage couldn't show it, how to film next time so it can.
 */
export const GROUND_CHECKS: { id: string; label: string; needs: string }[] = [
  { id: 'whole-body-bow', label: 'Whole-body bow', needs: 'Film from the side, so heels, hips and head show as one line.' },
  { id: 'inner-ankle', label: 'Lifted inner ankle', needs: 'Film from the front or behind, close enough that your whole body fills at least 40% of the picture’s height.' },
  { id: 'foot-angle', label: 'Feet pointing ahead', needs: 'Needs a low camera close to your feet. From farther away the foot points are too shaky to trust yet, so we leave this out rather than guess.' },
  { id: 'level-hips', label: 'Level hips on one leg', needs: 'Needs moments with one foot off the court, feet in view.' },
  { id: 'knee-tracking', label: 'Knees over toes', needs: 'Film from the front or behind.' },
  { id: 'weight-forward', label: 'Weight toward the front of the feet', needs: 'Film from the side, with your feet in view.' },
  { id: 'big-toe-push', label: 'Push off the ball of the foot', needs: 'Film from the side while you move.' },
]

const ORDER: Record<Status, number> = { work: 0, ok: 1, good: 2 }

/**
 * Each read becomes something to act on: what to do and a drill when it
 * needs work or is close, what to keep doing when it's going well, and how
 * to film when it couldn't be read. Things to work on come first.
 */
export function groundRead(merged: MovementReport | null): GroundRow[] | null {
  if (!merged || !merged.metrics.length) return null
  const rows: GroundRow[] = GROUND_CHECKS.map(({ id, label, needs }) => {
    const m = merged.metrics.find((x) => x.id === id)
    if (!m) return { id, label, status: null, display: null, needs, advice: null, keep: null }
    const good = m.status === 'good'
    return { id, label, status: m.status, display: m.display, needs: null, advice: good ? null : coachingFor(m), keep: good ? strengthFor(m) : null }
  })
  const rank = (r: GroundRow) => (r.status ? ORDER[r.status] : 3)
  return rows.map((r, i) => ({ r, i })).sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i).map(({ r }) => r)
}
