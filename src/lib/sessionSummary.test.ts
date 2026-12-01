import { describe, expect, it } from 'vitest'
import { coachingFor, sessionFocus } from './coaching'
import type { Group, Metric, MovementReport, Shot, Status } from './movement'
import type { ShotSequence, Verdict } from './sequencing'
import { chainRead, groundRead, mergeReports, movementScore, pickReps, type ClipReport } from './sessionSummary'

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

const SCORE: Record<Verdict, number> = { wave: 1, together: 0.5, broken: 0, 'arm-only': 0, soft: 0, unclear: 0 }

const seq = (verdict: Verdict, power = true, upper: ShotSequence['breakAt'] = null): ShotSequence => ({
  frame: 0,
  power,
  from: -0.5,
  to: 0.15,
  links: [],
  verdict,
  breakAt: verdict === 'broken' ? (upper ?? { lower: 'chest', upper: 'arm' }) : null,
  spread: null,
  line: '',
  score: SCORE[verdict],
})

const report = (metrics: Metric[], shots: [Verdict, number][] = [], warnings: string[] = []): MovementReport => ({
  view: 'front-back',
  autoView: 'front-back',
  hand: 'right',
  autoHand: 'right',
  shots: shots.map(([v, speed], i): Shot => ({ frame: i * 30, t: i, power: v !== 'soft', speed })),
  sequences: shots.map(([v]) => seq(v, v !== 'soft')),
  metrics,
  focus: null,
  threeD: true,
  warnings,
})

const clip = (clipId: string, r: MovementReport, offset = 0): ClipReport => ({ clipId, report: r, offset })

describe('mergeReports', () => {
  it('keeps one report as it is', () => {
    const r = report([m('balance', 'work')])
    expect(mergeReports([clip('a', r)])).toBe(r)
  })

  it('takes the status a check had across clips, with matching wording', () => {
    const merged = mergeReports([
      clip('a', report([m('stance-width', 'work', 'Base and feet', 'narrow'), m('balance', 'good')])),
      clip('b', report([m('stance-width', 'work', 'Base and feet', 'narrow'), m('balance', 'good')])),
      clip('c', report([m('stance-width', 'good', 'Base and feet'), m('balance', 'work')])),
    ])!
    const stance = merged.metrics.find((x) => x.id === 'stance-width')!
    expect(stance.status).toBe('ok')
    // Wording comes from a clip where it missed, so "narrow" copy still applies.
    expect(stance.variant).toBe('narrow')
    expect(merged.metrics.find((x) => x.id === 'balance')!.status).toBe('ok')
  })

  it('leads the session with the fix that held across clips', () => {
    const merged = mergeReports([
      clip('a', report([m('balance', 'work', 'Power from the ground up'), m('quiet-head', 'work', 'Posture')])),
      clip('b', report([m('balance', 'work', 'Power from the ground up'), m('quiet-head', 'good', 'Posture')])),
    ])!
    expect(sessionFocus(merged).fixes[0].metric.id).toBe('balance')
  })

  it('pools shots and keeps only warnings every clip shares', () => {
    const merged = mergeReports([
      clip('a', report([m('balance', 'good')], [['wave', 20]], ['no ready', 'no shots'])),
      clip('b', report([m('balance', 'good')], [['broken', 18]], ['no ready'])),
    ])!
    expect(merged.shots).toHaveLength(2)
    expect(merged.sequences).toHaveLength(2)
    expect(merged.warnings).toEqual(['no ready'])
  })
})

describe('movementScore', () => {
  it('is 100 when everything is good', () => {
    const s = movementScore([clip('a', report([m('balance', 'good', 'Power from the ground up'), m('quiet-head', 'good', 'Posture')]))])!
    expect(s.score).toBe(100)
    expect(s.word).toBe('Flowing')
  })

  it('weighs each part of the body equally', () => {
    // Three good posture checks don't drown out one flow check to work on.
    const s = movementScore([
      clip('a', report([m('head-stack', 'good', 'Posture'), m('quiet-head', 'good', 'Posture'), m('knee-bend', 'good', 'Posture'), m('swing-flow', 'work', 'Flow')])),
    ])!
    expect(s.score).toBe(71)
    expect(s.groups.map((g) => g.group)).toEqual(['Flow', 'Posture'])
    expect(s.line).toContain('Posture led the way')
    expect(s.line).toContain('Flow has the most room')
  })

  it('is null with nothing measured', () => {
    expect(movementScore([clip('a', report([]))])).toBeNull()
  })
})

describe('pickReps', () => {
  it('pairs the cleanest wave with the most broken chain, across clips', () => {
    const pair = pickReps([
      clip('a', report([], [['together', 20], ['wave', 15]]), 10),
      clip('b', report([], [['broken', 22], ['wave', 19], ['soft', 6]]), 50),
    ])!
    expect(pair.best.clipId).toBe('b')
    expect(pair.best.seq.verdict).toBe('wave')
    expect(pair.best.t).toBe(51)
    expect(pair.worst!.seq.verdict).toBe('broken')
    expect(pair.same).toBe(false)
  })

  it('ranks drives without soft or unreadable shots', () => {
    expect(pickReps([clip('a', report([], [['unclear', 20]]))])).toBeNull()
    const one = pickReps([clip('a', report([], [['soft', 6], ['wave', 20]]))])!
    expect(one.kind).toBe('power')
    expect(one.worst).toBeNull()
  })

  it('falls back to soft shots, quietest body first', () => {
    const r = report([], [['soft', 6], ['soft', 7], ['soft', 8]])
    const turn = [300, 90, 160]
    r.sequences.forEach((s, i) => (s.links = [{ link: 'chest', curve: [], peak: 0, speed: turn[i], quiet: false, clear: true }]))
    const pair = pickReps([clip('a', r)])!
    expect(pair.kind).toBe('soft')
    expect(pair.best.index).toBe(1)
    expect(pair.worst!.index).toBe(0)
    expect(pair.same).toBe(false)
  })

  it('says when two reps read the same', () => {
    const pair = pickReps([clip('a', report([], [['wave', 14], ['wave', 20]]))])!
    expect(pair.best.shot.speed).toBe(20)
    expect(pair.same).toBe(true)
  })
})

describe('chainRead', () => {
  it('counts waves and names where it broke most', () => {
    const r = report([], [['broken', 20], ['broken', 20], ['wave', 20], ['soft', 5]])
    const read = chainRead([clip('a', r)])!
    expect(read.timed).toBe(3)
    expect(read.waves).toBe(1)
    expect(read.commonBreak).toBe('arm')
    expect(read.line).toContain('arm')
  })

  it('praises a day of clean waves', () => {
    const read = chainRead([clip('a', report([], [['wave', 20], ['wave', 20], ['wave', 20], ['together', 20]]))])!
    expect(read.line).toContain('one smooth wave')
  })
})

describe('from the feet up', () => {
  it('shows the feet and bow reads it has, and how to film the rest', () => {
    const rows = groundRead(report([m('inner-ankle', 'good', 'Base and feet'), m('level-hips', 'work', 'Base and feet')]))!
    expect(rows.find((r) => r.id === 'inner-ankle')).toMatchObject({ status: 'good', needs: null })
    expect(rows.find((r) => r.id === 'level-hips')?.status).toBe('work')
    const bow = rows.find((r) => r.id === 'whole-body-bow')!
    expect(bow.status).toBeNull()
    expect(bow.needs).toMatch(/side/)
  })
  it('puts what needs work first, with what to do and a drill, and says what to keep', () => {
    const rows = groundRead(report([m('inner-ankle', 'good', 'Base and feet'), m('level-hips', 'work', 'Base and feet')]))!
    expect(rows[0].id).toBe('level-hips')
    expect(rows[0].advice?.drill?.steps.length).toBeGreaterThan(1)
    expect(rows[1].keep).toBeTruthy()
    expect(rows[1].advice).toBeNull()
  })
  it('has a drill for every feet and bow read', () => {
    for (const id of ['whole-body-bow', 'inner-ankle', 'level-hips', 'knee-tracking', 'weight-forward', 'big-toe-push', 'foot-angle']) {
      expect(coachingFor(m(id, 'work', 'Base and feet')).drill, id).toBeTruthy()
    }
  })
  it('is empty without any measures', () => {
    expect(groundRead(report([]))).toBeNull()
    expect(groundRead(null)).toBeNull()
  })
})
