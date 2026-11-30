/**
 * Stroke checks: how the body powers and controls each shot.
 *
 * Power shots (drives, serves, overheads) should be driven from the ground
 * up: the hips start the turn, the chest turns past them and the arm comes
 * last, with the free arm leading and the turn carrying on through the ball.
 * Soft shots (dinks, resets, blocks) are the opposite: compact, with little
 * turn. On every shot the head stays quiet and over the feet.
 */
import { dist, feet, hips, median, percentile, shoulders, tiltFromVertical, type Body } from '../body'
import { trunkLean } from '../body3d'
import type { Check, CheckContext, Metric, Shot } from '../movement'
import { LM } from '../pose'
import {
  angularSpeed,
  backswingEnd,
  frames,
  grade,
  inches,
  isFrontal,
  metric,
  viewAllowed,
  plural,
  readyRotation,
  shareStatus,
  wrap,
} from './helpers'

const at = (ctx: CheckContext, i: number) => ctx.bodies[Math.min(ctx.n - 1, Math.max(0, i))]
const shoulderGap = (b: Body) => Math.abs(b[LM.leftShoulder].x - b[LM.rightShoulder].x)
const hipGap = (b: Body) => Math.abs(b[LM.leftHip].x - b[LM.rightHip].x)

/** Shoulder and hip widths when facing square: from ready moments, else the widest seen. */
function squareWidths(ctx: CheckContext): { sh: number; hp: number } {
  const src = ctx.hasReady ? ctx.ready : ctx.bodies
  const pick = (f: (b: Body) => number) => {
    const s = src.map(f).sort((a, b) => a - b)
    return ctx.hasReady ? s[Math.floor(s.length / 2)] : s[Math.floor(s.length * 0.95)]
  }
  return { sh: pick(shoulderGap), hp: pick(hipGap) }
}

/** Turn away from square estimated from how much a width shrinks, in degrees. */
const turnFromWidth = (now: number, square: number) => (Math.acos(Math.min(1, now / (square || 1e-6))) * 180) / Math.PI

export const strokes: Check = (ctx) => {
  const { bodies, n, L, shots, power, paddleWrist, freeWrist, world, shoulderTurn, hipTurn } = ctx
  if (shots.length === 0) return []
  const metrics: Metric[] = []
  // Shots filmed square-on (front or behind) for the checks that need that angle.
  const squareOn = (list: Shot[]) =>
    !viewAllowed(ctx, 'front-back') ? [] : ctx.forcedView ? list : list.filter((s) => isFrontal(bodies[s.frame]))
  const frontShots = squareOn(shots)
  const frontPower = squareOn(power)
  const soft = shots.filter((s) => !s.power)
  const readyRot = readyRotation(ctx)
  const refRot = readyRot ?? median(shoulderTurn)
  // Turns and side bends read from the 3D body work from any angle; without it they need a square-on view.
  const turnPower = world ? power : frontPower

  // ---- Every shot ------------------------------------------------------------
  {
    const outside = median(
      shots.map((s) => {
        const b = bodies[s.frame]
        const half = Math.abs(b[LM.leftAnkle].x - b[LM.rightAnkle].x) / 2
        return Math.max(0, Math.abs(b[LM.nose].x - feet(b).x) - half) / L
      }),
    )
    metrics.push(
      metric({
        id: 'balance',
        group: 'Power from the ground up',
        label: 'Head over your feet at contact',
        value: outside,
        display: outside > 0.02 ? `≈${inches(outside)} outside your base` : 'Inside your base',
        target: 'Head between your feet',
        status: grade(outside, [0, 0.08], [0, 0.2]),
        feedback: (s) =>
          s === 'good'
            ? 'Your head stays over your feet when you hit, so you are balanced and can recover fast.'
            : 'Your head goes outside your feet when you hit, which means reaching instead of moving. Take an extra small step so your body arrives with the paddle.',
      }),
    )
  }

  if (frontShots.length > 0) {
    // Head position relative to the feet, so moving across the court doesn't count as head movement.
    const travel = median(
      frontShots.map((s) => {
        const win = bodies.slice(Math.max(0, s.frame - frames(0.15)), Math.min(n, s.frame + frames(0.15) + 1))
        const xs = win.map((b) => b[LM.nose].x - feet(b).x)
        const ys = win.map((b) => b[LM.nose].y - feet(b).y)
        return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / L
      }),
    )
    metrics.push(
      metric({
        id: 'quiet-head',
        group: 'Power from the ground up',
        label: 'Quiet head as you hit',
        value: travel,
        display: `Head moves ≈${inches(travel)}`,
        target: 'Under 2 in around contact',
        status: grade(travel, [0, 0.1], [0, 0.2]),
        feedback: (s) =>
          s === 'good'
            ? 'Your head stays quiet through contact while the body turns underneath it, so your eyes stay on the ball.'
            : 'Your head moves a lot as you hit. Keep your head quiet as you hit and let the body turn underneath it.',
      }),
    )
  }

  // ---- Power shots -------------------------------------------------------------
  if (power.length > 0) {
    // Legs: a visible sink and push.
    const legs = median(
      power.map((s) => {
        // Hip height above the feet, so stepping toward or away from the camera doesn't count.
        const ys = bodies
          .slice(Math.max(0, s.frame - frames(0.6)), Math.min(n, s.frame + 4))
          .map((b) => feet(b).y - hips(b).y)
        // Middle 80% of the range: ankle points jitter, and one bad frame shouldn't count as a big sink.
        return (percentile(ys, 0.9) - percentile(ys, 0.1)) / L
      }),
    )
    metrics.push(
      metric({
        id: 'leg-drive',
        group: 'Power from the ground up',
        label: 'Legs in your power shots',
        value: legs,
        display: `≈${inches(legs)} of load and drive`,
        target: 'A visible sink and push',
        status: grade(legs, [0.06, 10], [0.03, 10]),
        feedback: (s) =>
          s === 'good'
            ? 'You sink into your legs and push up through your drives, so power starts from the ground.'
            : 'Your hips barely sink or rise during your drives, so the arm does most of the work. Load into the ground as the ball comes, then push the court away as you swing.',
      }),
    )

    // Ground-up order: hips reach peak turning speed, then shoulders, then the paddle hand.
    const hipW = angularSpeed(hipTurn)
    const shW = angularSpeed(shoulderTurn)
    const order = power.map((s) => {
      const from = Math.max(1, s.frame - frames(0.5))
      const to = Math.min(n - 1, s.frame + 2)
      let tHip = from
      let tSh = from
      for (let i = from; i <= to; i++) {
        if (Math.abs(hipW[i]) > Math.abs(hipW[tHip])) tHip = i
        if (Math.abs(shW[i]) > Math.abs(shW[tSh])) tSh = i
      }
      const turned = Math.abs(shW[tSh]) > 150 || Math.abs(hipW[tHip]) > 150
      if (!turned || tSh > s.frame + 1) return 0
      if (tHip < tSh) return 1
      return Math.abs(tHip - tSh) <= 1 ? 0.5 : 0 // hips and shoulders together
    })
    const seq = shareStatus(order)
    metrics.push(
      metric({
        id: 'sequence',
        group: 'Power from the ground up',
        label: 'Hips lead, then chest, then arm',
        value: seq.share,
        display: `${order.filter((o) => o === 1).length} of ${plural(power.length, 'power shot')} in order`,
        target: 'Most power shots',
        status: seq.status,
        feedback: (s) =>
          s === 'good'
            ? 'Your hips start the turn, your chest follows and the paddle comes last. That ground-up, cross-body wave is what makes power feel effortless.'
            : 'Your arm or shoulders start the swing with or before your hips. Let your hips start the swing and the arm follow, feeling the stretch wind across the body from the opposite hip to the paddle shoulder.',
      }),
    )

    if (turnPower.length > 0) {
      // Chest turns past hips at the end of the backswing.
      let sep: number
      if (world) {
        // On the 3D body: the most the shoulder line turns past the hip line in the half second before contact,
        // measured from how the two lines sit when ready, in the direction of the backswing.
        const readyHip = readyRotation(ctx, hipTurn)
        const offset = readyRot !== null && readyHip !== null ? wrap(readyRot - readyHip) : 0
        sep = median(
          turnPower.map((s) => {
            const away = wrap(shoulderTurn[backswingEnd(ctx, s, refRot)] - refRot)
            const dir = Math.sign(away) || 1
            let most = -90
            for (let i = Math.max(0, s.frame - frames(0.5)); i <= s.frame; i++) {
              most = Math.max(most, wrap(shoulderTurn[i] - hipTurn[i] - offset) * dir)
            }
            return most
          }),
        )
      } else {
        const sq = squareWidths(ctx)
        sep = median(
          turnPower.map((s) => {
            let end = s.frame
            for (let i = Math.max(0, s.frame - frames(0.5)); i <= s.frame; i++) {
              if (shoulderGap(bodies[i]) < shoulderGap(bodies[end])) end = i
            }
            const b = bodies[end]
            return turnFromWidth(shoulderGap(b), sq.sh) - turnFromWidth(hipGap(b), sq.hp)
          }),
        )
      }
      metrics.push(
        metric({
          id: 'chest-past-hips',
          group: 'Power from the ground up',
          label: 'Chest turns past hips',
          value: sep,
          display: `≈${Math.max(0, sep).toFixed(0)}° more than the hips`,
          target: '15° or more at the end of the backswing',
          status: grade(sep, [15, 180], [5, 180]),
          feedback: (s) =>
            s === 'good'
              ? 'Your chest winds further than your hips in the backswing, stretching the body like a spring across the trunk.'
              : 'Your chest and hips turn together, so there is little stretch to release. Turn your chest a bit further than your hips as you take the paddle back.',
        }),
      )

      // Turn rather than lean sideways at contact. Square-on, the picture shows the side lean directly;
      // from other angles it mixes in the forward lean, so those shots are read from the 3D body.
      const bend = median(
        turnPower.map((s) => {
          const b = bodies[s.frame]
          return Math.abs(world && !isFrontal(b) ? trunkLean(world[s.frame]).side : tiltFromVertical(hips(b), shoulders(b)))
        }),
      )
      metrics.push(
        metric({
          id: 'side-bend',
          group: 'Power from the ground up',
          label: 'Turn, don’t side-bend',
          value: bend,
          display: `${bend.toFixed(0)}° side lean at contact`,
          target: 'Under 15°',
          status: grade(bend, [0, 15], [0, 25]),
          feedback: (s) =>
            s === 'good'
              ? 'Your trunk stays tall as you hit, turning rather than leaning, so the hips and legs can do the work.'
              : 'You bend sideways at the waist to reach the ball. Turn rather than lean sideways, and move your feet to bring your body to the ball.',
        }),
      )

      // Body powers the drive: shoulders back to square or past it by contact.
      if (readyRot !== null) {
        const past = median(
          turnPower.map((s) => {
            const b = backswingEnd(ctx, s, readyRot)
            const away = wrap(shoulderTurn[b] - readyRot)
            const dir = -Math.sign(away) || 1
            return wrap(shoulderTurn[s.frame] - readyRot) * dir
          }),
        )
        metrics.push(
          metric({
            id: 'body-powers',
            group: 'Power from the ground up',
            label: 'Body powers the drive',
            value: past,
            display: past >= 5 ? `Shoulders ${past.toFixed(0)}° past square` : past >= -10 ? 'Shoulders near square' : 'Shoulders still turned back',
            target: 'Shoulders past square at contact',
            status: grade(past, [5, 180], [-10, 180]),
            feedback: (s) =>
              s === 'good'
                ? 'Your shoulders have turned through square by contact, so the body, not just the arm, drives the ball.'
                : 'Your shoulders are still turned back when you hit, so the arm does the work. Turn your body into the drive.',
          }),
        )
      }
    }

    // Free arm leads the turn on forehand power shots, read from the picture square-on.
    if (frontPower.length > 0) {
      const forehands = frontPower.filter((s) => {
        const b = bodies[backswingEnd(ctx, s, refRot)]
        const mid = shoulders(b).x
        const paddleSide = Math.sign(b[paddleWrist === LM.rightWrist ? LM.rightShoulder : LM.leftShoulder].x - mid)
        return Math.sign(b[paddleWrist].x - mid) === paddleSide
      })
      if (forehands.length > 0) {
        const scores = forehands.map((s) => {
          const b = bodies[backswingEnd(ctx, s, refRot)]
          const c = bodies[s.frame]
          const mid = shoulders(b).x
          const half = shoulderGap(b) / 2
          const raised = b[freeWrist].y < hips(b).y
          const inFront = raised && Math.abs(b[freeWrist].x - mid) <= half * 1.5
          const tucks = dist(c[freeWrist], shoulders(c)) < dist(b[freeWrist], shoulders(b)) - 0.1 * L
          return (inFront ? 0.5 : 0) + (tucks ? 0.5 : 0)
        })
        const arm = shareStatus(scores)
        metrics.push(
          metric({
            id: 'free-arm',
            group: 'Power from the ground up',
            label: 'Free arm leads the turn',
            value: arm.share,
            display: `${scores.filter((x) => x === 1).length} of ${plural(forehands.length, 'forehand drive')}`,
            target: 'Out in front, then pulled in',
            status: arm.status,
            feedback: (s) =>
              s === 'good'
                ? 'Your free arm reaches out in front as you load and pulls in as you hit, leading the turn across your body.'
                : 'Your free arm hangs or stays still. Reach it out in front as you load, then pull it in toward your body as you swing, so it leads the turn.',
          }),
        )
      }
    }

    // Finish the turn: rotation carries on, the paddle hand crosses the body and the hips move through.
    const finish = power.map((s: Shot) => {
      const b = backswingEnd(ctx, s, refRot)
      const after = Math.min(n - 1, s.frame + frames(0.17))
      const swingDir = Math.sign(wrap(shoulderTurn[s.frame] - shoulderTurn[b])) || 1
      const keepsTurning = wrap(shoulderTurn[after] - shoulderTurn[s.frame]) * swingDir >= 5
      const midB = hips(bodies[b]).x
      const midA = hips(bodies[after]).x
      const crosses =
        Math.sign(bodies[b][paddleWrist].x - midB) !== 0 &&
        Math.sign(bodies[after][paddleWrist].x - midA) !== Math.sign(bodies[b][paddleWrist].x - midB)
      const handDir = Math.sign(at(ctx, s.frame)[paddleWrist].x - bodies[b][paddleWrist].x) || 1
      const hipsThrough = ((midA - midB) * handDir) / L >= 0.03
      const count = [keepsTurning, crosses, hipsThrough].filter(Boolean).length
      return count === 3 ? 1 : count === 2 ? 0.5 : 0
    })
    const fin = shareStatus(finish)
    metrics.push(
      metric({
        id: 'finish-turn',
        group: 'Flow',
        label: 'Finish the turn',
        value: fin.share,
        display: `${finish.filter((x) => x === 1).length} of ${plural(power.length, 'power shot')}`,
        target: 'Turn, paddle and hips carry through',
        status: fin.status,
        feedback: (s) =>
          s === 'good'
            ? 'Your turn carries on through the ball: the shoulders keep rotating, the paddle crosses your body and your hips move through.'
            : 'Your swing stops at the ball. Let the turn carry through the ball, with the paddle finishing across your body and your weight moving onto your front foot.',
      }),
    )
  }

  // ---- Soft shots: stay compact ------------------------------------------------
  if (soft.length > 0) {
    const compact = soft.map((s) => {
      const win = shoulderTurn.slice(Math.max(0, s.frame - frames(0.4)), Math.min(n, s.frame + frames(0.2) + 1))
      // Middle 80% of the range, so single-frame tracking spikes don't count as a turn.
      const rots = win.map((r) => wrap(r - refRot))
      return percentile(rots, 0.9) - percentile(rots, 0.1) < 45 ? 1 : 0
    })
    const soft2 = shareStatus(compact)
    metrics.push(
      metric({
        id: 'soft-compact',
        group: 'Flow',
        label: 'Soft shots stay compact',
        value: soft2.share,
        display: `${compact.filter((x) => x === 1).length} of ${plural(soft.length, 'soft shot')}`,
        target: 'Little body turn on dinks and resets',
        status: soft2.status,
        feedback: (s) =>
          s === 'good'
            ? 'Your dinks and resets stay compact: a quiet trunk and a short swing from the legs and shoulder.'
            : 'You turn your body a lot on soft shots, which makes them hard to control. Keep dinks and resets compact, lifting with the legs and a short swing.',
      }),
    )
  }

  return metrics
}
