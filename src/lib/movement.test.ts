import { describe, expect, it } from 'vitest'
import { prepareFrames } from './body'
import { POWER_SPEED, analyzeMovement, detectShots } from './movement'
import { ANALYSIS_FPS, LM, type Point, type PoseFrame, type RawFrame } from './pose'
import { buildTracks } from './tracks'

// ---------------------------------------------------------------------------
// Synthetic player seen from behind: a stick figure that waits in a ready
// position and swings the right hand at chosen moments.

type Pose = {
  cx?: number
  hand?: Point
  stance?: number // half distance between ankles
  kneeIn?: number // how far the knees drift toward the midline
  lean?: number // sideways trunk lean, as an x offset of the shoulders
  hipY?: number
  hipYaw?: number // rotation of the hip line, degrees
  shoulderYaw?: number
}

function body(p: Pose): Point[] {
  const { cx = 0.5, stance = 0.12, kneeIn = 0, lean = 0, hipY = 0.55, hipYaw = 0, shoulderYaw = 0 } = p
  const lm: Point[] = Array.from({ length: 33 }, () => ({ x: cx, y: 0.5, z: 0, visibility: 1 }))
  const rad = (d: number) => (d * Math.PI) / 180
  const pair = (half: number, yaw: number) => ({ dx: half * Math.cos(rad(yaw)), dz: half * Math.sin(rad(yaw)) })
  const sh = pair(0.1, shoulderYaw)
  const hp = pair(0.065, hipYaw)
  const sy = hipY - 0.25
  lm[LM.nose] = { x: cx + lean, y: sy - 0.1, z: 0, visibility: 1 }
  lm[LM.leftEar] = { x: cx + lean + 0.015, y: sy - 0.1, z: 0, visibility: 1 }
  lm[LM.rightEar] = { x: cx + lean - 0.015, y: sy - 0.1, z: 0, visibility: 1 }
  lm[LM.leftShoulder] = { x: cx + lean + sh.dx, y: sy, z: sh.dz, visibility: 1 }
  lm[LM.rightShoulder] = { x: cx + lean - sh.dx, y: sy, z: -sh.dz, visibility: 1 }
  lm[LM.leftHip] = { x: cx + hp.dx, y: hipY, z: hp.dz, visibility: 1 }
  lm[LM.rightHip] = { x: cx - hp.dx, y: hipY, z: -hp.dz, visibility: 1 }
  const ankleY = 0.92
  lm[LM.leftAnkle] = { x: cx + stance, y: ankleY, z: 0, visibility: 1 }
  lm[LM.rightAnkle] = { x: cx - stance, y: ankleY, z: 0, visibility: 1 }
  const kneeY = (hipY + ankleY) / 2
  lm[LM.leftKnee] = { x: cx + (0.065 + stance) / 2 - kneeIn, y: kneeY, z: 0, visibility: 1 }
  lm[LM.rightKnee] = { x: cx - (0.065 + stance) / 2 + kneeIn, y: kneeY, z: 0, visibility: 1 }
  for (const [k, side] of [[LM.leftHeel, 1], [LM.rightHeel, -1], [LM.leftFootIndex, 1], [LM.rightFootIndex, -1]] as const) {
    lm[k] = { x: cx + side * stance, y: ankleY + 0.02, z: 0, visibility: 1 }
  }
  const hand = p.hand ?? { x: cx + 0.05, y: hipY - 0.05 }
  lm[LM.rightWrist] = { ...hand, z: 0, visibility: 1 }
  lm[LM.rightElbow] = { x: (lm[LM.rightShoulder].x + hand.x) / 2, y: (lm[LM.rightShoulder].y + hand.y) / 2, z: 0, visibility: 1 }
  lm[LM.leftWrist] = { x: cx - 0.04, y: hipY - 0.06, z: 0, visibility: 1 }
  lm[LM.leftElbow] = { x: cx - 0.06, y: hipY - 0.12, z: 0, visibility: 1 }
  return lm
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/**
 * Waits, then makes a swing at each of `swingAt` (frame numbers). In a
 * "good" swing the hips turn first, then the shoulders, then the hand
 * whips through; in an "arms" swing only the hand moves.
 */
function rally({ frames = 150, swingAt = [40, 100], style = 'good', base = {} as Pose } = {}): PoseFrame[] {
  const out: PoseFrame[] = []
  for (let i = 0; i < frames; i++) {
    const pose: Pose = { ...base }
    for (const s of swingAt) {
      const d = i - s // frames from contact
      if (d < -12 || d > 18) continue
      const rest = base.hand ?? { x: 0.55, y: 0.5 }
      // Backswing to the right, then a fast whip across to the left.
      // Eased so the hand is fastest at contact (d = 0).
      if (d <= -6) pose.hand = { x: lerp(rest.x, 0.8, (d + 12) / 6), y: rest.y }
      else if (d <= 0) pose.hand = { x: lerp(0.8, 0.25, 1 - Math.cos(((d + 6) / 6) * (Math.PI / 2))), y: rest.y }
      else if (d <= 6) pose.hand = { x: lerp(0.25, 0.1, Math.sin((d / 6) * (Math.PI / 2))), y: rest.y }
      else pose.hand = { x: lerp(0.1, rest.x, (d - 6) / 12), y: rest.y }
      if (style === 'good') {
        // Hips turn fastest around d = -5, shoulders around d = -3.
        pose.hipYaw = 40 / (1 + Math.exp(-(d + 5) * 1.2)) - 20
        pose.shoulderYaw = 60 / (1 + Math.exp(-(d + 3) * 1.2)) - 30
        pose.hipY = (base.hipY ?? 0.55) + 0.02 * Math.exp(-((d + 7) ** 2) / 8)
      }
    }
    out.push({ t: i / ANALYSIS_FPS, landmarks: body(pose) })
  }
  return out
}

const metric = (r: ReturnType<typeof analyzeMovement>, id: string) => r?.metrics.find((m) => m.id === id)

describe('shot detection', () => {
  it('finds each swing once, at the fastest moment', () => {
    const frames = rally({ swingAt: [40, 100] })
    const bodies = prepareFrames(frames, 1)!
    const L = 0.25
    const v = bodies.map((b, i) =>
      i === 0 ? 0 : (Math.hypot(b[LM.rightWrist].x - bodies[i - 1][LM.rightWrist].x, b[LM.rightWrist].y - bodies[i - 1][LM.rightWrist].y) / L) * ANALYSIS_FPS,
    )
    const shots = detectShots(v)
    expect(shots).toHaveLength(2)
    expect(Math.abs(shots[0].frame - 38)).toBeLessThanOrEqual(4)
    expect(Math.abs(shots[1].frame - 98)).toBeLessThanOrEqual(4)
    expect(shots[0].speed).toBeGreaterThan(POWER_SPEED)
  })
})

describe('movement report', () => {
  it('reads a ground-up swing from behind as well sequenced and balanced', () => {
    const r = analyzeMovement(rally(), 1)!
    expect(r.view).toBe('front-back')
    expect(r.hand).toBe('right')
    expect(r.shots).toHaveLength(2)
    expect(metric(r, 'sequence')?.status).toBe('good')
    expect(metric(r, 'balance')?.status).toBe('good')
    expect(metric(r, 'swing-flow')?.status).toBe('good')
    expect(metric(r, 'stance-width')?.status).toBe('good')
    expect(metric(r, 'knee-tracking')?.status).toBe('good')
    expect(metric(r, 'side-bend')?.status).toBe('good')
    // Side-view checks are left out from behind.
    expect(metric(r, 'hip-hinge')).toBeUndefined()
  })

  it('times each link of a ground-up swing in order', () => {
    const r = analyzeMovement(rally(), 1)!
    expect(r.sequences).toHaveLength(r.shots.length)
    for (const q of r.sequences) {
      expect(q.verdict).toBe('wave')
      const peak = (l: string) => q.links.find((x) => x.link === l)!.peak
      expect(peak('hips')).toBeLessThan(peak('chest'))
      expect(peak('chest')).toBeLessThan(peak('arm'))
      expect(q.spread).toBeGreaterThan(0.05)
    }
  })

  it('reads an arms-only swing as the arm doing the work', () => {
    const r = analyzeMovement(rally({ style: 'arms' }), 1)!
    expect(r.sequences.every((q) => q.verdict === 'arm-only')).toBe(true)
  })

  it('flags an arms-only swing', () => {
    const r = analyzeMovement(rally({ style: 'arms' }), 1)!
    expect(metric(r, 'sequence')?.status).toBe('work')
    expect(metric(r, 'leg-drive')?.status).toBe('work')
  })

  it('flags a narrow stance and knees caving in', () => {
    const r = analyzeMovement(rally({ base: { stance: 0.02, kneeIn: 0.03 } }), 1)!
    expect(metric(r, 'stance-width')?.status).toBe('work')
    expect(metric(r, 'knee-tracking')?.status).not.toBe('good')
  })

  it('flags reaching with the trunk', () => {
    const r = analyzeMovement(rally({ base: { lean: 0.16 } }), 1)!
    expect(metric(r, 'side-bend')?.status).toBe('work')
    expect(metric(r, 'balance')?.status).not.toBe('good')
  })

  it('warns when there are no shots', () => {
    const r = analyzeMovement(rally({ swingAt: [] }), 1)!
    expect(r.shots).toHaveLength(0)
    expect(r.warnings.join(' ')).toMatch(/No shots/)
    expect(metric(r, 'sequence')).toBeUndefined()
  })

  it('returns null when the player is missing from most frames', () => {
    const frames = rally().map((f, i) => (i % 3 === 0 ? f : { ...f, landmarks: null }))
    expect(analyzeMovement(frames, 1)).toBeNull()
  })
})

describe('tracks', () => {
  it('keeps two players apart and puts the bigger, closer one first', () => {
    const near = rally({ swingAt: [] })
    const raw: RawFrame[] = near.map((f, i) => {
      const far = body({ cx: 0.2 + i * 0.001, hipY: 0.4 }).map((p) => ({ ...p, x: p.x, y: 0.2 + (p.y - 0.2) * 0.5 }))
      // Swap the order people are reported in to make sure tracking doesn't rely on it.
      return { t: f.t, people: i % 2 ? [f.landmarks!, far] : [far, f.landmarks!] }
    })
    const tracks = buildTracks(raw, 1)
    expect(tracks).toHaveLength(2)
    expect(tracks[0].coverage).toBe(1)
    expect(tracks[0].frames[10].landmarks![LM.nose].x).toBeCloseTo(0.5)
    expect(tracks[1].frames[10].landmarks![LM.nose].x).toBeLessThan(0.35)
  })
})

// ---------------------------------------------------------------------------
// Side-on player facing +x, standing still in a ready position.

function sidePose({ kneeBend = 30, trunkLean = 15, hipBack = 0, headForward = 0 } = {}): Point[] {
  const lm: Point[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 1 }))
  const rad = (d: number) => (d * Math.PI) / 180
  const shin = 0.17
  const thigh = 0.17
  const ankle = { x: 0.5, y: 0.92 }
  // Shins tilt forward by half the knee bend, thighs back by the other half.
  const knee = { x: ankle.x + shin * Math.sin(rad(kneeBend / 2)), y: ankle.y - shin * Math.cos(rad(kneeBend / 2)) }
  const hip = { x: knee.x - thigh * Math.sin(rad(kneeBend / 2)) - hipBack, y: knee.y - thigh * Math.cos(rad(kneeBend / 2)) }
  const sh = { x: hip.x + 0.25 * Math.sin(rad(trunkLean)), y: hip.y - 0.25 * Math.cos(rad(trunkLean)) }
  const set = (k: number, p: { x: number; y: number }, dx = 0) => (lm[k] = { x: p.x + dx, y: p.y, z: 0, visibility: 1 })
  for (const [l, r, p] of [
    [LM.leftAnkle, LM.rightAnkle, ankle],
    [LM.leftKnee, LM.rightKnee, knee],
    [LM.leftHip, LM.rightHip, hip],
    [LM.leftShoulder, LM.rightShoulder, sh],
  ] as const) {
    set(l, p, 0.01)
    set(r, p, -0.01)
  }
  set(LM.leftHeel, { x: ankle.x - 0.03, y: 0.94 })
  set(LM.rightHeel, { x: ankle.x - 0.03, y: 0.94 })
  set(LM.leftFootIndex, { x: ankle.x + 0.09, y: 0.94 })
  set(LM.rightFootIndex, { x: ankle.x + 0.09, y: 0.94 })
  set(LM.leftEar, { x: sh.x + headForward, y: sh.y - 0.08 })
  set(LM.rightEar, { x: sh.x + headForward, y: sh.y - 0.08 })
  set(LM.nose, { x: sh.x + headForward + 0.03, y: sh.y - 0.07 })
  set(LM.leftWrist, { x: hip.x + 0.08, y: hip.y - 0.05 })
  set(LM.rightWrist, { x: hip.x + 0.08, y: hip.y - 0.05 })
  set(LM.leftElbow, { x: sh.x + 0.04, y: sh.y + 0.12 })
  set(LM.rightElbow, { x: sh.x + 0.04, y: sh.y + 0.12 })
  return lm
}

const standStill = (pose: Point[]): PoseFrame[] =>
  Array.from({ length: 60 }, (_, i) => ({ t: i / ANALYSIS_FPS, landmarks: pose }))

describe('side-on ready position', () => {
  it('reads an athletic stance as good', () => {
    const r = analyzeMovement(standStill(sidePose({ kneeBend: 40, trunkLean: 18 })), 1)!
    expect(r.view).toBe('side')
    expect(metric(r, 'knee-bend')?.status).toBe('good')
    expect(metric(r, 'legs-not-waist')?.status).toBe('good')
    expect(metric(r, 'head-stack')?.status).toBe('good')
    expect(metric(r, 'weight-forward')?.status).toBe('good')
    // Front/behind checks are left out side-on.
    expect(metric(r, 'stance-width')).toBeUndefined()
  })

  it('flags straight legs and folding at the waist', () => {
    const r = analyzeMovement(standStill(sidePose({ kneeBend: 6, trunkLean: 40 })), 1)!
    expect(metric(r, 'knee-bend')?.status).not.toBe('good')
    expect(metric(r, 'legs-not-waist')?.status).toBe('work')
  })

  it('flags weight on the heels and a forward head', () => {
    const r = analyzeMovement(standStill(sidePose({ kneeBend: 40, trunkLean: 18, hipBack: 0.07, headForward: 0.08 })), 1)!
    expect(metric(r, 'weight-forward')?.status).not.toBe('good')
    expect(metric(r, 'head-stack')?.status).toBe('work')
  })
})

// ---------------------------------------------------------------------------
// The same player with a 3D body, as the pose model gives it.

/** World landmarks for a flat body: centred between the hips, in rough metres. */
const worldOf = (lm: Point[]): Point[] => {
  const hx = (lm[LM.leftHip].x + lm[LM.rightHip].x) / 2
  const hy = (lm[LM.leftHip].y + lm[LM.rightHip].y) / 2
  return lm.map((p) => ({ x: (p.x - hx) * 2, y: (p.y - hy) * 2, z: (p.z ?? 0) * 2 }))
}

describe('3D body tracking', () => {
  it('measures turns on the 3D body when there is one', () => {
    // The picture's depth is flat, so turns can only come from the 3D body.
    const frames = rally().map((f) => ({
      ...f,
      world: worldOf(f.landmarks!),
      landmarks: f.landmarks!.map((p) => ({ ...p, z: 0 })),
    }))
    const r = analyzeMovement(frames, 1)!
    expect(r.threeD).toBe(true)
    expect(metric(r, 'sequence')?.status).toBe('good')
    const flat = analyzeMovement(frames.map(({ t, landmarks }) => ({ t, landmarks })), 1)!
    expect(flat.threeD).toBe(false)
    expect(metric(flat, 'sequence')?.status).toBe('work')
  })

  it('carries each player’s 3D body through tracking', () => {
    const near = rally({ swingAt: [] })
    const raw: RawFrame[] = near.map((f, i) => {
      const far = body({ cx: 0.2 + i * 0.001, hipY: 0.4 }).map((p) => ({ ...p, y: 0.2 + (p.y - 0.2) * 0.5 }))
      const people = i % 2 ? [f.landmarks!, far] : [far, f.landmarks!]
      return { t: f.t, people, world: people.map(worldOf) }
    })
    const tracks = buildTracks(raw, 1)
    const nearWorld = worldOf(near[10].landmarks!)
    expect(tracks[0].frames[10].world![LM.leftShoulder]).toEqual(nearWorld[LM.leftShoulder])
  })
})
