import { useEffect, useRef, useState } from 'react'
import {
  allOk,
  checkFraming,
  measureBrightness,
  tiltFromGravity,
  type FilmView,
  type FramingCheck,
} from '../lib/framing'
import { drawPose } from '../lib/drawing'
import { detectNow, loadPoseLandmarker, type Point } from '../lib/pose'

const MAX_SECONDS = 15
const READY_HOLD_MS = 1000
const CHECK_INTERVAL_MS = 100

type Phase = 'starting' | 'lining-up' | 'countdown' | 'recording' | 'error'

type Props = {
  onDone: (file: File) => void
  onCancel: () => void
}

function pickMimeType(): string | undefined {
  const types = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm']
  return types.find((t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t))
}

export default function GuidedRecorder({ onDone, onCancel }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const overlayRef = useRef<HTMLCanvasElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const tiltRef = useRef<number | undefined>(undefined)
  const readySinceRef = useRef<number | null>(null)

  const [view, setView] = useState<FilmView>('face-on')
  const [phase, setPhase] = useState<Phase>('starting')
  const [error, setError] = useState<string | null>(null)
  const [checks, setChecks] = useState<FramingCheck[]>([])
  const [ready, setReady] = useState(false)
  const [autoStart, setAutoStart] = useState(true)
  const [countdown, setCountdown] = useState(0)
  const [elapsed, setElapsed] = useState(0)
  const [aspect, setAspect] = useState(9 / 16)
  const [fps, setFps] = useState<number | null>(null)
  // iPhone asks before sharing motion data, which we use to check the phone is level.
  const [needsMotionPermission, setNeedsMotionPermission] = useState(
    () => typeof (window.DeviceMotionEvent as unknown as { requestPermission?: unknown })?.requestPermission === 'function',
  )

  // Start the rear camera.
  useEffect(() => {
    let cancelled = false
    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('This browser cannot use the camera here. Use "Upload a video" instead.')
        setPhase('error')
        return
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
            frameRate: { ideal: 60 },
          },
        })
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        streamRef.current = stream
        const settings = stream.getVideoTracks()[0]?.getSettings()
        setFps(settings?.frameRate ? Math.round(settings.frameRate) : null)
        const v = videoRef.current
        if (v) {
          v.srcObject = stream
          await v.play().catch(() => {})
        }
        await loadPoseLandmarker('full')
        if (!cancelled) setPhase('lining-up')
      } catch (err) {
        console.error(err)
        setError(
          (err as Error).name === 'NotAllowedError'
            ? 'Camera access was blocked. Allow camera access for this site in your browser settings, or upload a video instead.'
            : 'Could not start the camera. Upload a video instead.',
        )
        setPhase('error')
      }
    }
    void start()
    return () => {
      cancelled = true
      streamRef.current?.getTracks().forEach((t) => t.stop())
    }
  }, [])

  // Phone tilt, where the device reports it.
  useEffect(() => {
    const onMotion = (e: DeviceMotionEvent) => {
      const g = e.accelerationIncludingGravity
      tiltRef.current = tiltFromGravity(g?.x ?? null, g?.y ?? null, screen.orientation?.angle ?? 0)
    }
    window.addEventListener('devicemotion', onMotion)
    return () => window.removeEventListener('devicemotion', onMotion)
  }, [])

  async function allowMotion() {
    const DME = window.DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> }
    try {
      await DME.requestPermission?.()
    } finally {
      setNeedsMotionPermission(false)
    }
  }

  // Live framing checks while lining up.
  useEffect(() => {
    if (phase !== 'lining-up' && phase !== 'countdown' && phase !== 'recording') return
    let timer = 0
    let stopped = false
    const sample = document.createElement('canvas')
    sample.width = 64
    sample.height = 64
    const sctx = sample.getContext('2d', { willReadFrequently: true })

    const tick = async () => {
      const v = videoRef.current
      const overlay = overlayRef.current
      if (stopped || !v || !overlay || v.readyState < 2) {
        timer = window.setTimeout(tick, CHECK_INTERVAL_MS)
        return
      }
      const a = v.videoWidth / v.videoHeight || 9 / 16
      setAspect(a)
      const landmarker = await loadPoseLandmarker('full')
      let lm: Point[] | null = null
      try {
        lm = detectNow(landmarker, v)
      } catch (err) {
        console.error(err)
      }
      let brightness: number | undefined
      if (sctx) {
        sctx.drawImage(v, 0, 0, 64, 64)
        brightness = measureBrightness(sctx, 64, 64)
      }
      const c = checkFraming({ landmarks: lm, aspect: a, view, brightness, roll: tiltRef.current })
      setChecks(c)

      const ok = allOk(c)
      const now = performance.now()
      if (ok) readySinceRef.current ??= now
      else readySinceRef.current = null
      const isReady = ok && now - (readySinceRef.current ?? now) >= READY_HOLD_MS
      setReady(isReady)

      // Draw the live skeleton and a guide for where the golfer should stand.
      const r = overlay.getBoundingClientRect()
      overlay.width = Math.round(r.width * devicePixelRatio)
      overlay.height = Math.round(r.height * devicePixelRatio)
      const ctx = overlay.getContext('2d')
      if (ctx) {
        const s = { w: overlay.width, h: overlay.height }
        ctx.clearRect(0, 0, s.w, s.h)
        ctx.setLineDash([12, 10])
        ctx.lineWidth = 3
        ctx.strokeStyle = ok ? 'rgba(82, 214, 138, 0.9)' : 'rgba(255, 255, 255, 0.6)'
        const boxH = s.h * 0.72
        const boxW = Math.min(s.w * 0.6, boxH * 0.55)
        ctx.strokeRect((s.w - boxW) / 2, s.h * 0.14, boxW, boxH)
        ctx.setLineDash([])
        if (lm) drawPose(ctx, [], { t: 0, landmarks: lm }, s, false)
      }
      timer = window.setTimeout(tick, CHECK_INTERVAL_MS)
    }
    void tick()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [phase, view])

  // Hands-free start: once everything has been green for a moment.
  useEffect(() => {
    if (autoStart && ready && phase === 'lining-up') beginCountdown()
  }, [autoStart, ready, phase])

  function beginCountdown() {
    setPhase('countdown')
    setCountdown(3)
  }

  useEffect(() => {
    if (phase !== 'countdown') return
    if (countdown <= 0) {
      startRecording()
      return
    }
    const t = setTimeout(() => setCountdown((c) => c - 1), 1000)
    return () => clearTimeout(t)
  }, [phase, countdown])

  function startRecording() {
    const stream = streamRef.current
    if (!stream) return
    const mimeType = pickMimeType()
    let rec: MediaRecorder
    try {
      rec = new MediaRecorder(stream, mimeType ? { mimeType, videoBitsPerSecond: 8_000_000 } : undefined)
    } catch {
      setError('Recording is not supported in this browser. Use your camera app and upload the video instead.')
      setPhase('error')
      return
    }
    const chunks: Blob[] = []
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
    rec.onstop = () => {
      const type = rec.mimeType || mimeType || 'video/webm'
      const ext = type.includes('mp4') ? 'mp4' : 'webm'
      const blob = new Blob(chunks, { type })
      streamRef.current?.getTracks().forEach((t) => t.stop())
      onDone(new File([blob], `swing-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.${ext}`, { type }))
    }
    recorderRef.current = rec
    rec.start(250)
    setElapsed(0)
    setPhase('recording')
  }

  useEffect(() => {
    if (phase !== 'recording') return
    const started = performance.now()
    const t = setInterval(() => {
      const s = (performance.now() - started) / 1000
      setElapsed(s)
      if (s >= MAX_SECONDS) stopRecording()
    }, 200)
    return () => clearInterval(t)
  }, [phase])

  function stopRecording() {
    const rec = recorderRef.current
    if (rec && rec.state !== 'inactive') rec.stop()
  }

  const firstProblem = checks.find((c) => !c.ok)

  return (
    <div className="recorder">
      <div className="row">
        <span className="label">Camera spot</span>
        {(['face-on', 'down-the-line'] as FilmView[]).map((v) => (
          <button
            key={v}
            className={v === view ? 'chip on' : 'chip'}
            onClick={() => setView(v)}
            disabled={phase === 'recording' || phase === 'countdown'}
          >
            {v === 'face-on' ? 'Face-on' : 'Down-the-line'}
          </button>
        ))}
      </div>
      <p className="hint">
        {view === 'face-on'
          ? 'Phone on a tripod or propped at hip height, 3 to 4 m (10 to 12 ft) away, facing your chest. Ball in the middle of the picture.'
          : 'Phone on a tripod or propped at hip height, directly behind your hands, pointing along your target line.'}
      </p>

      <div className="stage-wrap">
        <div className="stage" style={{ aspectRatio: String(aspect), width: `min(100%, calc(62vh * ${aspect}))` }}>
          <video ref={videoRef} playsInline muted autoPlay />
          <canvas ref={overlayRef} className="overlay" style={{ pointerEvents: 'none' }} />
          {phase === 'countdown' && <div className="big-count">{countdown}</div>}
          {phase === 'recording' && (
            <div className="rec-badge">
              ● REC {elapsed.toFixed(0)}s / {MAX_SECONDS}s
            </div>
          )}
          {phase === 'starting' && <div className="analyzing">Starting camera…</div>}
        </div>
      </div>

      {phase === 'error' ? (
        <p className="error">{error}</p>
      ) : (
        <>
          <div className={`status ${ready ? 'good' : 'work'}`}>
            {phase === 'recording'
              ? 'Recording: take your swing, then tap Stop.'
              : ready
                ? 'All set. Hold still at address.'
                : (firstProblem?.message ?? 'Checking the picture…')}
          </div>
          <ul className="checks">
            {checks.map((c) => (
              <li key={c.id} className={c.ok ? 'good' : 'work'}>
                <span className="dot" aria-hidden /> {c.message}
              </li>
            ))}
          </ul>
        </>
      )}

      <div className="row">
        {phase === 'recording' ? (
          <button className="primary" onClick={stopRecording}>
            Stop
          </button>
        ) : (
          <button className="primary" onClick={beginCountdown} disabled={phase !== 'lining-up'}>
            Record now
          </button>
        )}
        <label className="toggle">
          <input type="checkbox" checked={autoStart} onChange={(e) => setAutoStart(e.target.checked)} />
          Start automatically when ready
        </label>
        <button className="ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
      {needsMotionPermission && (
        <button className="ghost" onClick={allowMotion}>
          Allow motion access to check the phone is level
        </button>
      )}
      <p className="hint">
        {fps ? `Recording at ${fps} frames per second. ` : ''}
        For the most detail, use your Camera app's Slo-mo mode (120 or 240 fps) with the same setup, then upload the
        video. Slow motion makes the fast part of the swing much easier to measure.
      </p>
    </div>
  )
}
