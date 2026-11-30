import { describe, expect, it } from 'vitest'
import type { Body } from './body'
import { headForward3, hipYaw, kneeAngle3, prepareWorld, shoulderYaw, trunkLean } from './body3d'
import { LM, type Point, type PoseFrame } from './pose'

const rad = (d: number) => (d * Math.PI) / 180

/**
 * A 3D stick figure in the pose model's world coordinates (metres, origin
 * between the hips, y down, z away from the camera), facing away from the
 * camera unless turned.
 */
type Figure = { turn?: number; hipTurn?: number; forward?: number; side?: number; knee?: number; head?: number }

function figure({ turn = 0, hipTurn = turn, forward = 0, side = 0, knee = 180, head = 0 }: Figure = {}): Point[] {
  const b: Point[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0 }))
  // Facing away from the camera (+z), the player's left is the picture's left (-x).
  const across = (half: number, deg: number) => ({ x: -half * Math.cos(rad(deg)), z: half * Math.sin(rad(deg)) })
  const facing = { x: Math.sin(rad(hipTurn)), z: Math.cos(rad(hipTurn)) }
  const left = { x: -Math.cos(rad(hipTurn)), z: Math.sin(rad(hipTurn)) }
  const h = across(0.1, hipTurn)
  b[LM.leftHip] = { x: h.x, y: 0, z: h.z }
  b[LM.rightHip] = { x: -h.x, y: 0, z: -h.z }
  // Trunk 0.5 m, tipped forward and toward the player's left.
  const T = 0.5
  const up = T * Math.cos(rad(forward)) * Math.cos(rad(side))
  const fwd = T * Math.sin(rad(forward))
  const lft = T * Math.sin(rad(side))
  const S = { x: facing.x * fwd + left.x * lft, y: -up, z: facing.z * fwd + left.z * lft }
  const s = across(0.18, turn)
  b[LM.leftShoulder] = { x: S.x + s.x, y: S.y, z: S.z + s.z }
  b[LM.rightShoulder] = { x: S.x - s.x, y: S.y, z: S.z - s.z }
  b[LM.leftEar] = { x: S.x + facing.x * head * T, y: S.y - 0.2, z: S.z + facing.z * head * T }
  b[LM.rightEar] = b[LM.leftEar]
  // Legs: thigh straight down, shin bent back by (180 - knee).
  for (const [hip, kn, an] of [[LM.leftHip, LM.leftKnee, LM.leftAnkle], [LM.rightHip, LM.rightKnee, LM.rightAnkle]] as const) {
    const H = { x: b[hip].x, z: b[hip].z ?? 0 }
    b[kn] = { x: H.x, y: 0.45, z: H.z }
    const bend = rad(180 - knee)
    b[an] = { x: H.x - facing.x * 0.45 * Math.sin(bend), y: 0.45 + 0.45 * Math.cos(bend), z: H.z - facing.z * 0.45 * Math.sin(bend) }
  }
  return b
}

const body = (p: Point[]): Body => p.map((q) => ({ x: q.x, y: q.y, z: q.z ?? 0 }))

describe('3D body measures', () => {
  it('reads turns of the hips and shoulders about the vertical', () => {
    const b = body(figure({ turn: 50, hipTurn: 20 }))
    expect(shoulderYaw(b) - hipYaw(b)).toBeCloseTo(-30, 5)
  })

  it('separates forward lean from side bend', () => {
    const b = body(figure({ forward: 25, side: 0 }))
    expect(trunkLean(b).forward).toBeCloseTo(25, 1)
    expect(Math.abs(trunkLean(b).side)).toBeLessThan(0.5)
    const s = body(figure({ forward: 0, side: 15 }))
    expect(trunkLean(s).side).toBeCloseTo(15, 1)
    expect(Math.abs(trunkLean(s).forward)).toBeLessThan(0.5)
  })

  it('reads side bend the same whichever way the player faces', () => {
    for (const hipTurn of [0, 60, 90, 150]) {
      const b = body(figure({ turn: hipTurn, hipTurn, side: 12 }))
      expect(trunkLean(b).side).toBeCloseTo(12, 1)
    }
  })

  it('measures knee bend and a forward head', () => {
    expect(kneeAngle3(body(figure({ knee: 140 })))).toBeCloseTo(140, 1)
    expect(headForward3(body(figure({ head: 0.3 })))).toBeCloseTo(0.3, 2)
  })
})

describe('prepareWorld', () => {
  const frames = (n: number, make: (i: number) => Point[] | null): PoseFrame[] =>
    Array.from({ length: n }, (_, i) => {
      const w = make(i)
      return { t: i / 30, landmarks: w ? w.map(() => ({ x: 0.5, y: 0.5 })) : null, world: w }
    })

  it('is null for analyses saved before 3D tracking', () => {
    const old = frames(30, () => figure()).map((f) => ({ t: f.t, landmarks: f.landmarks }))
    expect(prepareWorld(old)).toBeNull()
  })

  it('swaps back a frame where the tracker flipped left and right', () => {
    const swap = (p: Point[]) => {
      const s = [...p]
      for (const [l, r] of [[11, 12], [23, 24], [25, 26], [27, 28], [7, 8]]) {
        s[l] = p[r]
        s[r] = p[l]
      }
      return s
    }
    const world = prepareWorld(frames(30, (i) => (i === 15 ? swap(figure({ turn: 10 })) : figure({ turn: 10 }))))!
    expect(world).not.toBeNull()
    for (const b of world) expect(shoulderYaw(b)).toBeCloseTo(shoulderYaw(body(figure({ turn: 10 }))), 3)
  })

  it('fills short gaps between frames', () => {
    const world = prepareWorld(frames(30, (i) => (i >= 10 && i < 13 ? null : figure({ turn: i < 10 ? 0 : 30 }))))!
    expect(world).toHaveLength(30)
    // Halfway between the last frame before the gap (180°) and the first after it (150°).
    expect(shoulderYaw(world[5])).toBeCloseTo(180, 3)
    expect(shoulderYaw(world[11])).toBeCloseTo(165, 3)
  })
})
