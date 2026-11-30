import { describe, expect, it } from 'vitest'
import { analysisOutOfDate, initialState, newClip, pickTrack, reducer, type Source, type State } from './model'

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

describe('pickTrack', () => {
  // Four clothing regions, three colour numbers each.
  const look = (r: number, g: number, b: number) => [r, g, b, r, g, b, r, g, b, r, g, b]
  const red = look(0.8, 0.1, 0.1)
  const blue = look(0.1, 0.2, 0.8)
  const white = look(0.95, 0.95, 0.95)

  it('uses the stored index when no colours were saved', () => {
    expect(pickTrack([{ look: red }, { look: blue }], 1)).toBe(1)
    expect(pickTrack([{ look: red }], 3)).toBe(0)
  })

  it('finds the picked player again when the track order changes', () => {
    const tracks = [{ look: white }, { look: red }, { look: blue }]
    expect(pickTrack(tracks, 0, look(0.12, 0.21, 0.78))).toBe(2)
  })

  it('falls back to the stored index when nobody is a close match', () => {
    expect(pickTrack([{ look: red }, { look: white }], 1, blue)).toBe(1)
  })

  it('ignores tracks without colours', () => {
    expect(pickTrack([{}, { look: blue }], 0, blue)).toBe(1)
    expect(pickTrack([{}, {}], 1, blue)).toBe(1)
  })
})
