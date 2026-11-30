import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { COLORS, drawCourt, drawPendingPoints, drawPlayers, drawShapes, type Shape, type Tool } from '../lib/drawing'
import {
  CORNER_PROMPTS,
  NET_LINE,
  courtLines,
  courtStats,
  courtToVideo,
  makeCourtMap,
  videoToCourt,
  type CourtMode,
} from '../lib/court'
import { analyzeMovement, type Hand, type View } from '../lib/movement'
import {
  ANALYSIS_FPS,
  LM,
  MAX_ANALYSIS_SECONDS,
  analyzeVideo,
  feetMidpoint,
  frameAt,
  type Point,
  type RawFrame,
} from '../lib/pose'
import { buildTracks } from '../lib/tracks'
import CourtPanel from './CourtPanel'
import MovementReportPanel from './MovementReportPanel'

const FRAME = 1 / 30
const SPEEDS = [1, 0.5, 0.25, 0.125]

type Drag = { kind: 'line' | 'circle'; start: Point; end: Point } | null

function formatTime(t: number) {
  if (!Number.isFinite(t)) return '0:00.00'
  const m = Math.floor(t / 60)
  const s = t - m * 60
  return `${m}:${s.toFixed(2).padStart(5, '0')}`
}

export default function ClipViewer({ src, fileName }: { src: string; fileName: string }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)

  const [aspect, setAspect] = useState(9 / 16)
  const [duration, setDuration] = useState(0)
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(0.5)

  const [tool, setTool] = useState<Tool>('none')
  const [color, setColor] = useState(COLORS[0])
  const [shapes, setShapes] = useState<Shape[]>([])
  const [pending, setPending] = useState<Point[]>([])
  const [drag, setDrag] = useState<Drag>(null)

  const [raw, setRaw] = useState<RawFrame[]>([])
  const [progress, setProgress] = useState<number | null>(null)
  const [analysisError, setAnalysisError] = useState<string | null>(null)
  const [showSkeleton, setShowSkeleton] = useState(true)
  const [showTrail, setShowTrail] = useState(true)
  const abortRef = useRef<AbortController | null>(null)
  const [player, setPlayer] = useState(0)
  const [viewOverride, setViewOverride] = useState<View | undefined>()
  const [handOverride, setHandOverride] = useState<Hand | undefined>()

  const [courtMode, setCourtMode] = useState<CourtMode>('full')
  const [courtTaps, setCourtTaps] = useState<Point[]>([])
  const [markingCourt, setMarkingCourt] = useState(false)
  const [courtError, setCourtError] = useState<string | null>(null)
  const [showCourt, setShowCourt] = useState(true)

  const analyzing = progress !== null

  const tracks = useMemo(() => buildTracks(raw, aspect), [raw, aspect])
  const chosen = Math.min(player, Math.max(0, tracks.length - 1))
  const frames = useMemo(() => tracks[chosen]?.frames ?? [], [tracks, chosen])
  const others = useMemo(() => tracks.filter((_, i) => i !== chosen).map((t) => t.frames), [tracks, chosen])

  const report = useMemo(
    () => (frames.length ? analyzeMovement(frames, aspect, { view: viewOverride, hand: handOverride }) : null),
    [frames, aspect, viewOverride, handOverride],
  )

  const courtMap = useMemo(
    () => (courtTaps.length === 4 ? makeCourtMap(courtTaps, aspect, courtMode) : null),
    [courtTaps, aspect, courtMode],
  )
  const projectedLines = useMemo(
    () =>
      courtMap
        ? courtLines().map(([a, b]) => [courtToVideo(courtMap, a, aspect), courtToVideo(courtMap, b, aspect)] as [Point, Point])
        : [],
    [courtMap, aspect],
  )
  const projectedNet = useMemo(
    () => (courtMap ? (NET_LINE.map((p) => courtToVideo(courtMap, p, aspect)) as [Point, Point]) : null),
    [courtMap, aspect],
  )
  const stats = useMemo(() => {
    if (!courtMap || !frames.length) return null
    const path = frames.map((f) => (f.landmarks ? videoToCourt(courtMap, feetMidpoint(f.landmarks), aspect) : null))
    return courtStats(path, ANALYSIS_FPS)
  }, [courtMap, frames, aspect])

  // Expose analysis data for debugging and automated checks (?debug in the URL).
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has('debug')) {
      ;(window as unknown as { __clip: unknown }).__clip = { raw, tracks, frames, aspect, report, stats, courtTaps }
    }
  }, [raw, tracks, frames, aspect, report, stats, courtTaps])

  // ---- Drawing -----------------------------------------------------------
  const redraw = useCallback(() => {
    const canvas = canvasRef.current
    const video = videoRef.current
    if (!canvas || !video) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const s = { w: canvas.width, h: canvas.height }
    ctx.clearRect(0, 0, s.w, s.h)
    const t = video.currentTime
    if (showCourt && projectedNet && projectedLines.length) {
      const lm = frames.length && !analyzing ? frameAt(frames, t)?.landmarks : null
      drawCourt(ctx, projectedLines, projectedNet, s, lm ? feetMidpoint(lm) : null)
    }
    if (showSkeleton && frames.length > 0 && !analyzing) {
      const hand = report ? (report.hand === 'right' ? LM.rightWrist : LM.leftWrist) : null
      drawPlayers(ctx, frames, others, t, s, showTrail ? hand : null)
    }
    const preview: Shape[] = []
    if (drag) {
      preview.push(
        drag.kind === 'line'
          ? { kind: 'line', a: drag.start, b: drag.end, color }
          : { kind: 'circle', center: drag.start, edge: drag.end, color },
      )
    }
    drawShapes(ctx, [...shapes, ...preview], s)
    if (pending.length) drawPendingPoints(ctx, pending, color, s)
    if (markingCourt && courtTaps.length) drawPendingPoints(ctx, courtTaps, '#52d68a', s)
  }, [
    frames,
    others,
    showSkeleton,
    showTrail,
    shapes,
    drag,
    pending,
    color,
    analyzing,
    report,
    showCourt,
    projectedLines,
    projectedNet,
    markingCourt,
    courtTaps,
  ])

  // Keep the canvas pixel size matched to its on-screen size.
  useEffect(() => {
    const stage = stageRef.current
    const canvas = canvasRef.current
    if (!stage || !canvas) return
    const ro = new ResizeObserver(() => {
      const r = stage.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      canvas.width = Math.round(r.width * dpr)
      canvas.height = Math.round(r.height * dpr)
      redraw()
    })
    ro.observe(stage)
    return () => ro.disconnect()
  }, [redraw])

  useEffect(redraw, [redraw])

  // While playing, redraw every animation frame so the overlay follows the video.
  useEffect(() => {
    if (!playing) return
    let id = 0
    const tick = () => {
      const v = videoRef.current
      if (v) setTime(v.currentTime)
      redraw()
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [playing, redraw])

  // ---- Playback ----------------------------------------------------------
  useEffect(() => {
    const v = videoRef.current
    if (v) v.playbackRate = speed
  }, [speed, src])

  useEffect(() => () => abortRef.current?.abort(), [])

  const togglePlay = useCallback(() => {
    const v = videoRef.current
    if (!v || analyzing) return
    if (v.paused) {
      if (v.ended) v.currentTime = 0
      v.playbackRate = speed
      void v.play()
    } else {
      v.pause()
    }
  }, [analyzing, speed])

  const stepFrames = useCallback(
    (n: number) => {
      const v = videoRef.current
      if (!v || analyzing) return
      v.pause()
      v.currentTime = Math.min(Math.max(v.currentTime + n * FRAME, 0), v.duration || 0)
    },
    [analyzing],
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'SELECT') return
      if (e.key === ' ') {
        e.preventDefault()
        togglePlay()
      } else if (e.key === 'ArrowRight') stepFrames(1)
      else if (e.key === 'ArrowLeft') stepFrames(-1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [togglePlay, stepFrames])

  function jumpTo(t: number) {
    const v = videoRef.current
    if (!v) return
    v.pause()
    v.currentTime = t
    setTime(t)
  }

  // ---- Body tracking -----------------------------------------------------
  async function runAnalysis() {
    const v = videoRef.current
    if (!v) return
    abortRef.current?.abort()
    const ac = new AbortController()
    abortRef.current = ac
    setAnalysisError(null)
    setProgress(0)
    setRaw([])
    setPlayer(0)
    try {
      const result = await analyzeVideo(v, setProgress, ac.signal)
      if (result.every((f) => f.people.length === 0)) {
        setAnalysisError("We couldn't find a player in this video. Try a clip where your whole body is in frame.")
      }
      setRaw(result)
      setShowSkeleton(true)
      setTime(v.currentTime)
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        console.error(err)
        setAnalysisError('Body tracking failed to load. Check your connection and try again.')
      }
    } finally {
      setProgress(null)
    }
  }

  // ---- Court marking -----------------------------------------------------
  function startCourt() {
    setTool('none')
    setPending([])
    setCourtTaps([])
    setCourtError(null)
    setShowCourt(true)
    setMarkingCourt(true)
    videoRef.current?.pause()
  }

  function addCourtTap(p: Point) {
    const taps = [...courtTaps, p]
    setCourtTaps(taps)
    if (taps.length < 4) return
    setMarkingCourt(false)
    if (!makeCourtMap(taps, aspect, courtMode)) {
      setCourtTaps([])
      setCourtError("Those points don't make a court shape. Tap the corners in the order shown and try again.")
    }
  }

  // ---- Pointer input for drawing tools ----------------------------------
  function toPoint(e: ReactPointerEvent): Point {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }
  }

  function onPointerDown(e: ReactPointerEvent) {
    if (tool === 'none' || markingCourt) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const p = toPoint(e)
    if (tool === 'line' || tool === 'circle') setDrag({ kind: tool, start: p, end: p })
  }

  function onPointerMove(e: ReactPointerEvent) {
    if (drag) setDrag({ ...drag, end: toPoint(e) })
  }

  function onPointerUp(e: ReactPointerEvent) {
    const p = toPoint(e)
    if (markingCourt) {
      addCourtTap(p)
      return
    }
    if (tool === 'none') {
      togglePlay()
      return
    }
    if (drag) {
      const moved = Math.hypot(p.x - drag.start.x, p.y - drag.start.y) > 0.01
      if (moved) {
        setShapes((s) => [
          ...s,
          drag.kind === 'line'
            ? { kind: 'line', a: drag.start, b: p, color }
            : { kind: 'circle', center: drag.start, edge: p, color },
        ])
      }
      setDrag(null)
    } else if (tool === 'angle') {
      const pts = [...pending, p]
      if (pts.length === 3) {
        setShapes((s) => [...s, { kind: 'angle', a: pts[0], vertex: pts[1], c: pts[2], color }])
        setPending([])
      } else {
        setPending(pts)
      }
    }
  }

  function chooseTool(t: Tool) {
    setTool(t)
    setPending([])
    setDrag(null)
    setMarkingCourt(false)
  }

  const toolHint: Record<Tool, string> = {
    none: 'Tap the video to play or pause.',
    line: 'Drag to draw a line, e.g. along the spine or shin.',
    angle: 'Tap three points. The middle tap is the corner of the angle.',
    circle: 'Drag from the center out, e.g. around the head.',
  }

  return (
    <div className="viewer">
      <div className="stage-wrap">
        <div
          className="stage"
          ref={stageRef}
          style={{ aspectRatio: String(aspect), width: `min(100%, calc(68vh * ${aspect}))` }}
        >
          <video
            ref={videoRef}
            src={src}
            playsInline
            muted
            preload="auto"
            onLoadedMetadata={(e) => {
              const v = e.currentTarget
              if (v.videoWidth && v.videoHeight) setAspect(v.videoWidth / v.videoHeight)
              setDuration(v.duration)
            }}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            onSeeked={(e) => {
              setTime(e.currentTarget.currentTime)
              redraw()
            }}
            onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
          />
          <canvas
            ref={canvasRef}
            className={tool === 'none' && !markingCourt ? 'overlay' : 'overlay drawing'}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={() => setDrag(null)}
            aria-label={`Video of ${fileName}`}
          />
          {markingCourt && (
            <div className="stage-prompt">
              Tap the {CORNER_PROMPTS[courtMode][courtTaps.length]} ({courtTaps.length + 1} of 4)
            </div>
          )}
          {analyzing && (
            <div className="analyzing">
              <div>Tracking players… {Math.round((progress ?? 0) * 100)}%</div>
              <div className="bar">
                <span style={{ width: `${(progress ?? 0) * 100}%` }} />
              </div>
              <button className="ghost" onClick={() => abortRef.current?.abort()}>
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="controls">
        <div className="row transport">
          <button onClick={() => stepFrames(-1)} disabled={analyzing} aria-label="Back one frame">
            ◀︎ 1
          </button>
          <button className="primary play" onClick={togglePlay} disabled={analyzing}>
            {playing ? 'Pause' : 'Play'}
          </button>
          <button onClick={() => stepFrames(1)} disabled={analyzing} aria-label="Forward one frame">
            1 ▶︎
          </button>
          <span className="time">
            {formatTime(time)} / {formatTime(duration)}
          </span>
        </div>

        <div className="scrub-wrap">
          {report && duration > 0 && (
            <div className="markers" aria-hidden>
              {report.shots.map((s) => (
                <span key={s.frame} style={{ left: `${(s.t / duration) * 100}%` }} title={s.power ? 'Power shot' : 'Soft shot'}>
                  {s.power ? '●' : '○'}
                </span>
              ))}
            </div>
          )}
          <input
            className="scrub"
            type="range"
            min={0}
            max={duration || 0}
            step={0.001}
            value={time}
            disabled={analyzing}
            onChange={(e) => {
              const v = videoRef.current
              if (!v) return
              v.pause()
              v.currentTime = Number(e.target.value)
              setTime(v.currentTime)
            }}
            aria-label="Scrub through the clip"
          />
        </div>

        <div className="row">
          <span className="label">Speed</span>
          {SPEEDS.map((s) => (
            <button key={s} className={s === speed ? 'chip on' : 'chip'} onClick={() => setSpeed(s)}>
              {s === 1 ? '1×' : s === 0.125 ? '⅛×' : s === 0.25 ? '¼×' : '½×'}
            </button>
          ))}
        </div>

        <div className="panel">
          <div className="row">
            <span className="label">Body tracking</span>
            <button className="primary" onClick={runAnalysis} disabled={analyzing}>
              {raw.length ? 'Track again' : 'Analyze my movement'}
            </button>
            {frames.length > 0 && (
              <>
                <label className="toggle">
                  <input type="checkbox" checked={showSkeleton} onChange={(e) => setShowSkeleton(e.target.checked)} />
                  Skeleton
                </label>
                <label className="toggle">
                  <input type="checkbox" checked={showTrail} onChange={(e) => setShowTrail(e.target.checked)} />
                  Paddle-hand path
                </label>
              </>
            )}
          </div>
          {tracks.length > 1 && (
            <div className="row">
              <span className="label">Player</span>
              {tracks.map((t, i) => (
                <button key={t.id} className={i === chosen ? 'chip on' : 'chip'} onClick={() => setPlayer(i)}>
                  {i === 0 ? 'Player 1 (likely you)' : `Player ${i + 1}`}
                </button>
              ))}
            </div>
          )}
          {!raw.length && !analyzing && (
            <p className="hint">
              Finds every player's joints in each frame ({ANALYSIS_FPS} per second, first {MAX_ANALYSIS_SECONDS}{' '}
              seconds), then checks how your whole body moves. Runs on your device; your video is never uploaded.
            </p>
          )}
          {analysisError && <p className="error">{analysisError}</p>}
          {raw.length > 0 && tracks.length > 0 && !report && !analysisError && (
            <p className="error">
              This player isn't visible for enough of the clip to analyze. Try another player, or a clip where your
              whole body stays in frame.
            </p>
          )}
        </div>

        {report && (
          <MovementReportPanel
            report={report}
            onJump={jumpTo}
            onView={setViewOverride}
            onHand={setHandOverride}
          />
        )}

        <CourtPanel
          mode={courtMode}
          onMode={(m) => {
            setCourtMode(m)
            setCourtTaps([])
          }}
          marking={markingCourt}
          hasCourt={!!courtMap}
          error={courtError}
          showCourt={showCourt}
          onShowCourt={setShowCourt}
          onStart={startCourt}
          onCancel={() => {
            setMarkingCourt(false)
            setCourtTaps([])
          }}
          stats={stats}
          current={stats?.path[Math.min(stats.path.length - 1, Math.max(0, Math.round(time * ANALYSIS_FPS)))] ?? null}
          tracked={frames.length > 0}
        />

        <div className="panel">
          <div className="row">
            <span className="label">Draw</span>
            {(['none', 'line', 'angle', 'circle'] as Tool[]).map((t) => (
              <button key={t} className={t === tool ? 'chip on' : 'chip'} onClick={() => chooseTool(t)}>
                {t === 'none' ? 'Off' : t[0].toUpperCase() + t.slice(1)}
              </button>
            ))}
          </div>
          <div className="row">
            {COLORS.map((c) => (
              <button
                key={c}
                className={c === color ? 'swatch on' : 'swatch'}
                style={{ background: c }}
                onClick={() => setColor(c)}
                aria-label={`Color ${c}`}
              />
            ))}
            <button onClick={() => setShapes((s) => s.slice(0, -1))} disabled={!shapes.length}>
              Undo
            </button>
            <button
              onClick={() => {
                setShapes([])
                setPending([])
              }}
              disabled={!shapes.length && !pending.length}
            >
              Clear
            </button>
          </div>
          <p className="hint">{toolHint[tool]}</p>
        </div>
      </div>
    </div>
  )
}
