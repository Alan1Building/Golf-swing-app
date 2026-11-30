/**
 * Full sessions in the cloud: upload a long recording, let the cloud split it
 * into games, rallies and shots, and bring the results back as clips.
 *
 * The service is ours (cloud/ in this repo). Its address comes from the
 * build (VITE_CLOUD_URL), or for testing from `?cloud=<url>` once, which is
 * remembered on this device. With no address, everything here stays hidden
 * and the app works on the device alone, as before.
 *
 * Uploads go in 16 MB parts straight to storage, four at a time. Each part
 * is retried, and after a reload or a lost connection the app asks which
 * parts arrived and sends only the rest (the video itself is kept on this
 * device by the library, so nothing has to be picked again).
 */
import { unpackFrames, type PackedFrame, type SessionSummary } from '../lib/session'
import type { TimeRange } from '../lib/pose'

const URL_KEY = 'pk-cloud-url'
const CODE_KEY = 'pk-cloud-code'
const RECORDS_KEY = 'pk-cloud-sessions'
/** Videos at least this long are offered the cloud split. */
export const LONG_VIDEO = 5 * 60
const PARALLEL = 4

function store(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // Storage blocked: settings last for this visit only.
  }
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

/** The service address, if this build or this device has one. */
export function cloudUrl(): string | null {
  if (typeof window !== 'undefined') {
    const q = new URLSearchParams(window.location.search)
    const fromQuery = q.get('cloud')
    if (fromQuery !== null) store(URL_KEY, fromQuery || null)
    const code = q.get('code')
    if (code !== null) store(CODE_KEY, code || null)
  }
  const url = read(URL_KEY) || (import.meta.env.VITE_CLOUD_URL as string | undefined) || null
  return url ? url.replace(/\/?$/, '/') : null
}

// ---- Records kept on this device ---------------------------------------------------

export type CloudState = 'offered' | 'uploading' | 'paused' | 'queued' | 'processing' | 'done' | 'imported' | 'error' | 'dismissed'

/** What this device remembers about one full session. */
export type CloudRecord = {
  /** The video's id in the library. */
  sourceId: string
  name: string
  size: number
  /** The service's session id, once the upload has started. */
  id?: string
  state: CloudState
  /** 0 to 1 for the upload, then for processing. */
  progress: number
  message?: string
  /** The cloud's current step (reading, scanning, tracking, splitting). */
  stage?: string
  summary?: { games: number; rallies: number; shots: number; live: number; duration: number }
  wantsNotice?: boolean
  updatedAt: number
}

export function loadRecords(): CloudRecord[] {
  try {
    const v = JSON.parse(read(RECORDS_KEY) ?? '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

export function saveRecords(records: CloudRecord[]) {
  store(RECORDS_KEY, JSON.stringify(records))
}

// ---- Talking to the service -------------------------------------------------------

export type Status = {
  id: string
  state: 'uploading' | 'queued' | 'processing' | 'done' | 'error' | 'deleted'
  stage?: string
  progress?: number
  message?: string
  summary?: CloudRecord['summary']
  session?: string
  rallies?: Record<string, string>
}

export class CloudError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const base = cloudUrl()
  if (!base) throw new CloudError(0, 'Cloud processing is not set up.')
  const headers = new Headers(init.headers)
  if (init.body) headers.set('Content-Type', 'application/json')
  const code = read(CODE_KEY)
  if (code) headers.set('X-Access-Code', code)
  const res = await fetch(base + path, { ...init, headers })
  if (!res.ok) {
    let message = `The service said ${res.status}.`
    try {
      message = ((await res.json()) as { detail?: string }).detail ?? message
    } catch {
      // Not JSON.
    }
    throw new CloudError(res.status, message)
  }
  return (await res.json()) as T
}

export const getStatus = (id: string) => api<Status>(`sessions/${id}`)
export const getConfig = () => api<{ partSize: number; maxBytes: number; vapidPublicKey: string | null; needsCode: boolean }>('config')
export const deleteSession = (id: string) => api<{ ok: boolean }>(`sessions/${id}`, { method: 'DELETE' })

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => {
      clearTimeout(t)
      reject(new DOMException('Stopped', 'AbortError'))
    })
  })

/** Sends one part, retrying with growing pauses (a phone dropping off Wi-Fi, say). Returns its ETag. */
async function putPart(url: string, body: Blob, signal: AbortSignal, onBytes: (n: number) => void): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    try {
      const etag = await new Promise<string>((resolve, reject) => {
        // XMLHttpRequest, not fetch, for upload progress.
        const xhr = new XMLHttpRequest()
        let sent = 0
        xhr.open('PUT', url)
        xhr.upload.onprogress = (e) => {
          onBytes(e.loaded - sent)
          sent = e.loaded
        }
        xhr.onload = () => {
          const tag = xhr.getResponseHeader('ETag')
          if (xhr.status >= 200 && xhr.status < 300 && tag) resolve(tag)
          else {
            onBytes(-sent)
            reject(new CloudError(xhr.status, tag ? `Upload failed (${xhr.status}).` : 'Storage hid the part receipt (ETag). Check its CORS settings.'))
          }
        }
        xhr.onerror = () => {
          onBytes(-sent)
          reject(new CloudError(0, 'Connection lost.'))
        }
        signal.addEventListener('abort', () => xhr.abort())
        xhr.onabort = () => {
          onBytes(-sent)
          reject(new DOMException('Stopped', 'AbortError'))
        }
        xhr.send(body)
      })
      return etag
    } catch (err) {
      if ((err as Error).name === 'AbortError' || attempt >= 6) throw err
      await wait(Math.min(30000, 1000 * 2 ** attempt), signal)
    }
  }
}

/**
 * Uploads a video (new, or picking up where an earlier upload stopped) and
 * starts processing. Returns the session id.
 */
export async function upload(
  video: Blob,
  name: string,
  existingId: string | undefined,
  onProgress: (sent: number, total: number, id: string) => void,
  signal: AbortSignal,
): Promise<string> {
  let id = existingId
  let partSize: number
  let count: number
  const done = new Map<number, string>()
  if (id) {
    const st = await api<{ done: { n: number; etag: string; size: number }[]; state: string }>(`sessions/${id}/parts`)
    if (st.state !== 'uploading') return id
    const cfg = await getConfig()
    partSize = cfg.partSize
    count = Math.ceil(video.size / partSize)
    for (const p of st.done) done.set(p.n, p.etag)
  } else {
    const created = await api<{ id: string; partSize: number; parts: number }>('sessions', {
      method: 'POST',
      body: JSON.stringify({ name, size: video.size, type: video.type || 'video/mp4' }),
    })
    id = created.id
    partSize = created.partSize
    count = created.parts
  }
  const sid = id
  const sizeOf = (n: number) => Math.min(partSize, video.size - (n - 1) * partSize)
  let sent = [...done.keys()].reduce((s, n) => s + sizeOf(n), 0)
  onProgress(sent, video.size, sid)
  const todo = Array.from({ length: count }, (_, i) => i + 1).filter((n) => !done.has(n))

  // Ask for signed links in batches, then send with a few parts in flight.
  let next = 0
  const urls = new Map<number, string>()
  const linkFor = async (n: number) => {
    if (!urls.has(n)) {
      const batch = todo.slice(todo.indexOf(n), todo.indexOf(n) + 20)
      const r = await api<{ urls: Record<string, string> }>(`sessions/${sid}/parts`, { method: 'POST', body: JSON.stringify({ numbers: batch }) })
      for (const [k, v] of Object.entries(r.urls)) urls.set(Number(k), v)
    }
    return urls.get(n)!
  }
  const worker = async () => {
    while (next < todo.length) {
      const n = todo[next++]
      const url = await linkFor(n)
      const etag = await putPart(url, video.slice((n - 1) * partSize, (n - 1) * partSize + sizeOf(n)), signal, (b) => {
        sent += b
        onProgress(sent, video.size, sid)
      })
      done.set(n, etag)
    }
  }
  await Promise.all(Array.from({ length: Math.min(PARALLEL, todo.length) }, worker))
  const parts = [...done.entries()].map(([n, etag]) => ({ n, etag }))
  await api<Status>(`sessions/${sid}/complete`, { method: 'POST', body: JSON.stringify({ parts }) })
  return sid
}

// ---- "Done" notices -----------------------------------------------------------------

/** True when this browser can get a notice with the app closed. */
export const canNotify = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

/** Asks for permission and signs this device up for the session's "done" notice. */
export async function askForNotice(id: string): Promise<boolean> {
  if (!canNotify()) return false
  const { vapidPublicKey } = await getConfig()
  if (!vapidPublicKey) return false
  if ((await Notification.requestPermission()) !== 'granted') return false
  const reg = await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`)
  await navigator.serviceWorker.ready
  const key = Uint8Array.from(atob(vapidPublicKey.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }))
  await api(`sessions/${id}/notify`, { method: 'POST', body: JSON.stringify({ subscription: sub.toJSON() }) })
  return true
}

// ---- Results ------------------------------------------------------------------------

export type RallyAnalysis = { range: TimeRange; raw: ReturnType<typeof unpackFrames> }

export async function fetchSession(status: Status): Promise<SessionSummary> {
  if (!status.session) throw new CloudError(0, 'Not ready yet.')
  const res = await fetch(status.session)
  if (!res.ok) throw new CloudError(res.status, 'Could not download the results.')
  return (await res.json()) as SessionSummary
}

export async function fetchRally(status: Status, n: number): Promise<RallyAnalysis | null> {
  const url = status.rallies?.[String(n)]
  if (!url) return null
  const res = await fetch(url)
  if (!res.ok) return null
  const r = (await res.json()) as { range: TimeRange; raw: PackedFrame[] }
  return { range: r.range, raw: unpackFrames(r.raw) }
}
