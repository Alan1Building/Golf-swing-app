import { describe, expect, it } from 'vitest'
import { analysisOutOfDate, initialState, newClip, reducer, type Source, type State } from './model'

const source = (id: string, duration = 12): Source => ({ id, url: `blob:${id}`, name: id, duration, aspect: 16 / 9, addedAt: 0 })

function withClips(n: number, layout: 1 | 2 | 4 = 2): State {
  const sources = Array.from({ length: n }, (_, i) => source(`s${i}`))
  return reducer({ ...initialState(), layout }, { type: 'addClips', sources, clips: sources.map((s) => newClip(s)) })
}

describe('workspace reducer', () => {
  it('puts new clips into empty panes and grows the layout to fit', () => {
    const one = withClips(1, 1)
    expect(one.layout).toBe(1)
    expect(one.panes[0].clipId).toBe(one.clips[0].id)

    const three = withClips(3, 1)
    expect(three.layout).toBe(4)
    expect(three.panes.slice(0, 3).every((p) => p.clipId)).toBe(true)
  })

  it('keeps trims inside the video and at least 0.2 s long', () => {
    const s = withClips(1)
    const id = s.clips[0].id
    const a = reducer(s, { type: 'patchClip', id, patch: { start: -3, end: 40 } })
    expect(a.clips[0].start).toBe(0)
    expect(a.clips[0].end).toBe(12)
    const b = reducer(a, { type: 'patchClip', id, patch: { start: 5, end: 5 } })
    expect(b.clips[0].end - b.clips[0].start).toBeCloseTo(0.2)
  })

  it('splits a clip into two clips that share the source', () => {
    const s = withClips(1)
    const id = s.clips[0].id
    const t = reducer(s, { type: 'split', id, at: 4 })
    expect(t.clips).toHaveLength(2)
    const first = t.clips.find((c) => c.id === id)!
    const second = t.clips.find((c) => c.id !== id)!
    expect([first.start, first.end]).toEqual([0, 4])
    expect([second.start, second.end]).toEqual([4, 12])
    expect(second.sourceId).toBe(first.sourceId)
    // Too close to an edge: no split.
    expect(reducer(s, { type: 'split', id, at: 0.1 }).clips).toHaveLength(1)
  })

  it('removes a clip from panes and drops its source when nothing else uses it', () => {
    const s = withClips(2)
    const id = s.clips[0].id
    const t = reducer(s, { type: 'removeClip', id })
    expect(t.clips).toHaveLength(1)
    expect(t.panes.some((p) => p.clipId === id)).toBe(false)
    expect(Object.keys(t.sources)).toHaveLength(1)
  })

  it('flags an analysis that no longer matches the trim', () => {
    const s = withClips(1)
    const clip = { ...s.clips[0], analysis: { ...s.clips[0].analysis, status: 'done' as const, range: { start: 0, end: 12 } } }
    expect(analysisOutOfDate(clip)).toBe(false)
    expect(analysisOutOfDate({ ...clip, start: 2 })).toBe(true)
  })
})
