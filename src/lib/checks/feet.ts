/**
 * Base, feet and push-off. From the front or behind: stance width, knees
 * tracking over the toes, and staying level when shuffling. From the side:
 * pushing off through the ball of the foot and driving from the hip.
 */
import { dist, hips, median, percentile, shoulders, tiltFromVertical, type Body } from '../body'
import type { Check, Metric } from '../movement'
import { LM } from '../pose'
import {
  facing,
  frames,
  grade,
  inView,
  isFrontal,
  isSideOn,
  kneeValgus,
  viewAllowed,
  metric,
  thighBehind,
  worse,
} from './helpers'

const ankleGap = (b: Body) => Math.abs(b[LM.leftAnkle].x - b[LM.rightAnkle].x)

export const baseAndFeet: Check = (ctx) => {
  const { bodies, n, L, shots, hasReady, hipSpeed } = ctx
  if (!viewAllowed(ctx, 'front-back')) return []
  const metrics: Metric[] = []

  const ready = hasReady ? inView(ctx, ctx.ready, isFrontal, 10) : []
  if (ready.length) {
    const ratio = median(
      ready.map((b) => ankleGap(b) / (Math.abs(b[LM.leftShoulder].x - b[LM.rightShoulder].x) || 1e-6)),
    )
    metrics.push(
      metric({
        id: 'stance-width',
        group: 'Base and feet',
        label: 'Ready stance width',
        value: ratio,
        display: `${ratio.toFixed(1)}× shoulder width`,
        target: '1.2 to 1.8× shoulder width',
        status: grade(ratio, [1.2, 1.8], [1.0, 2.2]),
        variant: ratio < 1.2 ? 'narrow' : 'wide',
        feedback: (s) =>
          s === 'good'
            ? 'Your feet sit a little wider than your shoulders, a stable base you can push off in any direction.'
            : ratio < 1.2
              ? 'Your feet are close together when you wait. Widen your base a little so you can push off quickly and stay balanced when you reach.'
              : 'Your stance is very wide, which slows the first step. Bring your feet in a touch.',
      }),
    )
  }

  // Knees over toes when the legs are loaded: just before each shot, and when pushing off to move.
  const loaded: Body[] = shots.flatMap((s) => bodies.slice(Math.max(0, s.frame - 8), s.frame + 1))
  for (let i = 0; i < n; i++) if (hipSpeed[i] > 1) loaded.push(bodies[i])
  const sample = inView(ctx, loaded.length >= 5 ? loaded : ctx.ready, isFrontal)
  if (sample.length >= 5) {
    const angle = percentile(
      sample.map((b) =>
        Math.max(
          kneeValgus(b, LM.leftHip, LM.leftKnee, LM.leftAnkle),
          kneeValgus(b, LM.rightHip, LM.rightKnee, LM.rightAnkle),
        ),
      ),
      0.5,
    )
    // Knee spacing against where straight legs would put the knees (midway
    // between hip and ankle spacing), so a wide stance isn't mistaken for caving.
    const spacing = median(
      sample.map((b) => {
        const expected = (Math.abs(b[LM.leftHip].x - b[LM.rightHip].x) + ankleGap(b)) / 2
        return Math.abs(b[LM.leftKnee].x - b[LM.rightKnee].x) / (expected || 1e-6)
      }),
    )
    const status = worse(grade(angle, [-90, 8], [-90, 15]), spacing >= 0.95 ? 'good' : spacing >= 0.85 ? 'ok' : 'work')
    metrics.push(
      metric({
        id: 'knee-tracking',
        group: 'Base and feet',
        label: 'Knees over toes',
        value: angle,
        display: angle > 2 ? `Knees cave in ≈${angle.toFixed(0)}°` : 'In line',
        target: 'Within 8° of straight',
        status,
        feedback: (s) =>
          s === 'good'
            ? 'Your knees stay over your toes when you load and push off, so force goes straight into the court.'
            : 'Your knees drift in toward each other when you load. Keep your knees pointing over your toes, and feel the whole foot press into the court.',
      }),
    )
  }

  // Level shuffle: little bounce and no crossed feet while moving sideways.
  const segments: { from: number; to: number }[] = []
  let start = -1
  for (let i = 0; i <= n; i++) {
    const moving = i < n && hipSpeed[i] > 1 && isFrontal(bodies[i])
    if (moving && start < 0) start = i
    if (!moving && start >= 0) {
      if (i - start >= 6) segments.push({ from: start, to: i - 1 })
      start = -1
    }
  }
  if (segments.length) {
    const bounces: number[] = []
    let crossed = 0
    for (const { from, to } of segments) {
      // Hip height above the feet, so moving toward or away from the camera doesn't read as bounce.
      const raw = bodies.slice(from, to + 1).map((b) => b[LM.leftAnkle].y / 2 + b[LM.rightAnkle].y / 2 - hips(b).y)
      // Bounce is the step-to-step bob, so take out slow changes (sinking
      // into or rising out of a crouch) with a 0.4 s moving average.
      const w = Math.max(1, Math.round(frames(0.4) / 2))
      const ys = raw.map((y, k) => {
        const win = raw.slice(Math.max(0, k - w), k + w + 1)
        return y - win.reduce((a, c) => a + c, 0) / win.length
      })
      bounces.push((percentile(ys, 0.9) - percentile(ys, 0.1)) / L)
      const side0 = Math.sign(bodies[from][LM.leftAnkle].x - bodies[from][LM.rightAnkle].x)
      if (bodies.slice(from, to + 1).some((b) => Math.sign(b[LM.leftAnkle].x - b[LM.rightAnkle].x) !== side0)) crossed++
    }
    const bounce = median(bounces)
    const status = worse(grade(bounce, [0, 0.08], [0, 0.15]), crossed ? 'ok' : 'good')
    metrics.push(
      metric({
        id: 'level-shuffle',
        group: 'Base and feet',
        label: 'Level shuffle',
        value: bounce,
        display: `${bounce < 0.04 ? 'Level' : bounce < 0.1 ? 'A little bounce' : 'Bouncy'}${crossed ? ', feet crossed' : ''}`,
        target: 'Hips level, feet never cross',
        status,
        variant: crossed && bounce <= 0.08 ? 'crossed' : 'bouncy',
        feedback: (s) =>
          s === 'good'
            ? 'You glide sideways with your hips level and your feet apart, so you are balanced the moment you stop.'
            : crossed && bounce <= 0.08
              ? 'Your feet cross when you move sideways. Shuffle with small side steps so your feet stay apart and you can stop and hit at any moment.'
              : 'Your hips bob up and down as you move sideways. Stay level and keep your feet from crossing, gliding from the hips.',
      }),
    )
  }

  return metrics
}

export const pushOff: Check = (ctx) => {
  const { bodies, n, power, hipSpeed, ready, hasReady } = ctx
  if (!viewAllowed(ctx, 'side')) return []
  const metrics: Metric[] = []
  const moving: Body[] = bodies.filter((_, i) => hipSpeed[i] > 1)
  for (const s of power) moving.push(...bodies.slice(Math.max(0, s.frame - frames(0.2)), Math.min(n, s.frame + frames(0.2))))
  const sample = inView(ctx, moving, isSideOn, 10)
  if (sample.length < 10) return []

  // Heel lifts and the push comes through the ball of the foot. Only feet
  // seen side-on count: a foot pointing at the camera looks tilted in 2D.
  const lifts: number[] = []
  for (const b of sample) {
    for (const [heel, toe] of [
      [LM.leftHeel, LM.leftFootIndex],
      [LM.rightHeel, LM.rightFootIndex],
    ]) {
      const len = dist(b[heel], b[toe])
      if (len > 0 && Math.abs(b[toe].x - b[heel].x) >= 0.8 * len) lifts.push((b[toe].y - b[heel].y) / len)
    }
  }
  const lift = lifts.length >= 10 ? percentile(lifts, 0.9) : NaN
  if (Number.isFinite(lift)) metrics.push(
    metric({
      id: 'big-toe-push',
      group: 'Power from the ground up',
      label: 'Push off the ball of the foot',
      value: lift,
      display: `Heel lifts ${(lift * 100).toFixed(0)}% of foot length`,
      target: '15% or more',
      status: grade(lift, [0.15, 10], [0.05, 10]),
      feedback: (s) =>
        s === 'good'
          ? 'Your back heel lifts as you push off, so the drive comes through the ball of your foot and big toe.'
          : 'Your back heel stays down when you push off. Push off the ball of your back foot, through the big toe, so the whole leg can drive you.',
    }),
  )

  // Drive from the hip, not the lower back.
  const readyLean = hasReady ? median(ready.map((b) => Math.abs(tiltFromVertical(hips(b), shoulders(b))))) : NaN
  const pushes = sample.map((b) => {
    const f = facing(b)
    return {
      // Beyond 60° behind vertical is a tracking error, not a real hip position.
      thigh: Math.max(
        ...[thighBehind(b, LM.leftHip, LM.leftKnee, f), thighBehind(b, LM.rightHip, LM.rightKnee, f)].filter((a) => a < 60),
        -90,
      ),
      lean: Math.abs(tiltFromVertical(hips(b), shoulders(b))),
    }
  })
  const thigh = percentile(pushes.map((p) => p.thigh), 0.9)
  const top = pushes.filter((p) => p.thigh >= thigh)
  // How much the trunk tips backward (less forward lean) at those moments.
  const archBack = Number.isFinite(readyLean) ? readyLean - median(top.map((p) => p.lean)) : 0
  const status = worse(grade(thigh, [10, 90], [5, 90]), archBack > 5 ? 'ok' : 'good')
  metrics.push(
    metric({
      id: 'hip-extension',
      group: 'Power from the ground up',
      label: 'Push with the hip',
      value: thigh,
      display: `Thigh ${Math.max(0, thigh).toFixed(0)}° behind you${archBack > 5 ? ', trunk tips back' : ''}`,
      target: '10° or more, trunk steady',
      status,
      variant: thigh >= 10 ? 'trunk-back' : 'short',
      feedback: (s) =>
        s === 'good'
          ? 'Your back leg reaches behind you as you push off while your trunk stays steady, so the drive comes from the hip.'
          : thigh >= 10
            ? 'Your hip opens as you push off, but your trunk tips back with it. Drive from your hip, not your lower back: keep the ribs stacked as the leg pushes behind you.'
            : 'Your thigh rarely gets behind your body when you push off, so the front of the legs does the work. Push the court away behind you and let the hip open fully.',
    }),
  )

  return metrics
}
