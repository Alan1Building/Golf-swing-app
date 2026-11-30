import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import {
  COLORS,
  drawPendingPoints,
  drawPose,
  drawShapes,
  type Shape,
  type Tool,
} from '../lib/drawing'
import { buildReport, type Handed, type View } from '../lib/metrics'
import SwingReportPanel from './SwingReportPanel'
import { ANALYSIS_FPS, MAX_ANALYSIS_SECONDS, analyzeVideo, frameAt, handsMidpoint, type Point, type PoseFrame } from '../lib/pose'
import { buildClubTrack, type ClubDetection } from '../lib/clubTrack'
import { buildClubMetrics } from '../lib/clubMetrics'
import { drawClub } from '../lib/clubDrawing'
import ClubPanel from './ClubPanel'

const FRAME = 1 / 30
const SPEEDS = [1, 0.5, 0.25, 0.125]

type Drag = { kind: 'line' | 'circle'; start: Point; end: Point } | null

function formatTime(t: number) {
  if (!Number.isFinite(t)) return '0:00.00'
  const m = Math.floor(t / 60)
  const s = t - m * 60
  return `${m}:${s.toFixed(2).padStart(5, '0')}`
}

export default function SwingViewer({ src, fileName }: { src: string; fileName: string }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)

  const [aspect, setAspect] = useState(9 / 16)
  const [duration, setDuration] = useState(0)
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(0.25)

  const [tool, setTool] = useState<Tool>('none')
  const [color, setColor] = useState(COLORS[0])
  const [shapes, setShapes] = useState<Shape[]>([])
  const [pending, setPending] = useState<Point[]>([])
  const [drag, setDrag] = useState<Drag>(null)

  const [frames, setFrames] = useState<PoseFrame[]>([])
  const [progress, setProgress] = useState<number | null>(null)
  const [analysisError, setAnalysisError] = useState<string | null>(null)
  const [showSkeleton, setShowSkeleton] = useState(true)
  const [showTrail, setShowTrail] = useState(true)
  const abortRef = useRef<AbortController | null>(null)
  const [viewOverride, setViewOverride] = useState<View | undefined>()
  const [handedOverride, setHandedOverride] = useState<Handed | undefined>()

  const [clubDets, setClubDets] = useState<ClubDetection[] | null>(null)
  const [clubProgress, setClubProgress] = useState<number | null>(null)
  const [clubError, setClubError] = useState<string | null>(null)
  const [showClub, setShowClub] = useState(true)

  const analyzing = progress !== null || clubProgress !== null

  const report = useMemo(
    () => (frames.length ? buildReport(frames, aspect, { view: viewOverride, handed: handedOverride }) : null),
    [frames, aspect, viewOverride, handedOverride],
  )

  const clubTrack = useMemo(
    () =>
      clubDets
        ? buildClubTrack(clubDets, {
            aspect,
            gripFromPose: frames.map((f) => (f.landmarks ? handsMidpoint(f.landmarks) : null)),
          })
        : null,
    [clubDets, frames, aspect],
  )
  const clubSummary = useMemo(
    () => (clubTrack && report ? buildClubMetrics(clubTrack, report, frames, aspect) : null),
    [clubTrack, report, frames, aspect],
  )

  // Expose analysis data for debugging and automated checks (?debug in the URL).
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has('debug')) {
      ;(window as unknown as { __swing: unknown }).__swing = { frames, aspect, report, clubDets, clubTrack, clubSummary }
    }
  }, [frames, aspect, report, clubDets, clubTrack, clubSummary])

  // ---- Drawing -----------------------------------------------------------
  const redraw = useCallback(() => {
    const canvas = canvasRef.current
    const video = videoRef.current
    if (!canvas || !video) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const s = { w: canvas.width, h: canvas.height }
    ctx.clearRect(0, 0, s.w, s.h)
    if (showSkeleton && frames.length > 0 && !analyzing) {
      drawPose(ctx, frames, frameAt(frames, video.currentTime), s, showTrail, report?.times.address ?? 0)
    }
    if (showClub && clubTrack && !analyzing) {
      const i = Math.min(clubTrack.length - 1, Math.max(0, Math.round(video.currentTime * ANALYSIS_FPS)))
      drawClub(ctx, clubTrack, i, s, {
        trailFrom: report?.phases.address ?? 0,
        planeLines: clubSummary?.planeLines,
      })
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
  }, [frames, showSkeleton, showTrail, shapes, drag, pending, color, analyzing, report, showClub, clubTrack, clubSummary])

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
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return
      if (e.key === ' ') {
        e.preventDefault()
        togglePlay()
      } else if (e.key === 'ArrowRight') stepFrames(1)
      else if (e.key === 'ArrowLeft') stepFrames(-1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [togglePlay, stepFrames])

  // ---- Body tracking -----------------------------------------------------
  function jumpTo(t: number) {
    const v = videoRef.current
    if (!v) return
    v.pause()
    v.currentTime = t
    setTime(t)
  }

  async function runAnalysis() {
    const v = videoRef.current
    if (!v) return
    abortRef.current?.abort()
    const ac = new AbortController()
    abortRef.current = ac
    setAnalysisError(null)
    setProgress(0)
    setFrames([])
    setClubDets(null)
    setClubError(null)
    let result: PoseFrame[]
    try {
      result = await analyzeVideo(v, setProgress, ac.signal)
      const found = result.filter((f) => f.landmarks).length
      if (found === 0) {
        setAnalysisError("We couldn't find a golfer in this video. Try a clip where the whole body is in frame.")
      }
      setFrames(result)
      setShowSkeleton(true)
      setTime(v.currentTime)
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        console.error(err)
        setAnalysisError('Body tracking failed to load. Check your connection and try again.')
      }
      return
    } finally {
      setProgress(null)
    }
    await runClubTracking(v, result, ac.signal)
  }

  // ---- Club tracking -----------------------------------------------------
  async function runClubTracking(v: HTMLVideoElement, poseFrames: PoseFrame[], signal: AbortSignal) {
    if (!poseFrames.length || signal.aborted) return
    // Only the swing itself needs the club: a little before address to a little after finish.
    const swing = buildReport(poseFrames, aspect)
    const pad = Math.round(ANALYSIS_FPS / 3)
    const range = swing
      ? { from: swing.phases.address - pad, to: swing.phases.finish + pad }
      : { from: 0, to: poseFrames.length - 1 }
    setClubProgress(0)
    try {
      const { detectClub } = await import('../lib/club')
      const dets = await detectClub(v, poseFrames.length, range, setClubProgress, signal)
      if (dets) setClubDets(dets)
      setTime(v.currentTime)
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        console.error(err)
        setClubError('Club tracking failed to load. Check your connection and try again.')
      }
    } finally {
      setClubProgress(null)
    }
  }

  // ---- Pointer input for drawing tools ----------------------------------
  function toPoint(e: ReactPointerEvent): Point {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }
  }

  function onPointerDown(e: ReactPointerEvent) {
    if (tool === 'none') return
    e.currentTarget.setPointerCapture(e.pointerId)
    const p = toPoint(e)
    if (tool === 'line' || tool === 'circle') setDrag({ kind: tool, start: p, end: p })
  }

  function onPointerMove(e: ReactPointerEvent) {
    if (drag) setDrag({ ...drag, end: toPoint(e) })
  }

  function onPointerUp(e: ReactPointerEvent) {
    if (tool === 'none') {
      togglePlay()
      return
    }
    const p = toPoint(e)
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
  }

  const toolHint: Record<Tool, string> = {
    none: 'Tap the video to play or pause.',
    line: 'Drag to draw a line, e.g. along the shaft or spine.',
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
            className={tool === 'none' ? 'overlay' : 'overlay drawing'}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={() => setDrag(null)}
            aria-label={`Video of ${fileName}`}
          />
          {analyzing && (
            <div className="analyzing">
              <div>
                {clubProgress !== null ? 'Tracking club…' : 'Tracking body…'}{' '}
                {Math.round((clubProgress ?? progress ?? 0) * 100)}%
              </div>
              <div className="bar">
                <span style={{ width: `${(clubProgress ?? progress ?? 0) * 100}%` }} />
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
            {(['address', 'top', 'impact', 'finish'] as const).map((k) => (
              <span key={k} style={{ left: `${(report.times[k] / duration) * 100}%` }} title={k}>
                {k[0].toUpperCase()}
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
          aria-label="Scrub through the swing"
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
              {frames.length ? 'Track again' : 'Track my body'}
            </button>
            {frames.length > 0 && (
              <>
                <label className="toggle">
                  <input type="checkbox" checked={showSkeleton} onChange={(e) => setShowSkeleton(e.target.checked)} />
                  Skeleton
                </label>
                <label className="toggle">
                  <input type="checkbox" checked={showTrail} onChange={(e) => setShowTrail(e.target.checked)} />
                  Hand path
                </label>
              </>
            )}
          </div>
          {!frames.length && !analyzing && (
            <p className="hint">
              Finds your joints in every frame ({ANALYSIS_FPS} per second, first {MAX_ANALYSIS_SECONDS} seconds). Runs on
              your device; your video is never uploaded.
            </p>
          )}
          {analysisError && <p className="error">{analysisError}</p>}
          {frames.length > 0 && !report && !analysisError && (
            <p className="error">
              We tracked your body but couldn't find a full swing. Make sure the clip includes the whole swing from
              address to finish.
            </p>
          )}
        </div>

        {(clubSummary || clubError) && (
          <ClubPanel
            summary={clubSummary}
            error={clubError}
            show={showClub}
            onShow={setShowClub}
          />
        )}

        {report && (
          <SwingReportPanel
            report={report}
            onJump={jumpTo}
            onView={setViewOverride}
            onHanded={setHandedOverride}
          />
        )}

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
