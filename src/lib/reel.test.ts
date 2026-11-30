import { describe, expect, it } from 'vitest'
import type { MovementReport, Shot } from './movement'
import type { Point, PoseFrame } from './pose'
import { MIN_GAP, REEL, headTravel, pathSmoothness, pickMoments, ranks, reelPlan, scoreMoments, segmentsAt, sourceTime, type ReelSource } from './reel'
import type { ShotSequence, Verdict } from './sequencing'

const FPS = 30

/** A standing player whose paddle hand swings through `swings` (frame of contact, jerky or smooth), head optionally bobbing. */
function frames(n: number, swings: { at: number; jerky?: boolean; bob?: boolean }[]): PoseFrame[] {
  return Array.from({ length: n }, (_, i) => {
    const lm: Point[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 1 }))
    const set = (k: number, x: number, y: number) => (lm[k] = { x, y, z: 0, visibility: 1 })
    set(11, 0.46, 0.4)
    set(12, 0.54, 0.4)
    set(23, 0.47, 0.6)
    set(24, 0.53, 0.6)
    set(25, 0.47, 0.72)
    set(26, 0.53, 0.72)
    set(27, 0.47, 0.84)
    set(28, 0.53, 0.84)
    let hx = 0.6
    let hy = 0.5
    let nose = 0.33
    for (const s of swings) {
      const d = (i - s.at) / FPS
      if (Math.abs(d) > 0.9) continue
      // A smooth swing: one bell-shaped sweep. A jerky one adds a fast wobble.
      const sweep = Math.exp(-((d / 0.3) ** 2))
      hx = 0.6 - 0.12 * Math.tanh(d / 0.18)
      hy = 0.5 - 0.05 * sweep
      if (s.jerky) hx += 0.025 * Math.sin(i * 0.9)
      if (s.bob) nose += 0.03 * Math.sin(i * 1.3)
    }
    set(16, hx, hy)
    set(0, 0.5, nose)
    return { t: i / FPS, landmarks: lm }
  })
}

const seq = (verdict: Verdict, power: boolean): ShotSequence => ({
  frame: 0,
  power,
  from: -0.5,
  to: 0.15,
  links: [],
  verdict,
  breakAt: null,
  spread: verdict === 'wave' ? 0.3 : null,
  line: '',
  score: verdict === 'wave' ? 1 : verdict === 'together' ? 0.5 : 0,
})

function source(clipId: string, shots: { at: number; power?: boolean; verdict?: Verdict; jerky?: boolean; bob?: boolean }[], n = 300, offset = 10): ReelSource {
  const report = {
    view: 'front-back',
    autoView: 'front-back',
    hand: 'right',
    autoHand: 'right',
    shots: shots.map((s): Shot => ({ frame: s.at, t: s.at / FPS, power: s.power ?? true, speed: 10 })),
    sequences: shots.map((s) => seq(s.verdict ?? 'wave', s.power ?? true)),
    metrics: [],
    focus: null,
    warnings: [],
    threeD: false,
  } as MovementReport
  return { clipId, report, frames: frames(n, shots), offset, aspect: 16 / 9 }
}

describe('ranks', () => {
  it('places values from 0 to 1 and shares ties', () => {
    expect(ranks([3, 1, 2])).toEqual([1, 0, 0.5])
    expect(ranks([5, 5, 1])).toEqual([0.75, 0.75, 0])
    expect(ranks([7])).toEqual([1])
  })
})

describe('smoothness', () => {
  it('scores a jerky path below a smooth one, and ignores a still one', () => {
    const smooth = Array.from({ length: 40 }, (_, i) => ({ x: Math.tanh((i - 20) / 6), y: 0, z: 0 }))
    const jerky = smooth.map((p, i) => ({ ...p, x: p.x + 0.08 * Math.sign(Math.sin(i * 2.1)) }))
    const a = pathSmoothness(smooth, 1)!
    const b = pathSmoothness(jerky, 1)!
    expect(a).toBeGreaterThan(b)
    expect(pathSmoothness(smooth.map(() => ({ x: 0, y: 0, z: 0 })), 1)).toBeNull()
  })

  it('reads a bobbing head as more head travel', () => {
    const still = source('a', [{ at: 100 }]).frames
    const bob = source('a', [{ at: 100, bob: true }]).frames
    const body = (f: PoseFrame[]) => f.slice(80, 120).map((x) => x.landmarks!.map((p) => ({ x: p.x, y: p.y, z: 0 })))
    expect(headTravel(body(bob), 0.2)).toBeGreaterThan(headTravel(body(still), 0.2))
  })
})

describe('picking moments', () => {
  it('ranks a clean, smooth wave above a jerky, broken drive', () => {
    const src = source('a', [
      { at: 60, verdict: 'broken', jerky: true, bob: true },
      { at: 160, verdict: 'wave' },
    ])
    const [best, other] = scoreMoments([src])
    expect(best.index).toBe(1)
    expect(best.title).toBe('One wave, ground up')
    expect(best.beauty).toBeGreaterThan(other.beauty)
    expect(best.t).toBeCloseTo(10 + 160 / FPS)
  })

  it('keeps picked moments apart and caps how many', () => {
    const src = source('a', [{ at: 60 }, { at: 70 }, { at: 160 }, { at: 240 }], 320)
    const picked = pickMoments([src], 2)
    expect(picked).toHaveLength(2)
    expect(Math.abs(picked[0].t - picked[1].t)).toBeGreaterThanOrEqual(MIN_GAP)
  })

  it('works across clips and on soft shots', () => {
    const picked = pickMoments([source('a', [{ at: 100, power: false, verdict: 'soft' }]), source('b', [{ at: 100, power: false, verdict: 'soft', jerky: true }])])
    expect(picked.map((m) => m.clipId)).toEqual(['a', 'b'])
    expect(picked[0].title).not.toBe('')
  })

  it('returns nothing for a player who was never found', () => {
    const src = source('a', [{ at: 100 }])
    src.frames = src.frames.map((f) => ({ ...f, landmarks: null }))
    expect(pickMoments([src])).toEqual([])
  })
})

describe('reel plan', () => {
  it('builds up to the best moment, shown last and slowest, then the score', () => {
    const picked = pickMoments([source('a', [{ at: 60, verdict: 'broken', jerky: true }, { at: 160 }, { at: 250, verdict: 'together' }], 320)])
    const plan = reelPlan(picked)
    const kinds = plan.segments.map((s) => s.kind)
    expect(kinds).toEqual(['intro', 'moment', 'moment', 'moment', 'outro'])
    const moments = plan.segments.filter((s) => s.kind === 'moment')
    const last = moments[moments.length - 1]
    expect(last.kind === 'moment' && last.best && last.moment === picked[0] && last.rate === REEL.bestRate).toBe(true)
    expect(plan.duration).toBeGreaterThan(10)
    expect(plan.duration).toBeLessThan(20)
    // Cross-fades overlap neighbours; every moment of the reel shows something.
    for (let t = 0; t < plan.duration; t += 0.1) expect(segmentsAt(plan, t).length).toBeGreaterThan(0)
    const m = moments[0]
    if (m.kind === 'moment') {
      expect(sourceTime(m, m.start)).toBeCloseTo(m.from)
      expect(sourceTime(m, m.start + m.dur)).toBeCloseTo(m.to)
    }
  })
})
