/**
 * Flow and recovery: whether motion is one continuous wave, and how quickly
 * the player settles back into ready. Also relaxed shoulders, since held
 * tension is what usually breaks the flow.
 */
import { dist, hips, median, shoulders } from '../body'
import type { Check, Metric } from '../movement'
import { LM } from '../pose'
import { FPS, grade, inView, isFrontal, metric, viewAllowed } from './helpers'

export const flow: Check = (ctx) => {
  const { n, L, shots, v, hipCenters, hipSpeed, nearShot } = ctx
  const metrics: Metric[] = []
  // ---- Flow ----------------------------------------------------------------
  if (shots.length > 0) {
    // A fluid forward swing speeds up in one continuous wave. Find where the
    // forward swing starts (the last slow moment before contact), then look
    // for a stall: speed dropping well below its running high and picking up
    // again before contact. A pause at the end of the backswing is fine.
    let smooth = 0
    for (const s of shots) {
      const earliest = Math.max(0, s.frame - Math.round(FPS * 0.5))
      let start = earliest
      for (let i = s.frame; i >= earliest; i--) {
        if (v[i] < s.speed * 0.25) {
          start = i
          break
        }
      }
      let high = 0
      let low = Infinity
      let hitch = false
      for (let i = start; i <= s.frame; i++) {
        if (v[i] > high) {
          if (low < high - s.speed * 0.25 && v[i] > low + s.speed * 0.2) hitch = true
          high = v[i]
          low = Infinity
        } else {
          low = Math.min(low, v[i])
        }
      }
      if (!hitch) smooth++
    }
    const share = smooth / shots.length
    const status = grade(share, [0.75, 1], [0.5, 1])
    metrics.push({
      id: 'swing-flow',
      group: 'Flow',
      label: 'One continuous swing',
      value: share,
      display: `${smooth} of ${shots.length} shot${shots.length === 1 ? '' : 's'}`,
      target: 'Most shots',
      status,
      feedback:
        status === 'good'
          ? 'Your swings build speed in one smooth wave, with no stops or hitches along the way.'
          : 'Several swings speed up, stall and speed up again. Think of the swing as one wave passing from the ground through your body: let it start earlier and lower, and stay soft so it never has to restart.',
    })
  }

  {
    // Fluid movement between shots: how jerky the hips' path is while moving.
    const jerks: number[] = []
    for (let i = 3; i < n; i++) {
      if (hipSpeed[i] < 1 || nearShot[i]) continue
      const a = hipCenters
      const jx = a[i].x - 3 * a[i - 1].x + 3 * a[i - 2].x - a[i - 3].x
      const jy = a[i].y - 3 * a[i - 1].y + 3 * a[i - 2].y - a[i - 3].y
      // Relative to how fast the hips are moving, so quick players aren't penalised.
      jerks.push(Math.hypot(jx, jy) / L / (hipSpeed[i] / FPS))
    }
    if (jerks.length >= 15) {
      const jerk = median(jerks)
      const status = grade(jerk, [0, 0.35], [0, 0.6])
      metrics.push({
        id: 'movement-flow',
        group: 'Flow',
        label: 'Smooth movement between shots',
        value: jerk,
        display: status === 'good' ? 'Smooth' : status === 'ok' ? 'A little choppy' : 'Choppy',
        target: 'Smooth, gliding steps',
        status,
        feedback:
          status === 'good'
            ? 'Your hips glide as you move, so your body travels as one connected piece.'
            : 'Your hips jerk and stall as you move between shots. Stay low and springy and let each step flow into the next, moving from the hips rather than reaching with the feet.',
      })
    }
  }
  return metrics
}

export const recovery: Check = (ctx) => {
  const { n, shots, v } = ctx
  const metrics: Metric[] = []
  // ---- Recovery ------------------------------------------------------------
  {
    const times: number[] = []
    for (const [k, s] of shots.entries()) {
      const limit = Math.min(n - 3, s.frame + Math.round(FPS * 1.5), (shots[k + 1]?.frame ?? n) - 1)
      // Settled means the paddle hand stays slow for a fifth of a second.
      const hold = Math.round(FPS * 0.2)
      for (let i = s.frame + 3; i + hold <= limit; i++) {
        if (v.slice(i, i + hold).every((x) => x < Math.min(3, s.speed * 0.25))) {
          times.push((i - s.frame) / FPS)
          break
        }
      }
    }
    if (times.length > 0) {
      const rec = median(times)
      const status = grade(rec, [0, 0.8], [0, 1.2])
      metrics.push({
        id: 'recovery',
        group: 'Recovery',
        label: 'Back to ready after a shot',
        value: rec,
        display: `${rec.toFixed(1)} s`,
        target: 'Under 0.8 s',
        status,
        feedback:
          status === 'good'
            ? 'You get your paddle and body back to ready quickly after each shot.'
            : 'Your paddle and body take a while to settle after a shot. Finish the swing, then bring the paddle back in front of you and reset your feet straight away.',
      })
    }
  }
  return metrics
}


export const relaxedShoulders: Check = (ctx) => {
  const { bodies, shots, ready, hasReady } = ctx
  if (!viewAllowed(ctx, 'front-back') || (!hasReady && shots.length === 0)) return []
  // Ear-to-shoulder height at ready and contact, compared with the player's
  // typical height across the clip. Measured against that frame's torso so
  // moving nearer or farther from the camera doesn't change it.
  const gap = (b: (typeof bodies)[number]) =>
    ((b[LM.leftShoulder].y - b[LM.leftEar].y) + (b[LM.rightShoulder].y - b[LM.rightEar].y)) /
    2 /
    (dist(shoulders(b), hips(b)) || 1)
  const all = inView(ctx, bodies, isFrontal, 10)
  if (!all.length) return []
  const baseline = median(all.map(gap))
  if (!(baseline > 0)) return []
  const sample = inView(ctx, [...ready, ...shots.map((s) => bodies[s.frame])], isFrontal)
  if (!sample.length) return []
  const shrink = 1 - median(sample.map(gap)) / baseline
  return [
    metric({
      id: 'relaxed-shoulders',
      group: 'Posture',
      label: 'Relaxed shoulders',
      value: shrink,
      display: shrink > 0.05 ? `Shoulders ${Math.round(shrink * 100)}% closer to ears` : 'Relaxed',
      target: 'Within 10% of your usual',
      status: grade(shrink, [-1, 0.1], [-1, 0.2]),
      feedback: (s) =>
        s === 'good'
          ? 'Your shoulders stay low and easy while you wait and hit, so your arms can move freely.'
          : 'Your shoulders creep up toward your ears. Let your shoulders drop and breathe out on contact.',
    }),
  ]
}
