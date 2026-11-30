/**
 * Renders a whole reel to a video file, and the share card to an image.
 * Each moment gets its own hidden video, so two moments from one clip can
 * cross-fade; every frame seeks the videos it needs, then draws.
 */
import type { ReelSegment } from '../../lib/reel'
import { loadHiddenVideo } from '../media'
import { loadArt } from './art'
import { SIZE, drawCard, drawReelFrame, type CardData, type Format, type ReelData } from './compose'
import { encodeCanvas, type Encoded } from './encode'
import { sourceTime } from '../../lib/reel'

export const REEL_FPS = 30

/** Seeks a video and waits until the new frame can be drawn. */
export function seek(v: HTMLVideoElement, t: number): Promise<void> {
  const target = Math.min(Math.max(0, t), (v.duration || t) - 0.001)
  if (Math.abs(v.currentTime - target) < 0.004 && !v.seeking) return Promise.resolve()
  return new Promise((resolve) => {
    const done = () => {
      v.removeEventListener('seeked', done)
      resolve()
    }
    v.addEventListener('seeked', done)
    v.currentTime = target
  })
}

export function makeCanvas(fmt: Format): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = SIZE[fmt].w
  c.height = SIZE[fmt].h
  return c
}

type Moments = Extract<ReelSegment, { kind: 'moment' }>

export async function renderReel(
  fmt: Format,
  data: ReelData,
  urls: Record<string, string>,
  opts: { onProgress?: (p: number) => void; signal?: AbortSignal; canvas?: HTMLCanvasElement } = {},
): Promise<Encoded> {
  const art = await loadArt()
  const canvas = opts.canvas ?? makeCanvas(fmt)
  canvas.width = SIZE[fmt].w
  canvas.height = SIZE[fmt].h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('No canvas')
  const moments = data.plan.segments.filter((s): s is Moments => s.kind === 'moment')
  const videos = new Map<Moments, HTMLVideoElement>()
  try {
    for (const seg of moments) videos.set(seg, await loadHiddenVideo(urls[seg.moment.clipId]))
    const frames = Math.ceil(data.plan.duration * REEL_FPS)
    return await encodeCanvas({
      canvas,
      fps: REEL_FPS,
      frames,
      signal: opts.signal,
      onProgress: opts.onProgress,
      draw: async (i) => {
        const t = i / REEL_FPS
        // Bring every moment showing now to its frame.
        await Promise.all(
          moments.filter((s) => t >= s.start && t < s.start + s.dur).map((s) => seek(videos.get(s)!, sourceTime(s, t))),
        )
        drawReelFrame(ctx, fmt, data, art, t, (s) => videos.get(s) ?? null)
      },
    })
  } finally {
    for (const v of videos.values()) v.remove()
  }
}

/** Draws the share card onto a canvas (for the preview and for saving). */
export async function renderCard(canvas: HTMLCanvasElement, fmt: Format, data: CardData, url: string | null): Promise<void> {
  const art = await loadArt()
  canvas.width = SIZE[fmt].w
  canvas.height = SIZE[fmt].h
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  let video: HTMLVideoElement | null = null
  try {
    if (url && data.moment) {
      video = await loadHiddenVideo(url)
      await seek(video, data.moment.t)
    }
    drawCard(ctx, fmt, data, art, video)
  } finally {
    video?.remove()
  }
}

export const canvasBlob = (c: HTMLCanvasElement, type = 'image/png') =>
  new Promise<Blob>((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not save the image'))), type))

/** Saves a file: the share sheet on phones that support it, a download otherwise. */
export async function saveFile(blob: Blob, name: string, share: boolean) {
  const file = new File([blob], name, { type: blob.type })
  if (share && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Paideia Kinesis' })
      return
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
    }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
