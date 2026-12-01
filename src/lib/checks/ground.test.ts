import { describe, expect, it } from 'vitest'
import type { Body, P } from '../body'
import { LM } from '../pose'
import { ankleRollIn, bowRead, hipDrops, rootedScore, toeOut } from './ground'

const rad = (d: number) => (d * Math.PI) / 180
const blank = (): Body => Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0 }))

/**
 * A flat side-on figure facing +x (picture units, y down). Shins and trunk
 * lean forward by the given angles; the neck leans by `neck`.
 */
function side({ shin = 20, trunk = 20, neck = 15 }: { shin?: number; trunk?: number; neck?: number }): Body {
  const b = blank()
  const at = (from: P, len: number, lean: number): P => ({ x: from.x + len * Math.sin(rad(lean)), y: from.y - len * Math.cos(rad(lean)), z: 0 })
  for (const [heel, toe, ankle, knee] of [
    [LM.leftHeel, LM.leftFootIndex, LM.leftAnkle, LM.leftKnee],
    [LM.rightHeel, LM.rightFootIndex, LM.rightAnkle, LM.rightKnee],
  ] as const) {
    b[ankle] = { x: 0.5, y: 0.9, z: 0 }
    b[heel] = { x: 0.47, y: 0.92, z: 0 }
    b[toe] = { x: 0.6, y: 0.92, z: 0 }
    b[knee] = at(b[ankle], 0.2, shin)
  }
  const hip = { x: b[LM.leftKnee].x - 0.15, y: b[LM.leftKnee].y - 0.12, z: 0 }
  b[LM.leftHip] = b[LM.rightHip] = hip
  const sh = at(hip, 0.25, trunk)
  b[LM.leftShoulder] = b[LM.rightShoulder] = sh
  const ear = at(sh, 0.08, neck)
  b[LM.leftEar] = b[LM.rightEar] = ear
  b[LM.nose] = { x: ear.x + 0.03, y: ear.y, z: 0 }
  return b
}

describe('whole-body bow', () => {
  it('reads shins and trunk leaning together with the head on the line as a whole bow', () => {
    const r = bowRead(side({ shin: 22, trunk: 25, neck: 20 }))
    expect(r.score).toBe(1)
    expect(r.miss).toBeNull()
  })

  it('names a fold at the waist', () => {
    const r = bowRead(side({ shin: 5, trunk: 45, neck: 40 }))
    expect(r.miss).toBe('fold')
    expect(r.score).toBeLessThan(1)
  })

  it('names a head poking forward', () => {
    expect(bowRead(side({ shin: 22, trunk: 22, neck: 60 })).miss).toBe('head')
  })

  it('names standing tall as no bow at all', () => {
    expect(bowRead(side({ shin: 2, trunk: 0, neck: 0 })).miss).toBe('upright')
  })

  it('gives a highlight score from side-on frames', () => {
    // Side-on frames need a narrow shoulder line: give the shoulders a little width.
    const bodies = Array.from({ length: 6 }, () => {
      const b = side({ shin: 22, trunk: 25, neck: 20 })
      b[LM.leftShoulder] = { ...b[LM.leftShoulder], x: b[LM.leftShoulder].x + 0.01 }
      return b
    })
    expect(rootedScore(bodies, 0.25)).toEqual({ score: 1, kind: 'bow' })
  })
})

describe('lifted inner ankle', () => {
  // Seen from behind: hips at x 0.5, the left foot out at 0.6.
  function behind(ankleX: number): Body {
    const b = blank()
    b[LM.leftHip] = { x: 0.55, y: 0.5, z: 0 }
    b[LM.rightHip] = { x: 0.45, y: 0.5, z: 0 }
    b[LM.leftAnkle] = { x: ankleX, y: 0.9, z: 0 }
    b[LM.leftHeel] = { x: 0.6, y: 0.93, z: 0 }
    return b
  }
  it('reads an ankle straight over the heel as stacked', () => {
    expect(ankleRollIn(behind(0.6), LM.leftAnkle, LM.leftHeel, 0.25)).toBeCloseTo(0)
  })
  it('reads an ankle inside the heel as rolling in', () => {
    expect(ankleRollIn(behind(0.585), LM.leftAnkle, LM.leftHeel, 0.25)).toBeCloseTo(0.06)
  })
  it('reads an ankle outside the heel as negative', () => {
    expect(ankleRollIn(behind(0.61), LM.leftAnkle, LM.leftHeel, 0.25)).toBeLessThan(0)
  })
})

/** A 3D body facing away from the camera (+z): the player's left is the picture's -x. */
function world({ leftOut = 0, rightOut = 0, lift = 0, drop = 0 } = {}): Body {
  const b = blank()
  b[LM.leftHip] = { x: -0.1, y: 0, z: 0 }
  b[LM.rightHip] = { x: 0.1, y: 0, z: 0 }
  b[LM.leftAnkle] = { x: -0.12, y: 0.85, z: 0 }
  b[LM.rightAnkle] = { x: 0.12, y: 0.85 - lift, z: 0 }
  // The right foot lifted: its hip drops by `drop` degrees.
  if (lift) b[LM.rightHip] = { x: 0.1, y: 0.2 * Math.tan(rad(drop)), z: 0 }
  const foot = (ankle: P, out: number, left: boolean) => {
    const dir = { x: Math.sin(rad(out)) * (left ? -1 : 1), z: Math.cos(rad(out)) }
    return { heel: { x: ankle.x - dir.x * 0.05, y: ankle.y + 0.05, z: -dir.z * 0.05 }, toe: { x: ankle.x + dir.x * 0.2, y: ankle.y + 0.05, z: dir.z * 0.2 } }
  }
  const l = foot(b[LM.leftAnkle], leftOut, true)
  const r = foot(b[LM.rightAnkle], rightOut, false)
  b[LM.leftHeel] = l.heel
  b[LM.leftFootIndex] = l.toe
  b[LM.rightHeel] = r.heel
  b[LM.rightFootIndex] = r.toe
  return b
}

describe('feet pointing ahead', () => {
  it('measures how far each foot turns out from the way the hips face', () => {
    const w = world({ leftOut: 10, rightOut: 30 })
    expect(toeOut(w, LM.leftHeel, LM.leftFootIndex, true)).toBeCloseTo(10, 0)
    expect(toeOut(w, LM.rightHeel, LM.rightFootIndex, false)).toBeCloseTo(30, 0)
  })
  it('reads toes turned in as negative', () => {
    expect(toeOut(world({ leftOut: -12 }), LM.leftHeel, LM.leftFootIndex, true)).toBeCloseTo(-12, 0)
  })
})

describe('level hips on one leg', () => {
  // Thirty frames with both feet down, then ten on the left leg.
  const clip = (drop: number, tilt = 0) => {
    const down = Array.from({ length: 30 }, () => world())
    const lifted = Array.from({ length: 10 }, () => world({ lift: 0.15, drop }))
    // The whole skeleton tipped sideways by `tilt`, as perspective can do.
    const tip = (w: Body) => w.map((p) => ({ x: p.x * Math.cos(rad(tilt)) - p.y * Math.sin(rad(tilt)), y: p.x * Math.sin(rad(tilt)) + p.y * Math.cos(rad(tilt)), z: p.z }))
    return [...down, ...lifted].map(tip)
  }
  it('skips frames with both feet down', () => {
    expect(hipDrops(clip(0)).slice(0, 30).every(Number.isNaN)).toBe(true)
  })
  it('measures the hip dropping toward the lifted leg', () => {
    expect(hipDrops(clip(8))[35]).toBeCloseTo(8, 0)
  })
  it('reads level hips as about zero', () => {
    expect(Math.abs(hipDrops(clip(0))[35])).toBeLessThan(0.5)
  })
  it('ignores a skeleton tipped sideways for the whole clip', () => {
    expect(hipDrops(clip(8, 6))[35]).toBeCloseTo(8, 0)
  })
})
