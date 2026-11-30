import { describe, expect, it } from 'vitest'
import { judge, LINKS, shotSequence, type Link, type LinkTiming } from './sequencing'

const timing = (peaks: Partial<Record<Link, number>>, quiet: Link[] = []): LinkTiming[] =>
  LINKS.map((link) => ({ link, curve: [], peak: peaks[link] ?? 0, speed: 1, quiet: quiet.includes(link), clear: true }))

describe('ground-up sequencing', () => {
  it('reads peaks climbing from the hips to the paddle as a wave', () => {
    const j = judge(timing({ hips: -0.2, chest: -0.13, shoulder: -0.07, arm: -0.03, paddle: 0 }), true)
    expect(j.verdict).toBe('wave')
    expect(j.score).toBe(1)
    expect(j.spread).toBeCloseTo(0.2)
  })

  it('names the first link that fired early', () => {
    const j = judge(timing({ hips: -0.1, chest: -0.1, shoulder: -0.2, arm: -0.03, paddle: 0 }), true)
    expect(j.verdict).toBe('broken')
    expect(j.breakAt).toEqual({ lower: 'hips', upper: 'shoulder' })
    expect(j.line).toMatch(/broke at the shoulder/)
    expect(j.score).toBe(0)
  })

  it('treats peaks a frame apart as together, not out of order', () => {
    const j = judge(timing({ hips: -0.01, chest: -0.02, shoulder: 0, arm: 0.01, paddle: 0 }), true)
    expect(j.verdict).toBe('together')
    expect(j.score).toBe(0.5)
  })

  it('calls out a swing where the body barely turns', () => {
    const j = judge(timing({ shoulder: -0.05, arm: -0.02, paddle: 0 }, ['hips', 'chest']), true)
    expect(j.verdict).toBe('arm-only')
  })

  it('does not ask for a full wave on soft shots', () => {
    const j = judge(timing({ hips: 0, chest: -0.2, paddle: 0 }), false)
    expect(j.verdict).toBe('soft')
  })

  it('finds each peak to a fraction of a frame and draws curves to scale', () => {
    const n = 60
    const bump = (c: number, top = 500) => Array.from({ length: n }, (_, i) => top * Math.exp(-((i - c) ** 2) / 8))
    const speeds = { hips: bump(24.5), chest: bump(26), shoulder: bump(27.5), arm: bump(29), paddle: bump(30, 20) }
    const q = shotSequence(speeds, { frame: 30, power: true })
    const hips = q.links.find((l) => l.link === 'hips')!
    expect(hips.peak * 30).toBeCloseTo(-5.5, 0)
    expect(Math.max(...hips.curve)).toBeLessThanOrEqual(1)
    expect(q.verdict).toBe('wave')
  })
})
