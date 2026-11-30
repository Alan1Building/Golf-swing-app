import {
  Activity,
  Check,
  Hand,
  ScanSearch,
  SkipBack,
  SkipForward,
  Zap,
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
  UserRound,
  Waves,
  X,
} from 'lucide-react'
import { useEffect, type CSSProperties, type ReactNode } from 'react'
import { CORNER_PROMPTS, type CourtMode, type Zone } from '../lib/court'
import { COLORS, type Tool } from '../lib/drawing'
import { SHOT_LEAD, shotJump, type Hit } from '../lib/highlights'
import { verdictOf, type ShotSequence } from '../lib/sequencing'
import { ANALYSIS_FPS, MAX_ANALYSIS_SECONDS } from '../lib/pose'
import { findCourtFor, isFindingCourt, useDerived } from './analysis'
import { useVideoClock, useWorkspace } from './context'
import { Card, Seg, Switch } from './controls'
import CourtDiagram from './CourtDiagram'
import PanelArt from './PanelArt'
import SequenceGraph, { VerdictChip } from './SequenceGraph'
import { formatTime } from './format'
import { isMe, shirtColor } from './pickMe'
import { PANE_COLORS, PANE_LETTERS, analysisOutOfDate, clipLength, type ToolMode } from './model'

const MODES: [ToolMode, ReactNode, string][] = [
  ['trim', <Scissors key="trim" size={19} />, 'Trim'],
  ['analyze', <Activity key="analyze" size={19} />, 'Analyze'],
  ['shots', <Zap key="shots" size={19} />, 'Shots'],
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
        ) : state.mode === 'shots' ? (
          <ShotsTools />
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
            Finds every player's joints in 3D in each frame ({ANALYSIS_FPS} per second, up to {MAX_ANALYSIS_SECONDS} seconds of the trim), then
            checks how your whole body moves. Runs on your device; your video is never uploaded.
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
              <strong>{report?.shots.length ?? 0}</strong> of your shots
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
        {!stale && a.status === 'done' && a.raw.length > 0 && !a.raw.some((f) => f.world?.length) && (
          <p className="note">
            Tracked with the older 2D body tracking. Press Track again for 3D tracking.
          </p>
        )}
        {a.error && <p className="note error">{a.error}</p>}
        {a.status === 'done' && derived && derived.tracks.length > 0 && !report && !a.error && (
          <p className="note error">This player isn't visible for enough of the clip to analyze. Try another player, or a clip where your whole body stays in frame.</p>
        )}
      </Card>

      {derived && derived.tracks.length > 1 && <YouCard />}

      <Card title="Overlays">
        <Switch checked={overlays.wave} onChange={(v) => setOverlay({ wave: v })} label="Movement wave" />
        <Switch checked={overlays.skeleton} onChange={(v) => setOverlay({ skeleton: v })} label="Skeleton" />
        <Switch checked={overlays.trail} onChange={(v) => setOverlay({ trail: v })} label="Paddle-hand path" />
        <Switch checked={overlays.court} onChange={(v) => setOverlay({ court: v })} label="Court lines" />
      </Card>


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
  const source = sourceOf(clip)
  const derived = useDerived(clip, source)
  const { t } = useVideoClock(videos[state.active])
  const finding = clip ? isFindingCourt(clip.id) : false
  const auto = clip?.court.auto
  const tapped = clip?.court.taps.length === 4

  // Look for the court the first time the Court tools open on a clip that hasn't been checked.
  useEffect(() => {
    if (clip && source && auto === undefined && !tapped && !state.markingCourt && !isFindingCourt(clip.id)) findCourtFor(clip, source, dispatch)
  }, [clip, source, auto, tapped, state.markingCourt, dispatch])

  if (!clip) return null
  const marking = state.markingCourt
  const from = derived?.courtFrom ?? null
  const stats = derived?.stats
  const idx = stats ? Math.round((t - derived.offset) * ANALYSIS_FPS) : 0
  const current = stats ? (stats.path[Math.min(stats.path.length - 1, Math.max(0, idx))] ?? null) : null

  const startTapping = () => {
    dispatch({ type: 'patchClip', id: clip.id, patch: { court: { ...clip.court, taps: [] } } })
    dispatch({ type: 'set', patch: { markingCourt: true, tool: 'none', courtError: null } })
    videos[state.active]?.pause()
  }
  const findAgain = () => {
    if (!source) return
    dispatch({ type: 'set', patch: { markingCourt: false, courtError: null } })
    dispatch({ type: 'patchCourt', id: clip.id, patch: { taps: [] } })
    findCourtFor({ ...clip, court: { ...clip.court, taps: [] } }, source, dispatch)
  }
  const confirm = () => auto && dispatch({ type: 'patchCourt', id: clip.id, patch: { auto: { ...auto, confirmed: true } } })

  return (
    <>
      <Card title="Court mapping" icon={<Grid2x2 size={15} />}>
        {marking ? (
          <>
            <Seg<CourtMode>
              label="What to tap"
              value={clip.court.mode}
              onChange={(m) => dispatch({ type: 'patchClip', id: clip.id, patch: { court: { ...clip.court, mode: m, taps: [] } } })}
              options={[
                { value: 'full', label: '4 outer corners' },
                { value: 'near-half', label: 'My half' },
              ]}
            />
            <div className="marking">
              <span className="pulse" />
              <span>
                Tap the <strong>{CORNER_PROMPTS[clip.court.mode][clip.court.taps.length]}</strong> on pane {PANE_LETTERS[state.active]} ({clip.court.taps.length + 1} of 4)
              </span>
              <button className="icon-btn ghost" onClick={() => dispatch({ type: 'set', patch: { markingCourt: false } })} aria-label="Cancel">
                <X size={15} />
              </button>
            </div>
          </>
        ) : finding ? (
          <div className="court-status">
            <LoaderCircle size={16} className="spin" />
            <span>Finding the court lines…</span>
          </div>
        ) : from === 'found' ? (
          <>
            <div className="court-status ok">
              <Check size={16} />
              <span>{auto?.confirmed ? 'Court found and checked.' : 'Court found automatically.'}</span>
            </div>
            <p className="note">If the gold lines drift off the painted ones, tap the corners yourself.</p>
            <div className="btn-row">
              <button className="btn" onClick={findAgain}>
                <ScanSearch size={15} /> Find again
              </button>
              <button className="btn ghost" onClick={startTapping}>
                <Hand size={15} /> Tap corners
              </button>
            </div>
          </>
        ) : from === 'guess' ? (
          <>
            <div className="court-status ask">
              <ScanSearch size={16} />
              <span>Is this the court?</span>
            </div>
            <p className="note">Check that the gold lines sit on the painted lines on pane {PANE_LETTERS[state.active]}. We only measure your movement once you say yes.</p>
            <div className="btn-row">
              <button className="btn accent" onClick={confirm}>
                <Check size={15} /> Looks right
              </button>
              <button className="btn ghost" onClick={startTapping}>
                <Hand size={15} /> Tap corners
              </button>
            </div>
          </>
        ) : from === 'taps' ? (
          <>
            <div className="court-status ok">
              <Check size={16} />
              <span>Court marked by hand.</span>
            </div>
            <div className="btn-row">
              <button className="btn" onClick={startTapping}>
                <Hand size={15} /> Mark again
              </button>
              <button className="btn ghost" onClick={findAgain}>
                <ScanSearch size={15} /> Find it for me
              </button>
            </div>
          </>
        ) : (
          <>
            {auto === null && <p className="note">We couldn't pick out the court lines in this clip. Tap the four corners instead; it takes a few seconds.</p>}
            <button className="btn wide accent" onClick={startTapping}>
              <Hand size={15} /> Tap the corners
            </button>
            {auto === null && (
              <button className="btn wide ghost" onClick={findAgain}>
                <ScanSearch size={15} /> Try finding it again
              </button>
            )}
          </>
        )}
        {state.courtError && <p className="note error">{state.courtError}</p>}
        {derived?.courtMap && !marking && (
          <Switch checked={activePane.overlays.court} onChange={(v) => dispatch({ type: 'patchPane', pane: state.active, overlays: { court: v } })} label="Show court lines" />
        )}
        {from && from !== 'guess' && !derived?.frames.length && <p className="note">Analyze the clip to see your court position.</p>}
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

/** Who you are: the players in this clip, with you marked, and a way to pick again. */
function YouCard() {
  const { state, dispatch, activeClip: clip, sourceOf, videos } = useWorkspace()
  const derived = useDerived(clip, sourceOf(clip))
  if (!clip || !derived) return null
  const youHere = isMe(derived.tracks, derived.chosen, state.me)
  const pickOnVideo = () => {
    videos[state.active]?.pause()
    dispatch({ type: 'set', patch: { picking: state.active, tool: 'none', markingCourt: false } })
  }
  const choose = (i: number) => {
    const look = derived.tracks[i].look
    if (look) dispatch({ type: 'setMe', me: { look, at: Date.now() }, clipId: clip.id, player: i })
    else dispatch({ type: 'patchClip', id: clip.id, patch: { player: i } })
  }
  const others = derived.tracks.length - 1
  return (
    <Card title="You" icon={<UserRound size={15} />}>
      <p className="note">
        {youHere
          ? `Following you in every clip and rally. Your ${others === 1 ? 'opponent fades' : 'partner and opponents fade'} back, and every shot, check and report is yours.`
          : state.me
            ? "We couldn't spot you in this clip. Tap yourself on the video, or pick a player here."
            : 'Tap yourself on the video once, and every clip, shot and report follows you.'}
      </p>
      <div className="chips you-chips">
        {derived.tracks.map((tr, i) => {
          const color = shirtColor(tr.look)
          const mine = i === derived.chosen
          return (
            <button key={tr.id} className={mine ? 'chip on' : 'chip'} onClick={() => choose(i)} title={mine ? 'Shown as you' : 'This is me'}>
              {color && <i className="chip-swatch" style={{ background: color }} />}
              {mine && youHere ? 'You' : mine && !state.me ? 'Likely you' : `Player ${i + 1}`}
            </button>
          )
        })}
      </div>
      <div className="btn-row you-card-actions">
        <button className="btn" onClick={pickOnVideo}>
          <UserRound size={15} /> {youHere ? 'Pick again on the video' : 'Pick me on the video'}
        </button>
        {state.me && (
          <button className="btn ghost small" onClick={() => dispatch({ type: 'setMe', me: null })} title="Forget who you are on this device">
            Forget me
          </button>
        )}
      </div>
    </Card>
  )
}

// ---- Shots ----------------------------------------------------------------------

function ShotsTools() {
  const { state, dispatch, activeClip: clip, sourceOf, videos, seek } = useWorkspace()
  const derived = useDerived(clip, sourceOf(clip))
  const { t } = useVideoClock(videos[state.active])
  if (!clip) return null
  const h = derived?.highlights ?? null
  const a = clip.analysis
  const busy = a.status === 'queued' || a.status === 'running'
  const go = (time: number) => seek(state.active, Math.max(clip.start, time))
  const next = h ? shotJump(h.hits, t, 1) : null
  const prev = h ? shotJump(h.hits, t, -1) : null
  const who = (p: number | null) => (p === null ? 'Heard' : p === derived?.chosen ? 'You' : `Player ${p + 1}`)
  const trackedPart = a.range && a.range.end < clip.end - 0.5

  return (
    <>
      <Card title="Shot highlights" icon={<Zap size={15} />}>
        {!h ? (
          <p className="note">
            {busy
              ? 'Finding every shot as soon as tracking finishes…'
              : "Analyze the clip and we'll find every shot, by anyone on court, and group them into rallies so you can skip the dead time."}
          </p>
        ) : (
          <>
            <div className="facts">
              <span>
                <strong>{h.hits.length}</strong> shots
              </span>
              <span>
                <strong>{h.rallies.length}</strong> {h.rallies.length === 1 ? 'rally' : 'rallies'}
              </span>
              <span>
                <strong>{formatTime(h.dead, false)}</strong> dead time
              </span>
            </div>
            <div className="btn-row">
              <button className="btn" onClick={() => prev !== null && go(prev)} disabled={prev === null} title="Previous shot (P)">
                <SkipBack size={15} /> Previous
              </button>
              <button className="btn accent" onClick={() => next !== null && go(next)} disabled={next === null} title="Next shot (N)">
                Next shot <SkipForward size={15} />
              </button>
            </div>
            <Switch
              checked={state.skipDead}
              onChange={(v) => dispatch({ type: 'set', patch: { skipDead: v } })}
              label="Play rallies only"
              hint="Playback jumps over the time between rallies"
            />
            {h.hits.length === 0 && <p className="note">No rallies found in this part of the clip.</p>}
            <p className="note">
              {h.heard
                ? 'Shots are timed to the pop of the paddle.'
                : clip.pops === null
                  ? "This video has no sound, so shots come from the players' swings."
                  : "Shots come from the players' swings."}
              {h.heard && trackedPart && ' Past the tracked part, rallies come from sound alone.'}
            </p>
          </>
        )}
      </Card>

      <SequenceCard />

      {h && h.rallies.length > 0 && (
        <Card title="Rallies">
          <ol className="rally-list">
            {h.rallies.map((r, i) => {
              const on = t >= r.start && t <= r.end
              return (
                <li key={r.start} className={on ? 'on' : ''}>
                  <button className="rally-head" onClick={() => go(r.start)}>
                    <span>Rally {i + 1}</span>
                    <small>
                      {formatTime(r.start - clip.start, false)} · {r.hits.length} shots
                    </small>
                  </button>
                  <div className="rally-shots">
                    {r.hits.map((x) => (
                      <button
                        key={x.t}
                        className={['rally-shot', x.player === derived?.chosen && 'mine', x.power && 'power', Math.abs(t - (x.t - SHOT_LEAD)) < 0.4 && 'on'].filter(Boolean).join(' ')}
                        onClick={() => go(x.t - SHOT_LEAD)}
                        title={`${who(x.player)}${x.power ? ', power shot' : ''}${x.heard ? ', heard' : ''}`}
                      >
                        {formatTime(x.t - clip.start, false)}
                        <em>{who(x.player)}</em>
                        {x.player === derived?.chosen && <SeqDot seq={sequenceFor(x, derived)} />}
                      </button>
                    ))}
                  </div>
                </li>
              )
            })}
          </ol>
        </Card>
      )}
    </>
  )
}

/** The ground-up timeline for your shot under the playhead. */
function SequenceCard() {
  const { state, activeClip: clip, sourceOf, videos, seek } = useWorkspace()
  const derived = useDerived(clip, sourceOf(clip))
  const { t } = useVideoClock(videos[state.active])
  const report = derived?.report
  if (!clip || !derived || !report || !report.shots.length) return null
  const contact = (k: number) => derived.offset + report.shots[k].t
  // Follow the playhead: the shot shown is the last one whose lead-in has started.
  let k = 0
  for (let i = 0; i < report.shots.length; i++) if (contact(i) - SHOT_LEAD - 0.05 <= t) k = i
  const seq = report.sequences[k]
  const go = (i: number) => seek(state.active, Math.max(clip.start, contact(i) - SHOT_LEAD))
  const waves = report.sequences.filter((q) => q.power && q.verdict === 'wave').length
  const power = report.sequences.filter((q) => q.power).length

  return (
    <Card title="Ground-up sequencing" icon={<Waves size={15} />}>
      <div className="chips seq-picker" role="tablist" aria-label="Your shots">
        {report.sequences.map((q, i) => (
          <button
            key={q.frame}
            role="tab"
            aria-selected={i === k}
            className={i === k ? 'chip on' : 'chip'}
            onClick={() => go(i)}
            title={`Shot ${i + 1}, ${q.power ? 'power' : 'soft'}: ${verdictOf(q).label.toLowerCase()}`}
          >
            <span className={`seq-dot ${verdictOf(q).tone}`} aria-hidden />
            {i + 1}
          </button>
        ))}
      </div>
      <div className="seq-head">
        <span>
          Shot {k + 1} · {seq.power ? 'Power' : 'Soft'} · {formatTime(contact(k) - clip.start, false)}
        </span>
        <VerdictChip seq={seq} />
      </div>
      <SequenceGraph seq={seq} />
      <p className="seq-line">{seq.line}</p>
      {power > 0 && (
        <p className="note">
          {waves} of {power} power {power === 1 ? 'shot' : 'shots'} flowed from the ground up. Each row is that part's speed, scaled to its own top
          speed, and the gold bead is its peak.
        </p>
      )}
    </Card>
  )
}

/** The sequencing for one of your shots in the rally list, matched by time. */
function sequenceFor(hit: Hit, derived: NonNullable<ReturnType<typeof useDerived>>): ShotSequence | null {
  const r = derived.report
  if (!r) return null
  let best: ShotSequence | null = null
  let bestD = 0.35
  r.shots.forEach((s, i) => {
    const d = Math.abs(derived.offset + s.t - hit.t)
    if (d < bestD) {
      bestD = d
      best = r.sequences[i]
    }
  })
  return best
}

function SeqDot({ seq }: { seq: ShotSequence | null }) {
  if (!seq) return null
  const v = verdictOf(seq)
  return <span className={`seq-dot ${v.tone}`} title={v.label} aria-label={v.label} />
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
