import { describe, expect, it } from 'vitest'
import { buildHighlights, findPops, shotJump, skipTo, type Hit } from './highlights'

const swing = (t: number, player: number, power = false): Hit => ({ t, player, power, heard: false })

describe('findPops', () => {
  it('hears sharp clicks over steady noise and ignores a slow swell', () => {
    const rate = 16000
    const secs = 10
    const s = new Float32Array(rate * secs)
    let seed = 3
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296
      return seed / 4294967296 - 0.5
    }
    for (let i = 0; i < s.length; i++) {
      // Crowd hum, plus a loud slow swell (someone talking) from 6 to 7 s.
      const swell = i > rate * 6 && i < rate * 7 ? Math.sin((i / rate) * 2 * Math.PI * 180) * 0.3 : 0
      s[i] = rand() * 0.02 + swell
    }
    const clicks = [1.0, 2.3, 3.1, 4.8, 8.25]
    for (const c of clicks) {
      const at = Math.round(c * rate)
      // A paddle pop: a few milliseconds of sharp, decaying crack.
      for (let k = 0; k < 80; k++) s[at + k] += rand() * 1.6 * Math.exp(-k / 15)
    }
    const pops = findPops(s, rate)
    expect(pops.length).toBe(clicks.length)
    pops.forEach((p, i) => expect(Math.abs(p - clicks[i])).toBeLessThan(0.02))
  })
})

describe('buildHighlights', () => {
  const clip = { start: 0, end: 30 }
  const analysed = { start: 0, end: 30 }

  it('groups shots going back and forth into rallies, with dead time between', () => {
    const swings = [swing(2, 0), swing(3.5, 2), swing(5, 1), swing(6.2, 3), swing(15, 0), swing(16.4, 2), swing(17.6, 0)]
    const h = buildHighlights(clip, swings, null, analysed)
    expect(h.rallies).toHaveLength(2)
    expect(h.rallies[0].hits).toHaveLength(4)
    expect(h.rallies[0].start).toBeCloseTo(2 - 1.2)
    expect(h.rallies[1].end).toBeCloseTo(17.6 + 1.8)
    expect(h.hits).toHaveLength(7)
    expect(h.dead).toBeGreaterThan(15)
    expect(h.heard).toBe(false)
  })

  it('drops a lone arm movement between points', () => {
    const swings = [swing(2, 0), swing(3.4, 1), swing(10, 2), swing(20, 0), swing(21.5, 1)]
    const h = buildHighlights(clip, swings, null, analysed)
    expect(h.hits.map((x) => x.t)).toEqual([2, 3.4, 20, 21.5])
  })

  it('needs two different players unless the shots are heard', () => {
    const one = buildHighlights(clip, [swing(2, 0), swing(3, 0)], null, analysed)
    expect(one.rallies).toHaveLength(0)
  })

  it('snaps swings to the pop of the paddle and uses sound past the tracked part', () => {
    const swings = [swing(2.1, 0), swing(3.6, 1), swing(5.0, 0)]
    const pops = [2.0, 3.5, 5.1, 40, 41.5, 43, 44.2, 70]
    const h = buildHighlights({ start: 0, end: 80 }, swings, pops, { start: 0, end: 30 })
    expect(h.heard).toBe(true)
    expect(h.rallies).toHaveLength(2)
    expect(h.rallies[0].hits.map((x) => x.t)).toEqual([2.0, 3.5, 5.1])
    expect(h.rallies[0].hits.every((x) => x.heard && x.player !== null)).toBe(true)
    // Four pops in a row past the tracked part make a rally; the lone pop at 70 s doesn't.
    expect(h.rallies[1].hits.map((x) => x.t)).toEqual([40, 41.5, 43, 44.2])
    expect(h.rallies[1].hits.every((x) => x.player === null)).toBe(true)
  })

  it("doesn't trust pops alone when the sound is busy with other courts", () => {
    // A pop every half second for a minute: a crowd or the next court, not one rally.
    const pops = Array.from({ length: 120 }, (_, i) => 31 + i * 0.5)
    const h = buildHighlights({ start: 0, end: 90 }, [swing(2.1, 0), swing(3.6, 1)], pops, { start: 0, end: 30 })
    expect(h.rallies).toHaveLength(1)
    expect(h.rallies[0].hits.every((x) => x.player !== null)).toBe(true)
  })

  it('keeps shots inside the trim', () => {
    const swings = [swing(2, 0), swing(3, 1), swing(12, 0), swing(13, 1)]
    const h = buildHighlights({ start: 10, end: 20 }, swings, null, analysed)
    expect(h.hits.map((x) => x.t)).toEqual([12, 13])
    expect(h.rallies[0].start).toBeGreaterThanOrEqual(10)
  })
})

describe('playback helpers', () => {
  const swings = [swing(2, 0), swing(3.5, 1), swing(15, 0), swing(16.4, 1)]
  const h = buildHighlights({ start: 0, end: 30 }, swings, null, { start: 0, end: 30 })

  it('jumps to just before the next and previous shot', () => {
    expect(shotJump(h.hits, 0, 1)).toBeCloseTo(1.2)
    expect(shotJump(h.hits, 1.2, 1)).toBeCloseTo(2.7)
    expect(shotJump(h.hits, 2.7, -1)).toBeCloseTo(1.2)
    expect(shotJump(h.hits, 1.2, -1)).toBeNull()
    expect(shotJump(h.hits, 15.6, 1)).toBeNull()
  })

  it('skips dead time to the next rally, and says when the last one is over', () => {
    expect(skipTo(h.rallies, 3)).toBeNull()
    expect(skipTo(h.rallies, 8)).toBeCloseTo(15 - 1.2)
    expect(skipTo(h.rallies, 0.2)).toBeCloseTo(0.8)
    expect(skipTo(h.rallies, 25)).toBe('end')
    expect(skipTo([], 8)).toBeNull()
  })
})
