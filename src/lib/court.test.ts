import { describe, expect, it } from 'vitest'
import { apply, courtStats, courtToVideo, homography, invert, makeCourtMap, videoToCourt, zoneOf } from './court'

describe('homography', () => {
  it('maps four points exactly and inverts', () => {
    const from = [
      { x: 0.3, y: 0.9 },
      { x: 1.4, y: 0.9 },
      { x: 1.1, y: 0.35 },
      { x: 0.6, y: 0.35 },
    ]
    const to = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 44 },
      { x: 0, y: 44 },
    ]
    const H = homography(from, to)!
    from.forEach((p, i) => {
      const q = apply(H, p)
      expect(q.x).toBeCloseTo(to[i].x, 6)
      expect(q.y).toBeCloseTo(to[i].y, 6)
    })
    const back = apply(invert(H)!, { x: 20, y: 44 })
    expect(back.x).toBeCloseTo(1.1, 6)
    expect(back.y).toBeCloseTo(0.35, 6)
  })
})

describe('court map', () => {
  // A court seen from behind the near baseline: near corners wide at the bottom, far corners narrow.
  const taps = [
    { x: 0.15, y: 0.9 },
    { x: 0.85, y: 0.9 },
    { x: 0.62, y: 0.3 },
    { x: 0.38, y: 0.3 },
  ]

  it('maps tapped corners to court feet and back', () => {
    const map = makeCourtMap(taps, 16 / 9, 'full')!
    const c = videoToCourt(map, taps[2], 16 / 9)
    expect(c.x).toBeCloseTo(20, 5)
    expect(c.y).toBeCloseTo(44, 5)
    const v = courtToVideo(map, { x: 0, y: 0 }, 16 / 9)
    expect(v.x).toBeCloseTo(0.15, 5)
    expect(v.y).toBeCloseTo(0.9, 5)
  })

  it('puts the net between the baselines, closer to the far end on screen', () => {
    const map = makeCourtMap(taps, 16 / 9, 'full')!
    const net = courtToVideo(map, { x: 10, y: 22 }, 16 / 9)
    expect(net.y).toBeLessThan(0.6) // perspective: the far half looks shorter
    expect(net.y).toBeGreaterThan(0.3)
  })

  it('rejects taps that do not form a convex shape', () => {
    expect(makeCourtMap([taps[0], taps[2], taps[1], taps[3]], 1, 'full')).toBeNull()
  })

  it('supports tapping the near half only', () => {
    const map = makeCourtMap(taps, 1, 'near-half')!
    expect(videoToCourt(map, taps[3], 1).y).toBeCloseTo(15, 5)
  })
})

describe('zones and stats', () => {
  it('classifies zones by distance from the net', () => {
    expect(zoneOf({ x: 10, y: 20 })).toBe('kitchen')
    expect(zoneOf({ x: 10, y: 13.5 })).toBe('kitchen line')
    expect(zoneOf({ x: 10, y: 8 })).toBe('transition')
    expect(zoneOf({ x: 10, y: 1 })).toBe('baseline')
    expect(zoneOf({ x: 10, y: 43 })).toBe('baseline')
    expect(zoneOf({ x: 40, y: 10 })).toBe('off court')
  })

  it('measures distance covered and ignores jitter', () => {
    const fps = 30
    // Walk 15 ft from the baseline to the kitchen line over 3 seconds, with small wobble.
    const path = Array.from({ length: 90 }, (_, i) => ({ x: 10 + (i % 2 ? 0.05 : -0.05), y: (i / 89) * 13 }))
    const stats = courtStats(path, fps)
    expect(stats.distance).toBeGreaterThan(11)
    expect(stats.distance).toBeLessThan(14)
    expect(stats.topSpeed).toBeGreaterThan(3.5)
    expect(stats.topSpeed).toBeLessThan(5.5)

    const still = courtStats(Array.from({ length: 90 }, (_, i) => ({ x: 10 + (i % 2 ? 0.1 : -0.1), y: 14 })), fps)
    expect(still.distance).toBe(0)
    expect(still.zones['kitchen line']).toBe(1)
  })
})
