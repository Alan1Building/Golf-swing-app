import { Camera, Check, Download, Moon, RotateCcw, Smartphone, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { LONG_VIDEO } from './cloud'
import { useWorkspace } from './context'
import { isIOS } from './phone'
import { LEVEL_EPS, TakeWriter, clock, levelFromGravity, pickMime, recordingName } from './recorder'

/** How the court should sit in the picture. */
type Framing = 'behind' | 'side' | 'off'

type Phase = 'starting' | 'live' | 'recording' | 'saving' | 'saved' | 'blocked'

const FRAMING_KEY = 'pk-rec-framing'

const FRAMINGS: [Framing, string][] = [
  ['behind', 'Behind the baseline'],
  ['side', 'Side-on'],
  ['off', 'No guide'],
]

const readFraming = (): Framing => {
  try {
    const f = localStorage.getItem(FRAMING_KEY)
    return f === 'side' || f === 'off' ? f : 'behind'
  } catch {
    return 'behind'
  }
}

const canRecord = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined'

type MotionPermission = { requestPermission?: () => Promise<'granted' | 'denied'> }

/**
 * Film a session right in the app. The camera fills the screen with a framing
 * guide on top (the court's lines in perspective from behind the baseline, or a
 * frame for a side-on view), a level that turns gold when the horizon is
 * straight, and one big button. Long recordings keep the screen awake, can dim
 * it to save battery, and land in the clip library like any added video, where
 * a full session is offered the cloud split.
 *
 * Phones that can't record in the browser (or where the camera was refused)
 * get the phone's own camera app instead, through a file input.
 */
export default function Recorder({ onClose, onSaved }: { onClose: () => void; onSaved?: () => void }) {
  const { addFiles } = useWorkspace()
  const videoRef = useRef<HTMLVideoElement>(null)
  const areaRef = useRef<HTMLDivElement>(null)
  const nativeRef = useRef<HTMLInputElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const recRef = useRef<MediaRecorder | null>(null)
  const writerRef = useRef<TakeWriter | null>(null)
  const [phase, setPhase] = useState<Phase>(() => (canRecord() ? 'starting' : 'blocked'))
  const [blocked, setBlocked] = useState(() => (canRecord() ? '' : 'This browser can’t record video itself. Your phone’s camera app works just as well.'))
  const [framing, setFraming] = useState<Framing>(readFraming)
  const [aspect, setAspect] = useState(16 / 9)
  const [box, setBox] = useState({ w: 0, h: 0 })
  const [started, setStarted] = useState(0)
  const [now, setNow] = useState(0)
  const [dim, setDim] = useState(false)
  const [saved, setSaved] = useState<{ file: File; seconds: number } | null>(null)
  const [zoom, setZoom] = useState<{ min: number; max: number; value: number } | null>(null)
  const level = useLevel(phase !== 'blocked' && phase !== 'saved')
  const portrait = box.h > box.w

  // ---- Camera --------------------------------------------------------------------
  useEffect(() => {
    let alive = true
    if (!canRecord()) return
    const media = navigator.mediaDevices
    const video: MediaTrackConstraints = { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } }
    // Paddle pops are short, sharp sounds; the usual voice clean-up would smooth them away.
    const audio: MediaTrackConstraints = { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
    media
      .getUserMedia({ video, audio })
      .catch(() => media.getUserMedia({ video }))
      .then((stream) => {
        if (!alive) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        streamRef.current = stream
        const v = videoRef.current
        if (v) {
          v.srcObject = stream
          void v.play().catch(() => undefined)
        }
        const track = stream.getVideoTracks()[0]
        const caps = (track?.getCapabilities?.() ?? {}) as MediaTrackCapabilities & { zoom?: { min: number; max: number } }
        const set = (track?.getSettings?.() ?? {}) as MediaTrackSettings & { zoom?: number }
        if (caps.zoom && caps.zoom.max > caps.zoom.min) setZoom({ min: caps.zoom.min, max: caps.zoom.max, value: set.zoom ?? 1 })
        setPhase('live')
      })
      .catch((err: unknown) => {
        if (!alive) return
        const name = err instanceof DOMException ? err.name : ''
        setBlocked(
          name === 'NotAllowedError'
            ? 'The camera is turned off for this site. Allow it in your browser’s settings, or use your phone’s camera app.'
            : 'We couldn’t open the camera. Your phone’s camera app works just as well.',
        )
        setPhase('blocked')
      })
    return () => {
      alive = false
      streamRef.current?.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
  }, [])

  // Size the picture to fit the screen exactly, so the guide lines up with what's recorded.
  useLayoutEffect(() => {
    const el = areaRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const fit = box.w && box.h ? (box.w / box.h > aspect ? { w: box.h * aspect, h: box.h } : { w: box.w, h: box.w / aspect }) : { w: 0, h: 0 }

  // Keep the screen on while the camera is open.
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null
    const wl = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock
    const get = () => void wl?.request('screen').then((l) => (lock = l)).catch(() => undefined)
    get()
    const onVis = () => document.visibilityState === 'visible' && get()
    document.addEventListener('visibilitychange', onVis)
    return () => {
      document.removeEventListener('visibilitychange', onVis)
      void lock?.release().catch(() => undefined)
    }
  }, [])

  useEffect(() => {
    try {
      localStorage.setItem(FRAMING_KEY, framing)
    } catch {
      /* private browsing */
    }
  }, [framing])

  // The running time.
  useEffect(() => {
    if (phase !== 'recording') return
    const id = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(id)
  }, [phase])

  // ---- Recording -----------------------------------------------------------------
  const stop = useCallback(async () => {
    const rec = recRef.current
    const writer = writerRef.current
    if (!rec || !writer) return
    recRef.current = null
    setPhase('saving')
    setDim(false)
    await new Promise<void>((resolve) => {
      if (rec.state === 'inactive') return resolve()
      rec.addEventListener('stop', () => resolve(), { once: true })
      rec.stop()
    })
    const file = await writer.finish()
    writerRef.current = null
    const seconds = (Date.now() - writer.take.startedAt) / 1000
    if (file.size) {
      onSaved?.()
      addFiles([file])
      setSaved({ file, seconds })
      setPhase('saved')
    } else {
      setBlocked('Nothing was recorded. Try again, or use your phone’s camera app.')
      setPhase('blocked')
    }
  }, [addFiles, onSaved])

  function start() {
    const stream = streamRef.current
    if (!stream) return
    const mime = pickMime((t) => MediaRecorder.isTypeSupported?.(t) ?? false)
    const at = new Date()
    const writer = new TakeWriter({ id: `${at.getTime().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, mime: mime || 'video/webm', name: recordingName(at), startedAt: at.getTime() })
    let rec: MediaRecorder
    try {
      rec = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: 5_000_000, audioBitsPerSecond: 128_000 })
    } catch {
      rec = new MediaRecorder(stream)
    }
    rec.ondataavailable = (e) => writer.add(e.data)
    rec.onerror = () => void stop()
    writerRef.current = writer
    recRef.current = rec
    rec.start(1000)
    setStarted(at.getTime())
    setNow(at.getTime())
    setPhase('recording')
  }

  // If the phone locks or the app is put away mid-recording, the camera stops: save what there is.
  useEffect(() => {
    if (phase !== 'recording') return
    const onVis = () => document.visibilityState === 'hidden' && void stop()
    const track = streamRef.current?.getVideoTracks()[0]
    const onEnded = () => void stop()
    document.addEventListener('visibilitychange', onVis)
    track?.addEventListener('ended', onEnded)
    return () => {
      document.removeEventListener('visibilitychange', onVis)
      track?.removeEventListener('ended', onEnded)
    }
  }, [phase, stop])

  function close() {
    if (phase === 'recording') {
      void stop()
      return
    }
    onClose()
  }

  async function saveCopy() {
    if (!saved) return
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean }
    if (nav.canShare?.({ files: [saved.file] })) {
      await navigator.share({ files: [saved.file], title: saved.file.name }).catch(() => undefined)
      return
    }
    const url = URL.createObjectURL(saved.file)
    const a = document.createElement('a')
    a.href = url
    a.download = saved.file.name
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 4000)
  }

  function applyZoom(value: number) {
    const track = streamRef.current?.getVideoTracks()[0]
    if (!track || !zoom) return
    setZoom({ ...zoom, value })
    void track.applyConstraints({ advanced: [{ zoom: value } as MediaTrackConstraintSet] }).catch(() => undefined)
  }

  const recording = phase === 'recording'
  const levelOK = level.roll !== null && Math.abs(level.roll) <= LEVEL_EPS
  const elapsed = recording ? (now - started) / 1000 : 0

  return (
    <div className={`rec${recording ? ' is-recording' : ''}${phase === 'saved' || phase === 'blocked' ? ' is-done' : ''}`} role="dialog" aria-modal="true" aria-label="Record a session">
      <div className="rec-top">
        <button className="rec-x" onClick={close} aria-label={recording ? 'Stop and save' : 'Close the camera'}>
          <X size={18} />
        </button>
        {recording ? (
          <span className="rec-time" aria-live="off">
            <i aria-hidden /> {clock(elapsed)}
          </span>
        ) : (
          <div className="rec-guides seg small" role="radiogroup" aria-label="Framing guide">
            {FRAMINGS.map(([f, label]) => (
              <button key={f} className={framing === f ? 'on' : ''} role="radio" aria-checked={framing === f} onClick={() => setFraming(f)}>
                {label}
              </button>
            ))}
          </div>
        )}
        <span className="rec-top-space" />
      </div>

      <div className="rec-area" ref={areaRef}>
        <div className="rec-frame" style={{ width: fit.w, height: fit.h }}>
          <video
            ref={videoRef}
            muted
            playsInline
            autoPlay
            onLoadedMetadata={(e) => {
              const v = e.currentTarget
              if (v.videoWidth && v.videoHeight) setAspect(v.videoWidth / v.videoHeight)
            }}
            onResize={(e) => {
              const v = e.currentTarget
              if (v.videoWidth && v.videoHeight) setAspect(v.videoWidth / v.videoHeight)
            }}
          />
          {phase !== 'blocked' && framing !== 'off' && <FramingGuide framing={framing} />}
          {phase !== 'blocked' && level.roll !== null && (
            <div className={levelOK ? 'rec-level ok' : 'rec-level'} aria-hidden>
              <span className="rec-horizon" style={{ transform: `rotate(${-level.roll}deg)` }} />
              <span className="rec-level-ref" />
            </div>
          )}
        </div>

        {phase === 'starting' && <p className="rec-note">Opening the camera…</p>}

        {phase !== 'blocked' && phase !== 'saved' && phase !== 'starting' && (
          <div className="rec-hints">
            {framing === 'behind' && portrait && !recording && (
              <span className="rec-hint">
                <Smartphone size={13} className="turn" /> Turn your phone sideways to fit the whole court
              </span>
            )}
            {level.roll !== null && !recording && (
              <span className={levelOK ? 'rec-hint gold' : 'rec-hint'}>{levelOK ? 'Level' : `Tilted ${Math.abs(Math.round(level.roll))}°. Straighten the phone`}</span>
            )}
            {level.pitch !== null && !recording && level.pitch < -18 && <span className="rec-hint">Aim the camera a little lower</span>}
            {level.ask && !recording && (
              <button className="rec-hint btn ghost small" onClick={level.ask}>
                Show the level
              </button>
            )}
          </div>
        )}

        {phase === 'blocked' && (
          <div className="rec-sheet">
            <span className="rec-sheet-icon">
              <Camera size={20} />
            </span>
            <h2>Film with your camera</h2>
            <p>{blocked}</p>
            <button className="btn accent" onClick={() => nativeRef.current?.click()}>
              <Camera size={15} /> Open the camera app
            </button>
            <button className="btn ghost" onClick={onClose}>
              Not now
            </button>
          </div>
        )}

        {phase === 'saved' && saved && (
          <div className="rec-sheet">
            <span className="rec-sheet-icon ok">
              <Check size={20} />
            </span>
            <h2>Saved to your clips</h2>
            <p>
              {clock(saved.seconds)} recorded.{' '}
              {saved.seconds >= LONG_VIDEO
                ? 'It’s a full session, so we’ll offer to cut it into games, rallies and shots for you.'
                : 'It’s ready to trim and analyze.'}
            </p>
            <button className="btn accent" onClick={onClose}>
              <Check size={15} /> Done
            </button>
            <div className="rec-sheet-row">
              <button className="btn ghost small" onClick={() => void saveCopy()}>
                <Download size={14} /> Save a copy
              </button>
              <button
                className="btn ghost small"
                onClick={() => {
                  setSaved(null)
                  setPhase(streamRef.current ? 'live' : 'blocked')
                }}
              >
                <RotateCcw size={14} /> Record another
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="rec-bottom">
        <button className="rec-side" onClick={() => nativeRef.current?.click()} disabled={recording} title="Use your phone’s camera app">
          <Camera size={18} />
          <span>Camera app</span>
        </button>
        <button
          className={recording ? 'rec-shutter on' : 'rec-shutter'}
          onClick={() => (recording ? void stop() : start())}
          disabled={phase !== 'live' && phase !== 'recording'}
          aria-label={recording ? 'Stop recording' : 'Start recording'}
        >
          <span />
        </button>
        {zoom && zoom.min < 1 && !recording ? (
          <div className="rec-zoom" role="radiogroup" aria-label="Zoom">
            {[zoom.min, 1].map((z) => (
              <button key={z} className={Math.abs(zoom.value - z) < 0.05 ? 'on' : ''} role="radio" aria-checked={Math.abs(zoom.value - z) < 0.05} onClick={() => applyZoom(z)}>
                {z < 1 ? z.toFixed(1).replace(/^0/, '') : '1'}×
              </button>
            ))}
          </div>
        ) : (
          <button className="rec-side" onClick={() => setDim(true)} disabled={!recording} title="Dim the screen while you play">
            <Moon size={18} />
            <span>Dim</span>
          </button>
        )}
      </div>

      {dim && (
        <button className="rec-dim" onClick={() => setDim(false)} aria-label="Wake the screen">
          <span className="rec-time">
            <i aria-hidden /> {clock(elapsed)}
          </span>
          <small>Still recording. Tap to wake.</small>
        </button>
      )}

      <input
        ref={nativeRef}
        type="file"
        accept="video/*"
        capture="environment"
        hidden
        onChange={(e) => {
          if (e.target.files?.length) onSaved?.()
          addFiles(e.target.files)
          e.target.value = ''
          onClose()
        }}
      />
    </div>
  )
}

/**
 * The court's lines in perspective, as seen from a phone propped a few feet
 * behind the near baseline at about head height, or a frame for a side-on view.
 * Drawn in a 100 x 100 box stretched over the picture.
 */
function FramingGuide({ framing }: { framing: Exclude<Framing, 'off'> }) {
  if (framing === 'side') {
    return (
      <svg className="rec-guide" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
        <rect className="frame" x="27" y="10" width="46" height="80" rx="3" />
        <line className="ground" x1="8" y1="90" x2="92" y2="90" />
        <line className="soft" x1="50" y1="12" x2="50" y2="88" />
        <text x="50" y="96" textAnchor="middle">
          Whole body in the frame, head to feet
        </text>
      </svg>
    )
  }
  return (
    <svg className="rec-guide" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
      <path className="court" d={COURT.outline} />
      <path className="soft" d={COURT.lines} />
      <path className="net" d={COURT.net} />
      <text x="50" y="97" textAnchor="middle">
        Near baseline on the bottom line, far baseline in view
      </text>
    </svg>
  )
}

/**
 * A 20 x 44 foot court seen from 10 feet behind the near baseline: each line's
 * place on screen falls off with its distance, as it would through the lens.
 */
const COURT = (() => {
  const near = 10
  const p = (x: number, y: number) => {
    const z = near + y
    return `${(50 + ((x - 10) * 44) / z).toFixed(2)} ${(30 + 580 / z).toFixed(2)}`
  }
  const seg = (x1: number, y1: number, x2: number, y2: number) => `M${p(x1, y1)} L${p(x2, y2)}`
  const outline = `M${p(0, 0)} L${p(20, 0)} L${p(20, 44)} L${p(0, 44)} Z`
  // Kitchen lines 7 feet either side of the net, and the centre lines from each baseline to its kitchen.
  const lines = [seg(0, 15, 20, 15), seg(0, 29, 20, 29), seg(10, 0, 10, 15), seg(10, 29, 10, 44)].join(' ')
  const net = `M${p(-1, 22)} L${p(21, 22)}`
  return { outline, lines, net }
})()

type Level = { roll: number | null; pitch: number | null; ask: (() => void) | null }

/** The phone's tilt from its motion sensor, smoothed. iPhones ask permission first, from a tap. */
function useLevel(on: boolean): Level {
  const [tilt, setTilt] = useState<{ roll: number; pitch: number } | null>(null)
  const [needsAsk, setNeedsAsk] = useState(() => typeof DeviceMotionEvent !== 'undefined' && typeof (DeviceMotionEvent as unknown as MotionPermission).requestPermission === 'function')
  const [granted, setGranted] = useState(!needsAsk)

  useEffect(() => {
    if (!on || !granted || typeof window === 'undefined' || !('DeviceMotionEvent' in window)) return
    const flip = isIOS() ? -1 : 1
    let roll = 0
    let pitch = 0
    let first = true
    let last = 0
    const onMotion = (e: DeviceMotionEvent) => {
      const g = e.accelerationIncludingGravity
      if (!g || g.x === null || g.y === null || g.z === null) return
      const angle = screen.orientation?.angle ?? (window as Window & { orientation?: number }).orientation ?? 0
      const r = levelFromGravity(flip * g.x, flip * g.y, flip * g.z, angle)
      roll = first ? r.roll : roll * 0.8 + r.roll * 0.2
      pitch = first ? r.pitch : pitch * 0.8 + r.pitch * 0.2
      first = false
      const t = performance.now()
      if (t - last > 80) {
        last = t
        setTilt({ roll: Math.round(roll * 10) / 10, pitch: Math.round(pitch) })
      }
    }
    window.addEventListener('devicemotion', onMotion)
    return () => window.removeEventListener('devicemotion', onMotion)
  }, [on, granted])

  const ask = needsAsk
    ? () => {
        const req = (DeviceMotionEvent as unknown as MotionPermission).requestPermission
        void req?.().then((r) => {
          setNeedsAsk(false)
          setGranted(r === 'granted')
        })
      }
    : null
  return { roll: tilt?.roll ?? null, pitch: tilt?.pitch ?? null, ask: on ? ask : null }
}
