/**
 * The movement checks. Each check is a small function that reads the shared
 * analysis context and returns metrics with plain-language feedback.
 *
 * To add a check: write a function of type Check, add it to CHECKS, and add
 * its metric ids to PRIORITY (most important first) so the report can pick
 * the biggest opportunity. Checks decide for themselves which camera views
 * and which parts of the clip (ready moments, shots, movement) they need, and
 * return nothing when the clip can't support them.
 */
import { clamp, deg, dist, feet, hips, jointAngle, median, mid, percentile, shoulders, tiltFromVertical, type Body } from './body'
import type { Check, Metric, Status } from './movement'
import { ANALYSIS_FPS, LM } from './pose'

const FPS = ANALYSIS_FPS
/** Rough adult torso length (top of shoulders to hip joints), for showing inches. */
const TORSO_INCHES = 20
const inches = (fractionOfTorso: number) => `${Math.abs(fractionOfTorso * TORSO_INCHES).toFixed(0)} in`

function grade(value: number, good: [number, number], ok: [number, number]): Status {
  if (value >= good[0] && value <= good[1]) return 'good'
  if (value >= ok[0] && value <= ok[1]) return 'ok'
  return 'work'
}

/** Which way the player faces along x in a side view: +1 or -1. */
function facing(b: Body): number {
  const ears = mid(b[LM.leftEar], b[LM.rightEar])
  const toes = mid(b[LM.leftFootIndex], b[LM.rightFootIndex])
  const heels = mid(b[LM.leftHeel], b[LM.rightHeel])
  return b[LM.nose].x - ears.x + (toes.x - heels.x) >= 0 ? 1 : -1
}

/** Rotation of the line from the right to the left landmark about the vertical axis, in degrees. */
function lineRotation(b: Body, left: number, right: number): number {
  return deg(Math.atan2(b[left].z - b[right].z, b[left].x - b[right].x))
}

/** Angular speed in degrees per second, with angles unwrapped. */
function angularSpeed(angles: number[]): number[] {
  return angles.map((a, i) => {
    if (i === 0) return 0
    let d = a - angles[i - 1]
    while (d > 180) d -= 360
    while (d < -180) d += 360
    return d * FPS
  })
}

/** How far a knee drifts inside the line from its hip to its ankle, in torso lengths. */
function kneeInward(b: Body, hip: number, knee: number, ankle: number): number {
  const H = b[hip]
  const K = b[knee]
  const A = b[ankle]
  const span = A.y - H.y
  if (Math.abs(span) < 1e-6) return 0
  const lineX = H.x + ((K.y - H.y) / span) * (A.x - H.x)
  const side = Math.sign(H.x - hips(b).x) || 1
  return (lineX - K.x) * side
}

/** Hip extension: how far the thigh reaches behind the trunk line, in degrees (side view). */
function hipExtension(b: Body, hip: number, knee: number, f: number): number {
  const s = shoulders(b)
  const h = hips(b)
  const d = { x: h.x - s.x, y: h.y - s.y }
  const t = { x: b[knee].x - b[hip].x, y: b[knee].y - b[hip].y }
  return deg(Math.atan2(d.x * t.y - d.y * t.x, d.x * t.x + d.y * t.y)) * f
}


const baseAndFeet: Check = (ctx) => {
  const { bodies, L, shots, view, ready, hasReady } = ctx
  const metrics: Metric[] = []
  // ---- Base and feet ------------------------------------------------------
  if (view === 'front-back' && hasReady) {
    const width = median(ready.map((b) => dist(b[LM.leftAnkle], b[LM.rightAnkle]) / L))
    const status = grade(width, [0.85, 1.6], [0.65, 1.9])
    metrics.push({
      id: 'stance-width',
      group: 'Base and feet',
      label: 'Ready stance width',
      value: width,
      display: `≈${inches(width)} between ankles`,
      target: 'A bit wider than your shoulders',
      status,
      feedback:
        status === 'good'
          ? 'Your feet are set a little wider than your shoulders, a stable base you can push off in any direction.'
          : width < 0.85
            ? 'Your feet are close together when you wait for the ball. Widen your base so you can push off quickly and stay balanced when you reach.'
            : 'Your stance is very wide, which makes the first step slow. Bring your feet in so they sit just outside your shoulders.',
    })
  }

  if (view === 'front-back' && (hasReady || shots.length > 0)) {
    // Ready moments plus the loading phase just before each shot.
    const loaded = shots.flatMap((s) => bodies.slice(Math.max(0, s.frame - 8), s.frame + 1))
    const sample = [...ready, ...loaded]
    const inward = median(
      sample.map((b) =>
        Math.max(
          kneeInward(b, LM.leftHip, LM.leftKnee, LM.leftAnkle),
          kneeInward(b, LM.rightHip, LM.rightKnee, LM.rightAnkle),
        ) / L,
      ),
    )
    const status = grade(inward, [-1, 0.05], [-1, 0.1])
    metrics.push({
      id: 'knee-tracking',
      group: 'Base and feet',
      label: 'Knees over feet',
      value: inward,
      display: inward > 0.02 ? `≈${inches(inward)} inside the line` : 'In line',
      target: 'Knees in line with hips and feet',
      status,
      feedback:
        status === 'good'
          ? 'Your knees stay in line with your hips and feet, so force goes straight into the ground and your knees stay safe.'
          : 'Your knees drift in toward each other when you load. Feel the whole foot, especially the outside edge and big toe, press into the court, and let the knees follow the line of your toes.',
    })
  }
  return metrics
}

const posture: Check = (ctx) => {
  const { L, view, ready, hasReady } = ctx
  const metrics: Metric[] = []
  // ---- Posture (side view) -------------------------------------------------
  if (view === 'side' && hasReady) {
    const flex = median(
      ready.map(
        (b) =>
          180 -
          (jointAngle(b[LM.leftHip], b[LM.leftKnee], b[LM.leftAnkle]) +
            jointAngle(b[LM.rightHip], b[LM.rightKnee], b[LM.rightAnkle])) /
            2,
      ),
    )
    const status = grade(flex, [20, 60], [12, 75])
    metrics.push({
      id: 'knee-bend',
      group: 'Posture',
      label: 'Knee bend when ready',
      value: flex,
      display: `${flex.toFixed(0)}° of bend`,
      target: '20° to 60°',
      status,
      feedback:
        status === 'good'
          ? 'Your knees are bent and loaded, ready to push off.'
          : flex < 20
            ? 'You wait for the ball with nearly straight legs. Sink into your hips and knees so your legs are loaded and ready to move.'
            : 'You squat very low while waiting, which tires your legs and slows your first step. Come up a little.',
    })

    const lean = median(ready.map((b) => Math.abs(tiltFromVertical(hips(b), shoulders(b)))))
    {
      const s = grade(lean, [10, 35], [5, 45])
      metrics.push({
        id: 'hip-hinge',
        group: 'Posture',
        label: 'Hip hinge when ready',
        value: lean,
        display: `${lean.toFixed(0)}° forward`,
        target: '10° to 35° forward',
        status: s,
        feedback:
          s === 'good'
            ? 'You tip forward from the hips with a long spine, an athletic position.'
            : lean < 10
              ? 'You stand upright while waiting. Push your hips back a little and tip your chest forward from the hips.'
              : 'You fold forward a lot. Bend more at the knees and less at the waist so your back stays long.',
      })
    }

    const head = median(
      ready.map((b) => {
        const s = shoulders(b)
        const h = hips(b)
        const ears = mid(b[LM.leftEar], b[LM.rightEar])
        const slope = (s.x - h.x) / (s.y - h.y || -1e-6)
        const lineX = s.x + (ears.y - s.y) * slope
        return ((ears.x - lineX) * facing(b)) / L
      }),
    )
    {
      const s = grade(head, [-1, 0.12], [-1, 0.22])
      metrics.push({
        id: 'head-stack',
        group: 'Posture',
        label: 'Head stacked over trunk',
        value: head,
        display: head > 0.04 ? `≈${inches(head)} forward` : 'Stacked',
        target: 'Ears over shoulders',
        status: s,
        feedback:
          s === 'good'
            ? 'Your head sits on top of your trunk, which keeps your eyes steady and your neck relaxed.'
            : 'Your head pokes forward of your trunk. Lengthen the back of your neck and bring your ears back over your shoulders; your eyes track the ball better from there.',
      })
    }
  }
  return metrics
}

const groundUp: Check = (ctx) => {
  const { bodies, n, L, shots, power, view, hipCenters, hipSpeed } = ctx
  const metrics: Metric[] = []
  // ---- Power from the ground up -------------------------------------------
  if (shots.length > 0) {
    // Balance at contact: does the head stay over the base of support?
    const outside = median(
      shots.map((s) => {
        const b = bodies[s.frame]
        const half = Math.abs(b[LM.leftAnkle].x - b[LM.rightAnkle].x) / 2
        return Math.max(0, Math.abs(b[LM.nose].x - feet(b).x) - half) / L
      }),
    )
    const status = grade(outside, [0, 0.08], [0, 0.2])
    metrics.push({
      id: 'balance',
      group: 'Power from the ground up',
      label: 'Head over your feet at contact',
      value: outside,
      display: outside > 0.02 ? `≈${inches(outside)} outside your base` : 'Inside your base',
      target: 'Head between your feet',
      status,
      feedback:
        status === 'good'
          ? 'Your head stays over your feet when you hit, so you are balanced and can recover fast.'
          : 'Your head goes outside your feet when you hit, which means reaching instead of moving. Take an extra small step so your body arrives with the paddle.',
    })
  }

  if (view === 'front-back' && shots.length > 0) {
    const bend = median(shots.map((s) => Math.abs(tiltFromVertical(hips(bodies[s.frame]), shoulders(bodies[s.frame])))))
    const status = grade(bend, [0, 12], [0, 20])
    metrics.push({
      id: 'side-bend',
      group: 'Power from the ground up',
      label: 'Trunk upright at contact',
      value: bend,
      display: `${bend.toFixed(0)}° side lean`,
      target: 'Under 12°',
      status,
      feedback:
        status === 'good'
          ? 'Your trunk stays upright as you hit, so your legs and hips can do the work.'
          : 'You bend sideways at the waist to reach the ball. Move your feet to the ball and keep your trunk tall over your hips.',
    })
  }

  if (power.length > 0) {
    const ranges = power.map((s) => {
      const win = hipCenters.slice(Math.max(0, s.frame - Math.round(FPS * 0.6)), Math.min(n, s.frame + 4))
      const ys = win.map((h) => h.y)
      return (Math.max(...ys) - Math.min(...ys)) / L
    })
    const legs = median(ranges)
    const status = grade(legs, [0.06, 10], [0.03, 10])
    metrics.push({
      id: 'leg-drive',
      group: 'Power from the ground up',
      label: 'Legs in your power shots',
      value: legs,
      display: `≈${inches(legs)} of load and drive`,
      target: 'A visible sink and push',
      status,
      feedback:
        status === 'good'
          ? 'You sink into your legs and push up through your drives, so power starts from the ground.'
          : 'Your hips barely sink or rise during your drives, so the arm does most of the work. Load into the ground as the ball comes, then push the court away as you swing.',
    })

    // Sequencing: hips should reach peak rotation speed before the shoulders, and the shoulders before the paddle hand.
    const hipRot = angularSpeed(bodies.map((b) => lineRotation(b, LM.leftHip, LM.rightHip)))
    const shRot = angularSpeed(bodies.map((b) => lineRotation(b, LM.leftShoulder, LM.rightShoulder)))
    let inOrder = 0
    for (const s of power) {
      const from = Math.max(1, s.frame - Math.round(FPS * 0.5))
      const to = Math.min(n - 1, s.frame + 2)
      let tHip = from
      let tSh = from
      for (let i = from; i <= to; i++) {
        if (Math.abs(hipRot[i]) > Math.abs(hipRot[tHip])) tHip = i
        if (Math.abs(shRot[i]) > Math.abs(shRot[tSh])) tSh = i
      }
      const turned = Math.abs(shRot[tSh]) > 150 || Math.abs(hipRot[tHip]) > 150
      if (turned && tHip <= tSh + 1 && tSh <= s.frame + 1) inOrder++
    }
    const share = inOrder / power.length
    const seqStatus = grade(share, [0.75, 1], [0.5, 1])
    metrics.push({
      id: 'sequence',
      group: 'Power from the ground up',
      label: 'Hips lead, then trunk, then arm',
      value: share,
      display: `${inOrder} of ${power.length} power shot${power.length === 1 ? '' : 's'}`,
      target: 'Most power shots',
      status: seqStatus,
      feedback:
        seqStatus === 'good'
          ? 'Your hips start the turn, your trunk follows and the paddle comes last. That ground-up, cross-body wave is what makes power feel effortless.'
          : 'Your arm or shoulders start the swing before your hips. Let the turn begin from your feet and hips, and feel the stretch wind across your body from the opposite hip to the paddle shoulder, so the paddle arrives last, like the tip of a whip.',
    })
  }

  if (view === 'side') {
    const moving: Body[] = bodies.filter((_, i) => hipSpeed[i] > 1)
    for (const s of power) moving.push(...bodies.slice(Math.max(0, s.frame - 6), Math.min(n, s.frame + 6)))
    if (moving.length >= 10) {
      const ext = percentile(
        moving.map((b) => {
          const f = facing(b)
          return Math.max(hipExtension(b, LM.leftHip, LM.leftKnee, f), hipExtension(b, LM.rightHip, LM.rightKnee, f))
        }),
        0.9,
      )
      const status = grade(ext, [10, 90], [4, 90])
      metrics.push({
        id: 'hip-extension',
        group: 'Power from the ground up',
        label: 'Hip extension when you push off',
        value: ext,
        display: `${clamp(ext, -90, 90).toFixed(0)}°`,
        target: 'Thigh reaches 10° or more behind you',
        status,
        feedback:
          status === 'good'
            ? 'Your back leg extends behind you as you push off, so your glutes drive you around the court.'
            : 'Your thigh rarely gets behind your body when you move or push off, so the front of your legs does the work. Push the court away behind you and let the hip open fully.',
      })
    }
  }
  return metrics
}

const flow: Check = (ctx) => {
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

const recovery: Check = (ctx) => {
  const { n, shots, v } = ctx
  const metrics: Metric[] = []
  // ---- Recovery ------------------------------------------------------------
  {
    const times: number[] = []
    for (const [k, s] of shots.entries()) {
      const limit = Math.min(n - 3, s.frame + Math.round(FPS * 1.5), (shots[k + 1]?.frame ?? n) - 1)
      for (let i = s.frame + 3; i <= limit; i++) {
        if (v[i] < 3 && v[i + 1] < 3 && v[i + 2] < 3) {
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

export const CHECKS: Check[] = [flow, groundUp, posture, baseAndFeet, recovery]

/** Metric ids, most important first, for choosing the one thing to work on. */
export const PRIORITY = [
  'balance',
  'swing-flow',
  'sequence',
  'leg-drive',
  'hip-extension',
  'knee-tracking',
  'side-bend',
  'stance-width',
  'knee-bend',
  'hip-hinge',
  'head-stack',
  'movement-flow',
  'recovery',
]
