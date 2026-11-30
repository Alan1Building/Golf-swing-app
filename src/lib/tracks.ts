/**
 * Links the people found in each frame into players that persist through the
 * clip, so doubles footage (up to four players) can be analysed one player at
 * a time.
 */
import { LM, type Point, type PoseFrame, type RawFrame } from './pose'

export type Track = {
  id: number
  /** One entry per analysed frame; landmarks are null where this player wasn't found. */
  frames: PoseFrame[]
  /** Fraction of frames the player was found in. */
  coverage: number
  /** Typical torso length on screen (video heights): bigger means closer to the camera. */
  size: number
}

type P = { x: number; y: number }

const hipCenter = (lm: Point[], aspect: number): P => ({
  x: ((lm[LM.leftHip].x + lm[LM.rightHip].x) / 2) * aspect,
  y: (lm[LM.leftHip].y + lm[LM.rightHip].y) / 2,
})

const torsoLength = (lm: Point[], aspect: number): number => {
  const s = { x: ((lm[LM.leftShoulder].x + lm[LM.rightShoulder].x) / 2) * aspect, y: (lm[LM.leftShoulder].y + lm[LM.rightShoulder].y) / 2 }
  const h = hipCenter(lm, aspect)
  return Math.hypot(s.x - h.x, s.y - h.y)
}

/** Frames a player may go missing for before a new track starts. */
const MAX_GAP = 15
/** Longest stretch out of view (about 3 seconds) after which fragments of one player can be joined. */
const MAX_REJOIN = 90

/**
 * Greedy nearest-neighbour tracking on hip position. Each person in a frame
 * joins the closest track seen recently, if it is within about one torso
 * length per frame of gap; otherwise starts a new track.
 */
export function buildTracks(raw: RawFrame[], aspect: number): Track[] {
  type Open = { id: number; last: P; lastIndex: number; torso: number; hits: Map<number, Point[]> }
  const tracks: Open[] = []
  let nextId = 0

  raw.forEach((frame, i) => {
    const people = frame.people.map((lm) => ({ lm, c: hipCenter(lm, aspect), torso: torsoLength(lm, aspect) }))
    // Every candidate pairing, closest first.
    const pairs: { d: number; t: Open; p: number }[] = []
    for (const t of tracks) {
      const gap = i - t.lastIndex
      if (gap > MAX_GAP) continue
      people.forEach((person, p) => {
        const d = Math.hypot(person.c.x - t.last.x, person.c.y - t.last.y)
        const limit = Math.max(t.torso, person.torso) * (0.6 + 0.15 * gap)
        if (d <= limit) pairs.push({ d, t, p })
      })
    }
    pairs.sort((a, b) => a.d - b.d)
    const usedTracks = new Set<Open>()
    const usedPeople = new Set<number>()
    for (const { t, p } of pairs) {
      if (usedTracks.has(t) || usedPeople.has(p)) continue
      usedTracks.add(t)
      usedPeople.add(p)
      const person = people[p]
      t.last = person.c
      t.lastIndex = i
      t.torso = t.torso * 0.8 + person.torso * 0.2
      t.hits.set(i, person.lm)
    }
    people.forEach((person, p) => {
      if (usedPeople.has(p)) return
      tracks.push({ id: nextId++, last: person.c, lastIndex: i, torso: person.torso, hits: new Map([[i, person.lm]]) })
    })
  })

  // Join fragments of the same player split by a stretch out of view: a later
  // track that starts after an earlier one ends, near where it left off.
  const first = (t: Open) => Math.min(...t.hits.keys())
  const lastOf = (t: Open) => Math.max(...t.hits.keys())
  const centerAt = (t: Open, i: number) => hipCenter(t.hits.get(i)!, aspect)
  tracks.sort((a, b) => first(a) - first(b))
  for (let a = 0; a < tracks.length; a++) {
    for (let b = a + 1; b < tracks.length; b++) {
      const A = tracks[a]
      const B = tracks[b]
      const gap = first(B) - lastOf(A)
      if (gap <= 0 || gap > MAX_REJOIN) continue
      const pa = centerAt(A, lastOf(A))
      const pb = centerAt(B, first(B))
      const limit = Math.max(A.torso, B.torso) * Math.min(3, 0.6 + 0.05 * gap)
      const sizeMatch = Math.min(A.torso, B.torso) / Math.max(A.torso, B.torso) > 0.7
      if (sizeMatch && Math.hypot(pa.x - pb.x, pa.y - pb.y) <= limit) {
        for (const [i, lm] of B.hits) A.hits.set(i, lm)
        A.torso = B.torso
        tracks.splice(b, 1)
        b = a // rescan: A's end has moved
      }
    }
  }

  const n = Math.max(1, raw.length)
  const result: Track[] = tracks
    .filter((t) => t.hits.size >= Math.max(5, n * 0.1))
    .map((t) => {
      const sizes = [...t.hits.values()].map((lm) => torsoLength(lm, aspect)).sort((a, b) => a - b)
      return {
        id: t.id,
        frames: raw.map((f, i) => ({ t: f.t, landmarks: t.hits.get(i) ?? null })),
        coverage: t.hits.size / n,
        size: sizes[Math.floor(sizes.length / 2)] ?? 0,
      }
    })
  // The player filming themselves is usually the one seen most, biggest on screen.
  result.sort((a, b) => b.coverage * b.size - a.coverage * a.size)
  return result.map((t, i) => ({ ...t, id: i }))
}
