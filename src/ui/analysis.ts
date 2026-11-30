/**
 * Runs body tracking for clips, one at a time, each on its own hidden video
 * so the panes stay free to play while it works. Also derives everything the
 * screens show from a clip's raw frames (players, report, court), cached so
 * the panes and panels can share one computation.
 */
import { useMemo } from 'react'
import {
  NET_LINE,
  courtLines,
  courtMapFrom,
  courtSegmentToVideo,
  courtStats,
  makeCourtMap,
  videoToCourt,
  type CourtMap,
  type CourtStats,
} from '../lib/court'
import { buildHighlights, swingHits, type Highlights } from '../lib/highlights'
import { analyzeMovement, type MovementReport } from '../lib/movement'
import { ANALYSIS_FPS, analyzeVideo, feetMidpoint, loadPoseLandmarker, type Point, type PoseFrame, type RawFrame } from '../lib/pose'
import { buildTracks, joinPerson, type Track } from '../lib/tracks'
import { loadAnalysis, saveAnalysis } from './library'
import { loadHiddenVideo } from './media'
import { SAME_PERSON, analysisRange, pickTrack, type Action, type Clip, type Source } from './model'
import { scanCourt, scanPops } from './scan'

type Dispatch = (a: Action) => void

let queue: Promise<unknown> = Promise.resolve()
const running = new Map<string, AbortController>()

export function isQueued(clipId: string) {
  return running.has(clipId)
}

export function cancelAnalysis(clipId: string) {
  running.get(clipId)?.abort()
}

export function analyzeClip(clip: Clip, source: Source, dispatch: Dispatch) {
  if (running.has(clip.id)) return
  const ac = new AbortController()
  running.set(clip.id, ac)
  const range = analysisRange(clip)
  dispatch({ type: 'patchAnalysis', id: clip.id, patch: { status: 'queued', progress: 0, error: null } })
  void loadPoseLandmarker().catch(() => undefined)

  queue = queue.then(async () => {
    if (ac.signal.aborted) {
      dispatch({ type: 'patchAnalysis', id: clip.id, patch: { status: clip.analysis.raw.length ? 'done' : 'idle', progress: 0 } })
      return
    }
    dispatch({ type: 'patchAnalysis', id: clip.id, patch: { status: 'running', progress: 0 } })
    let video: HTMLVideoElement | null = null
    try {
      video = await loadHiddenVideo(source.url)
      let last = 0
      const raw = await analyzeVideo(
        video,
        (p) => {
          // Throttle progress updates to keep the screen smooth.
          if (p - last >= 0.02 || p === 1) {
            last = p
            dispatch({ type: 'patchAnalysis', id: clip.id, patch: { progress: p } })
          }
        },
        ac.signal,
        range,
      )
      const found = raw.some((f) => f.people.length > 0)
      dispatch({
        type: 'patchAnalysis',
        id: clip.id,
        patch: {
          status: 'done',
          progress: 1,
          raw,
          range,
          error: found ? null : "We couldn't find a player in this clip. Try one where your whole body is in frame.",
        },
      })
      dispatch({ type: 'resetPlayer', id: clip.id })
      void saveAnalysis(clip.id, raw, range)
      // While the video is loaded, find the court (unless the corners were tapped) and listen for shots.
      if (clip.court.taps.length !== 4 && !clip.court.auto?.confirmed) await findCourtWith(clip, video, range, dispatch)
      if (clip.pops === undefined) void listenFor(clip, source, dispatch)
    } catch (err) {
      const cancelled = (err as Error).name === 'AbortError'
      if (!cancelled) console.error(err)
      dispatch({
        type: 'patchAnalysis',
        id: clip.id,
        patch: cancelled
          ? { status: clip.analysis.raw.length ? 'done' : 'idle', progress: 0 }
          : { status: 'error', progress: 0, error: 'Body tracking failed to load. Check your connection and try again.' },
      })
    } finally {
      video?.remove()
      running.delete(clip.id)
    }
  })
}

// ---- Court finding and sound ---------------------------------------------------

const finding = new Set<string>()

/** True while the court is being looked for in a clip. */
export function isFindingCourt(clipId: string) {
  return finding.has(clipId)
}

async function findCourtWith(clip: Clip, video: HTMLVideoElement | string, range: { start: number; end: number }, dispatch: Dispatch) {
  if (finding.has(clip.id)) return
  finding.add(clip.id)
  dispatch({ type: 'set', patch: { courtError: null } })
  try {
    const auto = await scanCourt(video, range)
    dispatch({ type: 'patchCourt', id: clip.id, patch: { auto } })
  } catch (err) {
    console.error(err)
    dispatch({ type: 'patchCourt', id: clip.id, patch: { auto: null } })
  } finally {
    finding.delete(clip.id)
  }
}

/** Looks for the court lines in a clip, from the Court tools. */
export function findCourtFor(clip: Clip, source: Source, dispatch: Dispatch) {
  const range = clip.analysis.range ?? analysisRange(clip)
  // Show the spinner straight away.
  dispatch({ type: 'patchCourt', id: clip.id, patch: { auto: undefined } })
  void findCourtWith(clip, source.url, range, dispatch)
}

async function listenFor(clip: Clip, source: Source, dispatch: Dispatch) {
  const pops = await scanPops(source.url)
  dispatch({ type: 'patchClip', id: clip.id, patch: { pops } })
}

/** Loads a saved analysis from this device the first time a clip is shown. */
export async function restoreAnalysis(clip: Clip, dispatch: Dispatch) {
  if (clip.analysis.status !== 'stored') return
  dispatch({ type: 'patchAnalysis', id: clip.id, patch: { status: 'running', progress: 1 } })
  const saved = await loadAnalysis(clip.id)
  dispatch({
    type: 'patchAnalysis',
    id: clip.id,
    patch: saved ? { status: 'done', raw: saved.raw, range: saved.range, progress: 1 } : { status: 'idle', progress: 0 },
  })
}

// ---- Derived data -----------------------------------------------------------

export type Derived = {
  tracks: Track[]
  chosen: number
  frames: PoseFrame[]
  others: PoseFrame[][]
  report: MovementReport | null
  courtMap: CourtMap | null
  /** Where the court map came from. 'guess' is a found court the player hasn't confirmed yet. */
  courtFrom: 'taps' | 'found' | 'guess' | null
  lines: [Point, Point][]
  net: [Point, Point] | null
  stats: CourtStats | null
  /** Source time of analysis frame 0. */
  offset: number
  /** Every shot by anyone, grouped into rallies. */
  highlights: Highlights | null
}

const trackCache = new WeakMap<RawFrame[], Map<number, Track[]>>()
const reportCache = new WeakMap<PoseFrame[], Map<string, MovementReport | null>>()

function tracksFor(raw: RawFrame[], aspect: number): Track[] {
  let m = trackCache.get(raw)
  if (!m) trackCache.set(raw, (m = new Map()))
  let t = m.get(aspect)
  if (!t) m.set(aspect, (t = buildTracks(raw, aspect)))
  return t
}

const joinCache = new WeakMap<Track[], Map<string, Track[]>>()

/** The track list with the followed player's pieces joined into one (see joinPerson). */
function followed(tracks: Track[], look: number[] | undefined): Track[] {
  if (!look || tracks.length < 2) return tracks
  let m = joinCache.get(tracks)
  if (!m) joinCache.set(tracks, (m = new Map()))
  const key = look.join(',')
  let t = m.get(key)
  if (!t) m.set(key, (t = joinPerson(tracks, look, SAME_PERSON)))
  return t
}

function reportFor(frames: PoseFrame[], aspect: number, clip: Clip): MovementReport | null {
  if (!frames.length) return null
  let m = reportCache.get(frames)
  if (!m) reportCache.set(frames, (m = new Map()))
  const key = `${aspect}|${clip.view ?? ''}|${clip.hand ?? ''}`
  if (!m.has(key)) m.set(key, analyzeMovement(frames, aspect, { view: clip.view, hand: clip.hand }))
  return m.get(key) ?? null
}

export function derive(clip: Clip, aspect: number): Derived {
  const raw = clip.analysis.raw
  const tracks = raw.length ? followed(tracksFor(raw, aspect), clip.playerLook) : []
  const chosen = pickTrack(tracks, clip.player, clip.playerLook)
  const frames = tracks[chosen]?.frames ?? []
  const others = tracks.filter((_, i) => i !== chosen).map((t) => t.frames)
  const report = reportFor(frames, aspect, clip)
  const auto = clip.court.auto
  const tapped = clip.court.taps.length === 4 ? makeCourtMap(clip.court.taps, aspect, clip.court.mode) : null
  const found = !tapped && auto ? courtMapFrom(auto.toVideo) : null
  const courtMap = tapped ?? found
  const courtFrom = tapped ? 'taps' : found ? (auto!.sure || auto!.confirmed ? 'found' : 'guess') : null
  const lines = courtMap
    ? courtLines()
        .map(([a, b]) => courtSegmentToVideo(courtMap, a, b, aspect))
        .filter((l): l is [Point, Point] => l !== null)
    : []
  const net = courtMap ? courtSegmentToVideo(courtMap, NET_LINE[0], NET_LINE[1], aspect) : null
  let stats: CourtStats | null = null
  // A found court the player hasn't checked yet is shown, but not measured with.
  if (courtMap && courtFrom !== 'guess' && frames.length) {
    const path = frames.map((f) => (f.landmarks ? videoToCourt(courtMap, feetMidpoint(f.landmarks), aspect) : null))
    stats = courtStats(path, ANALYSIS_FPS)
  }
  const offset = clip.analysis.range?.start ?? clip.start
  const highlights = highlightsFor(clip, tracks, aspect, offset)
  return { tracks, chosen, frames, others, report, courtMap, courtFrom, lines, net, stats, offset, highlights }
}

const swingCache = new WeakMap<Track[], Map<number, ReturnType<typeof swingHits>>>()
const rallyCache = new Map<string, Highlights>()

/** Shots and rallies for a clip; also kept by clip id so playback can skip dead time. */
function highlightsFor(clip: Clip, tracks: Track[], aspect: number, offset: number): Highlights | null {
  const range = clip.analysis.status === 'done' ? clip.analysis.range : null
  let swings: ReturnType<typeof swingHits> = []
  if (range && tracks.length) {
    let m = swingCache.get(tracks)
    if (!m) swingCache.set(tracks, (m = new Map()))
    let hit = m.get(offset)
    if (!hit) m.set(offset, (hit = swingHits(tracks, aspect, offset)))
    swings = hit
  }
  if (!range && !clip.pops?.length) {
    rallyCache.delete(clip.id)
    return null
  }
  const h = buildHighlights({ start: clip.start, end: clip.end }, swings, clip.pops ?? null, range)
  rallyCache.set(clip.id, h)
  return h
}

/** The latest shots and rallies worked out for a clip, if any. */
export function highlightsOf(clipId: string): Highlights | null {
  return rallyCache.get(clipId) ?? null
}

export function useDerived(clip: Clip | null, source: Source | null): Derived | null {
  const aspect = source?.aspect ?? 16 / 9
  const raw = clip?.analysis.raw
  const player = clip?.player
  const playerLook = clip?.playerLook
  const view = clip?.view
  const hand = clip?.hand
  const court = clip?.court
  const range = clip?.analysis.range
  return useMemo(
    () => (clip ? derive(clip, aspect) : null),
    // Recompute only when the inputs to the analysis change, not on every trim drag.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [raw, player, playerLook, view, hand, court, range, aspect, clip?.id, clip?.pops, clip?.analysis.status],
  )
}
