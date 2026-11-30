import { Eye, EyeOff, Film, LoaderCircle, Plus, Sparkles, TriangleAlert, UserRound, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { CORNER_PROMPTS, makeCourtMap } from '../lib/court'
import { drawCourt, drawPendingPoints, drawPlayers, drawShapes, type Shape } from '../lib/drawing'
import { buildWave, waveAt } from '../lib/flowWave'
import { LM, feetMidpoint, frameAt, type Point } from '../lib/pose'
import { drawWave } from '../lib/waveDrawing'
import { useDerived } from './analysis'
import { useWorkspace } from './context'
import FlowMark from './FlowMark'
import { formatTime } from './format'
import { PANE_COLORS, PANE_LETTERS, analysisOutOfDate, clipLength } from './model'
import { isMe, shouldAsk } from './pickMe'
import PlayerPicker from './PlayerPicker'
import TrimBar from './TrimBar'

type DragShape = { kind: 'line' | 'circle'; start: Point; end: Point } | null

export const CLIP_MIME = 'application/x-pk-clip'

const NO_POINTS: Point[] = []
const NO_SHAPES: Shape[] = []

export default function VideoPane({ index }: { index: number }) {
  const ws = useWorkspace()
  const { state, dispatch } = ws
  const pane = state.panes[index]
  const clip = ws.clipAt(index)
  const source = ws.sourceOf(clip)
  const derived = useDerived(clip, source)
  const active = state.active === index
  const video = ws.videos[index]
  const aspect = source?.aspect ?? 16 / 9
  const tool = active ? state.tool : 'none'
  const marking = active && state.markingCourt

  const canvasRef = useRef<HTMLCanvasElement>(null)
  // The movement wave's light, screen-blended over the video (see waveDrawing.ts).
  const lightRef = useRef<HTMLCanvasElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  // In-progress drawing input, dropped whenever the tool or clip changes.
  const inputKey = `${state.tool}|${clip?.id}`
  const [pendingState, setPendingState] = useState<{ key: string; pts: Point[] }>({ key: '', pts: [] })
  const [dragState, setDragState] = useState<{ key: string; d: DragShape }>({ key: '', d: null })
  const pending = pendingState.key === inputKey ? pendingState.pts : NO_POINTS
  const drag = dragState.key === inputKey ? dragState.d : null
  const setPending = (pts: Point[]) => setPendingState({ key: inputKey, pts })
  const setDrag = (d: DragShape) => setDragState({ key: inputKey, d })
  const [dropping, setDropping] = useState(false)

  const analysis = clip?.analysis
  const busy = analysis?.status === 'queued' || analysis?.status === 'running'
  const shapes = clip?.shapes ?? NO_SHAPES
  const analyzed = !!clip && !!derived && analysis?.status === 'done' && !busy
  const several = analyzed && derived!.tracks.length > 1
  const autoAsk = several && shouldAsk(clip!, derived!.tracks, state.me)
  const asking = several && !marking && (state.picking === index || autoAsk)
  const youHere = !!derived && isMe(derived.tracks, derived.chosen, state.me)
  const wave = useMemo(() => (derived?.report ? buildWave(derived.report, derived.frames) : null), [derived])
  const waveOn = pane.overlays.wave && !!wave && !asking

  // ---- Overlay drawing ----------------------------------------------------------
  const draw = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const s = { w: canvas.width, h: canvas.height }
    ctx.clearRect(0, 0, s.w, s.h)
    const light = lightRef.current?.getContext('2d') ?? null
    light?.clearRect(0, 0, s.w, s.h)
    if (!clip || !video) return
    const local = video.currentTime - (derived?.offset ?? clip.start)
    const inRange = derived ? local >= -0.02 && local <= derived.frames.length / 30 + 0.02 : false
    if (derived && pane.overlays.court && derived.net && derived.lines.length) {
      const lm = inRange && !busy ? frameAt(derived.frames, local)?.landmarks : null
      drawCourt(ctx, derived.lines, derived.net, s, lm ? feetMidpoint(lm) : null)
    }
    if (derived && pane.overlays.skeleton && inRange && derived.frames.length && !busy) {
      const hand = derived.report ? (derived.report.hand === 'right' ? LM.rightWrist : LM.leftWrist) : null
      // Under the wave, the chosen player's skeleton goes quiet and the silk trail replaces the hand path.
      const trail = pane.overlays.trail && !waveOn ? hand : null
      drawPlayers(ctx, derived.frames, derived.others, local, s, trail, youHere && !asking ? 'YOU' : null, waveOn)
    }
    if (derived && wave && waveOn && inRange && !busy) {
      const f = waveAt(wave, derived.frames, local, aspect)
      if (f && light) drawWave(ctx, light, f, s, aspect)
    }
    const preview: Shape[] = []
    if (drag) {
      preview.push(
        drag.kind === 'line'
          ? { kind: 'line', a: drag.start, b: drag.end, color: state.color }
          : { kind: 'circle', center: drag.start, edge: drag.end, color: state.color },
      )
    }
    drawShapes(ctx, [...shapes, ...preview], s)
    if (pending.length) drawPendingPoints(ctx, pending, state.color, s)
    if (marking && clip.court.taps.length) drawPendingPoints(ctx, clip.court.taps, '#f3dca4', s)
  }, [clip, video, derived, pane.overlays, busy, drag, shapes, pending, state.color, marking, youHere, asking, wave, waveOn, aspect])

  const { setVideo } = ws
  const videoRef = useCallback((el: HTMLVideoElement | null) => setVideo(index, el), [setVideo, index])

  const drawRef = useRef(draw)
  useLayoutEffect(() => {
    drawRef.current = draw
    draw()
  }, [draw])

  // Keep the canvas pixel size matched to its on-screen size.
  useEffect(() => {
    const el = frameRef.current
    const canvas = canvasRef.current
    if (!el || !canvas) return
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      for (const c of [canvas, lightRef.current]) {
        if (!c) continue
        c.width = Math.max(1, Math.round(r.width * dpr))
        c.height = Math.max(1, Math.round(r.height * dpr))
      }
      drawRef.current()
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [clip?.id])

  // Follow the video while it plays.
  useEffect(() => {
    if (!video) return
    let raf = 0
    const loop = () => {
      drawRef.current()
      raf = requestAnimationFrame(loop)
    }
    const start = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(loop)
    }
    const stop = () => {
      cancelAnimationFrame(raf)
      drawRef.current()
    }
    video.addEventListener('play', start)
    video.addEventListener('pause', stop)
    video.addEventListener('seeked', stop)
    return () => {
      cancelAnimationFrame(raf)
      video.removeEventListener('play', start)
      video.removeEventListener('pause', stop)
      video.removeEventListener('seeked', stop)
    }
  }, [video])

  // ---- Pointer input -------------------------------------------------------------
  function toPoint(e: ReactPointerEvent): Point {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }
  }

  function onPointerDown(e: ReactPointerEvent) {
    if (!active || tool === 'none' || marking) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const p = toPoint(e)
    if (tool === 'line' || tool === 'circle') setDrag({ kind: tool, start: p, end: p })
  }

  function onPointerUp(e: ReactPointerEvent) {
    if (!clip) return
    if (!active) {
      dispatch({ type: 'set', patch: { active: index } })
      return
    }
    const p = toPoint(e)
    if (marking) {
      const taps = [...clip.court.taps, p]
      dispatch({ type: 'patchClip', id: clip.id, patch: { court: { ...clip.court, taps } } })
      if (taps.length === 4) {
        const ok = makeCourtMap(taps, aspect, clip.court.mode)
        dispatch({
          type: 'set',
          patch: {
            markingCourt: false,
            courtError: ok ? null : "Those points don't make a court shape. Tap the corners in the order shown and try again.",
          },
        })
        if (!ok) dispatch({ type: 'patchClip', id: clip.id, patch: { court: { ...clip.court, taps: [] } } })
      }
      return
    }
    if (tool === 'none') {
      ws.toggle(index)
      return
    }
    const addShape = (shape: Shape) => dispatch({ type: 'patchClip', id: clip.id, patch: { shapes: [...shapes, shape] } })
    if (drag) {
      if (Math.hypot(p.x - drag.start.x, p.y - drag.start.y) > 0.01) {
        addShape(
          drag.kind === 'line'
            ? { kind: 'line', a: drag.start, b: p, color: state.color }
            : { kind: 'circle', center: drag.start, edge: p, color: state.color },
        )
      }
      setDrag(null)
    } else if (tool === 'angle') {
      const pts = [...pending, p]
      if (pts.length === 3) {
        addShape({ kind: 'angle', a: pts[0], vertex: pts[1], c: pts[2], color: state.color })
        setPending([])
      } else setPending(pts)
    }
  }

  // ---- Drag and drop from the library or the desktop -----------------------------
  function onDrop(e: DragEvent) {
    e.preventDefault()
    setDropping(false)
    const id = e.dataTransfer.getData(CLIP_MIME)
    if (id) dispatch({ type: 'assign', pane: index, clipId: id })
    else if (e.dataTransfer.files?.length) ws.addFiles(e.dataTransfer.files)
  }

  const letter = PANE_LETTERS[index]
  const tagStyle = { '--tag': PANE_COLORS[index] } as CSSProperties
  const stale = clip ? analysisOutOfDate(clip) : false
  const compact = state.layout === 4

  return (
    <section
      className={['pane', active && 'active', dropping && 'dropping', !clip && 'empty'].filter(Boolean).join(' ')}
      style={tagStyle}
      onDragOver={(e) => {
        e.preventDefault()
        setDropping(true)
      }}
      onDragLeave={() => setDropping(false)}
      onDrop={onDrop}
      data-pane={letter}
    >
      <header className="pane-head" onClick={() => !active && dispatch({ type: 'set', patch: { active: index } })}>
        <span className="pane-tag">{letter}</span>
        {clip ? (
          <>
            <span className="pane-title" title={clip.name}>
              {clip.name}
            </span>
            <span className="pane-len">{formatTime(clipLength(clip), false)}</span>
            <span className="pane-status">
              {busy && (
                <span className="status-chip busy">
                  <LoaderCircle size={12} className="spin" />
                  {analysis?.status === 'queued' ? 'Queued' : `${Math.round((analysis?.progress ?? 0) * 100)}%`}
                </span>
              )}
              {!busy && analysis?.status === 'done' && !stale && !analysis.error && (
                <span className="status-chip done" title="Analyzed">
                  <Sparkles size={12} />
                  {/* Make room for the You button in narrow panes. */}
                  {!(several && state.layout !== 1) && 'Analyzed'}
                </span>
              )}
              {!busy && stale && (
                <span className="status-chip warn" title="The trim changed after this clip was analyzed">
                  <TriangleAlert size={12} />
                  Trim changed
                </span>
              )}
            </span>
            {several && (
              <button
                className={['pick-btn', youHere && 'on', state.picking === index && 'open'].filter(Boolean).join(' ')}
                onClick={(e) => {
                  e.stopPropagation()
                  if (state.picking === index) dispatch({ type: 'set', patch: { picking: null } })
                  else {
                    video?.pause()
                    dispatch({ type: 'set', patch: { picking: index, active: index, tool: 'none', markingCourt: false } })
                  }
                }}
                title={youHere ? 'Following you. Tap to pick someone else.' : 'Show which player is you'}
              >
                <UserRound size={13} />
                {!compact && <span>{youHere ? 'You' : 'Who are you?'}</span>}
              </button>
            )}
            <button
              className="icon-btn ghost"
              onClick={(e) => {
                e.stopPropagation()
                dispatch({ type: 'patchPane', pane: index, overlays: { skeleton: !pane.overlays.skeleton } })
              }}
              aria-label={pane.overlays.skeleton ? 'Hide skeleton' : 'Show skeleton'}
              title={pane.overlays.skeleton ? 'Hide skeleton' : 'Show skeleton'}
            >
              {pane.overlays.skeleton ? <Eye size={15} /> : <EyeOff size={15} />}
            </button>
            <button
              className="icon-btn ghost"
              onClick={(e) => {
                e.stopPropagation()
                dispatch({ type: 'assign', pane: index, clipId: null })
              }}
              aria-label="Clear this pane"
              title="Clear this pane"
            >
              <X size={15} />
            </button>
          </>
        ) : (
          <span className="pane-title muted">Empty</span>
        )}
      </header>

      <div className="pane-media">
        {clip && source ? (
          <div className="pane-frame" ref={frameRef} style={{ '--ar': aspect } as CSSProperties}>
            <video
              ref={videoRef}
              src={source.url}
              playsInline
              muted
              preload="auto"
              onLoadedMetadata={(e) => {
                e.currentTarget.currentTime = clip.start
              }}
            />
            <canvas
              ref={canvasRef}
              className={tool === 'none' && !marking ? 'overlay' : 'overlay drawing'}
              onPointerDown={onPointerDown}
              onPointerMove={(e) => drag && setDrag({ ...drag, end: toPoint(e) })}
              onPointerUp={onPointerUp}
              onPointerCancel={() => setDrag(null)}
              aria-label={`Video of ${clip.name}`}
            />
            <canvas ref={lightRef} className="overlay-light" aria-hidden />
            {several && <PlayerPicker pane={index} clip={clip} derived={derived!} asking={asking} auto={autoAsk} />}
            {marking && (
              <div className="stage-prompt">
                Tap the {CORNER_PROMPTS[clip.court.mode][clip.court.taps.length]} ({clip.court.taps.length + 1} of 4)
              </div>
            )}
            {busy && (
              <div className="pane-progress" aria-hidden>
                <span style={{ width: `${(analysis?.progress ?? 0) * 100}%` }} />
              </div>
            )}
          </div>
        ) : (
          <div className="pane-empty">
            <FlowMark size={compact ? 200 : 300} density={0.7} className="flow" />
            <strong>Drop a clip here</strong>
            <span>
              {index === 0 ? 'Film yourself playing, or add a video from your phone or computer.' : 'Compare another angle, or yourself from an earlier session.'}
            </span>
            <div className="pane-empty-actions">
              <button className="btn" onClick={() => ws.pickFiles()}>
                <Plus size={15} /> Add video
              </button>
              {state.clips.length > 0 && (
                <button className="btn ghost" onClick={() => dispatch({ type: 'set', patch: { active: index } })}>
                  <Film size={15} /> Pick from library
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {clip && source && (
        <TrimBar
          pane={index}
          clip={clip}
          source={source}
          video={video}
          shots={derived?.report?.shots ?? []}
          shotOffset={derived?.offset ?? clip.start}
          highlights={derived?.highlights ?? null}
          chosen={derived?.chosen ?? -1}
          analyzed={analysis?.status === 'done' && analysis.range ? analysis.range : null}
          compact={compact}
        />
      )}
    </section>
  )
}
