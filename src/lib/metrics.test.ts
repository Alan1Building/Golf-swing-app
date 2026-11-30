import { describe, expect, it } from 'vitest'
import {
  buildReport,
  detectPhases,
  jointAngle,
  prepareFrames,
  tiltFromVertical,
  turnFromWidth,
} from './metrics'
import { ANALYSIS_FPS, LM, type Point, type PoseFrame } from './pose'
import faceOnAdultLateStart from './__fixtures__/face-on-adult-late-start.json'
import faceOnJunior from './__fixtures__/face-on-junior.json'
import downTheLineJunior from './__fixtures__/down-the-line-junior.json'

// ---------------------------------------------------------------------------
// Synthetic golfer: a simple stick figure whose hands follow a scripted path.

type Pose = { hands: Point; shoulderHalfWidth: number; hipHalfWidth: number; noseDx?: number }

function body({ hands, shoulderHalfWidth, hipHalfWidth, noseDx = 0 }: Pose): Point[] {
  const lm: Point[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 1 }))
  const cx = 0.5
  lm[LM.nose] = { x: cx + noseDx, y: 0.2, visibility: 1 }
  lm[LM.leftShoulder] = { x: cx + shoulderHalfWidth, y: 0.3, visibility: 1 }
  lm[LM.rightShoulder] = { x: cx - shoulderHalfWidth, y: 0.3, visibility: 1 }
  lm[LM.leftHip] = { x: cx + hipHalfWidth, y: 0.55, visibility: 1 }
  lm[LM.rightHip] = { x: cx - hipHalfWidth, y: 0.55, visibility: 1 }
  lm[LM.leftKnee] = { x: cx + 0.05, y: 0.72, visibility: 1 }
  lm[LM.rightKnee] = { x: cx - 0.05, y: 0.72, visibility: 1 }
  lm[LM.leftAnkle] = { x: cx + 0.06, y: 0.9, visibility: 1 }
  lm[LM.rightAnkle] = { x: cx - 0.06, y: 0.9, visibility: 1 }
  // Straight lead arm from shoulder to hands.
  lm[LM.leftWrist] = { ...hands, visibility: 1 }
  lm[LM.rightWrist] = { ...hands, visibility: 1 }
  const ls = lm[LM.leftShoulder]
  lm[LM.leftElbow] = { x: (ls.x + hands.x) / 2, y: (ls.y + hands.y) / 2, visibility: 1 }
  const rs = lm[LM.rightShoulder]
  lm[LM.rightElbow] = { x: (rs.x + hands.x) / 2, y: (rs.y + hands.y) / 2, visibility: 1 }
  return lm
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/**
 * A right-handed face-on swing: still at address, 24-frame backswing up to
 * the viewer's left, 8-frame downswing back to the ball, follow-through up to
 * the viewer's right, then still at the finish. `mirror` makes it left-handed.
 */
function syntheticSwing({ mirror = false, startAt = 0 } = {}): PoseFrame[] {
  const m = (x: number) => (mirror ? 1 - x : x)
  const addressHands = { x: 0.5, y: 0.62 }
  const topHands = { x: 0.32, y: 0.18 }
  const finishHands = { x: 0.68, y: 0.16 }
  const poses: Pose[] = []
  for (let i = 0; i < 15; i++) poses.push({ hands: addressHands, shoulderHalfWidth: 0.09, hipHalfWidth: 0.06 })
  for (let i = 1; i <= 24; i++) {
    const t = i / 24
    poses.push({
      hands: { x: lerp(addressHands.x, topHands.x, t), y: lerp(addressHands.y, topHands.y, Math.sin((t * Math.PI) / 2)) },
      shoulderHalfWidth: lerp(0.09, 0.016, t), // about 80° of turn
      hipHalfWidth: lerp(0.06, 0.042, t), // about 45° of turn
    })
  }
  for (let i = 1; i <= 8; i++) {
    const t = i / 8
    poses.push({
      hands: { x: lerp(topHands.x, addressHands.x, t), y: lerp(topHands.y, addressHands.y, t * t) },
      shoulderHalfWidth: lerp(0.016, 0.09, t),
      hipHalfWidth: lerp(0.042, 0.06, t),
    })
  }
  for (let i = 1; i <= 12; i++) {
    const t = i / 12
    poses.push({
      hands: { x: lerp(addressHands.x, finishHands.x, t), y: lerp(addressHands.y, finishHands.y, Math.sqrt(t)) },
      shoulderHalfWidth: 0.09,
      hipHalfWidth: 0.06,
    })
  }
  for (let i = 0; i < 15; i++) poses.push({ hands: finishHands, shoulderHalfWidth: 0.09, hipHalfWidth: 0.06 })

  return poses.slice(startAt).map((p, i) => ({
    t: i / ANALYSIS_FPS,
    landmarks: body(p).map((q) => ({ ...q, x: m(q.x) })),
  }))
}

// ---------------------------------------------------------------------------

describe('geometry helpers', () => {
  it('measures joint angles', () => {
    expect(jointAngle({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 })).toBeCloseTo(180)
    expect(jointAngle({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 })).toBeCloseTo(90)
  })

  it('measures tilt from vertical, positive toward +x', () => {
    expect(tiltFromVertical({ x: 0, y: 1 }, { x: 0, y: 0 })).toBeCloseTo(0)
    expect(tiltFromVertical({ x: 0, y: 1 }, { x: 1, y: 0 })).toBeCloseTo(45)
    expect(tiltFromVertical({ x: 0, y: 1 }, { x: -1, y: 0 })).toBeCloseTo(-45)
  })

  it('estimates turn from shrinking width', () => {
    expect(turnFromWidth(1, 1)).toBeCloseTo(0)
    expect(turnFromWidth(0.5, 1)).toBeCloseTo(60)
    expect(turnFromWidth(0, 1)).toBeCloseTo(90)
    expect(turnFromWidth(1.2, 1)).toBeCloseTo(0)
  })
})

describe('prepareFrames', () => {
  it('fills short gaps where no golfer was found', () => {
    const frames = syntheticSwing()
    frames[20] = { t: frames[20].t, landmarks: null }
    const bodies = prepareFrames(frames, 1)
    expect(bodies).not.toBeNull()
    expect(bodies![20][LM.nose].x).toBeCloseTo(0.5)
  })

  it('gives up when the golfer is missing from most frames', () => {
    const frames = syntheticSwing().map((f, i) => (i % 3 === 0 ? f : { ...f, landmarks: null }))
    expect(prepareFrames(frames, 1)).toBeNull()
  })
})

describe('synthetic swing', () => {
  it('finds the key positions in order', () => {
    const result = detectPhases(prepareFrames(syntheticSwing(), 1)!)!
    expect(result.addressFound).toBe(true)
    const { address, top, impact, finish } = result.phases
    expect(address).toBeGreaterThanOrEqual(12)
    expect(address).toBeLessThanOrEqual(15)
    expect(top).toBeGreaterThanOrEqual(37)
    expect(top).toBeLessThanOrEqual(40)
    expect(impact).toBeGreaterThanOrEqual(45)
    expect(impact).toBeLessThanOrEqual(48)
    expect(finish).toBeGreaterThan(impact)
  })

  it('reports a 3:1 tempo, face-on, right-handed, with a full turn', () => {
    const r = buildReport(syntheticSwing(), 1)!
    expect(r.view).toBe('face-on')
    expect(r.handed).toBe('right')
    const tempo = r.metrics.find((m) => m.id === 'tempo')!
    expect(tempo.value).toBeGreaterThan(2.5)
    expect(tempo.value).toBeLessThan(3.6)
    expect(tempo.status).toBe('good')
    const turn = r.metrics.find((m) => m.id === 'shoulder-turn')!
    expect(turn.value).toBeGreaterThan(70)
    expect(r.metrics.find((m) => m.id === 'lead-arm')!.status).toBe('good')
    expect(r.metrics.find((m) => m.id === 'head-sway')!.status).toBe('good')
    expect(r.warnings).toEqual([])
  })

  it('detects a left-handed golfer from a mirrored swing', () => {
    const r = buildReport(syntheticSwing({ mirror: true }), 1)!
    expect(r.handed).toBe('left')
    expect(r.metrics.find((m) => m.id === 'tempo')!.status).toBe('good')
  })

  it('respects manual camera and handedness choices', () => {
    const r = buildReport(syntheticSwing(), 1, { view: 'down-the-line', handed: 'left' })!
    expect(r.view).toBe('down-the-line')
    expect(r.autoView).toBe('face-on')
    expect(r.handed).toBe('left')
    expect(r.metrics.some((m) => m.id === 'posture')).toBe(true)
    expect(r.metrics.some((m) => m.id === 'shoulder-turn')).toBe(false)
  })

  it('flags a head that slides toward the target', () => {
    const frames = syntheticSwing().map((f, i) => {
      if (!f.landmarks || i < 39) return f
      const lm = f.landmarks.map((p) => ({ ...p }))
      lm[LM.nose].x += 0.06 // about 4.8 inches for a 0.25-high torso
      return { ...f, landmarks: lm }
    })
    const r = buildReport(frames, 1)!
    const head = r.metrics.find((m) => m.id === 'head-sway')!
    expect(head.status).toBe('work')
    expect(r.focus?.id).toBe('head-sway')
  })

  it('leaves out setup-based measurements when the clip starts mid-backswing', () => {
    const r = buildReport(syntheticSwing({ startAt: 25 }), 1)!
    expect(r.warnings.length).toBe(1)
    expect(r.metrics.some((m) => m.id === 'tempo')).toBe(false)
    expect(r.metrics.some((m) => m.id === 'lead-arm')).toBe(true)
  })

  it('returns nothing when there is no swing', () => {
    const still = syntheticSwing().slice(0, 15)
    const frames = [...still, ...still, ...still].map((f, i) => ({ ...f, t: i / ANALYSIS_FPS }))
    expect(buildReport(frames, 1)).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// Landmarks recorded from real test clips (positions checked by eye against
// the video frames).

type Fixture = { aspect: number; frames: PoseFrame[] }
const near = (t: number, expected: number, tol = 0.1) => Math.abs(t - expected) <= tol

describe('recorded swings', () => {
  it('face-on adult, clip starting mid-backswing', () => {
    const f = faceOnAdultLateStart as Fixture
    const r = buildReport(f.frames, f.aspect)!
    expect(r.view).toBe('face-on')
    expect(r.handed).toBe('right')
    expect(near(r.times.top, 1.0)).toBe(true)
    expect(near(r.times.impact, 1.33)).toBe(true)
    expect(r.warnings.some((w) => w.includes('starts after'))).toBe(true)
  })

  it('face-on junior with driver, camera at an angle', () => {
    const f = faceOnJunior as Fixture
    const r = buildReport(f.frames, f.aspect)!
    expect(r.view).toBe('face-on')
    expect(r.handed).toBe('right')
    expect(near(r.times.address, 6.5, 0.2)).toBe(true)
    expect(near(r.times.top, 7.97)).toBe(true)
    expect(near(r.times.impact, 8.5)).toBe(true)
    expect(r.warnings.some((w) => w.includes('angled'))).toBe(true)
    expect(r.metrics.some((m) => m.id === 'shoulder-turn')).toBe(false)
  })

  it('down-the-line junior with driver', () => {
    const f = downTheLineJunior as Fixture
    const r = buildReport(f.frames, f.aspect)!
    expect(r.view).toBe('down-the-line')
    expect(r.handed).toBe('right')
    expect(near(r.times.address, 7.63, 0.2)).toBe(true)
    expect(near(r.times.top, 8.6)).toBe(true)
    expect(near(r.times.impact, 8.93)).toBe(true)
    const tempo = r.metrics.find((m) => m.id === 'tempo')!
    expect(tempo.value).toBeGreaterThan(2.5)
    expect(tempo.value).toBeLessThan(3.5)
  })
})
