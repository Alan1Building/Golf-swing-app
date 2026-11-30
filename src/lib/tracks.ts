/**
 * Links the people found in each frame into players that persist through the
 * clip, so doubles footage (up to four players) can be analysed one player at
 * a time, and the same player keeps the same track when they cross another or
 * leave the frame for a while.
 */
import { lookDistance, typicalLook } from './appearance'
import { LM, type Point, type PoseFrame, type RawFrame } from './pose'

export type Track = {
  id: number
  /** One entry per analysed frame; landmarks are null where this player wasn't found. */
  frames: PoseFrame[]
  /** Fraction of frames the player was found in. */
  coverage: number
  /** Typical torso length on screen (video heights): bigger means closer to the camera. */
  size: number
  /** Typical clothing colours (see appearance.ts), when the analysis sampled them. */
  look?: number[]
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
/** Longest stretch out of view (about 3 seconds) after which fragments can be joined on position. */
const MAX_REJOIN = 90
/**
 * Colour-signature distances (see appearance.ts). On the test footage the
 * same player's fragments sit under 0.05 apart and different players over
 * 0.17, so these leave room either side.
 */
const SAME_LOOK = 0.1
/** Stricter bar for joining fragments far apart in time, where position can't help. */
const SAME_LOOK_FAR = 0.07
/** A person whose colours are this far from a track's is someone else, however close. */
const OTHER_LOOK = 0.3
/** Frames of colour history before a track's signature is trusted. */
const LOOK_WARMUP = 8

/** Frames each side of a possible colour change that must agree. */
const CHANGE_WINDOW = 15
/** Window-to-window colour distance that marks a different person. */
const CHANGE_LOOK = 0.14

/** The frame index where a track's colours switch to someone else's, if they do. */
function colourChange(t: { looks: Map<number, number[]> }): number | null {
  const entries = [...t.looks].sort((a, b) => a[0] - b[0])
  const w = CHANGE_WINDOW
  let best = -1
  let at = -1
  for (let k = w; k + w <= entries.length; k++) {
    const d = lookDistance(
      typicalLook(entries.slice(k - w, k).map((e) => e[1])),
      typicalLook(entries.slice(k, k + w).map((e) => e[1])),
    )
    if (d > best) {
      best = d
      at = k
    }
  }
  if (best <= CHANGE_LOOK) return null
  // The whole of each side must differ too, not just a brief patch of odd colours.
  const whole = lookDistance(
    typicalLook(entries.slice(0, at).map((e) => e[1])),
    typicalLook(entries.slice(at).map((e) => e[1])),
  )
  return whole > SAME_LOOK ? entries[at][0] : null
}

type Open = {
  id: number
  last: P
  /** Hip movement per frame, smoothed, for predicting where the player is next. */
  vel: P
  lastIndex: number
  torso: number
  /** Frame index to the index of this player among that frame's people. */
  hits: Map<number, number>
  looks: Map<number, number[]>
  /** Running colour signature (per-number moving average), or null before any colours are seen. */
  look: number[] | null
  lookCount: number
}

function blendLook(t: Open, look: number[] | undefined) {
  if (!look) return
  if (!t.look) {
    t.look = [...look]
    t.lookCount = 1
    return
  }
  const a = t.lookCount < LOOK_WARMUP ? 1 / (t.lookCount + 1) : 0.1
  for (let r = 0; r < look.length; r += 3) {
    if (look[r] < 0) continue
    for (let c = r; c < r + 3; c++) t.look[c] = t.look[r] < 0 ? look[c] : t.look[c] + (look[c] - t.look[c]) * a
  }
  t.lookCount++
}

/**
 * Tracks people through the clip on hip position, predicted motion and, when
 * the frames carry them, clothing colours. Each person in a frame joins the
 * best-matching track seen recently; otherwise starts a new track. Fragments
 * of one player (split by time out of view) are then joined.
 */
export function buildTracks(raw: RawFrame[], aspect: number): Track[] {
  const tracks: Open[] = []
  let nextId = 0

  raw.forEach((frame, i) => {
    const people = frame.people.map((lm, k) => ({
      lm,
      c: hipCenter(lm, aspect),
      torso: torsoLength(lm, aspect),
      look: frame.looks?.[k],
    }))
    // Every allowed pairing, best first.
    const pairs: { cost: number; t: Open; p: number }[] = []
    for (const t of tracks) {
      const gap = i - t.lastIndex
      if (gap > MAX_GAP) continue
      // Predict ahead, trusting the motion less the longer the player has been missing.
      const ahead = Math.min(gap, 5)
      const pred = { x: t.last.x + t.vel.x * ahead, y: t.last.y + t.vel.y * ahead }
      people.forEach((person, p) => {
        const d = Math.min(
          Math.hypot(person.c.x - pred.x, person.c.y - pred.y),
          Math.hypot(person.c.x - t.last.x, person.c.y - t.last.y),
        )
        const limit = Math.max(t.torso, person.torso) * (0.6 + 0.15 * gap)
        if (d > limit) return
        let lookCost = 0
        if (person.look && t.look && t.lookCount >= LOOK_WARMUP) {
          const ld = lookDistance(person.look, t.look)
          if (Number.isFinite(ld)) {
            if (ld > OTHER_LOOK) return
            lookCost = ld
          }
        }
        pairs.push({ cost: d / limit + 3 * lookCost, t, p })
      })
    }
    pairs.sort((a, b) => a.cost - b.cost)
    const usedTracks = new Set<Open>()
    const usedPeople = new Set<number>()
    for (const { t, p } of pairs) {
      if (usedTracks.has(t) || usedPeople.has(p)) continue
      usedTracks.add(t)
      usedPeople.add(p)
      const person = people[p]
      const gap = i - t.lastIndex
      const step = { x: (person.c.x - t.last.x) / gap, y: (person.c.y - t.last.y) / gap }
      t.vel = { x: t.vel.x * 0.6 + step.x * 0.4, y: t.vel.y * 0.6 + step.y * 0.4 }
      t.last = person.c
      t.lastIndex = i
      t.torso = t.torso * 0.8 + person.torso * 0.2
      t.hits.set(i, p)
      if (person.look) t.looks.set(i, person.look)
      blendLook(t, person.look)
    }
    people.forEach((person, p) => {
      if (usedPeople.has(p)) return
      const t: Open = {
        id: nextId++,
        last: person.c,
        vel: { x: 0, y: 0 },
        lastIndex: i,
        torso: person.torso,
        hits: new Map([[i, p]]),
        looks: new Map(),
        look: null,
        lookCount: 0,
      }
      if (person.look) t.looks.set(i, person.look)
      blendLook(t, person.look)
      tracks.push(t)
    })
  })

  // Split a track where its colours change for good: one player stepped in
  // front of another and the track carried on with the wrong one.
  for (let k = 0; k < tracks.length; k++) {
    const cut = colourChange(tracks[k])
    if (cut === null) continue
    const t = tracks[k]
    const later: Open = { ...t, id: nextId++, hits: new Map(), looks: new Map(), look: null, lookCount: 0 }
    for (const [i, k] of [...t.hits]) if (i >= cut) {
      later.hits.set(i, k)
      t.hits.delete(i)
    }
    for (const [i, l] of [...t.looks]) if (i >= cut) {
      later.looks.set(i, l)
      t.looks.delete(i)
    }
    tracks.push(later)
    k-- // check the first part again for another change
  }

  // Join fragments of the same player split by a stretch out of view. Two
  // fragments never seen in the same frame can be one player: join them when
  // their colours match, or, without colours, when the later one starts near
  // where the earlier one left off. Best match first, until none is left.
  const first = (t: Open) => Math.min(...t.hits.keys())
  const lastOf = (t: Open) => Math.max(...t.hits.keys())
  const centerAt = (t: Open, i: number) => hipCenter(raw[i].people[t.hits.get(i)!], aspect)
  const medianSize = (t: Open) => {
    const s = [...t.hits].map(([i, k]) => torsoLength(raw[i].people[k], aspect)).sort((a, b) => a - b)
    return s[Math.floor(s.length / 2)] ?? 0
  }
  const typical = new Map<Open, number[] | null>()
  const typicalOf = (t: Open) => {
    if (!typical.has(t)) typical.set(t, t.looks.size >= 5 ? typicalLook([...t.looks.values()]) : null)
    return typical.get(t)!
  }
  const overlaps = (a: Open, b: Open) => {
    const [small, big] = a.hits.size < b.hits.size ? [a, b] : [b, a]
    for (const i of small.hits.keys()) if (big.hits.has(i)) return true
    return false
  }
  const joinCost = (a: Open, b: Open): number | null => {
    const [A, B] = first(a) <= first(b) ? [a, b] : [b, a]
    if (overlaps(A, B)) return null
    // A's end to B's start; fragments that interleave in time (no shared frame) count as close.
    const gap = Math.max(1, first(B) - lastOf(A))
    const sizeRatio = Math.min(medianSize(A), medianSize(B)) / Math.max(medianSize(A), medianSize(B))
    const near = () => {
      if (first(B) < lastOf(A)) return true
      const pa = centerAt(A, lastOf(A))
      const pb = centerAt(B, first(B))
      return Math.hypot(pa.x - pb.x, pa.y - pb.y) <= Math.max(A.torso, B.torso) * Math.min(3, 0.6 + 0.05 * gap)
    }
    const la = typicalOf(A)
    const lb = typicalOf(B)
    const ld = la && lb ? lookDistance(la, lb) : NaN
    if (Number.isFinite(ld)) {
      if (gap <= MAX_REJOIN && ld <= SAME_LOOK && sizeRatio > 0.6 && near()) return ld
      if (ld <= SAME_LOOK_FAR && sizeRatio > 0.6) return ld + 0.01
      return null
    }
    if (first(B) > lastOf(A) && gap <= MAX_REJOIN && sizeRatio > 0.7 && near()) return 0.2 + gap / 1000
    return null
  }
  for (;;) {
    let best: { cost: number; a: Open; b: Open } | null = null
    for (let x = 0; x < tracks.length; x++)
      for (let y = x + 1; y < tracks.length; y++) {
        const cost = joinCost(tracks[x], tracks[y])
        if (cost !== null && (!best || cost < best.cost)) best = { cost, a: tracks[x], b: tracks[y] }
      }
    if (!best) break
    const { a, b } = best
    for (const [i, k] of b.hits) a.hits.set(i, k)
    for (const [i, l] of b.looks) a.looks.set(i, l)
    if (lastOf(b) > a.lastIndex) {
      a.torso = b.torso
      a.lastIndex = lastOf(b)
    }
    typical.delete(a)
    tracks.splice(tracks.indexOf(b), 1)
  }

  const n = Math.max(1, raw.length)
  const result: Track[] = tracks
    .filter((t) => t.hits.size >= Math.max(5, n * 0.1))
    .map((t) => {
      const look = typicalOf(t)
      return {
        id: t.id,
        frames: raw.map((f, i): PoseFrame => {
          const k = t.hits.get(i)
          if (k === undefined) return { t: f.t, landmarks: null }
          const world = f.world?.[k]
          return world ? { t: f.t, landmarks: f.people[k], world } : { t: f.t, landmarks: f.people[k] }
        }),
        coverage: t.hits.size / n,
        size: medianSize(t),
        ...(look ? { look } : {}),
      }
    })
  // The player filming themselves is usually the one seen most, biggest on screen.
  result.sort((a, b) => b.coverage * b.size - a.coverage * a.size)
  return result.map((t, i) => ({ ...t, id: i }))
}

/**
 * Puts one person back together when the tracker has split them into pieces
 * (after a swap or a long spell out of view that it couldn't join). Every
 * track whose colours sit within `maxDistance` of `look` and never shares a
 * frame with the best match is folded into it. Returns the same array when
 * nothing needed joining.
 */
export function joinPerson(tracks: Track[], look: number[], maxDistance: number): Track[] {
  const near = tracks
    .map((t, i) => ({ i, d: t.look ? lookDistance(t.look, look) : NaN }))
    .filter((x) => x.d < maxDistance)
    .sort((a, b) => a.d - b.d)
  if (near.length < 2) return tracks
  const best = tracks[near[0].i]
  const frames = [...best.frames]
  const folded = new Set<number>()
  for (const { i } of near.slice(1)) {
    const t = tracks[i]
    if (t.frames.some((f, k) => f.landmarks && frames[k]?.landmarks)) continue
    t.frames.forEach((f, k) => {
      if (f.landmarks) frames[k] = f
    })
    folded.add(i)
  }
  if (!folded.size) return tracks
  const seen = frames.filter((f) => f.landmarks).length
  const joined: Track = { ...best, frames, coverage: seen / Math.max(1, frames.length) }
  return tracks.filter((_, i) => !folded.has(i)).map((t) => (t === best ? joined : t))
}
