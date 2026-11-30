import { describe, expect, it } from 'vitest'
import type { Point, RawFrame } from './pose'
import {
  assembleSession,
  findLiveWindows,
  groupGames,
  packFrames,
  rallyFrames,
  splitIntoPieces,
  splitPoint,
  unpackFrames,
  SCAN_FPS,
} from './session'

/** A standing person at (x, y) with their hands at hand offset dx. */
function person(x: number, y: number, dx = 0, feetDx = 0): Point[] {
  const pts: Point[] = Array.from({ length: 33 }, () => ({ x, y, z: 0, visibility: 1 }))
  const set = (k: number, px: number, py: number) => (pts[k] = { x: px, y: py, z: 0, visibility: 1 })
  set(11, x - 0.02, y - 0.1)
  set(12, x + 0.02, y - 0.1)
  set(23, x - 0.015, y)
  set(24, x + 0.015, y)
  set(15, x - 0.04 + dx, y - 0.05)
  set(16, x + 0.04 + dx, y - 0.05)
  set(27, x - 0.02 + feetDx, y + 0.15)
  set(28, x + 0.02 + feetDx, y + 0.15)
  set(7, x - 0.01, y - 0.14)
  set(8, x + 0.01, y - 0.14)
  return pts
}

/** Quick-look frames for a session where `busy(t)` says when players are moving fast. */
function session(duration: number, busy: (t: number) => boolean): RawFrame[] {
  const frames: RawFrame[] = []
  let seed = 7
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296
    return seed / 4294967296 - 0.5
  }
  for (let i = 0; i < duration * SCAN_FPS; i++) {
    const t = i / SCAN_FPS
    const amp = busy(t) ? 0.05 : 0.002
    frames.push({
      t,
      people: [person(0.3, 0.7, rand() * amp, rand() * amp), person(0.7, 0.7, rand() * amp, rand() * amp)],
    })
  }
  return frames
}

describe('findLiveWindows', () => {
  it('keeps the busy stretches, padded, and skips the rest', () => {
    const play = [
      [20, 35],
      [55, 70],
      [200, 230],
    ]
    const busy = (t: number) => play.some(([a, b]) => t >= a && t < b)
    const scan = findLiveWindows(session(300, busy), 16 / 9, 300, null)
    expect(scan.keptAll).toBe(false)
    expect(scan.windows).toHaveLength(3)
    scan.windows.forEach((w, i) => {
      expect(w.start).toBeLessThanOrEqual(play[i][0])
      expect(w.end).toBeGreaterThanOrEqual(play[i][1])
      expect(w.end - w.start).toBeLessThan(play[i][1] - play[i][0] + 12)
    })
  })

  it('treats a run of pops as play even when nobody is tracked', () => {
    const frames = session(120, () => false)
    const pops = [40, 41.2, 42.5, 43.6, 45]
    const scan = findLiveWindows(frames, 16 / 9, 120, pops)
    expect(scan.windows.some((w) => w.start <= 40 && w.end >= 45)).toBe(true)
  })

  it('keeps everything when it cannot tell play from rest', () => {
    const scan = findLiveWindows(session(100, () => true), 16 / 9, 100, null)
    expect(scan.keptAll).toBe(true)
    expect(scan.windows).toEqual([{ start: 0, end: 100 }])
  })
})

describe('splitPoint', () => {
  it('splits two clear groups between them', () => {
    const v = [1, 1.1, 0.9, 1.2, 5, 5.2, 4.8, 5.1]
    const s = splitPoint(v)
    expect(s).toBeGreaterThan(1.2)
    expect(s).toBeLessThan(4.8)
  })
})

describe('splitIntoPieces', () => {
  it('cuts long windows on the 30 fps grid with no gaps', () => {
    const pieces = splitIntoPieces([{ start: 10, end: 140.5 }, { start: 200, end: 230 }], 60)
    expect(pieces.filter((p) => p.window === 0)).toHaveLength(3)
    expect(pieces[0].start).toBe(10)
    expect(pieces[2].end).toBe(140.5)
    expect(pieces[1].start).toBe(pieces[0].end)
    for (const p of pieces) expect(Math.abs(p.start * 30 - Math.round(p.start * 30))).toBeLessThan(1e-6)
    expect(pieces[3]).toEqual({ window: 1, start: 200, end: 230 })
  })
})

describe('groupGames', () => {
  it('starts a new game after a long break', () => {
    const rallies: { start: number; end: number }[] = []
    let t = 0
    for (const breakAfter of [false, false, false, true, false, false, true, false]) {
      rallies.push({ start: t, end: t + 12 })
      t += 12 + (breakAfter ? 120 : 15)
    }
    expect(groupGames(rallies)).toEqual([1, 1, 1, 1, 2, 2, 2, 3])
  })

  it('keeps one game when every pause is ordinary', () => {
    const rallies = [0, 30, 58, 90, 125].map((s) => ({ start: s, end: s + 10 }))
    expect(new Set(groupGames(rallies)).size).toBe(1)
  })
})

describe('assembleSession', () => {
  it('numbers rallies, groups games and adds up play and dead time', () => {
    const hit = (t: number, player: number) => ({ t, player, power: false, heard: false })
    const s = assembleSession(
      { name: 'x.mp4', duration: 600, aspect: 16 / 9, hasAudio: false },
      [
        [{ start: 10, end: 20, hits: [hit(12, 0), hit(13, 1)] }],
        [
          { start: 40, end: 50, hits: [hit(42, 0), hit(44, 1)] },
          { start: 300, end: 310, hits: [hit(302, 1), hit(303, 0), hit(304, 1)] },
        ],
      ],
      null,
      { windows: [{ start: 5, end: 60 }, { start: 290, end: 320 }], keptAll: false },
    )
    expect(s.rallies.map((r) => r.n)).toEqual([1, 2, 3])
    expect(s.games.map((g) => g.rallies)).toEqual([[1, 2], [3]])
    expect(s.stats.live).toBe(30)
    expect(s.stats.dead).toBe(570)
    expect(s.stats.shots).toBe(7)
  })
})

describe('frames', () => {
  it('packs and unpacks without losing anything', () => {
    const frames: RawFrame[] = [{ t: 1, people: [person(0.5, 0.5)], looks: [[0.1, 0.2, 0.3, -1, -1, -1, 0, 0, 0, 1, 1, 1]] }]
    const back = unpackFrames(packFrames(frames))
    expect(back).toEqual(frames)
  })

  it('cuts a rally out with times from its first frame', () => {
    const frames = Array.from({ length: 300 }, (_, i) => ({ t: 100 + i / 30 }))
    const { range, raw } = rallyFrames(frames, { start: 102, end: 104 })
    expect(range.start).toBeCloseTo(102, 3)
    expect(raw[0].t).toBe(0)
    expect(raw).toHaveLength(61)
    expect(raw[60].t).toBeCloseTo(2, 3)
  })
})
