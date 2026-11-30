import { describe, expect, it } from 'vitest'
import { joinPerson, type Track } from '../lib/tracks'
import type { Point, PoseFrame } from '../lib/pose'
import { initialState, newClip, reducer, SAME_PERSON, type Source } from './model'
import { isMe, playerBox, shirtColor, shouldAsk } from './pickMe'

const RED = [0.8, 0.1, 0.1, 0.9, 0.1, 0.1, 0.1, 0.1, 0.1, 0.5, 0.4, 0.4]
const RED_2 = [0.82, 0.12, 0.1, 0.88, 0.12, 0.1, 0.1, 0.1, 0.12, 0.5, 0.4, 0.4]
const BLUE = [0.1, 0.1, 0.1, 0.2, 0.3, 0.8, 0.1, 0.1, 0.1, 0.5, 0.4, 0.4]

const source: Source = { id: 's', url: 'blob:s', name: 's', duration: 10, aspect: 16 / 9, addedAt: 0 }
const body = (x: number): Point[] => Array.from({ length: 33 }, (_, k) => ({ x: x + (k % 3) * 0.02, y: 0.3 + (k / 33) * 0.5, visibility: 1 }))
const frames = (n: number, seen: (i: number) => boolean, x = 0.3): PoseFrame[] =>
  Array.from({ length: n }, (_, i) => ({ t: i / 30, landmarks: seen(i) ? body(x) : null }))
const track = (id: number, look: number[] | undefined, f: PoseFrame[]): Track => ({ id, frames: f, coverage: 0, size: 0.1, ...(look ? { look } : {}) })

describe('this is me', () => {
  it('follows you into every clip, including ones added later', () => {
    let s = reducer(initialState(), { type: 'addClips', sources: [source], clips: [newClip(source), newClip(source)] })
    const [a, b] = s.clips
    s = reducer(s, { type: 'setMe', me: { look: RED, at: 1 }, clipId: a.id, player: 2 })
    expect(s.me?.look).toEqual(RED)
    expect(s.clips.find((c) => c.id === a.id)).toMatchObject({ player: 2, playerLook: RED })
    expect(s.clips.find((c) => c.id === b.id)?.playerLook).toEqual(RED)
    s = reducer(s, { type: 'addClips', sources: [source], clips: [newClip(source)] })
    expect(s.clips[0].playerLook).toEqual(RED)
    // A fresh analysis starts from you, not from whoever the tracker guessed.
    s = reducer(s, { type: 'resetPlayer', id: a.id })
    expect(s.clips.find((c) => c.id === a.id)).toMatchObject({ player: 0, playerLook: RED })
  })

  it('undoes a pick exactly', () => {
    let s = reducer(initialState(), { type: 'addClips', sources: [source], clips: [newClip(source)] })
    const before = { me: s.me, players: { [s.clips[0].id]: { player: 0, playerLook: undefined, pickSkipped: true } } }
    s = reducer(s, { type: 'setMe', me: { look: BLUE, at: 1 }, clipId: s.clips[0].id, player: 1 })
    s = reducer(s, { type: 'restorePlayers', ...before })
    expect(s.me).toBeNull()
    expect(s.clips[0]).toMatchObject({ player: 0, playerLook: undefined, pickSkipped: true })
  })

  it('asks who you are only when it needs to', () => {
    const clip = { ...newClip(source), analysis: { status: 'done' as const, progress: 1, error: null, raw: [], range: null } }
    const two = [{ look: RED }, { look: BLUE }]
    expect(shouldAsk(clip, two, null)).toBe(true)
    expect(shouldAsk(clip, [{ look: RED }], null)).toBe(false)
    expect(shouldAsk(clip, two, { look: RED_2, at: 0 })).toBe(false)
    expect(shouldAsk(clip, [{ look: BLUE }, { look: BLUE }], { look: RED, at: 0 })).toBe(true)
    expect(shouldAsk({ ...clip, pickSkipped: true }, two, null)).toBe(false)
    expect(isMe(two, 0, { look: RED_2, at: 0 })).toBe(true)
    expect(isMe(two, 1, { look: RED_2, at: 0 })).toBe(false)
  })

  it('puts you back together after the tracker split you in two', () => {
    const early = track(0, RED, frames(60, (i) => i < 25))
    const other = track(1, BLUE, frames(60, () => true, 0.7))
    const late = track(2, RED_2, frames(60, (i) => i > 35))
    const joined = joinPerson([early, other, late], RED, SAME_PERSON)
    expect(joined).toHaveLength(2)
    const you = joined.find((t) => t.look === RED)!
    expect(you.frames.filter((f) => f.landmarks).length).toBe(25 + 24)
    // Someone seen at the same time as you is never folded in, whatever they wear.
    const twin = track(3, RED_2, frames(60, (i) => i < 10))
    expect(joinPerson([early, twin], RED, SAME_PERSON)).toHaveLength(2)
  })

  it('makes a tap target around a player that stays on the video', () => {
    const box = playerBox(body(0.98))!
    expect(box.x + box.w).toBeLessThanOrEqual(1)
    expect(box.w).toBeGreaterThanOrEqual(0.07)
    expect(shirtColor(RED)).toBe('rgb(230, 26, 26)')
    expect(shirtColor(undefined)).toBeNull()
  })
})
