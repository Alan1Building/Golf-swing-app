import { describe, expect, it } from 'vitest'
import { CREST_AT, linkEnergy, planShot, shotStateAt } from './flowWave'
import { LINKS, judge, type Link, type LinkTiming, type ShotSequence } from './sequencing'

/** A shot whose links peak at the given times (seconds from contact). */
function shot(peaks: Partial<Record<Link, number>>, power = true): ShotSequence {
  const links: LinkTiming[] = LINKS.map((link) => ({
    link,
    curve: [],
    peak: peaks[link] ?? 0,
    speed: peaks[link] === undefined ? 0 : 1000,
    quiet: peaks[link] === undefined,
    clear: true,
  }))
  return { frame: 60, power, from: -0.5, to: 0.15, links, ...judge(links, power) }
}

describe('movement wave', () => {
  it('rides a clean chain from the ground to the paddle, never running backwards', () => {
    const seq = shot({ hips: -0.2, chest: -0.15, shoulder: -0.1, arm: -0.05, paddle: 0 })
    expect(seq.verdict).toBe('wave')
    const plan = planShot(seq, 2)
    let last = -1
    for (let t = plan.start; t <= plan.end; t += 1 / 120) {
      const st = shotStateAt([plan], t)!
      if (st.crest === null) continue
      expect(st.crest).toBeGreaterThanOrEqual(last - 1e-9)
      last = st.crest
    }
    expect(last).toBeCloseTo(1, 5)
    // The crest is at the hips when they peak, and the flourish follows the paddle.
    expect(shotStateAt([plan], 2 - 0.2)!.crest).toBeCloseTo(CREST_AT.hips, 5)
    expect(shotStateAt([plan], 2.1)!.burst).not.toBeNull()
    expect(shotStateAt([plan], 2.1)!.fracture).toBeNull()
  })

  it('breaks the line where a link fired early, and the crest never passes the break', () => {
    // The arm peaks before the chest.
    const seq = shot({ hips: -0.25, chest: -0.1, shoulder: -0.05, arm: -0.2, paddle: 0 })
    expect(seq.verdict).toBe('broken')
    const plan = planShot(seq, 2)
    const gap = (CREST_AT.shoulder + CREST_AT.arm) / 2
    let fractured = false
    for (let t = plan.start; t <= plan.end; t += 1 / 120) {
      const st = shotStateAt([plan], t)!
      if (st.crest !== null) expect(st.crest).toBeLessThanOrEqual(gap + 1e-9)
      if (st.fracture) {
        fractured = true
        expect(st.fracture.s).toBeCloseTo(gap, 5)
      }
      expect(st.burst).toBeNull()
    }
    expect(fractured).toBe(true)
    // The part above the break flares when the arm fires early.
    expect(shotStateAt([plan], 2 - 0.2)!.early!.power).toBeCloseTo(1, 5)
  })

  it('lights everything at once for a one-push swing', () => {
    const seq = shot({ hips: 0, chest: 0, shoulder: 0, arm: 0, paddle: 0 })
    expect(seq.verdict).toBe('together')
    const st = shotStateAt([planShot(seq, 2)], 2)!
    expect(st.flash).toBeCloseTo(1, 5)
    expect(st.crest).toBeNull()
  })

  it('stays quiet on soft shots and away from shots', () => {
    const plan = planShot(shot({ arm: -0.05, paddle: 0 }, false), 2)
    const st = shotStateAt([plan], 2)!
    expect(st.verdict).toBe('soft')
    expect(st.crest).toBeNull()
    expect(st.fracture).toBeNull()
    expect(shotStateAt([plan], 5)).toBeNull()
  })

  it('glows from dark when still to full at the fast moments', () => {
    const v = [0, 10, 50, 100, 400, 800, 900, 1000, 1000, 1000]
    const e = linkEnergy(v, 'hips')
    expect(e[0]).toBe(0)
    expect(e[e.length - 1]).toBe(1)
    for (let i = 1; i < e.length; i++) expect(e[i]).toBeGreaterThanOrEqual(e[i - 1])
  })
})
