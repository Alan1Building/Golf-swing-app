/**
 * Workspace state: the clip library, the video panes and playback settings.
 *
 * A "source" is one video file the user added. A "clip" is a trimmed range of
 * a source (start to end, in source seconds) with its own analysis, court
 * marks and drawings. Splitting a clip makes two clips that share one source,
 * so cutting never copies or re-encodes video.
 */
import { lookDistance } from '../lib/appearance'
import type { CourtMode } from '../lib/court'
import type { Shape, Tool } from '../lib/drawing'
import type { Hand, View } from '../lib/movement'
import { MAX_ANALYSIS_SECONDS, type Point, type RawFrame, type TimeRange } from '../lib/pose'
import type { Track } from '../lib/tracks'

export type Source = {
  id: string
  url: string
  name: string
  duration: number
  aspect: number
  addedAt: number
}

export type AnalysisStatus = 'idle' | 'stored' | 'queued' | 'running' | 'done' | 'error'

export type Analysis = {
  /** 'stored' means a saved result exists on this device but isn't loaded yet. */
  status: AnalysisStatus
  progress: number
  error: string | null
  raw: RawFrame[]
  /** The source-time range the frames cover. Frame t = 0 is range.start. */
  range: TimeRange | null
}

export type Clip = {
  id: string
  sourceId: string
  name: string
  start: number
  end: number
  thumb: string | null
  createdAt: number
  analysis: Analysis
  /** Index of the chosen player in the clip's track list. */
  player: number
  /**
   * Clothing colours of the player to follow, used to find them again if the
   * track list changes. Set from the workspace-wide "this is me" pick (see
   * State.me), so every clip and rally follows the same person.
   */
  playerLook?: number[]
  /** The player was asked who they are in this clip and said "not now". */
  pickSkipped?: boolean
  view?: View
  hand?: Hand
  court: { mode: CourtMode; taps: Point[]; auto?: AutoCourt | null }
  shapes: Shape[]
  /**
   * Source times of paddle pops heard in the video's sound (see highlights.ts).
   * Null when the video has no usable sound; missing until it has been checked.
   */
  pops?: number[] | null
  /** Set on rallies cut from a full session in the cloud (see cloud.ts). */
  session?: ClipSession
}

/** Where a rally clip came from in a full session. */
export type ClipSession = {
  /** The cloud session id. */
  id: string
  game: number
  rally: number
  shots: number
}

/**
 * A court found automatically (see courtDetect.ts). Null on a clip means we
 * looked and found none. Tapped corners always win over a found court.
 */
export type AutoCourt = {
  /** Court feet to video units (x times the aspect ratio, y as a share of the height). */
  toVideo: number[]
  /** Share of the court's visible lines that sit on painted lines (0 to 1). */
  confidence: number
  /** Good enough to use without asking. */
  sure: boolean
  /** The player said it looks right. */
  confirmed?: boolean
}

/** `wave` is the flowing movement wave through the chosen player (see lib/flowWave.ts). */
export type Overlays = { skeleton: boolean; trail: boolean; court: boolean; wave: boolean }

export type Pane = { id: string; clipId: string | null; overlays: Overlays }

export type Layout = 1 | 2 | 4

export type ToolMode = 'trim' | 'analyze' | 'shots' | 'court' | 'draw'

export type State = {
  sources: Record<string, Source>
  clips: Clip[]
  /** Always four panes; the layout decides how many are shown. */
  panes: Pane[]
  layout: Layout
  active: number
  linked: boolean
  loop: boolean
  speed: number
  tool: Tool
  color: string
  markingCourt: boolean
  courtError: string | null
  /** Plays only the rallies, jumping over the dead time between them. */
  skipDead: boolean
  mode: ToolMode
  /** Which view the summary bar shows. */
  summary: SummaryTab
  /** The session summary, or the workspace with its tools. */
  screen: Screen
  /** Who "you" are, once picked; null until then. Kept on this device. */
  me: Me | null
  /** The pane showing "Which one is you?", if any. */
  picking: number | null
}

/** 'session' is the summary people land on after an analysis; 'tools' is the workspace. */
export type Screen = 'session' | 'tools'

export type SummaryTab = 'summary' | 'compare' | 'report'

/**
 * The person using the app, picked once by tapping themselves on a video.
 * Every clip copies `look` into its playerLook, so shots, feedback,
 * sequencing and reports follow them across clips and rallies.
 */
export type Me = {
  /** Typical clothing colours (see appearance.ts). */
  look: number[]
  /** When they picked themselves. */
  at: number
}

export const EMPTY_RAW: RawFrame[] = []

export const IDLE: Analysis = { status: 'idle', progress: 0, error: null, raw: EMPTY_RAW, range: null }

export const PANE_LETTERS = ['A', 'B', 'C', 'D'] as const
export const PANE_COLORS = ['#e6c47e', '#9fa3ff', '#e9a6c6', '#8fd3e8'] as const

const DEFAULT_OVERLAYS: Overlays = { skeleton: true, trail: true, court: true, wave: true }

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)

export function newClip(source: Source, start = 0, end = source.duration, name = source.name): Clip {
  return {
    id: uid(),
    sourceId: source.id,
    name,
    start,
    end,
    thumb: null,
    createdAt: Date.now(),
    analysis: IDLE,
    player: 0,
    court: { mode: 'full', taps: [] },
    shapes: [],
  }
}

export function initialState(): State {
  return {
    sources: {},
    clips: [],
    panes: PANE_LETTERS.map((_, i) => ({ id: `pane-${i}`, clipId: null, overlays: { ...DEFAULT_OVERLAYS } })),
    layout: 2,
    active: 0,
    linked: true,
    loop: true,
    speed: 0.5,
    tool: 'none',
    color: '#f3dca4',
    markingCourt: false,
    courtError: null,
    skipDead: false,
    mode: 'trim',
    summary: 'summary',
    screen: 'tools',
    me: null,
    picking: null,
  }
}

export type Action =
  | { type: 'hydrate'; sources: Source[]; clips: Clip[]; panes?: (string | null)[]; layout?: Layout }
  | { type: 'addClips'; sources: Source[]; clips: Clip[] }
  | { type: 'assign'; pane: number; clipId: string | null }
  | { type: 'patchClip'; id: string; patch: Partial<Clip> }
  | { type: 'patchAnalysis'; id: string; patch: Partial<Analysis> }
  | { type: 'patchCourt'; id: string; patch: Partial<Clip['court']> }
  | { type: 'removeClip'; id: string }
  | { type: 'split'; id: string; at: number }
  | { type: 'duplicate'; id: string }
  | { type: 'patchPane'; pane: number; overlays: Partial<Overlays> }
  | { type: 'set'; patch: Partial<Pick<State, 'layout' | 'active' | 'linked' | 'loop' | 'speed' | 'tool' | 'color' | 'markingCourt' | 'courtError' | 'skipDead' | 'mode' | 'summary' | 'picking' | 'screen'>> }
  /**
   * "This is me": remember who the player is and follow them in every clip.
   * `clipId` and `player` say where they tapped. Null forgets the pick.
   */
  | { type: 'setMe'; me: Me | null; clipId?: string; player?: number }
  /** Puts back clips' player picks as they were (undo). */
  | { type: 'restorePlayers'; me: Me | null; players: Record<string, Pick<Clip, 'player' | 'playerLook' | 'pickSkipped'>> }
  /** A fresh analysis finished: start from the likeliest player, or from you if you've been picked. */
  | { type: 'resetPlayer'; id: string }

const MIN_LENGTH = 0.2

/** Puts new clips into empty visible panes, growing the layout if needed. */
function placeClips(state: State, ids: string[]): State {
  let layout = state.layout
  const panes = state.panes.map((p) => ({ ...p }))
  let active = state.active
  let placed = 0
  for (const id of ids) {
    const visible = () => panes.slice(0, layout)
    let slot = visible().findIndex((p) => !p.clipId)
    if (slot < 0 && layout < 4) {
      layout = layout === 1 ? 2 : 4
      slot = visible().findIndex((p) => !p.clipId)
    }
    if (slot < 0) break
    panes[slot].clipId = id
    if (placed === 0) active = slot
    placed++
  }
  return { ...state, panes, layout, active }
}

export function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'hydrate': {
      const sources = { ...state.sources }
      for (const s of action.sources) sources[s.id] = s
      const known = new Set(state.clips.map((c) => c.id))
      const clips = [...state.clips, ...action.clips.filter((c) => !known.has(c.id)).map((c) => followMe(state.me, c))]
      const ids = new Set(clips.map((c) => c.id))
      const panes = state.panes.map((p, i) => {
        const want = action.panes?.[i]
        return want && ids.has(want) && !p.clipId ? { ...p, clipId: want } : p
      })
      // Coming back to analysed clips opens on their session summary.
      const analysed = state.clips.length === 0 && action.clips.some((c) => c.analysis.status === 'stored' || c.analysis.status === 'done')
      return { ...state, sources, clips, panes, layout: action.layout ?? state.layout, screen: analysed ? 'session' : state.screen }
    }
    case 'addClips': {
      const sources = { ...state.sources }
      for (const s of action.sources) sources[s.id] = s
      const next = { ...state, sources, clips: [...action.clips.map((c) => followMe(state.me, c)), ...state.clips] }
      return placeClips(next, action.clips.map((c) => c.id))
    }
    case 'assign': {
      const panes = state.panes.map((p, i) => (i === action.pane ? { ...p, clipId: action.clipId } : p))
      return { ...state, panes, active: action.pane, markingCourt: false }
    }
    case 'patchClip':
      return { ...state, clips: state.clips.map((c) => (c.id === action.id ? fixRange(state, { ...c, ...action.patch }) : c)) }
    case 'patchCourt':
      return { ...state, clips: state.clips.map((c) => (c.id === action.id ? { ...c, court: { ...c.court, ...action.patch } } : c)) }
    case 'patchAnalysis':
      return {
        ...state,
        clips: state.clips.map((c) => (c.id === action.id ? { ...c, analysis: { ...c.analysis, ...action.patch } } : c)),
      }
    case 'removeClip': {
      const clips = state.clips.filter((c) => c.id !== action.id)
      const panes = state.panes.map((p) => (p.clipId === action.id ? { ...p, clipId: null } : p))
      const used = new Set(clips.map((c) => c.sourceId))
      const sources = Object.fromEntries(Object.entries(state.sources).filter(([id]) => used.has(id)))
      return { ...state, clips, panes, sources }
    }
    case 'split': {
      const clip = state.clips.find((c) => c.id === action.id)
      if (!clip || action.at - clip.start < MIN_LENGTH || clip.end - action.at < MIN_LENGTH) return state
      const first: Clip = { ...clip, end: action.at, name: partName(clip.name, 1) }
      const second: Clip = { ...clip, id: uid(), start: action.at, name: partName(clip.name, 2), thumb: null, createdAt: Date.now() }
      const i = state.clips.indexOf(clip)
      const clips = [...state.clips.slice(0, i), second, first, ...state.clips.slice(i + 1)]
      return { ...state, clips }
    }
    case 'duplicate': {
      const clip = state.clips.find((c) => c.id === action.id)
      if (!clip) return state
      const copy: Clip = { ...clip, id: uid(), name: `${clip.name} (copy)`, createdAt: Date.now() }
      return { ...state, clips: [copy, ...state.clips] }
    }
    case 'setMe': {
      const look = action.me?.look
      const clips = state.clips.map((c) => {
        if (c.id === action.clipId && action.player !== undefined) return { ...c, player: action.player, playerLook: look, pickSkipped: undefined }
        // Clips without a match for the new look keep their stored index (see pickTrack).
        return look ? { ...c, playerLook: look } : { ...c, playerLook: undefined }
      })
      return { ...state, me: action.me, clips, picking: null }
    }
    case 'restorePlayers':
      return {
        ...state,
        me: action.me,
        clips: state.clips.map((c) => (action.players[c.id] ? { ...c, ...action.players[c.id] } : c)),
      }
    case 'resetPlayer':
      return { ...state, clips: state.clips.map((c) => (c.id === action.id ? { ...c, player: 0, playerLook: state.me?.look } : c)) }
    case 'patchPane':
      return {
        ...state,
        panes: state.panes.map((p, i) => (i === action.pane ? { ...p, overlays: { ...p.overlays, ...action.overlays } } : p)),
      }
    case 'set': {
      const next = { ...state, ...action.patch }
      if (next.active >= next.layout) next.active = 0
      return next
    }
  }
}

/** A clip added after "you" were picked follows you too. */
function followMe(me: Me | null, c: Clip): Clip {
  return me && !c.playerLook ? { ...c, playerLook: me.look } : c
}

function fixRange(state: State, c: Clip): Clip {
  const duration = state.sources[c.sourceId]?.duration ?? c.end
  const start = Math.min(Math.max(0, c.start), Math.max(0, duration - MIN_LENGTH))
  const end = Math.max(Math.min(duration, c.end), start + MIN_LENGTH)
  return start === c.start && end === c.end ? c : { ...c, start, end }
}

function partName(name: string, part: number) {
  const base = name.replace(/ · part \d+$/, '')
  return `${base} · part ${part}`
}

export const clipLength = (c: Clip) => Math.max(0, c.end - c.start)

/** Colour distance under which two tracks are taken to be the same person (same-player fragments sit under 0.05). */
export const SAME_PERSON = 0.12

/**
 * Which track to show for a clip. A player picked by hand is found again by their
 * clothing colours, so a rebuilt track list (after an app update, say) can't swap
 * people. Without colours, or with no close match, the stored index is used.
 */
export function pickTrack(tracks: Pick<Track, 'look'>[], player: number, look?: number[]): number {
  const fallback = Math.min(player, Math.max(0, tracks.length - 1))
  const found = look ? findPerson(tracks, look) : -1
  return found >= 0 ? found : fallback
}

/** The track whose clothing colours match `look`, or -1 when none is close enough. */
export function findPerson(tracks: Pick<Track, 'look'>[], look: number[]): number {
  let best = -1
  let bestDistance = SAME_PERSON
  tracks.forEach((t, i) => {
    const d = t.look ? lookDistance(t.look, look) : NaN
    if (d < bestDistance) {
      best = i
      bestDistance = d
    }
  })
  return best
}

/** True when the saved analysis no longer matches the clip's trim. */
export function analysisOutOfDate(c: Clip): boolean {
  const r = c.analysis.range
  if (!r || c.analysis.status !== 'done') return false
  const want = analysisRange(c)
  return Math.abs(r.start - want.start) > 0.05 || Math.abs(r.end - want.end) > 0.05
}

/**
 * The part of a clip the body tracking covers: the first 30 seconds of the
 * trim, or the whole rally for one cut from a full session (the cloud tracks
 * all of it).
 */
export const analysisRange = (c: Clip): TimeRange => ({ start: c.start, end: c.session ? c.end : Math.min(c.end, c.start + MAX_ANALYSIS_SECONDS) })

export type SetPatch = Extract<Action, { type: 'set' }>['patch']
