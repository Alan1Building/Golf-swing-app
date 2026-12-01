/**
 * Small video helpers: reading a file's size and length, and grabbing still
 * frames for thumbnails and the trim filmstrip. Each source gets one hidden
 * video element, and grabs on it run one at a time.
 */
import { useEffect, useState } from 'react'

function hiddenVideo(url: string): HTMLVideoElement {
  const v = document.createElement('video')
  v.muted = true
  v.playsInline = true
  v.preload = 'auto'
  v.crossOrigin = 'anonymous'
  v.src = url
  Object.assign(v.style, { position: 'fixed', left: '-9999px', top: '0', width: '2px', height: '2px', opacity: '0', pointerEvents: 'none' })
  document.body.appendChild(v)
  return v
}

function once(el: HTMLElement, event: string, timeoutMs = 8000): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup()
      reject(new Error(`Timed out waiting for ${event}`))
    }, timeoutMs)
    const ok = () => {
      cleanup()
      resolve()
    }
    const fail = () => {
      cleanup()
      reject(new Error('Video failed to load'))
    }
    const cleanup = () => {
      clearTimeout(timer)
      el.removeEventListener(event, ok)
      el.removeEventListener('error', fail)
    }
    el.addEventListener(event, ok)
    el.addEventListener('error', fail)
  })
}

/** Creates a hidden video for a URL and waits until its first frame can be read. */
export async function loadHiddenVideo(url: string): Promise<HTMLVideoElement> {
  const v = hiddenVideo(url)
  try {
    if (v.readyState < 2) await once(v, 'loadeddata', 15000)
    return v
  } catch (err) {
    v.remove()
    throw err
  }
}

export async function probe(url: string): Promise<{ duration: number; aspect: number }> {
  const v = await loadHiddenVideo(url)
  const duration = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : await measureDuration(v)
  const out = { duration, aspect: v.videoWidth && v.videoHeight ? v.videoWidth / v.videoHeight : 16 / 9 }
  v.remove()
  return out
}

/**
 * Videos recorded in the browser (see Recorder) often don't say how long they are
 * until the player has read to the end. Asking for a time far past the end makes
 * it do that, and the real length arrives with the next durationchange.
 */
async function measureDuration(v: HTMLVideoElement): Promise<number> {
  const known = () => Number.isFinite(v.duration) && v.duration > 0
  await new Promise<void>((resolve) => {
    const timer = setTimeout(finish, 20000)
    function finish() {
      clearTimeout(timer)
      v.removeEventListener('durationchange', check)
      v.removeEventListener('seeked', check)
      resolve()
    }
    function check() {
      if (known()) finish()
    }
    v.addEventListener('durationchange', check)
    v.addEventListener('seeked', check)
    v.currentTime = 1e7
  })
  const d = known() ? v.duration : Number.isFinite(v.currentTime) ? v.currentTime : 0
  v.currentTime = 0
  return d
}

class Grabber {
  private video: Promise<HTMLVideoElement> | null = null
  private queue: Promise<unknown> = Promise.resolve()
  private idle: ReturnType<typeof setTimeout> | undefined
  private url: string

  constructor(url: string) {
    this.url = url
  }

  grab(t: number, width: number): Promise<string> {
    clearTimeout(this.idle)
    const job = this.queue.then(async () => {
      if (!this.video) this.video = loadHiddenVideo(this.url)
      const v = await this.video
      const target = Math.min(Math.max(0, t), Math.max(0, v.duration - 0.05))
      if (Math.abs(v.currentTime - target) > 0.01) {
        const seeked = once(v, 'seeked')
        v.currentTime = target
        await seeked
      }
      const aspect = v.videoWidth / v.videoHeight || 16 / 9
      const c = document.createElement('canvas')
      c.width = Math.round(width)
      c.height = Math.round(width / aspect)
      c.getContext('2d')?.drawImage(v, 0, 0, c.width, c.height)
      return c.toDataURL('image/jpeg', 0.72)
    })
    this.queue = job.catch(() => undefined)
    // Free the hidden video once grabbing goes quiet, so a big library doesn't hold decoders.
    void this.queue.then(() => {
      clearTimeout(this.idle)
      this.idle = setTimeout(() => this.dispose(), 8000)
    })
    return job
  }

  dispose() {
    clearTimeout(this.idle)
    const v = this.video
    this.video = null
    void v?.then((el) => el.remove()).catch(() => undefined)
  }
}

const grabbers = new Map<string, Grabber>()

function grabberFor(url: string): Grabber {
  let g = grabbers.get(url)
  if (!g) {
    g = new Grabber(url)
    grabbers.set(url, g)
  }
  return g
}

export function grabFrame(url: string, t: number, width = 320): Promise<string> {
  return grabberFor(url).grab(t, width)
}

export function releaseSource(url: string) {
  grabbers.get(url)?.dispose()
  grabbers.delete(url)
  filmstrips.delete(url)
  URL.revokeObjectURL(url)
}

const filmstrips = new Map<string, Promise<string[]>>()

/** Evenly spaced frames across a whole source video, for the trim timeline. */
export function useFilmstrip(url: string | null, duration: number, count = 14): string[] {
  const [strip, setStrip] = useState<{ url: string; frames: string[] } | null>(null)
  useEffect(() => {
    if (!url || !duration) return
    let alive = true
    const key = url
    let p = filmstrips.get(key)
    if (!p) {
      p = (async () => {
        const out: string[] = []
        for (let i = 0; i < count; i++) out.push(await grabFrame(url, ((i + 0.5) / count) * duration, 160))
        return out
      })()
      filmstrips.set(key, p)
      p.catch(() => filmstrips.delete(key))
    }
    p.then((frames) => alive && setStrip({ url, frames })).catch(() => undefined)
    return () => {
      alive = false
    }
  }, [url, duration, count])
  return strip && strip.url === url ? strip.frames : []
}

/** Moves a video's playhead. Kept here so components don't mutate elements inline. */
export function setVideoTime(v: HTMLVideoElement, t: number) {
  v.currentTime = t
}

export function setVideoRate(v: HTMLVideoElement, rate: number) {
  v.playbackRate = rate
}
