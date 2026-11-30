/**
 * Swing measurements from tracked body landmarks.
 *
 * Everything here works on 2D landmarks from a single phone camera, so the
 * numbers are estimates. Distances are expressed relative to the golfer's
 * torso length (shoulders to hips) so they don't depend on how far away the
 * camera was.
 */
import { ANALYSIS_FPS, LM, type Point, type PoseFrame } from './pose'

export type View = 'face-on' | 'down-the-line'
export type Handed = 'right' | 'left'
export type Status = 'good' | 'ok' | 'work'
export type PhaseName = 'address' | 'top' | 'impact' | 'finish'
export type Phases = Record<PhaseName, number> // frame indices

export type Metric = {
  id: string
  label: string
  value: number
  display: string
  target: string
  status: Status
  feedback: string
}

export type SwingReport = {
  view: View
  handed: Handed
  autoView: View
  autoHanded: Handed
  phases: Phases
  times: Record<PhaseName, number>
  metrics: Metric[]
  /** The most useful thing to work on, if anything stands out. */
  focus: Metric | null
  warnings: string[]
}

export type ReportOptions = { view?: View; handed?: Handed }

/** Rough adult torso length (top of shoulders to hip joints), for showing inches. */
const TORSO_INCHES = 20

// ---------------------------------------------------------------------------
// Geometry helpers

type P = { x: number; y: number }

export const mid = (a: P, b: P): P => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
export const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y)
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const deg = (rad: number) => (rad * 180) / Math.PI

/** Interior angle at b formed by a-b-c, in degrees (0 to 180). */
export function jointAngle(a: P, b: P, c: P): number {
  const v1 = { x: a.x - b.x, y: a.y - b.y }
  const v2 = { x: c.x - b.x, y: c.y - b.y }
  const cos = (v1.x * v2.x + v1.y * v2.y) / (Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y) || 1)
  return deg(Math.acos(clamp(cos, -1, 1)))
}

/**
 * Tilt of the line from `bottom` to `top` away from vertical, in degrees.
 * Positive when the top is further along +x than the bottom.
 */
export function tiltFromVertical(bottom: P, top: P): number {
  return deg(Math.atan2(top.x - bottom.x, bottom.y - top.y))
}

/** Rotation estimate from how much a body width shrinks when seen face-on. */
export function turnFromWidth(widthNow: number, widthAtAddress: number): number {
  if (widthAtAddress <= 0) return 0
  return deg(Math.acos(clamp(widthNow / widthAtAddress, 0, 1)))
}

// ---------------------------------------------------------------------------
// Landmark clean-up

type Body = P[] // landmarks scaled so x and y share units (video heights)

/**
 * Fills frames where no golfer was found by interpolating between neighbours,
 * scales x by the video's aspect ratio, and lightly smooths jitter.
 */
export function prepareFrames(frames: PoseFrame[], aspect: number): Body[] | null {
  const n = frames.length
  const known = frames.map((f, i) => (f.landmarks ? i : -1)).filter((i) => i >= 0)
  if (known.length < Math.max(8, n * 0.5)) return null

  const raw: Body[] = []
  for (let i = 0; i < n; i++) {
    const lm = frames[i].landmarks
    if (lm) {
      raw.push(lm.map((p) => ({ x: p.x * aspect, y: p.y })))
      continue
    }
    const prev = [...known].reverse().find((k) => k < i)
    const next = known.find((k) => k > i)
    const a = prev !== undefined ? frames[prev].landmarks! : frames[next!].landmarks!
    const b = next !== undefined ? frames[next].landmarks! : a
    const t = prev !== undefined && next !== undefined ? (i - prev) / (next - prev) : 0
    raw.push(a.map((p, k) => ({ x: (p.x + (b[k].x - p.x) * t) * aspect, y: p.y + (b[k].y - p.y) * t })))
  }

  // Centered 3-frame average: removes jitter without blurring the fast downswing much.
  return raw.map((body, i) =>
    body.map((_, k) => {
      let sx = 0
      let sy = 0
      let c = 0
      for (let j = Math.max(0, i - 1); j <= Math.min(n - 1, i + 1); j++) {
        sx += raw[j][k].x
        sy += raw[j][k].y
        c++
      }
      return { x: sx / c, y: sy / c }
    }),
  )
}

const hands = (b: Body) => mid(b[LM.leftWrist], b[LM.rightWrist])
const shoulders = (b: Body) => mid(b[LM.leftShoulder], b[LM.rightShoulder])
const hips = (b: Body) => mid(b[LM.leftHip], b[LM.rightHip])
const torso = (b: Body) => dist(shoulders(b), hips(b))

// ---------------------------------------------------------------------------
// Key positions

/**
 * Finds address, top of backswing, impact and finish.
 *
 * Anchored on the fastest hand movement in the clip (the downswing): the top
 * is the highest hand position before it, impact the lowest hand position
 * just after the top, address the last still moment with the hands low before
 * the backswing, and finish where the hands settle high after impact.
 */
export type PhaseResult = { phases: Phases; addressFound: boolean }

export function detectPhases(bodies: Body[]): PhaseResult | null {
  const n = bodies.length
  if (n < 10) return null
  const L = median(bodies.map(torso)) || 1
  const h = bodies.map(hands)
  const speed = h.map((p, i) => (i === 0 ? 0 : dist(p, h[i - 1]) / L))

  // Fastest hands, ignoring the clip's edges.
  let peak = 2
  for (let i = 2; i < n - 2; i++) if (speed[i] > speed[peak]) peak = i
  if (speed[peak] < 0.08) return null // no real swing in this clip

  const maxBack = Math.round(ANALYSIS_FPS * 3)
  let top = peak
  for (let i = peak; i >= Math.max(0, peak - maxBack); i--) if (h[i].y < h[top].y) top = i

  // Provisional impact: lowest hands shortly after the top.
  const impactEnd = Math.min(n - 1, peak + Math.round(ANALYSIS_FPS * 0.35))
  let low = top
  for (let i = top; i <= impactEnd; i++) if (h[i].y > h[low].y) low = i
  if (low <= top) return null

  // Address: walk back from the top until the hands are back near that low
  // point, then on to the last still frame.
  const range = h[low].y - h[top].y
  const still = 0.012
  let address = -1
  for (let i = top; i >= 0; i--) {
    if (h[i].y >= h[low].y - range * 0.15) {
      address = i
      break
    }
  }
  if (address > 0) {
    for (let i = address; i >= 1; i--) {
      if (speed[i] < still && speed[i - 1] < still) {
        address = i
        break
      }
      if (h[i].y < h[low].y - range * 0.3) break // hands lifted again: an earlier waggle
      address = i
    }
  }
  const addressFound = address >= 0 && speed[Math.max(1, address)] < 0.04
  if (address < 0) address = 0

  // Impact: hands return closest to where they were at address. Without a
  // real address, fall back to the lowest hand position.
  let impact = low
  if (addressFound) {
    let best = Infinity
    for (let i = top + 1; i <= impactEnd; i++) {
      const d = dist(h[i], h[address])
      if (d < best) {
        best = d
        impact = i
      }
    }
  }

  // Finish: hands highest after impact, then wait for them to settle.
  const finishWindow = Math.min(n - 1, impact + Math.round(ANALYSIS_FPS * 1.5))
  let finish = impact
  for (let i = impact; i <= finishWindow; i++) if (h[i].y < h[finish].y) finish = i
  for (let i = finish; i <= Math.min(n - 1, finish + ANALYSIS_FPS); i++) {
    finish = i
    if (speed[i] < still) break
  }

  if (!(address <= top && top < impact && impact <= finish)) return null
  return { phases: { address, top, impact, finish }, addressFound }
}

// ---------------------------------------------------------------------------
// Camera view and handedness

/** Shoulder width as seen by the camera, relative to torso length. */
export function shoulderWidthRatio(b: Body): number {
  return Math.abs(b[LM.leftShoulder].x - b[LM.rightShoulder].x) / (torso(b) || 1)
}

export function detectView(address: Body): View {
  return shoulderWidthRatio(address) > 0.45 ? 'face-on' : 'down-the-line'
}

/** True when the camera is clearly off square (between face-on and down-the-line). */
export function isAngled(address: Body, view: View): boolean {
  const r = shoulderWidthRatio(address)
  return view === 'face-on' ? r < 0.65 : r > 0.3
}

export function detectHanded(bodies: Body[], phases: Phases, view: View): Handed {
  const a = bodies[phases.address]
  if (view === 'face-on') {
    // A right-handed golfer facing the camera takes the hands to the viewer's left.
    const dx = hands(bodies[phases.top]).x - hands(a).x
    return dx <= 0 ? 'right' : 'left'
  }
  // Filmed from behind the hands, a right-hander faces the viewer's right.
  const facing = a[LM.nose].x - shoulders(a).x
  return facing >= 0 ? 'right' : 'left'
}

// ---------------------------------------------------------------------------
// Rules

function grade(value: number, good: [number, number], ok: [number, number]): Status {
  if (value >= good[0] && value <= good[1]) return 'good'
  if (value >= ok[0] && value <= ok[1]) return 'ok'
  return 'work'
}

const inches = (fractionOfTorso: number) => Math.abs(fractionOfTorso * TORSO_INCHES)
const fmtIn = (fractionOfTorso: number) => `${inches(fractionOfTorso).toFixed(1)} in`

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b)
  return s.length ? s[Math.floor(s.length / 2)] : 0
}

export function buildReport(frames: PoseFrame[], aspect: number, opts: ReportOptions = {}): SwingReport | null {
  const bodies = prepareFrames(frames, aspect)
  if (!bodies) return null
  const detected = detectPhases(bodies)
  if (!detected) return null
  const { phases, addressFound } = detected
  const warnings: string[] = []
  if (!addressFound) {
    warnings.push(
      'This clip starts after your swing began, so measurements that compare to your setup (tempo, sway, turn, posture) are left out. Start recording before you take the club back.',
    )
  }

  const A = bodies[phases.address]
  const T = bodies[phases.top]
  const I = bodies[phases.impact]
  // Shoulders face the camera similarly at address and impact; use impact if address is missing.
  const autoView = detectView(addressFound ? A : I)
  const view = opts.view ?? autoView
  const autoHanded = detectHanded(bodies, phases, view)
  const handed = opts.handed ?? autoHanded
  // +1 when "toward the target" (face-on) or "toward the ball" (down-the-line) is +x on screen.
  const dir = handed === 'right' ? 1 : -1
  const angled = addressFound && isAngled(A, view)
  if (angled) {
    warnings.push(
      view === 'face-on'
        ? 'The camera looks angled rather than straight face-on, so turn measurements are left out and others are less precise. Film facing your chest.'
        : 'The camera looks angled rather than straight down-the-line, so these numbers are less precise. Film from directly behind your hands, pointing at the target.',
    )
  }
  const L = torso(A) || 1
  const lead = handed === 'right'
    ? { shoulder: LM.leftShoulder, elbow: LM.leftElbow, wrist: LM.leftWrist }
    : { shoulder: LM.rightShoulder, elbow: LM.rightElbow, wrist: LM.rightWrist }
  const trail = handed === 'right'
    ? { hip: LM.rightHip, knee: LM.rightKnee, ankle: LM.rightAnkle }
    : { hip: LM.leftHip, knee: LM.leftKnee, ankle: LM.leftAnkle }

  const metrics: Metric[] = []

  // Tempo: backswing time ÷ downswing time. A ratio, so slow-motion video doesn't change it.
  const back = phases.top - phases.address
  const down = phases.impact - phases.top
  const tempo = back / Math.max(1, down)
  {
    const status = grade(tempo, [2.5, 3.5], [2, 4.2])
    metrics.push({
      id: 'tempo',
      label: 'Tempo',
      value: tempo,
      display: `${tempo.toFixed(1)} : 1`,
      target: 'About 3 : 1',
      status,
      feedback:
        status === 'good'
          ? 'Smooth rhythm: your backswing takes about three times as long as your downswing, like most good players.'
          : tempo < 2.5
            ? 'Your backswing is quick compared with your downswing. Try a slower, fuller backswing and let the downswing do the work.'
            : 'Your downswing is slow compared with your backswing. Keep the backswing smooth, then commit and accelerate through the ball.',
    })
  }

  // Head movement from address to impact.
  const headAt = (b: Body) => b[LM.nose]
  const headDx = (headAt(I).x - headAt(A).x) / L
  const headDy = (headAt(I).y - headAt(A).y) / L // + is down
  if (view === 'face-on') {
    const toward = headDx * dir
    const status = toward <= 0.1 && toward >= -0.25 ? (toward <= 0.05 ? 'good' : 'ok') : 'work'
    metrics.push({
      id: 'head-sway',
      label: 'Head sway at impact',
      value: toward,
      display: `${fmtIn(toward)} ${toward >= 0 ? 'toward' : 'away from'} target`,
      target: 'Level with or behind address',
      status,
      feedback:
        toward > 0.1
          ? 'Your head drifts toward the target before impact, which can cause thin and pulled shots. Keep your head behind the ball until after contact.'
          : toward < -0.25
            ? 'Your head moves well back from where it started. A little is fine, but this much makes solid contact harder.'
            : 'Your head stays steady and behind the ball through impact.',
    })
  }
  {
    const status = grade(Math.abs(headDy), [0, 0.08], [0, 0.15])
    metrics.push({
      id: 'head-height',
      label: 'Head height change',
      value: headDy,
      display: `${fmtIn(headDy)} ${headDy >= 0 ? 'lower' : 'higher'}`,
      target: 'Under 1.5 in',
      status,
      feedback:
        status === 'good'
          ? 'You keep your height through the swing.'
          : headDy > 0
            ? 'You dip down toward the ball on the way through, which can lead to fat shots. Try to keep your chest height steady.'
            : 'You rise up through impact, which can lead to thin or topped shots. Stay in your posture until the ball is gone.',
    })
  }

  // Lead arm at the top. Only face-on: from behind, the arm is foreshortened.
  if (view === 'face-on') {
    const angle = jointAngle(T[lead.shoulder], T[lead.elbow], T[lead.wrist])
    const status = grade(angle, [155, 180], [140, 180])
    metrics.push({
      id: 'lead-arm',
      label: 'Lead arm at top',
      value: angle,
      display: `${angle.toFixed(0)}°`,
      target: '155° or straighter',
      status,
      feedback:
        status === 'good'
          ? 'Your lead arm stays long at the top, which keeps your swing wide.'
          : 'Your lead arm bends a lot at the top. A straighter (not stiff) lead arm gives a wider arc and more consistent contact.',
    })
  }

  if (view === 'face-on') {
    const sw = (b: Body) => Math.abs(b[LM.leftShoulder].x - b[LM.rightShoulder].x)
    const hw = (b: Body) => Math.abs(b[LM.leftHip].x - b[LM.rightHip].x)
    const shoulderTurn = turnFromWidth(sw(T), sw(A))
    const hipTurn = turnFromWidth(hw(T), hw(A))
    {
      const status = grade(shoulderTurn, [75, 90], [60, 90])
      metrics.push({
        id: 'shoulder-turn',
        label: 'Shoulder turn at top',
        value: shoulderTurn,
        display: `≈${shoulderTurn.toFixed(0)}°`,
        target: '75° to 90°',
        status,
        feedback:
          status === 'good'
            ? 'You make a full shoulder turn.'
            : 'Your shoulders could turn further. Try turning your back to the target at the top rather than lifting your arms.',
      })
    }
    {
      const status = grade(hipTurn, [30, 55], [20, 65])
      metrics.push({
        id: 'hip-turn',
        label: 'Hip turn at top',
        value: hipTurn,
        display: `≈${hipTurn.toFixed(0)}°`,
        target: '30° to 55°',
        status,
        feedback:
          status === 'good'
            ? 'Your hips turn about the right amount, leaving room to coil your upper body against them.'
            : hipTurn < 30
              ? 'Your hips barely turn. Letting them rotate a bit more makes a full shoulder turn easier on your back.'
              : 'Your hips turn a lot, which reduces the coil between hips and shoulders. Try keeping your trail knee flexed to resist a little.',
      })
    }
    {
      const xf = shoulderTurn - hipTurn
      const status = grade(xf, [30, 60], [20, 70])
      metrics.push({
        id: 'x-factor',
        label: 'Shoulders vs hips (X-factor)',
        value: xf,
        display: `≈${xf.toFixed(0)}°`,
        target: '30° to 60°',
        status,
        feedback:
          status === 'good'
            ? 'Good coil: your shoulders turn well past your hips, which stores power.'
            : 'Your shoulders and hips turn by similar amounts, so you store less power. Turn the shoulders more while the hips resist.',
      })
    }
    {
      const sway = ((hips(T).x - hips(A).x) / L) * -dir // + = away from target
      const status = grade(sway, [-0.05, 0.1], [-0.1, 0.18])
      metrics.push({
        id: 'hip-sway',
        label: 'Hip sway in backswing',
        value: sway,
        display: `${fmtIn(sway)} ${sway >= 0 ? 'away from' : 'toward'} target`,
        target: 'Under 2 in',
        status,
        feedback:
          status === 'good'
            ? 'Your hips turn in place instead of sliding back.'
            : sway > 0
              ? 'Your hips slide away from the target in the backswing. Feel your trail hip turn behind you rather than drift sideways.'
              : 'Your hips move toward the target in the backswing (a reverse pivot). Let your weight load into your trail side.',
      })
    }
    {
      const shift = ((hips(I).x - hips(A).x) / L) * dir // + = toward target
      const status = grade(shift, [0.05, 0.3], [0, 0.4])
      metrics.push({
        id: 'hip-shift',
        label: 'Hip shift at impact',
        value: shift,
        display: `${fmtIn(shift)} ${shift >= 0 ? 'toward' : 'away from'} target`,
        target: '1 to 6 in toward target',
        status,
        feedback:
          status === 'good'
            ? 'Your hips move toward the target into impact, so your weight gets to your lead side.'
            : shift < 0.05
              ? 'Your hips hang back at impact. Start the downswing by shifting your weight onto your lead foot.'
              : 'Your hips slide a long way toward the target. Turn through rather than slide.',
      })
    }
    {
      const tilt = tiltFromVertical(hips(I), shoulders(I)) * -dir // + = upper body away from target
      const status = grade(tilt, [10, 30], [5, 38])
      metrics.push({
        id: 'spine-tilt',
        label: 'Spine tilt at impact',
        value: tilt,
        display: `${tilt.toFixed(0)}° ${tilt >= 0 ? 'away from' : 'toward'} target`,
        target: '10° to 30° away from target',
        status,
        feedback:
          status === 'good'
            ? 'Your upper body stays behind the ball at impact.'
            : tilt < 10
              ? 'Your upper body is level or ahead of the ball at impact. Keep your trail shoulder lower and your head behind the ball.'
              : 'You lean back a lot at impact, which can cause fat or thin shots. Get your hips moving toward the target.',
      })
    }
  } else {
    const bendAt = (b: Body) => tiltFromVertical(hips(b), shoulders(b)) * dir // + = bent toward the ball
    const bendA = bendAt(A)
    const bendI = bendAt(I)
    {
      const status = grade(bendA, [25, 45], [18, 52])
      metrics.push({
        id: 'posture',
        label: 'Spine angle at address',
        value: bendA,
        display: `${bendA.toFixed(0)}°`,
        target: '25° to 45° forward',
        status,
        feedback:
          status === 'good'
            ? 'Athletic posture: you bend forward from the hips by a good amount.'
            : bendA < 25
              ? 'You stand quite upright at address. Push your hips back and tilt forward from the hips so your arms hang under your shoulders.'
              : 'You bend over a lot at address. Stand a little taller so you can turn freely.',
      })
    }
    {
      const change = bendA - bendI // + = stood up
      const status = grade(change, [-5, 6], [-10, 11])
      metrics.push({
        id: 'early-extension',
        label: 'Posture kept through impact',
        value: change,
        display: `${Math.abs(change).toFixed(0)}° ${change >= 0 ? 'more upright' : 'more bent'}`,
        target: 'Within 6°',
        status,
        feedback:
          status === 'good'
            ? 'You keep your spine angle through impact.'
            : change > 0
              ? 'You stand up through impact (early extension), which can cause blocks and hooks. Keep your chest down and your backside back until after the ball.'
              : 'You bend further over through impact. Try to keep the same posture you set up with.',
      })
    }
    {
      const thrust = ((hips(I).x - hips(A).x) / L) * dir // + = hips moved toward the ball
      const status = grade(thrust, [-0.15, 0.06], [-0.25, 0.12])
      metrics.push({
        id: 'hip-thrust',
        label: 'Hips toward the ball at impact',
        value: thrust,
        display: `${fmtIn(thrust)} ${thrust >= 0 ? 'toward' : 'away from'} ball`,
        target: 'Under 1 in toward the ball',
        status,
        feedback:
          status === 'good'
            ? 'Your hips stay back, giving your arms room to swing through.'
            : 'Your hips move toward the ball in the downswing, crowding your arms. Feel your backside stay against an imaginary wall behind you.',
      })
    }
    {
      const knee = jointAngle(A[trail.hip], A[trail.knee], A[trail.ankle])
      const status = grade(knee, [145, 170], [135, 175])
      metrics.push({
        id: 'knee-flex',
        label: 'Knee flex at address',
        value: knee,
        display: `${(180 - knee).toFixed(0)}° of flex`,
        target: '10° to 35° of flex',
        status,
        feedback:
          status === 'good'
            ? 'Your knees are softly flexed and ready to move.'
            : knee > 170
              ? 'Your legs are nearly straight at address. Add a little knee flex to stay balanced and athletic.'
              : 'You squat quite a lot at address. Straighten your legs slightly and bend more from the hips.',
      })
    }
  }

  const times = {
    address: phases.address / ANALYSIS_FPS,
    top: phases.top / ANALYSIS_FPS,
    impact: phases.impact / ANALYSIS_FPS,
    finish: phases.finish / ANALYSIS_FPS,
  }

  // Without a real address frame, keep only measurements that don't compare to it.
  // Then pick one thing to work on: the first "work" item in order of importance, else an "ok".
  const priority = ['early-extension', 'head-sway', 'hip-sway', 'hip-shift', 'posture', 'tempo', 'shoulder-turn', 'spine-tilt', 'head-height', 'hip-thrust', 'lead-arm', 'x-factor', 'hip-turn', 'knee-flex']
  const needsAddress = new Set(['tempo', 'head-sway', 'head-height', 'shoulder-turn', 'hip-turn', 'x-factor', 'hip-sway', 'hip-shift', 'posture', 'early-extension', 'hip-thrust', 'knee-flex'])
  const needsSquare = new Set(['shoulder-turn', 'hip-turn', 'x-factor'])
  const kept = metrics.filter(
    (m) => (addressFound || !needsAddress.has(m.id)) && !(angled && view === 'face-on' && needsSquare.has(m.id)),
  )
  const byPriority = [...kept].sort((a, b) => priority.indexOf(a.id) - priority.indexOf(b.id))
  const focus = byPriority.find((m) => m.status === 'work') ?? byPriority.find((m) => m.status === 'ok') ?? null

  return { view, handed, autoView, autoHanded, phases, times, metrics: kept, focus, warnings }
}

export type { Point }
