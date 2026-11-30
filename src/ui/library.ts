/**
 * Keeps the clip library on this device (IndexedDB), so earlier clips and
 * their analysis are still there next time. Nothing leaves the device.
 * Every call fails quietly: if storage is unavailable (private browsing, an
 * old browser), the app simply works for the current visit only.
 */
import type { RawFrame, TimeRange } from '../lib/pose'
import { EMPTY_RAW, IDLE, type Clip, type Layout, type Me, type Source } from './model'

const DB = 'pk-library'
const VERSION = 1

type StoredSource = Omit<Source, 'url'> & { blob: Blob }
type StoredClip = Omit<Clip, 'analysis'> & { analyzed: boolean }
type StoredAnalysis = { id: string; raw: RawFrame[]; range: TimeRange }

let dbPromise: Promise<IDBDatabase> | null = null

function open(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('No IndexedDB'))
        return
      }
      const req = indexedDB.open(DB, VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        for (const store of ['sources', 'clips', 'analysis']) {
          if (!db.objectStoreNames.contains(store)) db.createObjectStore(store, { keyPath: 'id' })
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    dbPromise.catch(() => {
      dbPromise = null
    })
  }
  return dbPromise
}

function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
}

async function tx(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest | void) {
  const db = await open()
  return new Promise<unknown>((resolve, reject) => {
    const t = db.transaction(store, mode)
    const r = fn(t.objectStore(store))
    t.oncomplete = () => resolve(r ? r.result : undefined)
    t.onerror = () => reject(t.error)
    t.onabort = () => reject(t.error)
  })
}

const quiet = (p: Promise<unknown>) => p.catch(() => undefined)

export function saveSource(source: Source, blob: Blob) {
  const { url: _url, ...meta } = source
  void _url
  void navigator.storage?.persist?.().catch(() => false)
  return quiet(tx('sources', 'readwrite', (s) => s.put({ ...meta, blob } satisfies StoredSource)))
}

export function saveClips(clips: Clip[]) {
  return quiet(
    tx('clips', 'readwrite', (s) => {
      for (const c of clips) {
        const { analysis, ...rest } = c
        const analyzed = analysis.status === 'done' || analysis.status === 'stored'
        s.put({ ...rest, analyzed } satisfies StoredClip)
      }
    }),
  )
}

export function saveAnalysis(id: string, raw: RawFrame[], range: TimeRange) {
  return quiet(tx('analysis', 'readwrite', (s) => s.put({ id, raw, range } satisfies StoredAnalysis)))
}

export async function loadAnalysis(id: string): Promise<StoredAnalysis | null> {
  try {
    const db = await open()
    const r = await request(db.transaction('analysis').objectStore('analysis').get(id))
    return (r as StoredAnalysis | undefined) ?? null
  } catch {
    return null
  }
}

export function deleteClip(id: string, sourceId: string | null) {
  void quiet(tx('clips', 'readwrite', (s) => s.delete(id)))
  void quiet(tx('analysis', 'readwrite', (s) => s.delete(id)))
  if (sourceId) void quiet(tx('sources', 'readwrite', (s) => s.delete(sourceId)))
}

/** Loads every saved source and clip. Video files come back as object URLs. */
export async function loadLibrary(): Promise<{ sources: Source[]; clips: Clip[] }> {
  try {
    const db = await open()
    const t = db.transaction(['sources', 'clips'])
    const [rawSources, rawClips] = await Promise.all([
      request(t.objectStore('sources').getAll()) as Promise<StoredSource[]>,
      request(t.objectStore('clips').getAll()) as Promise<StoredClip[]>,
    ])
    const sources: Source[] = rawSources.map(({ blob, ...meta }) => ({ ...meta, url: URL.createObjectURL(blob) }))
    const known = new Set(sources.map((s) => s.id))
    const clips: Clip[] = rawClips
      .filter((c) => known.has(c.sourceId))
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(({ analyzed, ...c }) => ({ ...c, analysis: analyzed ? { ...IDLE, status: 'stored', raw: EMPTY_RAW } : IDLE }))
    return { sources, clips }
  } catch {
    return { sources: [], clips: [] }
  }
}

const SESSION_KEY = 'pk-workspace'

export function saveSession(panes: (string | null)[], layout: Layout) {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify({ panes, layout }))
  } catch {
    // Storage blocked: the next visit starts with empty panes.
  }
}

export function loadSession(): { panes: (string | null)[]; layout: Layout } | null {
  try {
    const v = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null')
    if (v && Array.isArray(v.panes) && [1, 2, 4].includes(v.layout)) return v
  } catch {
    // Ignore unreadable state.
  }
  return null
}

const ME_KEY = 'pk-me'

/** Remembers who "you" are on this device (see State.me). */
export function saveMe(me: Me | null) {
  try {
    if (me) localStorage.setItem(ME_KEY, JSON.stringify(me))
    else localStorage.removeItem(ME_KEY)
  } catch {
    // Storage blocked: you'll be asked again next visit.
  }
}

export function loadMe(): Me | null {
  try {
    const v = JSON.parse(localStorage.getItem(ME_KEY) ?? 'null')
    if (v && Array.isArray(v.look) && v.look.length === 12 && v.look.every((n: unknown) => typeof n === 'number')) return { look: v.look, at: Number(v.at) || 0 }
  } catch {
    // Ignore unreadable state.
  }
  return null
}
