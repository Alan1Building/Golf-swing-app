/**
 * Turns drawn canvas frames into a video file, in the browser.
 *
 * Preferred: WebCodecs encodes each frame (H.264 where the browser has it,
 * else VP9) and mp4-muxer (MIT) packs an MP4, frame by frame, so the result is
 * smooth however long each frame takes to draw. MP4 with H.264 is what
 * Instagram, TikTok and phones expect. Browsers without WebCodecs fall back to
 * recording the canvas in real time with MediaRecorder.
 */
import { ArrayBufferTarget, Muxer } from 'mp4-muxer'

export type Encoded = { blob: Blob; ext: 'mp4' | 'webm'; codec: string }

type Opts = {
  canvas: HTMLCanvasElement
  fps: number
  frames: number
  /** Draws frame i on the canvas. */
  draw: (i: number) => Promise<void> | void
  onProgress?: (p: number) => void
  signal?: AbortSignal
}

const CANDIDATES: { codec: string; mux: 'avc' | 'vp9' }[] = [
  { codec: 'avc1.640028', mux: 'avc' },
  { codec: 'avc1.4d0028', mux: 'avc' },
  { codec: 'avc1.42e028', mux: 'avc' },
  { codec: 'vp09.00.40.08', mux: 'vp9' },
]

async function pickCodec(width: number, height: number, fps: number) {
  if (typeof VideoEncoder === 'undefined') return null
  for (const c of CANDIDATES) {
    const config: VideoEncoderConfig = {
      codec: c.codec,
      width,
      height,
      bitrate: 10_000_000,
      framerate: fps,
      ...(c.mux === 'avc' ? { avc: { format: 'avc' as const } } : {}),
    }
    try {
      const { supported } = await VideoEncoder.isConfigSupported(config)
      if (supported) return { ...c, config }
    } catch {
      // Try the next one.
    }
  }
  return null
}

const abortError = () => new DOMException('Cancelled', 'AbortError')

export async function encodeCanvas(o: Opts): Promise<Encoded> {
  const { canvas, fps, frames } = o
  const pick = await pickCodec(canvas.width, canvas.height, fps)
  if (!pick) return recordCanvas(o)
  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: pick.mux, width: canvas.width, height: canvas.height, frameRate: fps },
    fastStart: 'in-memory',
  })
  let failure: unknown = null
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => (failure = e),
  })
  encoder.configure(pick.config)
  const step = 1e6 / fps
  try {
    for (let i = 0; i < frames; i++) {
      if (o.signal?.aborted) throw abortError()
      if (failure) throw failure
      await o.draw(i)
      const frame = new VideoFrame(canvas, { timestamp: Math.round(i * step), duration: Math.round(step) })
      encoder.encode(frame, { keyFrame: i % (fps * 2) === 0 })
      frame.close()
      // Don't let the encoder fall far behind the drawing.
      while (encoder.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 4))
      o.onProgress?.((i + 1) / frames)
    }
    await encoder.flush()
    if (failure) throw failure
    muxer.finalize()
  } finally {
    if (encoder.state !== 'closed') encoder.close()
  }
  return { blob: new Blob([muxer.target.buffer], { type: 'video/mp4' }), ext: 'mp4', codec: pick.codec }
}

/** The fallback: record the canvas in real time, one drawn frame per tick. */
async function recordCanvas(o: Opts): Promise<Encoded> {
  const { canvas, fps, frames } = o
  const types = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm']
  const type = types.find((t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t))
  if (!type) throw new Error('This browser cannot make videos. Try Chrome, Edge or Safari.')
  const stream = canvas.captureStream(0)
  const track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 10_000_000 })
  const parts: Blob[] = []
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data)
  const done = new Promise<void>((r) => (rec.onstop = () => r()))
  rec.start()
  const t0 = performance.now()
  try {
    for (let i = 0; i < frames; i++) {
      if (o.signal?.aborted) throw abortError()
      await o.draw(i)
      track.requestFrame()
      o.onProgress?.((i + 1) / frames)
      const wait = t0 + ((i + 1) * 1000) / fps - performance.now()
      if (wait > 0) await new Promise((r) => setTimeout(r, wait))
    }
  } finally {
    rec.stop()
    await done
    stream.getTracks().forEach((t) => t.stop())
  }
  const mp4 = type.startsWith('video/mp4')
  return { blob: new Blob(parts, { type: mp4 ? 'video/mp4' : 'video/webm' }), ext: mp4 ? 'mp4' : 'webm', codec: type }
}
