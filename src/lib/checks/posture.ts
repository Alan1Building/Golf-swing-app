/**
 * Posture checks, seen side-on: how the player stands when set and waiting.
 * A good ready position bends through the legs rather than folding at the
 * waist, keeps the weight toward the front of the feet, tilts forward from the
 * ankles as one line, and stacks the head over the trunk.
 */
import { dist, feet, hips, jointAngle, median, mid, shoulders, tiltFromVertical, type Body } from '../body'
import type { Check, Metric } from '../movement'
import { LM } from '../pose'
import { facing, forwardTilt, grade, inView, inches, isSideOn, metric, viewAllowed, worse } from './helpers'

const kneeAngle = (b: Body) =>
  (jointAngle(b[LM.leftHip], b[LM.leftKnee], b[LM.leftAnkle]) + jointAngle(b[LM.rightHip], b[LM.rightKnee], b[LM.rightAnkle])) / 2

/** Forward tilt of the trunk minus forward tilt of the shins, in degrees. */
function trunkMinusShin(b: Body): number {
  const trunk = Math.abs(tiltFromVertical(hips(b), shoulders(b)))
  const shinL = Math.abs(tiltFromVertical(b[LM.leftAnkle], b[LM.leftKnee]))
  const shinR = Math.abs(tiltFromVertical(b[LM.rightAnkle], b[LM.rightKnee]))
  return trunk - (shinL + shinR) / 2
}

/**
 * Rough balance point along the foot, 0 at the heel and 1 at the toes. Uses a
 * point 40% of the way from mid-hip to mid-shoulder, since a forward-leaning
 * trunk carries the body's weight ahead of the hips.
 */
function weightAlongFoot(b: Body): number {
  const h = hips(b).x * 0.6 + shoulders(b).x * 0.4
  // Only feet seen side-on and pointing the way the player faces count.
  const f = facing(b)
  const along = (heel: number, toe: number) => {
    const span = b[toe].x - b[heel].x
    const len = dist(b[heel], b[toe])
    if (len <= 0 || span * f < 0.8 * len) return NaN
    const t = (h - b[heel].x) / span
    // Far outside the foot means the foot points were misread.
    return t > -0.5 && t < 1.5 ? t : NaN
  }
  return median([along(LM.leftHeel, LM.leftFootIndex), along(LM.rightHeel, LM.rightFootIndex)])
}

export const posture: Check = (ctx) => {
  const { L, hasReady } = ctx
  if (!viewAllowed(ctx, 'side') || !hasReady) return []
  const ready = inView(ctx, ctx.ready, isSideOn, 10)
  if (!ready.length) return []
  const metrics: Metric[] = []

  // Soft knees, ready to spring.
  const knee = median(ready.map(kneeAngle))
  metrics.push(
    metric({
      id: 'knee-bend',
      group: 'Posture',
      label: 'Soft knees when ready',
      value: knee,
      display: `${knee.toFixed(0)}° at the knee`,
      target: '130° to 160°',
      status: grade(knee, [130, 160], [120, 170]),
      variant: knee > 160 ? 'straight' : 'low',
      feedback: (s) =>
        s === 'good'
          ? 'Your knees are soft and loaded, ready to spring in any direction.'
          : knee > 160
            ? 'Your legs are nearly straight while you wait. Soften your knees so you can spring.'
            : 'You sit very low while you wait, which tires the legs and slows your first step. Come up a little.',
    }),
  )

  // Bend through the legs, not the waist.
  const fold = median(ready.map(trunkMinusShin))
  metrics.push(
    metric({
      id: 'legs-not-waist',
      group: 'Posture',
      label: 'Bend through the legs, not the waist',
      value: fold,
      display: fold > 2 ? `Trunk ${fold.toFixed(0)}° more tilted than shins` : 'Trunk and shins match',
      target: 'Trunk within 10° of your shins',
      status: grade(fold, [-90, 10], [-90, 20]),
      feedback: (s) =>
        s === 'good'
          ? 'Your trunk and shins tilt by similar amounts, so the bend is shared between hips, knees and ankles.'
          : 'You fold at the waist more than you bend your legs. Sink through your legs, not your waist, so your back stays long and your legs take the load.',
    }),
  )

  // Weight toward the front of the feet.
  const alongs = ready.map((b) => weightAlongFoot(b)).filter(Number.isFinite)
  const along = median(alongs)
  if (alongs.length >= 10) {
    metrics.push(
      metric({
        id: 'weight-forward',
        group: 'Posture',
        label: 'Weight toward the front of the feet',
        value: along,
        display: along < 0 ? 'Behind your heels' : along > 1 ? 'Past your toes' : `${Math.round(along * 100)}% of the way from heel to toe`,
        target: '45% to 70%',
        status: grade(along, [0.45, 0.7], [0.3, 0.8]),
        variant: along < 0.45 ? 'back' : 'toes',
        feedback: (s) =>
          s === 'good'
            ? 'Your weight sits over the front half of your feet, so you can move the moment the ball comes.'
            : along < 0.45
              ? 'Your weight sits back toward your heels. Let it drift to the front of your feet so your first step is quick.'
              : 'Your weight is right up on your toes. Settle back a touch so the whole front of the foot carries you.',
      }),
    )
  }

  // Lean forward from the ankles as one line.
  const lines = ready.map((b) => {
    const f = facing(b)
    const a = feet(b)
    const s = shoulders(b)
    const h = hips(b)
    const angle = forwardTilt(a, s, f)
    // Hip distance from the ankle-shoulder line, + when the hips sit behind it.
    const len = dist(a, s) || 1
    const cross = ((s.x - a.x) * (h.y - a.y) - (s.y - a.y) * (h.x - a.x)) / len
    const leg = dist(h, a) || 1
    return { angle, offset: (-cross * f) / leg }
  })
  const angle = median(lines.map((l) => l.angle))
  const offset = median(lines.map((l) => l.offset))
  const lineStatus = worse(grade(angle, [5, 15], [2, 22]), grade(Math.abs(offset), [0, 0.1], [0, 0.2]))
  metrics.push(
    metric({
      id: 'lean-line',
      group: 'Posture',
      label: 'Lean forward as one line',
      value: angle,
      display: `${angle.toFixed(0)}° lean, hips ${Math.abs(offset) < 0.05 ? 'on the line' : offset > 0 ? 'behind the line' : 'ahead of the line'}`,
      target: '5° to 15° from the ankles, hips on the line',
      status: lineStatus,
      variant: angle < 5 ? 'upright' : Math.abs(offset) > 0.1 ? (offset > 0 ? 'hips-back' : 'hips-forward') : 'too-far',
      feedback: (s) =>
        s === 'good'
          ? 'You tilt forward from the ankles with ankles, hips and shoulders in one line, so your body is ready to fall into the first step.'
          : angle < 5
            ? 'You stand upright or lean back. Tilt forward from the ankles as one piece, as if about to start a run.'
            : Math.abs(offset) > 0.1
              ? offset > 0
                ? 'Your hips sit back behind the line from ankles to shoulders. Bring them under you and tilt from the ankles as one piece.'
                : 'Your hips push ahead of the line from ankles to shoulders. Tilt from the ankles as one piece instead of bending in the middle.'
              : 'You lean a long way forward. Come up a little so you stay balanced over your feet.',
    }),
  )

  // Head stacked over the shoulders.
  const head = median(
    ready.map((b) => ((mid(b[LM.leftEar], b[LM.rightEar]).x - shoulders(b).x) * facing(b)) / L),
  )
  metrics.push(
    metric({
      id: 'head-stack',
      group: 'Posture',
      label: 'Head stacked over shoulders',
      value: head,
      display: head > 0.05 ? `Ears ≈${inches(head)} ahead of shoulders` : 'Stacked',
      target: 'Ears over shoulders',
      status: grade(head, [-1, 0.15], [-1, 0.25]),
      feedback: (s) =>
        s === 'good'
          ? 'Your head sits over your shoulders, which keeps your eyes steady and your neck easy.'
          : 'Your head pokes forward of your shoulders. Lengthen the back of your neck and stack your head over your shoulders; your eyes track the ball better from there.',
    }),
  )

  return metrics
}
