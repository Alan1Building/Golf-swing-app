/**
 * Full sessions: turns a long phone-down recording (an hour or two of play)
 * into games, rallies and shots, without anyone trimming by hand.
 *
 * The heavy 3D body model costs about a tenth of a second per frame, and most
 * of a session is dead time (walking back, picking up balls, water breaks),
 * so the work runs in two passes:
 *
 * 1. A quick look: a light pose model a few times a second over the whole
 *    video, plus paddle pops heard in the sound. `findLiveWindows` marks
 *    every stretch that might be play. It errs on the side of keeping too
 *    much, because anything it drops is lost.
 * 2. A close look: the full model at 30 frames a second, only inside those
 *    windows. `ralliesInWindow` then finds the real rallies with the same shot
 *    and rally rules the app uses for a single clip (highlights.ts), and
 *    `groupGames` splits the rallies into games at the long breaks.
 *
 * Everything here is plain data in, plain data out, so the same code runs in
 * the cloud worker (cloud/splice.ts) and in the tests. Times are source
 * seconds (seconds into the video file) unless noted.
 */
import { median, percentile } from './body'
import { buildHighlights, swingHits, type Hit } from './highlights'
import { ANALYSIS_FPS, LM, type Point, type RawFrame, type TimeRange } from './pose'
import { buildTracks } from './tracks'

// ---- Pass 1: where might there be play? ---------------------------------------

/** Frames a second in the quick look. Enough to see players moving, cheap enough for two hours. */
export const SCAN_FPS = 5
/** Seconds kept either side of anything that looks like play, so no serve or last shot is cut off. */
export const WINDOW_PAD = 3
/** Gaps shorter than this between two live stretches are kept, so a rally isn't split in two. */
const JOIN_GAP = 6
/** Shorter stretches are noise (someone jogging after a ball). */
const MIN_WINDOW = 4
/** Pops this close together, two or more, are a ball going back and forth. */
const POP_RUN = 4
/** When more than this share of the video looks live, the quick look can't tell, so keep it all. */
const KEEP_ALL_SHARE = 0.85
/** More pops a second than this across the whole video means the sound is too busy to trust. */
const BUSY_POPS = 0.7
/** Longest piece of close-look work, so long windows can be spread over many machines. */
export const MAX_PIECE = 60

type XY = { x: number; y: number }
const midOf = (a: Point, b: Point): XY => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })

function bodyParts(lm: Point[], aspect: number) {
  const s = (p: XY) => ({ x: p.x * aspect, y: p.y })
  const hip = s(midOf(lm[LM.leftHip], lm[LM.rightHip]))
  const sh = s(midOf(lm[LM.leftShoulder], lm[LM.rightShoulder]))
  return {
    hip,
    torso: Math.max(0.01, Math.hypot(sh.x - hip.x, sh.y - hip.y)),
    lw: s(lm[LM.leftWrist]),
    rw: s(lm[LM.rightWrist]),
    feet: s(midOf(lm[LM.leftAnkle], lm[LM.rightAnkle])),
  }
}

/**
 * How busy the players are in each frame of the quick look: for each person,
 * matched to the nearest person in the frame before, how fast their hands and
 * feet move (torso lengths a second), averaged over the two busiest people.
 * Players in a rally move in quick bursts; between points they stroll.
 */
export function activity(frames: RawFrame[], aspect: number): number[] {
  const out: number[] = []
  let prev: ReturnType<typeof bodyParts>[] = []
  let prevT = -1
  for (const f of frames) {
    const now = f.people.map((lm) => bodyParts(lm, aspect))
    const dt = f.t - prevT
    const speeds: number[] = []
    if (prevT >= 0 && dt > 0 && dt < 1) {
      for (const p of now) {
        let best: (typeof prev)[number] | null = null
        let bestD = 2 * p.torso
        for (const q of prev) {
          const d = Math.hypot(p.hip.x - q.hip.x, p.hip.y - q.hip.y)
          if (d < bestD) {
            best = q
            bestD = d
          }
        }
        if (!best) continue
        const L = (p.torso + best.torso) / 2
        const v = (a: XY, b: XY) => Math.hypot(a.x - b.x, a.y - b.y) / L / dt
        const hands = Math.max(v(p.lw, best.lw), v(p.rw, best.rw))
        // Fast enough to be a tracking jump, not a person: leave it out.
        if (hands > 40) continue
        speeds.push(hands + 1.5 * v(p.feet, best.feet))
      }
    }
    speeds.sort((a, b) => b - a)
    out.push(speeds.length ? (speeds[0] + (speeds[1] ?? speeds[0])) / 2 : 0)
    prev = now
    prevT = f.t
  }
  return out
}

/** Splits values into low and high groups where the two are most distinct (Otsu's method). */
export function splitPoint(values: number[], bins = 64): number {
  const v = values.filter((x) => Number.isFinite(x))
  if (v.length < 2) return Infinity
  const lo = Math.min(...v)
  const hi = Math.max(...v)
  if (hi - lo < 1e-9) return Infinity
  const hist = new Array(bins).fill(0)
  for (const x of v) hist[Math.min(bins - 1, Math.floor(((x - lo) / (hi - lo)) * bins))]++
  let sumAll = 0
  hist.forEach((c, i) => (sumAll += c * i))
  let wB = 0
  let sumB = 0
  let best = 0
  let first = 0
  let last = 0
  for (let i = 0; i < bins; i++) {
    wB += hist[i]
    sumB += hist[i] * i
    if (!wB) continue
    const wF = v.length - wB
    if (!wF) break
    const between = wB * wF * (sumB / wB - (sumAll - sumB) / wF) ** 2
    if (between > best * (1 + 1e-9)) {
      best = between
      first = last = i
    } else if (between >= best * (1 - 1e-9)) last = i
  }
  // Every cut in an empty gap between the groups scores the same: cut in the middle of the gap.
  return lo + ((first + last) / 2 + 1) / bins * (hi - lo)
}

export type LiveScan = {
  /** Stretches that might hold play, padded, in order, not overlapping. */
  windows: TimeRange[]
  /** Activity per whole second of the video (see `activity`), for charts and tuning. */
  perSecond: number[]
  /** The activity level above which a second counts as live. */
  threshold: number
  /** True when the quick look couldn't separate play from rest and kept everything. */
  keptAll: boolean
}

/**
 * Where play might be, from the quick look's frames (source times, about
 * SCAN_FPS a second) and paddle pops (source times, or null with no sound).
 */
export function findLiveWindows(frames: RawFrame[], aspect: number, duration: number, pops: number[] | null): LiveScan {
  const seconds = Math.max(1, Math.ceil(duration))
  const act = activity(frames, aspect)
  // Per second: the busier end of that second's frames.
  const buckets: number[][] = Array.from({ length: seconds }, () => [])
  frames.forEach((f, i) => {
    const s = Math.floor(f.t)
    if (s >= 0 && s < seconds) buckets[s].push(act[i])
  })
  const raw = buckets.map((b) => (b.length ? percentile(b, 0.75) : 0))
  // A rolling median over three seconds smooths single-frame glitches.
  const perSecond = raw.map((_, i) => median(raw.slice(Math.max(0, i - 1), i + 2)))
  // Live play is the busier of the two kinds of time in a session. Lowering the
  // split a little keeps the quieter rallies (long dink exchanges) in.
  const split = splitPoint(perSecond.filter((x) => x > 0).map((x) => Math.log1p(x)))
  const threshold = Number.isFinite(split) ? Math.expm1(split) * 0.75 : Infinity
  const live = perSecond.map((x) => x >= threshold)

  // Two or more pops close together: a ball going back and forth.
  let heard = (pops ?? []).filter((t) => t >= 0 && t <= duration).sort((a, b) => a - b)
  // Sound busy with other courts or a crowd can't mark play (the same rule as highlights.ts).
  if (heard.length / Math.max(1, duration) > BUSY_POPS) heard = []
  for (let i = 1; i < heard.length; i++) {
    if (heard[i] - heard[i - 1] <= POP_RUN) {
      for (let s = Math.floor(heard[i - 1]); s <= Math.floor(heard[i]); s++) if (s < seconds) live[s] = true
    }
  }

  let windows = toWindows(live, duration)
  const share = windows.reduce((s, w) => s + w.end - w.start, 0) / Math.max(1, duration)
  const keptAll = share > KEEP_ALL_SHARE || (!windows.length && frames.length > 0 && !Number.isFinite(threshold))
  if (keptAll) windows = [{ start: 0, end: duration }]
  return { windows, perSecond, threshold, keptAll }
}

/** Live seconds to padded, joined windows. */
function toWindows(live: boolean[], duration: number): TimeRange[] {
  const runs: TimeRange[] = []
  let start = -1
  live.forEach((on, s) => {
    if (on && start < 0) start = s
    if (!on && start >= 0) {
      runs.push({ start, end: s })
      start = -1
    }
  })
  if (start >= 0) runs.push({ start, end: live.length })
  const padded = runs.map((r) => ({ start: Math.max(0, r.start - WINDOW_PAD), end: Math.min(duration, r.end + WINDOW_PAD) }))
  const joined: TimeRange[] = []
  for (const r of padded) {
    const last = joined[joined.length - 1]
    if (last && r.start - last.end < JOIN_GAP) last.end = Math.max(last.end, r.end)
    else joined.push({ ...r })
  }
  return joined.filter((w) => w.end - w.start >= MIN_WINDOW)
}

/**
 * Cuts windows into pieces of at most MAX_PIECE seconds, so the close look
 * can run on many machines at once. Pieces of one window are joined again
 * before rallies are found, so a cut never splits a rally.
 */
export function splitIntoPieces(windows: TimeRange[], maxPiece = MAX_PIECE): { window: number; start: number; end: number }[] {
  const out: { window: number; start: number; end: number }[] = []
  windows.forEach((w, window) => {
    const n = Math.max(1, Math.ceil((w.end - w.start) / maxPiece))
    const len = (w.end - w.start) / n
    for (let i = 0; i < n; i++) {
      // Cut on the 30 fps grid, so the pieces' frames join with no gap or repeat.
      const start = w.start + Math.round((i * len) * ANALYSIS_FPS) / ANALYSIS_FPS
      const end = i === n - 1 ? w.end : w.start + Math.round(((i + 1) * len) * ANALYSIS_FPS) / ANALYSIS_FPS
      out.push({ window, start, end })
    }
  })
  return out
}

// ---- Pass 2: rallies and shots --------------------------------------------------

export type SessionRally = {
  /** 1-based, in order through the session. */
  n: number
  /** Source times, including a short lead-in before the serve and lead-out after the last shot. */
  start: number
  end: number
  hits: Hit[]
  /** 1-based game number. */
  game: number
}

/**
 * Rallies inside one close-look window. `frames` are the window's frames at
 * 30 a second with source times; `pops` are source times or null.
 */
export function ralliesInWindow(frames: RawFrame[], window: TimeRange, aspect: number, pops: number[] | null): Omit<SessionRally, 'n' | 'game'>[] {
  if (!frames.length) return []
  const offset = frames[0].t
  const local = frames.map((f) => ({ ...f, t: f.t - offset }))
  const tracks = buildTracks(local, aspect)
  const swings = swingHits(tracks, aspect, offset)
  const analysed = { start: offset, end: frames[frames.length - 1].t }
  const h = buildHighlights(window, swings, pops, analysed)
  return h.rallies.map((r) => ({ start: r.start, end: r.end, hits: r.hits }))
}

// ---- Games ----------------------------------------------------------------------

/** A break at least this long always ends a game (or marks a rest between games). */
export const GAME_BREAK = 75
/** Shortest break that can end a game when it's also much longer than the usual pause between points. */
const MIN_GAME_BREAK = 40
/** How many times the usual pause between points a break must be to count as between games. */
const BREAK_RATIO = 3

export type Game = { n: number; start: number; end: number; rallies: number[] }

/**
 * Splits rallies into games at the long breaks. Between points players take
 * 10 to 25 seconds; between games they switch ends, talk and drink, which
 * takes a minute or more. Rallies must be in order.
 */
export function groupGames(rallies: { start: number; end: number }[]): number[] {
  if (!rallies.length) return []
  const gaps = rallies.slice(1).map((r, i) => r.start - rallies[i].end)
  const usual = gaps.length ? median(gaps) : 0
  const cut = Math.max(MIN_GAME_BREAK, Math.min(GAME_BREAK, usual * BREAK_RATIO))
  const games = [1]
  gaps.forEach((g) => games.push(games[games.length - 1] + (g >= cut ? 1 : 0)))
  return games
}

// ---- The whole session ------------------------------------------------------------

export type SessionSummary = {
  version: 1
  source: { name: string; duration: number; aspect: number; hasAudio: boolean }
  games: Game[]
  rallies: SessionRally[]
  /** Paddle pops heard across the whole video (source times), or null with no sound. */
  pops: number[] | null
  stats: { live: number; dead: number; shots: number; scanned: number; closeLook: number; keptAll: boolean }
}

/** Puts the rallies from every window together into games and a summary. */
export function assembleSession(
  source: SessionSummary['source'],
  perWindow: Omit<SessionRally, 'n' | 'game'>[][],
  pops: number[] | null,
  scan: Pick<LiveScan, 'windows' | 'keptAll'>,
): SessionSummary {
  const all = perWindow.flat().sort((a, b) => a.start - b.start)
  // Lead-ins can make neighbours from two windows overlap; merge those.
  const merged: Omit<SessionRally, 'n' | 'game'>[] = []
  for (const r of all) {
    const last = merged[merged.length - 1]
    if (last && r.start <= last.end) {
      last.end = Math.max(last.end, r.end)
      last.hits = [...last.hits, ...r.hits].sort((a, b) => a.t - b.t)
    } else merged.push({ ...r, hits: [...r.hits] })
  }
  const gameOf = groupGames(merged)
  const rallies: SessionRally[] = merged.map((r, i) => ({ ...r, n: i + 1, game: gameOf[i] }))
  const games: Game[] = []
  for (const r of rallies) {
    let g = games[games.length - 1]
    if (!g || g.n !== r.game) games.push((g = { n: r.game, start: r.start, end: r.end, rallies: [] }))
    g.end = r.end
    g.rallies.push(r.n)
  }
  const live = rallies.reduce((s, r) => s + r.end - r.start, 0)
  return {
    version: 1,
    source,
    games,
    rallies,
    pops,
    stats: {
      live,
      dead: Math.max(0, source.duration - live),
      shots: rallies.reduce((s, r) => s + r.hits.length, 0),
      scanned: source.duration,
      closeLook: scan.windows.reduce((s, w) => s + w.end - w.start, 0),
      keptAll: scan.keptAll,
    },
  }
}

/**
 * A rally's frames for the app: the close-look frames inside the rally, with
 * times measured from the rally's first frame (frame 0 is t = 0), as the app
 * stores a clip's analysis. Returns the range the frames cover.
 */
export function rallyFrames<F extends { t: number }>(frames: F[], rally: TimeRange): { range: TimeRange; raw: F[] } {
  const inside = frames.filter((f) => f.t >= rally.start - 1e-3 && f.t <= rally.end + 1e-3)
  if (!inside.length) return { range: { ...rally }, raw: [] }
  const start = inside[0].t
  const raw = inside.map((f, i) => ({ ...f, t: Math.round(i * 1e4 / ANALYSIS_FPS) / 1e4 }))
  return { range: { start, end: inside[inside.length - 1].t }, raw }
}

// ---- Packed frames ------------------------------------------------------------------

/**
 * Frames as the cloud stores them: numbers in flat lists rather than an
 * object per point, which makes the files about four times smaller. Each
 * person is 33 points of [x, y, z, visibility]; `w` is the 3D skeleton and
 * `l` the clothing colours, both lined up with `p` when present.
 */
export type PackedFrame = { t: number; p: number[][]; w?: number[][]; l?: number[][] }

const unpackPerson = (flat: number[]): Point[] => {
  const pts: Point[] = []
  for (let i = 0; i + 3 < flat.length; i += 4) pts.push({ x: flat[i], y: flat[i + 1], z: flat[i + 2], visibility: flat[i + 3] })
  return pts
}

export function unpackFrames(frames: PackedFrame[]): RawFrame[] {
  return frames.map((f) => {
    const out: RawFrame & { world?: Point[][] } = { t: f.t, people: f.p.map(unpackPerson) }
    if (f.w?.length) out.world = f.w.map(unpackPerson)
    if (f.l?.length) out.looks = f.l
    return out
  })
}

export function packFrames(frames: (RawFrame & { world?: Point[][] })[]): PackedFrame[] {
  const pack = (pts: Point[]) => pts.flatMap((p) => [p.x, p.y, p.z ?? 0, p.visibility ?? 0])
  return frames.map((f) => {
    const out: PackedFrame = { t: f.t, p: f.people.map(pack) }
    if (f.world?.length) out.w = f.world.map(pack)
    if (f.looks?.length) out.l = f.looks
    return out
  })
}
