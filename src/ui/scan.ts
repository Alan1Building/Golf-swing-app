/**
 * Scans that run in the browser beside body tracking: finding the court in a
 * few still frames, and listening to the video's sound for paddle pops.
 */
import { WORK_WIDTH, findCourt, fitToVideo, isSure, type Img } from '../lib/courtDetect'
import { findPops } from '../lib/highlights'
import type { TimeRange } from '../lib/pose'
import { loadHiddenVideo } from './media'
import type { AutoCourt } from './model'

/** Frames tried when finding the court. */
const COURT_FRAMES = 6

function seekTo(video: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer)
      video.removeEventListener('seeked', done)
      resolve()
    }
    const timer = setTimeout(done, 3000)
    video.addEventListener('seeked', done)
    video.currentTime = t
  })
}

/** Still frames spread across a time range, scaled to the court finder's working size. */
async function grabFrames(video: HTMLVideoElement, range: TimeRange, count: number): Promise<Img[]> {
  const aspect = video.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : 16 / 9
  const w = WORK_WIDTH
  const h = Math.round(w / aspect)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return []
  const out: Img[] = []
  const span = Math.max(0, range.end - range.start)
  for (let i = 0; i < count; i++) {
    const t = range.start + (span * (i + 0.5)) / count
    await seekTo(video, Math.min(t, Math.max(0, video.duration - 0.05)))
    ctx.drawImage(video, 0, 0, w, h)
    out.push(ctx.getImageData(0, 0, w, h))
  }
  return out
}

/** Lets the screen redraw between heavy steps. */
const breathe = () => new Promise((r) => setTimeout(r, 0))

/**
 * Looks for the court in a clip. Pass a hidden video that is already loaded
 * (body tracking's) or just the source URL. Returns null when no court was found.
 */
export async function scanCourt(src: HTMLVideoElement | string, range: TimeRange): Promise<AutoCourt | null> {
  const video = typeof src === 'string' ? await loadHiddenVideo(src) : src
  try {
    const frames = await grabFrames(video, range, COURT_FRAMES)
    await breathe()
    const fit = findCourt(frames)
    if (!fit || fit.confidence < 0.5) return null
    const m = fitToVideo(fit)
    if (!m) return null
    return { toVideo: m.toVideo, confidence: fit.confidence, sure: isSure(fit) }
  } finally {
    if (typeof src === 'string') video.remove()
  }
}

/** Larger files are skipped: decoding means holding the whole file in memory. */
const MAX_AUDIO_BYTES = 600 * 1024 * 1024
const AUDIO_RATE = 16000

const popCache = new Map<string, Promise<number[] | null>>()

/**
 * Source times of paddle pops in a video's sound, or null when it has no
 * sound we can read. Cached per video file.
 */
export function scanPops(url: string): Promise<number[] | null> {
  let p = popCache.get(url)
  if (!p) {
    p = listen(url)
    popCache.set(url, p)
  }
  return p
}

async function listen(url: string): Promise<number[] | null> {
  try {
    const blob = await (await fetch(url)).blob()
    if (blob.size > MAX_AUDIO_BYTES) return null
    const ctx = new OfflineAudioContext(1, 1, AUDIO_RATE)
    const audio = await ctx.decodeAudioData(await blob.arrayBuffer())
    if (!audio.length) return null
    const samples = audio.getChannelData(0)
    // A silent track (some phones record one) has nothing to hear.
    let peak = 0
    for (let i = 0; i < samples.length; i += 97) peak = Math.max(peak, Math.abs(samples[i]))
    if (peak < 1e-3) return null
    await breathe()
    return findPops(samples, audio.sampleRate)
  } catch {
    // No sound track, or a format the browser can't decode.
    return null
  }
}
