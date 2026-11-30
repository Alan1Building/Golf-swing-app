/**
 * Shot highlights: finds every shot in a clip, by anyone on court, groups
 * them into rallies, and marks the dead time between rallies so playback can
 * skip it.
 *
 * Two signals, both free and on-device:
 * - Swings: a fast peak in a player's paddle-hand speed (the same detector the
 *   movement checks use), run for every tracked player, inside the part of
 *   the clip that body tracking covered.
 * - Sound: the paddle "pop" is short, sharp and loud, so it stands out in the
 *   video's audio. Sound covers the whole clip, so rallies can be found past
 *   the analysed part, and a pop heard at a swing pins down the moment of
 *   contact.
 *
 * All times are in source seconds (seconds into the video file).
 */
import { dist, median, percentile, prepareFrames, rejectOutliers, torso, validMask, type Body } from './body'
import { detectShots } from './movement'
import { ANALYSIS_FPS, LM, type PoseFrame, type TimeRange } from './pose'

export type Hit = {
  /** Source time of contact. */
  t: number
  /** Track index of the player who hit it, when a swing was seen. */
  player: number | null
  /** A drive, serve or other full swing (as opposed to a dink, block or reset). */
  power: boolean
  /** True when the pop of the paddle was heard. */
  heard: boolean
}

export type Rally = { start: number; end: number; hits: Hit[] }

export type Highlights = {
  hits: Hit[]
  rallies: Rally[]
  /** Seconds of the clip outside every rally. */
  dead: number
  /** True when sound was used. */
  heard: boolean
}

/** Longest pause between two shots of one rally. Pickleball shots come every 1 to 2 seconds. */
export const RALLY_GAP = 3.5
/** Time shown before a rally's first shot (the serve's wind-up) and after its last. */
export const LEAD_IN = 1.2
export const LEAD_OUT = 1.8
/** A swing and a pop this close together are the same shot. */
const SAME_HIT = 0.25
/**
 * More pops per second than this across a clip means the sound is busy with
 * other courts or a crowd, so pops alone can't mark rallies (they still time
 * the swings that were seen). A doubles rally has about one shot a second,
 * and play is usually under half of a recording.
 */
const BUSY_POPS = 0.7

// ---- Swings -------------------------------------------------------------------

/** Per-frame speed of one landmark, in torso lengths per second. */
function speedOf(bodies: Body[], k: number, L: number, valid: boolean[]): number[] {
  return bodies.map((b, i) => (i === 0 || !valid[i] ? 0 : (dist(b[k], bodies[i - 1][k]) / L) * ANALYSIS_FPS))
}

/**
 * Swings by every player found in enough of the clip. `offset` is the source
 * time of analysis frame 0.
 */
export function swingHits(tracks: { frames: PoseFrame[]; coverage: number }[], aspect: number, offset: number): Hit[] {
  const hits: Hit[] = []
  tracks.forEach((track, player) => {
    if (track.coverage < 0.15) return
    const cleaned = rejectOutliers(track.frames, aspect)
    const bodies = prepareFrames(cleaned, aspect, 0.15)
    if (!bodies || bodies.length < 10) return
    const valid = validMask(cleaned)
    const L = median(bodies.map(torso)) || 1
    const left = speedOf(bodies, LM.leftWrist, L, valid)
    const right = speedOf(bodies, LM.rightWrist, L, valid)
    const v = percentile(right, 0.95) >= percentile(left, 0.95) ? right : left
    for (const s of detectShots(v)) hits.push({ t: offset + s.t, player, power: s.power, heard: false })
  })
  return hits.sort((a, b) => a.t - b.t)
}

// ---- Sound --------------------------------------------------------------------

/** Analysis step for the sound, in seconds. */
const HOP = 0.005
/** How much louder than the moment's background a click must be. */
const POP_RATIO = 5
/** Pops closer together than this are one pop (echoes, double contact). */
const POP_GAP = 0.2

/**
 * Times (seconds from the start of `samples`) of sharp, loud clicks such as
 * a paddle hitting the ball. Each short slice's high-frequency energy is
 * compared with the slices around it, so steady crowd noise, wind or talk
 * doesn't count, only sudden sharp sounds.
 */
export function findPops(samples: Float32Array, sampleRate: number): number[] {
  return findPopsDetailed(samples, sampleRate).map((p) => p.t)
}

/** Pops with their loudness (high-frequency level, and how far above the background). */
export function findPopsDetailed(samples: Float32Array, sampleRate: number): { t: number; level: number; ratio: number }[] {
  const hop = Math.max(1, Math.round(sampleRate * HOP))
  const n = Math.floor((samples.length - 1) / hop)
  if (n < 10) return []
  // Energy of the first difference: a cheap high-pass that favours the crack of a hit over voices.
  const e = new Float32Array(n)
  for (let k = 0; k < n; k++) {
    let s = 0
    const base = k * hop
    for (let i = 0; i < hop; i++) {
      const d = samples[base + i + 1] - samples[base + i]
      s += d * d
    }
    e[k] = Math.sqrt(s / hop)
  }
  // Background level: the median of the half second either side, sampled for speed.
  const half = Math.round(0.5 / HOP)
  const floor = new Float32Array(n)
  const stride = 10
  for (let k = 0; k < n; k += stride) {
    const win: number[] = []
    for (let j = Math.max(0, k - half); j < Math.min(n, k + half); j += 4) win.push(e[j])
    const m = median(win)
    for (let j = k; j < Math.min(n, k + stride); j++) floor[j] = m
  }
  // Ignore the quietest clicks in the whole clip: very faint ones are usually other courts.
  const loudEnough = percentile(Array.from(e), 0.9) * 0.8
  const peaks: { k: number; r: number }[] = []
  for (let k = 1; k < n - 1; k++) {
    const r = e[k] / (floor[k] + 1e-5)
    if (r >= POP_RATIO && e[k] >= loudEnough && e[k] >= e[k - 1] && e[k] > e[k + 1]) peaks.push({ k, r })
  }
  const ratioOf = new Map(peaks.map((p) => [p.k, p.r]))
  // Strongest first, then drop any within POP_GAP of a stronger one.
  peaks.sort((a, b) => b.r - a.r)
  const gap = POP_GAP / HOP
  const kept: number[] = []
  for (const p of peaks) if (kept.every((k) => Math.abs(k - p.k) >= gap)) kept.push(p.k)
  return kept.sort((a, b) => a - b).map((k) => ({ t: k * HOP, level: e[k], ratio: ratioOf.get(k) ?? 0 }))
}

// ---- Putting it together ----------------------------------------------------

/**
 * Shots and rallies for a clip. `swings` come from the analysed part
 * (`analysed`); `pops` (source times) may cover the whole clip, or be null
 * when the video has no sound.
 */
export function buildHighlights(clip: TimeRange, swings: Hit[], pops: number[] | null, analysed: TimeRange | null): Highlights {
  const inClip = (t: number) => t >= clip.start && t <= clip.end
  const inAnalysed = (t: number) => analysed !== null && t >= analysed.start - 0.05 && t <= analysed.end + 0.05
  const heardList = (pops ?? []).filter(inClip)
  const used = new Set<number>()
  const hits: Hit[] = []
  for (const s of swings) {
    if (!inClip(s.t)) continue
    // A pop at the swing marks the exact moment of contact.
    let best = -1
    let bestD = SAME_HIT
    heardList.forEach((p, i) => {
      const d = Math.abs(p - s.t)
      if (d <= bestD && !used.has(i)) {
        best = i
        bestD = d
      }
    })
    if (best >= 0) {
      used.add(best)
      hits.push({ ...s, t: heardList[best], heard: true })
    } else hits.push(s)
  }
  // Outside the analysed part, sound is all there is, if it's clean enough to trust.
  const busy = heardList.length / Math.max(1, clip.end - clip.start) > BUSY_POPS
  if (!busy) {
    heardList.forEach((p, i) => {
      if (!used.has(i) && !inAnalysed(p)) hits.push({ t: p, player: null, power: false, heard: true })
    })
  }
  hits.sort((a, b) => a.t - b.t)

  const rallies: Rally[] = []
  let run: Hit[] = []
  const close = () => {
    if (isRally(run)) {
      rallies.push({
        start: Math.max(clip.start, run[0].t - LEAD_IN),
        end: Math.min(clip.end, run[run.length - 1].t + LEAD_OUT),
        hits: run,
      })
    }
    run = []
  }
  for (const h of hits) {
    if (run.length && h.t - run[run.length - 1].t > RALLY_GAP) close()
    run.push(h)
  }
  close()
  // Lead-ins and lead-outs can overlap when rallies are close; merge those.
  const merged: Rally[] = []
  for (const r of rallies) {
    const last = merged[merged.length - 1]
    if (last && r.start <= last.end) {
      last.end = Math.max(last.end, r.end)
      last.hits = [...last.hits, ...r.hits]
    } else merged.push({ ...r, hits: [...r.hits] })
  }
  const inRallies = merged.reduce((s, r) => s + (r.end - r.start), 0)
  // Only shots inside a rally are listed; a lone arm movement between points isn't a shot.
  const shots = merged.flatMap((r) => r.hits)
  return { hits: shots, rallies: merged, dead: Math.max(0, clip.end - clip.start - inRallies), heard: pops !== null && heardList.length > 0 }
}

/**
 * A run of shots counts as a rally when two different players hit (a ball
 * going back and forth), or when three or more pops are heard in a row. A
 * single swing or a lone pop is more likely someone bouncing the ball or a
 * shot on the next court.
 */
function isRally(run: Hit[]): boolean {
  if (run.length < 2) return false
  const players = new Set(run.filter((h) => h.player !== null).map((h) => h.player))
  if (players.size >= 2) return true
  return run.filter((h) => h.heard).length >= 3
}

/** The rally a time falls in, or the index where it would go. */
export function rallyAt(rallies: Rally[], t: number): { index: number; inside: boolean } {
  for (let i = 0; i < rallies.length; i++) {
    if (t < rallies[i].start) return { index: i, inside: false }
    if (t <= rallies[i].end) return { index: i, inside: true }
  }
  return { index: rallies.length, inside: false }
}

/** Jumping to a shot lands this long before contact, so the swing is in view. */
export const SHOT_LEAD = 0.8

/**
 * Where "next shot" or "previous shot" should seek to from time t (both
 * source times): just before the next or previous contact, or null at the ends.
 */
export function shotJump(hits: Hit[], t: number, dir: 1 | -1): number | null {
  if (dir > 0) {
    const h = hits.find((x) => x.t - SHOT_LEAD > t + 0.05)
    return h ? h.t - SHOT_LEAD : null
  }
  for (let i = hits.length - 1; i >= 0; i--) if (hits[i].t - SHOT_LEAD < t - 0.3) return hits[i].t - SHOT_LEAD
  return null
}

/**
 * With "rallies only" on, where playback at time t should jump to: the start
 * of the next rally when t is in dead time, 'end' when it's past the last
 * rally, or null when t is inside a rally (or there are none).
 */
export function skipTo(rallies: Rally[], t: number): number | 'end' | null {
  if (!rallies.length) return null
  const { index, inside } = rallyAt(rallies, t)
  if (inside) return null
  return index < rallies.length ? rallies[index].start : 'end'
}
