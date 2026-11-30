/**
 * Swing measurements from the club track.
 *
 * Uses the key positions found from body tracking (address, top, impact) and
 * the club-head and grip points from club tracking. 2D from one camera, so
 * these are estimates, and the grip comes from the wrists, a few inches above
 * the top of the real grip.
 */
import type { ClubFrame } from './clubTrack'
import type { Metric, Status, SwingReport } from './metrics'
import { LM, type Point, type PoseFrame } from './pose'

type P = { x: number; y: number }

const deg = (r: number) => (r * 180) / Math.PI

function grade(value: number, good: [number, number], ok: [number, number]): Status {
  if (value >= good[0] && value <= good[1]) return 'good'
  if (value >= ok[0] && value <= ok[1]) return 'ok'
  return 'work'
}

/** Club head and grip near frame i (within a couple of frames), scaled so x and y share units. */
function clubAt(track: ClubFrame[], i: number, aspect: number, reach = 2): { head: P; grip: P } | null {
  for (let d = 0; d <= reach; d++) {
    for (const j of d === 0 ? [i] : [i - d, i + d]) {
      const f = track[j]
      if (f?.head && f.grip) {
        return { head: { x: f.head.x * aspect, y: f.head.y }, grip: { x: f.grip.x * aspect, y: f.grip.y } }
      }
    }
  }
  return null
}

/** Y of the line through a and b at x (screen y grows downward). */
function lineYAt(a: P, b: P, x: number): number {
  if (Math.abs(b.x - a.x) < 1e-6) return Number.NaN
  return a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x)
}

export type ClubSummary = {
  metrics: Metric[]
  /** Share of frames from address to finish where the club head was placed. */
  coverage: number
  /** Lines to draw for the down-the-line plane check, in 0–1 video coordinates. */
  planeLines?: { shaft: [Point, Point]; shoulder: [Point, Point] }
}

export function buildClubMetrics(
  track: ClubFrame[],
  report: SwingReport,
  frames: PoseFrame[],
  aspect: number,
): ClubSummary {
  const { phases, view, handed } = report
  const dir = handed === 'right' ? 1 : -1
  const metrics: Metric[] = []

  let found = 0
  for (let i = phases.address; i <= phases.finish; i++) if (track[i]?.head) found++
  const coverage = found / Math.max(1, phases.finish - phases.address + 1)

  const A = clubAt(track, phases.address, aspect)
  const T = clubAt(track, phases.top, aspect)
  const I = clubAt(track, phases.impact, aspect, 3)
  let planeLines: ClubSummary['planeLines']

  if (view === 'down-the-line' && A) {
    // Shaft angle at address, measured from the ground.
    const plane = deg(Math.atan2(A.head.y - A.grip.y, Math.abs(A.grip.x - A.head.x)))
    metrics.push({
      id: 'shaft-plane',
      label: 'Shaft plane at address',
      value: plane,
      display: `${plane.toFixed(0)}°`,
      target: 'About 45° (driver) to 60° (wedge)',
      status: grade(plane, [42, 65], [35, 72]),
      feedback:
        plane < 42
          ? 'Your shaft is flat at address. Check that you are not standing too far from the ball or reaching for it.'
          : plane > 65
            ? 'Your shaft is very upright at address. Check that you are not standing too close to the ball.'
            : 'Your shaft angle at address is in a normal range. The yellow line on the video is your swing plane.',
    })

    // Downswing plane: compare the club head on the way down with two lines
    // through the ball: along the shaft at address, and from the ball through
    // the base of the neck (shoulder midpoint). Between them is "on plane".
    const lm = frames[phases.address]?.landmarks
    if (lm) {
      const ball = A.head
      const neck = {
        x: ((lm[LM.leftShoulder].x + lm[LM.rightShoulder].x) / 2) * aspect,
        y: (lm[LM.leftShoulder].y + lm[LM.rightShoulder].y) / 2,
      }
      const clubLen = Math.hypot(A.head.x - A.grip.x, A.head.y - A.grip.y) || 1
      let above = 0 // furthest above the shoulder line (steep), in club lengths
      let below = 0 // furthest below the shaft line (flat), in club lengths
      let samples = 0
      // Early-to-mid downswing: the first two thirds of top → impact.
      const end = phases.top + Math.round((phases.impact - phases.top) * 0.67)
      for (let i = phases.top + 1; i <= end; i++) {
        const c = clubAt(track, i, aspect, 0)
        if (!c) continue
        samples++
        const yShoulder = lineYAt(ball, neck, c.head.x)
        const yShaft = lineYAt(ball, A.grip, c.head.x)
        if (Number.isFinite(yShoulder)) above = Math.max(above, (yShoulder - c.head.y) / clubLen)
        if (Number.isFinite(yShaft)) below = Math.max(below, (c.head.y - yShaft) / clubLen)
      }
      const extend = (from: P, through: P): [Point, Point] => {
        const k = 3
        return [
          { x: from.x / aspect, y: from.y },
          { x: (from.x + (through.x - from.x) * k) / aspect, y: from.y + (through.y - from.y) * k },
        ]
      }
      planeLines = { shaft: extend(ball, A.grip), shoulder: extend(ball, neck) }
      if (samples >= 2) {
        const steep = above > 0.1
        const flat = below > 0.25
        const status: Status = steep ? 'work' : flat ? 'ok' : 'good'
        metrics.push({
          id: 'downswing-plane',
          label: 'Downswing plane',
          value: steep ? above : flat ? -below : 0,
          display: steep ? 'Above plane (steep)' : flat ? 'Below plane (from inside)' : 'On plane',
          target: 'Club head between the two plane lines',
          status,
          feedback: steep
            ? 'In the downswing your club head comes above the shoulder line, which is the classic over-the-top move that causes pulls and slices. Feel the club drop behind you as you start down.'
            : flat
              ? 'Your club comes down well below the shaft line, very much from the inside. A little is fine, but too much can cause pushes and hooks.'
              : 'Your club head stays between the shaft line and the shoulder line on the way down. That is on plane.',
        })
      }
    }
  }

  if (view === 'face-on' && T) {
    // Length of backswing: how far the club points below horizontal at the top.
    // Negative = short of parallel, positive = past parallel.
    const v = { x: (T.head.x - T.grip.x) * dir, y: T.head.y - T.grip.y }
    const past = deg(Math.atan2(v.y, Math.abs(v.x)))
    const status = grade(past, [-50, 10], [-70, 20])
    metrics.push({
      id: 'club-at-top',
      label: 'Club at the top',
      value: past,
      display: past >= 0 ? `${past.toFixed(0)}° past parallel` : `${(-past).toFixed(0)}° short of parallel`,
      target: 'Parallel or a little short',
      status,
      feedback:
        past > 10
          ? 'The club goes past parallel at the top. An overswing makes it harder to return the club on time. Try stopping when your lead arm stops turning.'
          : past < -50
            ? 'Your backswing is quite short. That can be fine for control, but a fuller shoulder turn will add speed.'
            : 'Your backswing length is under control, around parallel or a little short.',
    })
  }

  if (view === 'face-on' && I) {
    // Shaft lean at impact: positive when the hands are ahead of the club head (toward the target).
    const lean = deg(Math.atan2((I.grip.x - I.head.x) * dir, I.head.y - I.grip.y))
    const status = grade(lean, [-2, 20], [-8, 28])
    metrics.push({
      id: 'shaft-lean',
      label: 'Shaft lean at impact',
      value: lean,
      display: lean >= 0 ? `${lean.toFixed(0)}° forward` : `${(-lean).toFixed(0)}° back`,
      target: 'Hands level with or ahead of the ball',
      status,
      feedback:
        lean < -2
          ? 'The club head passes your hands before impact (a flip). Feel your hands lead the club head into the ball, especially with irons.'
          : lean > 20
            ? 'Lots of forward shaft lean. Great with irons, but it can deloft the club a lot; with a driver the shaft should be closer to vertical.'
            : 'Your hands are level with or ahead of the club head at impact. Good.',
    })
  }

  return { metrics, coverage, planeLines }
}
