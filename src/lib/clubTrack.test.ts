import { describe, expect, it } from 'vitest'
import { buildClubTrack, naturalSpline, shaftHeadEnd, type Box, type ClubDetection } from './clubTrack'
import { decodeYolo } from './club'

const box = (cx: number, cy: number, r = 0.01, score = 0.9): Box => ({
  x1: cx - r,
  y1: cy - r,
  x2: cx + r,
  y2: cy + r,
  score,
})

/** A club swinging in a circle around a fixed grip. */
function circleSwing(n: number, drop: (i: number) => 'head' | 'shaft' | 'none' = () => 'head'): ClubDetection[] {
  const grip = { x: 0.5, y: 0.5 }
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI
    const head = { x: grip.x + 0.3 * Math.cos(a), y: grip.y + 0.3 * Math.sin(a) }
    const kind = drop(i)
    return {
      t: i / 30,
      head: kind === 'head' ? box(head.x, head.y) : null,
      shaft:
        kind === 'none'
          ? null
          : {
              x1: Math.min(grip.x, head.x),
              y1: Math.min(grip.y, head.y),
              x2: Math.max(grip.x, head.x),
              y2: Math.max(grip.y, head.y),
              score: 0.8,
            },
      hands: box(grip.x, grip.y, 0.03),
    }
  })
}

describe('shaftHeadEnd', () => {
  it('picks the corner furthest from the grip', () => {
    const shaft = { x1: 0.4, y1: 0.4, x2: 0.6, y2: 0.7, score: 1 }
    expect(shaftHeadEnd(shaft, { x: 0.6, y: 0.4 }, null, 1)).toEqual({ x: 0.4, y: 0.7 })
    expect(shaftHeadEnd(shaft, { x: 0.41, y: 0.41 }, null, 1)).toEqual({ x: 0.6, y: 0.7 })
  })
})

describe('naturalSpline', () => {
  it('passes through its points and is smooth between them', () => {
    const f = naturalSpline([0, 1, 2, 3], [0, 1, 4, 9])
    expect(f(2)).toBeCloseTo(4)
    expect(f(1.5)).toBeGreaterThan(1)
    expect(f(1.5)).toBeLessThan(4)
  })
})

describe('buildClubTrack', () => {
  it('uses the shaft when the head is missed', () => {
    const dets = circleSwing(30, (i) => (i >= 10 && i < 14 ? 'shaft' : 'head'))
    const track = buildClubTrack(dets, { aspect: 1 })
    for (let i = 10; i < 14; i++) {
      expect(track[i].source).toBe('shaft')
      const a = (i / 30) * Math.PI
      expect(track[i].head!.x).toBeCloseTo(0.5 + 0.3 * Math.cos(a), 1)
      expect(track[i].head!.y).toBeCloseTo(0.5 + 0.3 * Math.sin(a), 1)
    }
  })

  it('fills short gaps along the arc and leaves long ones empty', () => {
    const short = buildClubTrack(circleSwing(40, (i) => (i >= 15 && i < 20 ? 'none' : 'head')), { aspect: 1 })
    for (let i = 15; i < 20; i++) {
      expect(short[i].source).toBe('filled')
      const a = (i / 40) * Math.PI
      expect(Math.hypot(short[i].head!.x - (0.5 + 0.3 * Math.cos(a)), short[i].head!.y - (0.5 + 0.3 * Math.sin(a)))).toBeLessThan(0.02)
    }
    const long = buildClubTrack(circleSwing(40, (i) => (i >= 5 && i < 30 ? 'none' : 'head')), { aspect: 1 })
    expect(long[15].head).toBeNull()
  })

  it('drops a head detection that jumps far away for one frame', () => {
    const dets = circleSwing(30)
    dets[12] = { ...dets[12], head: box(0.05, 0.05), shaft: null }
    const track = buildClubTrack(dets, { aspect: 1 })
    expect(track[12].source).toBe('filled')
    expect(Math.hypot(track[12].head!.x - 0.05, track[12].head!.y - 0.05)).toBeGreaterThan(0.2)
  })

  it('prefers the grip from body tracking', () => {
    const dets = circleSwing(10)
    const grip = { x: 0.51, y: 0.49 }
    const track = buildClubTrack(dets, { aspect: 1, gripFromPose: dets.map(() => grip) })
    expect(track[3].grip).toEqual(grip)
  })
})

describe('decodeYolo', () => {
  it('keeps the best box per class and undoes the letterbox', () => {
    const anchors = 4
    const out = new Float32Array(7 * anchors)
    // anchor 2: a head box centred at (320, 320), 20×20, in a 640 input.
    const set = (ch: number, a: number, v: number) => (out[ch * anchors + a] = v)
    set(0, 2, 320)
    set(1, 2, 320)
    set(2, 2, 20)
    set(3, 2, 20)
    set(5, 2, 0.9) // class 1 = head
    set(5, 1, 0.4)
    // 1280×720 video letterboxed into 640: scale 0.5, 140 px bars top and bottom.
    const lb = { scale: 0.5, padX: 0, padY: 140, w: 1280, h: 720 }
    const r = decodeYolo(out, [1, 7, anchors], lb, { shaft: 0, head: 1, hands: 2 })
    expect(r.shaft).toBeNull()
    expect(r.hands).toBeNull()
    expect(r.head!.score).toBeCloseTo(0.9)
    expect((r.head!.x1 + r.head!.x2) / 2).toBeCloseTo(0.5)
    expect((r.head!.y1 + r.head!.y2) / 2).toBeCloseTo(0.5)
  })
})
