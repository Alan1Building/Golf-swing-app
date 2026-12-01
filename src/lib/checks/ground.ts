/**
 * The feet and the whole-body bow: how the body meets the ground and how it
 * loads from there.
 *
 * - Whole-body bow (side-on): as the player loads into a shot, the body forms
 *   one long, gently curved line from the heels through the hips and spine to
 *   the crown of the head, like a drawn bow. The shins and trunk lean forward
 *   together, the hips sit back over the feet and the head carries on the line
 *   of the spine. No fold at the waist, no break at the neck.
 * - Lifted inner ankle (front or behind): the inner ankle stays high over the
 *   heel when the leg takes weight, instead of rolling in and down. A camera
 *   can't see the arch itself, so we read where the ankle sits over the heel.
 * - Feet pointing ahead (3D, not yet switched on, see `ground` below): when
 *   set and waiting, the feet point roughly the way the hips face, turned out
 *   only a little, and both alike.
 * - Level hips on one leg (3D, any view): when one foot leaves the ground, the
 *   hips stay level instead of dropping toward the lifted leg.
 *
 * Where weight sits across the foot (outside edge, big toe, heel) can't be
 * measured without pressure insoles; the closest camera reads are the weight
 * along the foot (posture.ts), the heel lift on push-off (feet.ts) and the
 * ankle check here. Ranges are starting points to tune on real footage.
 */
import { hips, median, mid, percentile, shoulders, type Body } from '../body'
import { bodyAxes } from '../body3d'
import type { Check, CheckContext } from '../movement'
import { LM } from '../pose'
import { facing, forwardTilt, frames, grade, inView, isFrontal, isSideOn, metric, viewAllowed, worse } from './helpers'

// ---------------------------------------------------------------------------
// Whole-body bow

export type BowRead = {
  /** Forward lean of the shins, average of both legs, in degrees. */
  shin: number
  /** Forward lean of the trunk, hips to shoulders, in degrees. */
  trunk: number
  /** Forward lean of the neck, shoulders to ears, in degrees. */
  neck: number
  /** 0 to 1: how close this frame is to one unbroken bow. */
  score: number
  /** The part that breaks the line most, when the bow isn't whole. */
  miss: 'upright' | 'fold' | 'head' | null
}

/** Shins and trunk this close (degrees) lean as one line. */
const BOW_MATCH = 12
/** The trunk must lean at least this far forward to be loaded. */
const BOW_MIN_LEAN = 10

/**
 * Reads the bow on one side-on frame. Each of three parts scores 1 (in line),
 * 0.5 (close) or 0: the trunk leans forward enough to be loaded, the trunk and
 * shins lean together, and the head carries on the trunk's line (looking a
 * little up at the ball is fine, poking forward past it is not).
 */
export function bowRead(b: Body): BowRead {
  const f = facing(b)
  const shin = (forwardTilt(b[LM.leftAnkle], b[LM.leftKnee], f) + forwardTilt(b[LM.rightAnkle], b[LM.rightKnee], f)) / 2
  const trunk = forwardTilt(hips(b), shoulders(b), f)
  const neck = forwardTilt(shoulders(b), mid(b[LM.leftEar], b[LM.rightEar]), f)
  const lean = trunk >= BOW_MIN_LEAN ? 1 : trunk >= BOW_MIN_LEAN / 2 ? 0.5 : 0
  const gap = Math.abs(trunk - shin)
  const match = gap <= BOW_MATCH ? 1 : gap <= BOW_MATCH * 1.75 ? 0.5 : 0
  // Neck against trunk. The ear points sit a little ahead of the shoulder
  // joints even on a well-carried head, so up to 22° further forward still
  // carries the line; beyond 35° the head pokes out. Up to 30° more upright
  // is just eyes up on the ball.
  const head = neck - trunk
  const carry = head <= 22 && head >= -30 ? 1 : head <= 35 && head >= -42 ? 0.5 : 0
  const score = (lean + match + carry) / 3
  const parts: [BowRead['miss'], number][] = [
    ['upright', lean],
    [trunk > shin ? 'fold' : 'upright', match],
    ['head', carry],
  ]
  const worst = parts.reduce((a, c) => (c[1] < a[1] ? c : a))
  return { shin, trunk, neck, score, miss: score >= 1 ? null : worst[0] }
}

/** Frames where the player loads into a shot: from a third of a second before contact to just before it. */
function loadingFrames(ctx: CheckContext): number[] {
  const out: number[] = []
  for (const s of ctx.shots) for (let i = Math.max(0, s.frame - frames(0.35)); i <= s.frame - frames(0.05); i++) out.push(i)
  return out
}

export const wholeBodyBow: Check = (ctx) => {
  // Side-view clips only. A player who turns sideways for a moment in a clip
  // filmed from behind is seen from above and at a slant, which bends the
  // leans (and which way they face) too much to judge one line.
  if (ctx.view !== 'side') return []
  let sample = inView(ctx, loadingFrames(ctx).map((i) => ctx.bodies[i]), isSideOn, 8)
  let when = 'as you load into shots'
  if (sample.length < 8 && ctx.hasReady) {
    sample = inView(ctx, ctx.ready, isSideOn, 10)
    when = 'while set and waiting'
  }
  if (sample.length < 8) return []
  const reads = sample.map(bowRead)
  const whole = reads.filter((r) => r.score >= 5 / 6).length / reads.length
  const misses = reads.filter((r) => r.miss).map((r) => r.miss!)
  const count = (k: BowRead['miss']) => misses.filter((m) => m === k).length
  const variant = (['fold', 'head', 'upright'] as const).reduce((a, c) => (count(c) > count(a) ? c : a), 'upright' as const)
  const status = grade(whole, [0.6, 1], [0.35, 1])
  return [
    metric({
      id: 'whole-body-bow',
      group: 'Posture',
      label: 'Whole-body bow',
      value: whole,
      display: `One long line ${when} ${Math.round(whole * 100)}% of the time`,
      target: 'Most of the time: shins and trunk lean together, head on the line',
      status,
      variant,
      feedback: (s) =>
        s === 'good'
          ? 'As you load, your shins, hips, spine and head make one long, curved line, like a drawn bow, so the whole back of your body is ready to fire.'
          : variant === 'fold'
            ? 'As you load, you fold at the waist and the line breaks in the middle. Let your shins and trunk lean forward together, hips back over your heels, so you load as one long bow.'
            : variant === 'head'
              ? 'Your legs and trunk make a good line, but your head pokes forward and breaks it at the neck. Let your head ride on the end of your spine.'
              : 'You stay tall as you load, so the bow never draws. Sit your hips back and let your shins and trunk tilt forward together.',
    }),
  ]
}

// ---------------------------------------------------------------------------
// Lifted inner ankle

/**
 * How far the ankle sits inside the heel, toward the other foot, in torso
 * lengths. Positive is the inner ankle rolling in and down. From the front or
 * behind, a stacked ankle sits straight above the heel.
 */
export function ankleRollIn(b: Body, ankle: number, heel: number, L: number): number {
  const out = Math.sign(b[ankle].x - hips(b).x) || 1
  return ((b[heel].x - b[ankle].x) * out) / L
}

/** Below this size (torso as a share of the picture's height) the heel and ankle are a few pixels apart. */
export const MIN_ANKLE_TORSO = 0.12

/** A foot is planted when its ankle is about as low as the lower of the two. */
function planted(b: Body, ankle: number, L: number): boolean {
  return b[ankle].y >= Math.max(b[LM.leftAnkle].y, b[LM.rightAnkle].y) - 0.08 * L
}

/** Inner-ankle roll of the planted feet in one frame (front or behind), or NaN. */
export function frameRollIn(b: Body, L: number): number {
  const rolls: number[] = []
  if (planted(b, LM.leftAnkle, L)) rolls.push(ankleRollIn(b, LM.leftAnkle, LM.leftHeel, L))
  if (planted(b, LM.rightAnkle, L)) rolls.push(ankleRollIn(b, LM.rightAnkle, LM.rightHeel, L))
  return rolls.length ? Math.max(...rolls) : NaN
}

export const innerAnkle: Check = (ctx) => {
  const { bodies, n, L, shots, hipSpeed } = ctx
  if (!viewAllowed(ctx, 'front-back')) return []
  // Too far away to see the gap between heel and ankle.
  if (L < MIN_ANKLE_TORSO) return []
  const loaded: Body[] = shots.flatMap((s) => bodies.slice(Math.max(0, s.frame - 8), s.frame + 1))
  for (let i = 0; i < n; i++) if (hipSpeed[i] > 1) loaded.push(bodies[i])
  const sample = inView(ctx, loaded.length >= 8 ? loaded : ctx.ready, isFrontal, 8)
  const rolls = sample.map((b) => frameRollIn(b, L)).filter(Number.isFinite)
  if (rolls.length < 8) return []
  const roll = median(rolls)
  return [
    metric({
      id: 'inner-ankle',
      group: 'Base and feet',
      label: 'Lifted inner ankle',
      value: roll,
      display: roll > 0.02 ? 'Inner ankle rolls in when loaded' : 'Ankles stacked over the heels',
      target: 'Ankle over the heel when the leg takes weight',
      status: grade(roll, [-1, 0.03], [-1, 0.06]),
      feedback: (s) =>
        s === 'good'
          ? 'Your ankles stay stacked over your heels when you load, so the inner ankle stays lifted and the foot stays springy.'
          : 'Your inner ankle rolls in and down when your leg takes weight. Keep the inner ankle lifted and feel the outside of the foot and the big toe both on the court.',
    }),
  ]
}

// ---------------------------------------------------------------------------
// Feet pointing ahead

/**
 * How far one foot turns out from the way the hips face, in degrees, on the
 * 3D body. Negative is turned in.
 */
export function toeOut(w: Body, heel: number, toe: number, left: boolean): number {
  const { side, forward } = bodyAxes(w)
  const v = { x: w[toe].x - w[heel].x, z: w[toe].z - w[heel].z }
  const fwd = v.x * forward.x + v.z * forward.z
  // Out is toward the player's left for the left foot, right for the right.
  const out = (v.x * side.x + v.z * side.z) * (left ? 1 : -1)
  return (Math.atan2(out, fwd) * 180) / Math.PI
}

/** Most a still foot's angle may wander (middle half of frames, degrees) for the read to count. */
export const FOOT_SPREAD = 20

export const footAngle: Check = (ctx) => {
  const { world } = ctx
  if (!world || !ctx.hasReady) return []
  const both = ctx.readyFrames.map((i) => ({
    l: toeOut(world[i], LM.leftHeel, LM.leftFootIndex, true),
    r: toeOut(world[i], LM.rightHeel, LM.rightFootIndex, false),
  }))
  // Feet pointing backward are misreads, not stances.
  const ok = both.filter((p) => Math.abs(p.l) < 75 && Math.abs(p.r) < 75)
  if (ok.length < 10) return []
  // The foot points are the shakiest the tracker gives. If a still foot's
  // angle swings around from frame to frame, the camera can't see the feet
  // well enough (usually too far away or too high), so say nothing.
  const spread = (xs: number[]) => percentile(xs, 0.75) - percentile(xs, 0.25)
  if (spread(ok.map((p) => p.l)) > FOOT_SPREAD || spread(ok.map((p) => p.r)) > FOOT_SPREAD) return []
  const l = median(ok.map((p) => p.l))
  const r = median(ok.map((p) => p.r))
  const angle = (l + r) / 2
  const uneven = Math.abs(l - r)
  const status = worse(grade(angle, [-3, 18], [-8, 28]), grade(uneven, [0, 15], [0, 25]))
  const variant = angle > 18 ? 'out' : angle < -3 ? 'in' : uneven > 15 ? 'uneven' : 'out'
  return [
    metric({
      id: 'foot-angle',
      group: 'Base and feet',
      label: 'Feet pointing ahead',
      value: angle,
      display: `Feet turned ${angle >= 0 ? 'out' : 'in'} ≈${Math.abs(angle).toFixed(0)}°${uneven > 15 ? `, one ${uneven.toFixed(0)}° more than the other` : ''}`,
      target: 'Up to 18° out, both feet alike',
      status,
      variant,
      feedback: (s) =>
        s === 'good'
          ? 'Your feet point nearly the way you face, both alike, so each push goes straight through the foot.'
          : variant === 'in'
            ? 'Your toes point in while you wait. Let your feet point ahead, the way your hips face.'
            : variant === 'uneven'
              ? 'One foot turns out much further than the other while you wait. Set both feet pointing ahead the same way.'
              : 'Your feet turn out a long way while you wait. Point them more ahead, the way your hips face, so you push through the whole foot.',
    }),
  ]
}

// ---------------------------------------------------------------------------
// Level hips on one leg

type V = { x: number; y: number; z: number }
const dot3 = (a: V, b: V) => a.x * b.x + a.y * b.y + a.z * b.z

/**
 * Which way is up for this clip's 3D bodies. The pose model's axes follow the
 * camera, so a camera tipped down at the court tips its "up" too, and a foot
 * further from the camera would look lifted. Over a clip the feet sit below
 * the hips on average, so up is taken as the typical direction from the feet
 * to the hips (the 3D origin).
 */
export function clipUp(world: Body[]): V {
  const feet = world.map((w) => mid(w[LM.leftAnkle], w[LM.rightAnkle]))
  const v = { x: -median(feet.map((p) => p.x)), y: -median(feet.map((p) => p.y)), z: -median(feet.map((p) => p.z)) }
  const l = Math.hypot(v.x, v.y, v.z) || 1
  return { x: v.x / l, y: v.y / l, z: v.z / l }
}

/** Hip line tilt on the 3D body, in degrees: positive when the left hip sits lower than the right. */
export function hipTilt(w: Body, up: V): number {
  const d = { x: w[LM.leftHip].x - w[LM.rightHip].x, y: w[LM.leftHip].y - w[LM.rightHip].y, z: w[LM.leftHip].z - w[LM.rightHip].z }
  const rise = dot3(d, up)
  const across = Math.sqrt(Math.max(1e-9, dot3(d, d) - rise * rise))
  return (Math.atan2(-rise, across) * 180) / Math.PI
}

/**
 * Hip drop toward the lifted leg for each frame of a clip's 3D bodies, in
 * degrees, NaN where both feet are down. Positive is the free side's hip
 * sitting lower than the standing side's.
 *
 * Measured against the player's own body rather than a fixed level, because
 * the 3D skeleton can sit tilted by a few degrees for the whole clip
 * (perspective near the edge of the picture): a foot is lifted when it rises
 * 6 cm above where that foot usually rests while the other stays down, and
 * the drop is the hip tilt then, against the typical tilt with both feet down.
 */
export function hipDrops(world: Body[]): number[] {
  const up = clipUp(world)
  const lh = world.map((w) => dot3(w[LM.leftAnkle], up))
  const rh = world.map((w) => dot3(w[LM.rightAnkle], up))
  const lBase = percentile(lh, 0.2)
  const rBase = percentile(rh, 0.2)
  const tilts = world.map((w) => hipTilt(w, up))
  const state = world.map((_, i) => {
    const l = lh[i] - lBase
    const r = rh[i] - rBase
    if (l > 0.06 && r < 0.03) return 'left'
    if (r > 0.06 && l < 0.03) return 'right'
    return l < 0.03 && r < 0.03 ? 'down' : 'between'
  })
  const level = median(tilts.filter((_, i) => state[i] === 'down'))
  if (!Number.isFinite(level)) return world.map(() => NaN)
  return tilts.map((t, i) => (state[i] === 'left' ? t - level : state[i] === 'right' ? level - t : NaN))
}

export const levelHips: Check = (ctx) => {
  const { world } = ctx
  if (!world) return []
  const drops = hipDrops(world).filter(Number.isFinite)
  if (drops.length < 12) return []
  const drop = median(drops)
  return [
    metric({
      id: 'level-hips',
      group: 'Base and feet',
      label: 'Level hips on one leg',
      value: drop,
      display: drop > 2 ? `Hip drops ≈${drop.toFixed(0)}° on one leg` : 'Hips level on one leg',
      target: 'Within 5° of level',
      status: grade(drop, [-90, 5], [-90, 9]),
      feedback: (s) =>
        s === 'good'
          ? 'When one foot leaves the court, your hips stay level over the standing leg, so you stay balanced through every step.'
          : 'When one foot leaves the court, your hip drops toward it. Stand tall through the standing leg and keep your hips level, as if they rest on a shelf.',
    }),
  ]
}

// ---------------------------------------------------------------------------
// Rooted: one per-shot score for highlight reels

/**
 * How rooted and connected the body was as it loaded into one shot, 0 to 1,
 * or null when the frames can't show it: on side-on frames, the whole-body
 * bow; from the front or behind, ankles stacked over the heels. Used by the
 * highlight reel to favour moments that grow from the ground.
 */
export type Rooted = { score: number; kind: 'bow' | 'ankle' }

export function rootedScore(bodies: Body[], L: number): Rooted | null {
  const side = bodies.filter(isSideOn)
  if (side.length >= 4 && side.length >= bodies.length * 0.6) return { score: median(side.map((b) => bowRead(b).score)), kind: 'bow' }
  const front = bodies.filter(isFrontal)
  if (front.length >= 4 && L >= MIN_ANKLE_TORSO) {
    const roll = median(front.map((b) => frameRollIn(b, L)))
    if (Number.isFinite(roll)) return { score: Math.max(0, Math.min(1, 1 - roll / 0.08)), kind: 'ankle' }
  }
  return null
}

/**
 * The checks that run. Feet pointing ahead is left out for now: on our test
 * footage (filmed from behind the baseline and side-on at a distance) the 3D
 * foot points gave angles that disagreed with what the video shows by 15° to
 * 40°, so a reading would mislead. It comes back once tested on footage from
 * a low camera close to the feet.
 */
export const ground: Check[] = [wholeBodyBow, innerAnkle, levelHips]
