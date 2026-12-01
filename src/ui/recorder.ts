/**
 * Recording straight into the app: the pieces that aren't React.
 *
 * The camera feed goes through MediaRecorder in one-second pieces, and every
 * piece is written to IndexedDB as it arrives. Browsers keep stored blobs on
 * disk, so a two-hour session never has to fit in memory, and if the page is
 * closed or the phone kills it mid-session the pieces are still there to be
 * put back together the next time the app opens.
 */

/** Containers to try, best first. Safari records MP4 (H.264); Chrome and Firefox record WebM. */
export const MIME_CHOICES = [
  'video/mp4;codecs=avc1.640028,mp4a.40.2',
  'video/mp4;codecs=avc1',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
] as const

/** The first container this browser can record, or '' to let it choose. */
export function pickMime(supported: (type: string) => boolean): string {
  for (const m of MIME_CHOICES) if (supported(m)) return m
  return ''
}

export const extensionFor = (mime: string) => (mime.startsWith('video/mp4') ? 'mp4' : 'webm')

/** A name like "Session · Sun 30 Nov, 4:12 PM", in the person's own clock. */
export function recordingName(at: Date, locale?: string): string {
  const day = at.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' })
  const time = at.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
  return `Session · ${day}, ${time}`
}

/** 75 seconds reads 1:15; an hour and more reads 1:02:03. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

/**
 * How far the phone is off level, from gravity as the motion sensor reads it
 * (device axes: x to the right of the portrait screen, y up it, z out of it).
 *
 * `roll` is how far the picture's horizon is turned, in degrees, for the way
 * the screen is turned (0, 90, 180 or 270): 0 when the horizon is level.
 * `pitch` is how far the camera looks down (positive) or up from straight ahead.
 */
export function levelFromGravity(x: number, y: number, z: number, screenAngle: number): { roll: number; pitch: number } {
  // Turn the device axes into the screen's axes, so "down" on screen is always -y.
  const a = (((screenAngle % 360) + 360) % 360) as number
  let sx = x
  let sy = y
  if (a === 90) [sx, sy] = [-y, x]
  else if (a === 180) [sx, sy] = [-x, -y]
  else if (a === 270) [sx, sy] = [y, -x]
  // Sensors report the reaction to gravity, which points up when the phone is still.
  let roll = (Math.atan2(sx, sy) * 180) / Math.PI
  // Upside down reads the same as upright: a propped phone is never off by more than a quarter turn.
  if (roll > 90) roll -= 180
  else if (roll < -90) roll += 180
  const g = Math.hypot(x, y, z) || 1
  const pitch = (Math.asin(Math.max(-1, Math.min(1, z / g))) * 180) / Math.PI
  return { roll: roundTo(-roll, 1), pitch: roundTo(pitch, 1) }
}

const roundTo = (v: number, step: number) => Math.round(v / step) * step || 0

/** Within this many degrees, the horizon counts as level. */
export const LEVEL_EPS = 1.5

// ---- Pieces on disk --------------------------------------------------------------

const DB = 'pk-recordings'
const STORE = 'pieces'

type Piece = { take: string; n: number; blob: Blob }
export type Take = { id: string; mime: string; name: string; startedAt: number }

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => {
      const db = req.result
      const s = db.createObjectStore(STORE, { autoIncrement: true })
      s.createIndex('take', 'take')
      db.createObjectStore('takes', { keyPath: 'id' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  })
}

/** Writes a take's pieces as they arrive, falling back to memory when storage isn't available. */
export class TakeWriter {
  readonly take: Take
  private db: Promise<IDBDatabase | null>
  private n = 0
  private queue: Promise<void> = Promise.resolve()
  private memory: Blob[] = []
  bytes = 0

  constructor(take: Take) {
    this.take = take
    this.db = (typeof indexedDB === 'undefined' ? Promise.resolve(null) : open().catch(() => null)).then(async (db) => {
      if (!db) return null
      try {
        const tx = db.transaction('takes', 'readwrite')
        tx.objectStore('takes').put(take)
        await done(tx)
        return db
      } catch {
        return null
      }
    })
  }

  add(blob: Blob) {
    if (!blob.size) return
    this.bytes += blob.size
    const n = this.n++
    this.queue = this.queue.then(async () => {
      const db = await this.db
      if (!db) {
        this.memory.push(blob)
        return
      }
      try {
        const tx = db.transaction(STORE, 'readwrite')
        tx.objectStore(STORE).add({ take: this.take.id, n, blob } satisfies Piece)
        await done(tx)
      } catch {
        // Storage full or gone: keep the piece in memory so the take still finishes.
        this.memory.push(blob)
      }
    })
  }

  /** The whole recording as one file, and the take cleared from storage. */
  async finish(): Promise<File> {
    await this.queue
    const db = await this.db
    const stored = db ? await readPieces(db, this.take.id) : []
    const file = new File([...stored, ...this.memory], `${this.take.name}.${extensionFor(this.take.mime)}`, { type: this.take.mime.split(';')[0] || 'video/webm' })
    if (db) void clearTake(db, this.take.id)
    return file
  }
}

async function readPieces(db: IDBDatabase, take: string): Promise<Blob[]> {
  const tx = db.transaction(STORE, 'readonly')
  const req = tx.objectStore(STORE).index('take').getAll(take)
  const rows = await new Promise<Piece[]>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result as Piece[])
    req.onerror = () => reject(req.error)
  })
  return rows.sort((a, b) => a.n - b.n).map((r) => r.blob)
}

async function clearTake(db: IDBDatabase, take: string) {
  const tx = db.transaction([STORE, 'takes'], 'readwrite')
  const idx = tx.objectStore(STORE).index('take')
  const req = idx.openKeyCursor(IDBKeyRange.only(take))
  req.onsuccess = () => {
    const c = req.result
    if (!c) return
    tx.objectStore(STORE).delete(c.primaryKey)
    c.continue()
  }
  tx.objectStore('takes').delete(take)
  await done(tx).catch(() => undefined)
}

/**
 * Recordings that were cut off (the page closed or the phone ran out of battery
 * mid-session), put back together as files. Each is removed from storage once read.
 */
export async function recoverTakes(): Promise<File[]> {
  if (typeof indexedDB === 'undefined') return []
  let db: IDBDatabase
  try {
    db = await open()
  } catch {
    return []
  }
  const tx = db.transaction('takes', 'readonly')
  const req = tx.objectStore('takes').getAll()
  const takes = await new Promise<Take[]>((resolve) => {
    req.onsuccess = () => resolve(req.result as Take[])
    req.onerror = () => resolve([])
  })
  const files: File[] = []
  for (const t of takes) {
    const pieces = await readPieces(db, t.id).catch(() => [])
    if (pieces.length) files.push(new File(pieces, `${t.name} (recovered).${extensionFor(t.mime)}`, { type: t.mime.split(';')[0] || 'video/webm' }))
    await clearTake(db, t.id)
  }
  return files
}
