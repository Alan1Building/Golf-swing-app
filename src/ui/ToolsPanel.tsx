import {
  Activity,
  ArrowLeftToLine,
  ArrowRightToLine,
  Circle,
  Copy,
  DraftingCompass,
  Grid2x2,
  LoaderCircle,
  MousePointer2,
  PenLine,
  RotateCcw,
  Scissors,
  Slash,
  Sparkles,
  Trash2,
  TriangleAlert,
  Undo2,
  X,
} from 'lucide-react'
import type { CSSProperties, ReactNode } from 'react'
import { CORNER_PROMPTS, type CourtMode, type Zone } from '../lib/court'
import { COLORS, type Tool } from '../lib/drawing'
import { ANALYSIS_FPS, MAX_ANALYSIS_SECONDS } from '../lib/pose'
import { useDerived } from './analysis'
import { useVideoClock, useWorkspace } from './context'
import { Card, Seg, Switch } from './controls'
import CourtDiagram from './CourtDiagram'
import PanelArt from './PanelArt'
import { formatTime } from './format'
import { PANE_COLORS, PANE_LETTERS, analysisOutOfDate, clipLength, type ToolMode } from './model'

const MODES: [ToolMode, ReactNode, string][] = [
  ['trim', <Scissors key="trim" size={19} />, 'Trim'],
  ['analyze', <Activity key="analyze" size={19} />, 'Analyze'],
  ['court', <Grid2x2 key="court" size={19} />, 'Court'],
  ['draw', <PenLine key="draw" size={19} />, 'Draw'],
]

export function Rail() {
  const { state, dispatch } = useWorkspace()
  return (
    <nav className="rail" aria-label="Tools">
      {MODES.map(([m, icon, label]) => (
        <button key={m} className={state.mode === m ? 'on' : ''} onClick={() => dispatch({ type: 'set', patch: { mode: m } })} aria-pressed={state.mode === m}>
          {icon}
          <span>{label}</span>
        </button>
      ))}
    </nav>
  )
}

export default function ToolsPanel() {
  const ws = useWorkspace()
  const { state, activeClip } = ws
  const title = MODES.find(([m]) => m === state.mode)?.[2]
  return (
    <aside className="tools">
      <PanelArt />
      <div className="tools-head">
        <span className="tools-title">
          {MODES.find(([m]) => m === state.mode)?.[1]}
          {title}
        </span>
        <ActiveChip />
      </div>
      <div className="tools-body">
        {!activeClip ? (
          <div className="tools-empty">
            <p>Add a video to pane {PANE_LETTERS[state.active]} to start. Drop it on the pane, or pick one from your library on the right.</p>
          </div>
        ) : state.mode === 'trim' ? (
          <TrimTools />
        ) : state.mode === 'analyze' ? (
          <AnalyzeTools />
        ) : state.mode === 'court' ? (
          <CourtTools />
        ) : (
          <DrawTools />
        )}
      </div>
      <AnalyzeButton />
    </aside>
  )
}

function ActiveChip() {
  const { state } = useWorkspace()
  return (
    <span className="active-chip" style={{ '--tag': PANE_COLORS[state.active] } as CSSProperties} title="Tools act on this pane">
      Pane {PANE_LETTERS[state.active]}
    </span>
  )
}

// ---- Trim -----------------------------------------------------------------------

function TrimTools() {
  const { state, dispatch, activeClip: clip, videos, sourceOf, seek } = useWorkspace()
  const { t } = useVideoClock(videos[state.active])
  if (!clip) return null
  const source = sourceOf(clip)
  const set = (patch: { start?: number; end?: number }) => dispatch({ type: 'patchClip', id: clip.id, patch })
  const len = clipLength(clip)
  const nudge = (which: 'start' | 'end', d: number) => {
    const v = clip[which] + d
    set({ [which]: v })
    seek(state.active, which === 'start' ? Math.max(v, 0) : Math.max(v, clip.start))
  }

  return (
    <>
      <Card>
        <div className="clip-card">
          {clip.thumb ? <img src={clip.thumb} alt="" /> : <div className="thumb-ph" />}
          <div>
            <input
              className="clip-name"
              value={clip.name}
              onChange={(e) => dispatch({ type: 'patchClip', id: clip.id, patch: { name: e.target.value } })}
              aria-label="Clip name"
            />
            <small>
              Full video {formatTime(source?.duration ?? 0, false)} · Trim {formatTime(len)}
            </small>
          </div>
        </div>
      </Card>

      <Card title="In and out points" icon={<Scissors size={15} />}>
        <div className="trim-row">
          <span className="trim-label">In</span>
          <span className="trim-time">{formatTime(clip.start)}</span>
          <div className="nudge">
            <button onClick={() => nudge('start', -1 / 30)} aria-label="In point one frame earlier">−</button>
            <button onClick={() => nudge('start', 1 / 30)} aria-label="In point one frame later">+</button>
          </div>
          <button className="btn small" onClick={() => set({ start: t })} title="Set the in point to the playhead (I)">
            <ArrowLeftToLine size={14} /> Playhead
          </button>
        </div>
        <div className="trim-row">
          <span className="trim-label">Out</span>
          <span className="trim-time">{formatTime(clip.end)}</span>
          <div className="nudge">
            <button onClick={() => nudge('end', -1 / 30)} aria-label="Out point one frame earlier">−</button>
            <button onClick={() => nudge('end', 1 / 30)} aria-label="Out point one frame later">+</button>
          </div>
          <button className="btn small" onClick={() => set({ end: t })} title="Set the out point to the playhead (O)">
            <ArrowRightToLine size={14} /> Playhead
          </button>
        </div>
        <div className="trim-length">
          <span>Length</span>
          <strong>{formatTime(len)}</strong>
        </div>
        {len > MAX_ANALYSIS_SECONDS && (
          <p className="note warn">
            <TriangleAlert size={14} /> Only the first {MAX_ANALYSIS_SECONDS} seconds of a trim are analyzed. Trim to the rally or drill you want feedback on.
          </p>
        )}
      </Card>

      <Card title="Cut" icon={<Copy size={15} />}>
        <div className="btn-grid">
          <button className="btn" onClick={() => dispatch({ type: 'split', id: clip.id, at: t })} disabled={t - clip.start < 0.2 || clip.end - t < 0.2} title="Split at the playhead (S)">
            <Scissors size={15} /> Split at playhead
          </button>
          <button className="btn" onClick={() => dispatch({ type: 'duplicate', id: clip.id })} title="Keep this trim as a separate clip in your library">
            <Copy size={15} /> Save as new clip
          </button>
          <button className="btn" onClick={() => set({ start: 0, end: source?.duration ?? clip.end })} disabled={clip.start === 0 && clip.end === source?.duration}>
            <RotateCcw size={15} /> Reset trim
          </button>
        </div>
        <p className="note">
          Splitting makes two clips in your library from the same video. Nothing is re-encoded, so cuts are instant.
        </p>
      </Card>

      <div className="shortcuts">
        <span><kbd>Space</kbd> play</span>
        <span><kbd>←</kbd><kbd>→</kbd> frame</span>
        <span><kbd>I</kbd><kbd>O</kbd> in/out</span>
        <span><kbd>S</kbd> split</span>
      </div>
    </>
  )
}

// ---- Analyze --------------------------------------------------------------------

function AnalyzeTools() {
  const { state, dispatch, activeClip: clip, activePane, sourceOf } = useWorkspace()
  const derived = useDerived(clip, sourceOf(clip))
  if (!clip) return null
  const a = clip.analysis
  const report = derived?.report
  const overlays = activePane.overlays
  const setOverlay = (o: Partial<typeof overlays>) => dispatch({ type: 'patchPane', pane: state.active, overlays: o })
  const stale = analysisOutOfDate(clip)

  return (
    <>
      <Card title="Body tracking" icon={<Activity size={15} />}>
        {a.status === 'idle' && (
          <p className="note">
            Finds every player's joints in each frame ({ANALYSIS_FPS} per second, up to {MAX_ANALYSIS_SECONDS} seconds of the trim), then checks
            how your whole body moves. Runs on your device; your video is never uploaded.
          </p>
        )}
        {(a.status === 'queued' || a.status === 'running') && (
          <div className="progress-block">
            <div className="progress-line">
              <span style={{ width: `${a.progress * 100}%` }} />
            </div>
            <small>{a.status === 'queued' ? 'Waiting for the other pane to finish…' : `Tracking players… ${Math.round(a.progress * 100)}%`}</small>
          </div>
        )}
        {a.status === 'done' && derived && (
          <div className="facts">
            <span>
              <strong>{derived.tracks.length}</strong> {derived.tracks.length === 1 ? 'player' : 'players'}
            </span>
            <span>
              <strong>{report?.shots.length ?? 0}</strong> shots
            </span>
            <span>
              <strong>{formatTime(a.range ? a.range.end - a.range.start : 0, false)}</strong> tracked
            </span>
          </div>
        )}
        {stale && (
          <p className="note warn">
            <TriangleAlert size={14} /> You changed the trim after analyzing. Run it again to match the new cut.
          </p>
        )}
        {a.error && <p className="note error">{a.error}</p>}
        {a.status === 'done' && derived && derived.tracks.length > 0 && !report && !a.error && (
          <p className="note error">This player isn't visible for enough of the clip to analyze. Try another player, or a clip where your whole body stays in frame.</p>
        )}
      </Card>

      <Card title="Overlays">
        <Switch checked={overlays.skeleton} onChange={(v) => setOverlay({ skeleton: v })} label="Skeleton" />
        <Switch checked={overlays.trail} onChange={(v) => setOverlay({ trail: v })} label="Paddle-hand path" />
        <Switch checked={overlays.court} onChange={(v) => setOverlay({ court: v })} label="Court lines" />
      </Card>

      {derived && derived.tracks.length > 1 && (
        <Card title="Player">
          <div className="chips">
            {derived.tracks.map((tr, i) => (
              <button key={tr.id} className={i === derived.chosen ? 'chip on' : 'chip'} onClick={() => dispatch({ type: 'patchClip', id: clip.id, patch: { player: i, playerLook: tr.look } })}>
                {i === 0 ? 'Player 1 · likely you' : `Player ${i + 1}`}
              </button>
            ))}
          </div>
        </Card>
      )}

      {report && (
        <Card title="Camera and hand">
          <Seg
            label="Camera angle"
            value={report.view}
            onChange={(v) => dispatch({ type: 'patchClip', id: clip.id, patch: { view: v === report.autoView ? undefined : v } })}
            options={[
              { value: 'front-back', label: 'Behind or front', badge: report.autoView === 'front-back' ? 'auto' : undefined },
              { value: 'side', label: 'Side-on', badge: report.autoView === 'side' ? 'auto' : undefined },
            ]}
          />
          <Seg
            label="Paddle hand"
            value={report.hand}
            onChange={(v) => dispatch({ type: 'patchClip', id: clip.id, patch: { hand: v === report.autoHand ? undefined : v } })}
            options={[
              { value: 'right', label: 'Right hand', badge: report.autoHand === 'right' ? 'auto' : undefined },
              { value: 'left', label: 'Left hand', badge: report.autoHand === 'left' ? 'auto' : undefined },
            ]}
          />
          <p className="note">From behind or in front we check your base, knees, turn and head. Side-on we check posture, weight, lean and push-off.</p>
        </Card>
      )}
    </>
  )
}

// ---- Court ----------------------------------------------------------------------

const ZONES: { key: Zone; label: string }[] = [
  { key: 'kitchen line', label: 'At the kitchen line' },
  { key: 'kitchen', label: 'In the kitchen' },
  { key: 'transition', label: 'Transition zone' },
  { key: 'baseline', label: 'Baseline area' },
]

function CourtTools() {
  const { state, dispatch, activeClip: clip, activePane, sourceOf, videos } = useWorkspace()
  const derived = useDerived(clip, sourceOf(clip))
  const { t } = useVideoClock(videos[state.active])
  if (!clip) return null
  const marking = state.markingCourt
  const hasCourt = !!derived?.courtMap
  const stats = derived?.stats
  const idx = stats ? Math.round((t - derived.offset) * ANALYSIS_FPS) : 0
  const current = stats ? (stats.path[Math.min(stats.path.length - 1, Math.max(0, idx))] ?? null) : null

  const start = () => {
    dispatch({ type: 'patchClip', id: clip.id, patch: { court: { ...clip.court, taps: [] } } })
    dispatch({ type: 'set', patch: { markingCourt: true, tool: 'none', courtError: null } })
    videos[state.active]?.pause()
  }

  return (
    <>
      <Card title="Court mapping" icon={<Grid2x2 size={15} />}>
        <Seg<CourtMode>
          label="What to tap"
          value={clip.court.mode}
          onChange={(m) => dispatch({ type: 'patchClip', id: clip.id, patch: { court: { mode: m, taps: [] } } })}
          options={[
            { value: 'full', label: '4 outer corners' },
            { value: 'near-half', label: 'My half' },
          ]}
        />
        {marking ? (
          <div className="marking">
            <span className="pulse" />
            <span>
              Tap the <strong>{CORNER_PROMPTS[clip.court.mode][clip.court.taps.length]}</strong> on pane {PANE_LETTERS[state.active]} ({clip.court.taps.length + 1} of 4)
            </span>
            <button className="icon-btn ghost" onClick={() => dispatch({ type: 'set', patch: { markingCourt: false } })} aria-label="Cancel">
              <X size={15} />
            </button>
          </div>
        ) : (
          <button className={hasCourt ? 'btn wide' : 'btn wide accent'} onClick={start}>
            {hasCourt ? 'Mark again' : 'Mark the court'}
          </button>
        )}
        {state.courtError && <p className="note error">{state.courtError}</p>}
        {hasCourt && (
          <Switch checked={activePane.overlays.court} onChange={(v) => dispatch({ type: 'patchPane', pane: state.active, overlays: { court: v } })} label="Show court lines" />
        )}
        {!hasCourt && !marking && (
          <p className="note">
            With the phone still, tap the court corners once. Then we can show where you stand, how far you move and your time at the kitchen line.
          </p>
        )}
        {hasCourt && !derived?.frames.length && <p className="note">Analyze the clip to see your court position.</p>}
      </Card>

      {stats && (
        <Card title="Court position">
          <div className="court-stats">
            <CourtDiagram path={stats.path} current={current} />
            <ul className="stat-list">
              <li>
                <span>Distance</span>
                <strong>{stats.distance.toFixed(0)} ft</strong>
              </li>
              <li>
                <span>Top speed</span>
                <strong>{stats.topSpeed.toFixed(1)} ft/s</strong>
              </li>
              {ZONES.map((z) => (
                <li key={z.key}>
                  <span>{z.label}</span>
                  <strong>{Math.round(stats.zones[z.key] * 100)}%</strong>
                </li>
              ))}
            </ul>
          </div>
          <p className="note">Kitchen line means within 3 ft behind it, where most points are won. Assumes the camera stays still.</p>
        </Card>
      )}
    </>
  )
}

// ---- Draw -----------------------------------------------------------------------

const DRAW_TOOLS: [Tool, ReactNode, string, string][] = [
  ['none', <MousePointer2 key="none" size={18} />, 'Select', 'Tap the video to play or pause.'],
  ['line', <Slash key="line" size={18} />, 'Line', 'Drag to draw a line, for example along the spine or a shin.'],
  ['angle', <DraftingCompass key="angle" size={18} />, 'Angle', 'Tap three points. The middle tap is the corner of the angle.'],
  ['circle', <Circle key="circle" size={18} />, 'Circle', 'Drag from the center out, for example around the head.'],
]

function DrawTools() {
  const { state, dispatch, activeClip: clip } = useWorkspace()
  if (!clip) return null
  const hint = DRAW_TOOLS.find(([t]) => t === state.tool)?.[3]
  return (
    <>
      <Card title="Tools" icon={<PenLine size={15} />}>
        <div className="tool-grid">
          {DRAW_TOOLS.map(([t, icon, label]) => (
            <button key={t} className={state.tool === t ? 'tool-tile on' : 'tool-tile'} onClick={() => dispatch({ type: 'set', patch: { tool: t, markingCourt: false } })}>
              {icon}
              <span>{label}</span>
            </button>
          ))}
        </div>
        <p className="note">{hint}</p>
      </Card>
      <Card title="Color">
        <div className="swatches">
          {COLORS.map((c) => (
            <button key={c} className={c === state.color ? 'swatch on' : 'swatch'} style={{ background: c }} onClick={() => dispatch({ type: 'set', patch: { color: c } })} aria-label={`Color ${c}`} />
          ))}
        </div>
      </Card>
      <Card title="Drawings">
        <div className="btn-grid two">
          <button className="btn" onClick={() => dispatch({ type: 'patchClip', id: clip.id, patch: { shapes: clip.shapes.slice(0, -1) } })} disabled={!clip.shapes.length}>
            <Undo2 size={15} /> Undo
          </button>
          <button className="btn" onClick={() => dispatch({ type: 'patchClip', id: clip.id, patch: { shapes: [] } })} disabled={!clip.shapes.length}>
            <Trash2 size={15} /> Clear
          </button>
        </div>
        <p className="note">Drawings stay with the clip, so they're there when you come back to it.</p>
      </Card>
    </>
  )
}

// ---- Primary action -------------------------------------------------------------

function AnalyzeButton() {
  const { state, activeClip: clip, analyze, analyzeAll, cancel, clipAt } = useWorkspace()
  const a = clip?.analysis
  const busy = a?.status === 'queued' || a?.status === 'running'
  const waiting = state.panes
    .slice(0, state.layout)
    .map((_, i) => clipAt(i))
    .filter((c) => c && (c.analysis.status === 'idle' || c.analysis.status === 'error')).length

  return (
    <div className="cta">
      {waiting > 1 && (
        <button className="cta-secondary" onClick={analyzeAll}>
          <Sparkles size={14} /> Analyze all {waiting} panes
        </button>
      )}
      {busy ? (
        <div className="cta-main busy">
          <span className="cta-fill" style={{ width: `${(a?.progress ?? 0) * 100}%` }} />
          <LoaderCircle size={18} className="spin" />
          <span>{a?.status === 'queued' ? 'Queued…' : `Tracking players… ${Math.round((a?.progress ?? 0) * 100)}%`}</span>
          <button className="cta-cancel" onClick={() => cancel(state.active)} aria-label="Cancel">
            <X size={16} />
          </button>
        </div>
      ) : (
        <button className="cta-main" onClick={() => analyze(state.active)} disabled={!clip}>
          <Sparkles size={18} />
          {a?.status === 'done' ? 'Track again' : 'Analyze my movement'}
        </button>
      )}
    </div>
  )
}
