import { describe, expect, it } from 'vitest'
import { PRIORITY } from './checks/index'
import { COACHED_IDS, coachingFor, sessionFocus } from './coaching'
import type { Group, Metric, MovementReport, Status } from './movement'

const m = (id: string, status: Status, group: Group = 'Flow', variant?: string): Metric => ({
  id,
  group,
  label: id,
  value: 0,
  display: '',
  target: '',
  status,
  feedback: `feedback for ${id}`,
  variant,
})

const report = (metrics: Metric[]): MovementReport => ({
  view: 'front-back',
  autoView: 'front-back',
  hand: 'right',
  autoHand: 'right',
  shots: [],
  sequences: [],
  speeds: { hips: [], chest: [], shoulder: [], arm: [], paddle: [] },
  metrics,
  focus: null,
  threeD: false,
  warnings: [],
})

describe('coaching copy', () => {
  it('covers every check', () => {
    for (const id of PRIORITY) expect(COACHED_IDS).toContain(id)
  })

  it('stays plain: short titles, one-sentence cues, no numbers', () => {
    const variants: Record<string, string[]> = {
      'stance-width': ['narrow', 'wide'],
      'knee-bend': ['straight', 'low'],
      'weight-forward': ['back', 'toes'],
      'lean-line': ['upright', 'hips-back', 'hips-forward', 'too-far'],
      'level-shuffle': ['crossed', 'bouncy'],
      'hip-extension': ['trunk-back', 'short'],
    }
    for (const id of PRIORITY) {
      for (const v of variants[id] ?? [undefined]) {
        const c = coachingFor(m(id, 'work', 'Flow', v))
        expect(c.title.split(' ').length, `${id} ${v}`).toBeLessThanOrEqual(7)
        expect(c.cue.match(/[.!?](\s|$)/g)?.length ?? 0, `${id} ${v}`).toBe(1)
        for (const text of [c.title, c.cue, c.why]) {
          expect(text, `${id} ${v}`).not.toMatch(/\d|°|—/)
          expect(text.toLowerCase(), `${id} ${v}`).not.toMatch(/goata|functional patterns|fascia/)
        }
      }
    }
  })

  it('follows the direction a check missed in', () => {
    expect(coachingFor(m('stance-width', 'work', 'Base and feet', 'narrow')).title).toMatch(/widen/i)
    expect(coachingFor(m('stance-width', 'work', 'Base and feet', 'wide')).title).toMatch(/in a touch/i)
  })
})

describe('sessionFocus', () => {
  it('leads with at most two fixes, from different groups, in priority order', () => {
    const f = sessionFocus(
      report([
        m('recovery', 'work', 'Recovery'),
        m('leg-drive', 'work', 'Power from the ground up'),
        m('sequence', 'work', 'Power from the ground up'),
        m('swing-flow', 'good', 'Flow'),
      ]),
    )
    expect(f.fixes.map((x) => x.metric.id)).toEqual(['sequence', 'recovery'])
    expect(f.headline).toBe('Two things to work on')
    expect(f.strength?.metric.id).toBe('swing-flow')
    expect(f.polish).toBe(false)
  })

  it('falls back to the same group when nothing else needs work', () => {
    const f = sessionFocus(report([m('leg-drive', 'work', 'Power from the ground up'), m('sequence', 'work', 'Power from the ground up')]))
    expect(f.fixes.map((x) => x.metric.id)).toEqual(['sequence', 'leg-drive'])
  })

  it('gives one polish tip when nothing needs work', () => {
    const f = sessionFocus(report([m('recovery', 'ok', 'Recovery'), m('quiet-head', 'ok', 'Posture'), m('balance', 'good')]))
    expect(f.fixes.map((x) => x.metric.id)).toEqual(['quiet-head'])
    expect(f.polish).toBe(true)
    expect(f.headline).toMatch(/polish/)
  })

  it('has nothing to fix when everything is good', () => {
    const f = sessionFocus(report([m('recovery', 'good', 'Recovery')]))
    expect(f.fixes).toEqual([])
    expect(f.headline).toBe('Everything we checked looks good')
  })

  it('agrees with the report focus on the first fix', () => {
    // analyzeMovement picks focus the same way: first "work" in priority order.
    const metrics = [m('recovery', 'work', 'Recovery'), m('balance', 'work', 'Power from the ground up')]
    expect(sessionFocus(report(metrics)).fixes[0].metric.id).toBe('balance')
  })
})
