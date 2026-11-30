import { describe, expect, it } from 'vitest'
import { lookDistance, sampleLook, typicalLook } from './appearance'
import { LM, type Point, type RawFrame } from './pose'
import { buildTracks } from './tracks'

/** A standing stick figure centred at x = cx, from shoulders (y 0.3) to ankles (y 0.9). */
function figure(cx: number): Point[] {
  const lm: Point[] = Array.from({ length: 33 }, () => ({ x: cx, y: 0.5, z: 0, visibility: 1 }))
  const set = (k: number, dx: number, y: number) => (lm[k] = { x: cx + dx, y, z: 0, visibility: 1 })
  set(LM.nose, 0, 0.2)
  set(LM.leftEar, 0.015, 0.2)
  set(LM.rightEar, -0.015, 0.2)
  set(LM.leftShoulder, 0.06, 0.3)
  set(LM.rightShoulder, -0.06, 0.3)
  set(LM.leftHip, 0.04, 0.55)
  set(LM.rightHip, -0.04, 0.55)
  set(LM.leftKnee, 0.04, 0.72)
  set(LM.rightKnee, -0.04, 0.72)
  set(LM.leftAnkle, 0.04, 0.9)
  set(LM.rightAnkle, -0.04, 0.9)
  return lm
}

const RED = [0.8, 0.1, 0.1, 0.9, 0.9, 0.9, 0.1, 0.1, 0.1, 0.5, 0.4, 0.4]
const DARK = [0.1, 0.1, 0.1, 0.3, 0.4, 0.7, 0.1, 0.1, 0.1, 0.5, 0.4, 0.4]

describe('colour signatures', () => {
  it('reads clothing colours at the body regions', () => {
    const width = 100
    const height = 100
    const data = new Uint8ClampedArray(width * height * 4)
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const k = (y * width + x) * 4
        // Yellow cap above y 0.2, white shirt to y 0.55, black shorts below.
        const c = y < 19 ? [230, 200, 40] : y < 56 ? [240, 240, 240] : [20, 20, 20]
        data.set([...c, 255], k)
      }
    const look = sampleLook({ data, width, height }, figure(0.5))
    expect(look.slice(0, 3)).toEqual([0.902, 0.784, 0.157])
    expect(look[3]).toBeGreaterThan(0.9)
    expect(look[6]).toBeLessThan(0.1)
  })

  it('tells different players apart and ignores unseen regions', () => {
    expect(lookDistance(RED, RED)).toBe(0)
    expect(lookDistance(RED, DARK)).toBeGreaterThan(0.2)
    const unseenHead = [-1, -1, -1, ...RED.slice(3)]
    expect(lookDistance(unseenHead, RED)).toBe(0)
    expect(typicalLook([RED, RED, unseenHead])).toEqual(RED)
  })
})

describe('buildTracks with colours', () => {
  it('keeps two players apart when they meet and turn back', () => {
    // A walks right from 0.3 and B left from 0.7; they nearly touch, then
    // each goes back the way they came. Position and motion alone would
    // carry each track across to the other player.
    const raw: RawFrame[] = Array.from({ length: 120 }, (_, i) => {
      const s = i < 60 ? i / 60 : (120 - i) / 60
      const a = 0.3 + 0.19 * s
      const b = 0.7 - 0.19 * s
      const swap = i % 2 === 1
      return {
        t: i / 30,
        people: swap ? [figure(b), figure(a)] : [figure(a), figure(b)],
        looks: swap ? [DARK, RED] : [RED, DARK],
      }
    })
    const tracks = buildTracks(raw, 1)
    expect(tracks).toHaveLength(2)
    for (const t of tracks) {
      const xs = t.frames.map((f) => f.landmarks![LM.nose].x)
      const left = xs[0] < 0.5
      expect(xs.every((x) => (left ? x <= 0.5 : x >= 0.5))).toBe(true)
      expect(t.look).toEqual(left ? RED : DARK)
    }
  })

  it('joins a player back up after several seconds out of view, by colour', () => {
    // One player seen for 2 s, gone for 6 s (the camera looked away), then
    // back on the far side of the frame; another player is seen throughout.
    const raw: RawFrame[] = Array.from({ length: 300 }, (_, i) => {
      const people: Point[][] = [figure(0.85)]
      const looks = [DARK]
      if (i < 60) {
        people.push(figure(0.2))
        looks.push(RED)
      } else if (i >= 240) {
        people.push(figure(0.55))
        looks.push(RED)
      }
      return { t: i / 30, people, looks }
    })
    const tracks = buildTracks(raw, 1)
    expect(tracks).toHaveLength(2)
    const red = tracks.find((t) => t.look?.[0] === RED[0])!
    expect(red.coverage).toBeCloseTo(0.4)
    expect(red.frames[30].landmarks![LM.nose].x).toBeCloseTo(0.2)
    expect(red.frames[270].landmarks![LM.nose].x).toBeCloseTo(0.55)
  })

  it('does not join fragments of players dressed differently', () => {
    const raw: RawFrame[] = Array.from({ length: 300 }, (_, i) => ({
      t: i / 30,
      people: [figure(0.5)],
      looks: [i < 150 ? RED : DARK],
    }))
    expect(buildTracks(raw, 1)).toHaveLength(2)
  })
})
