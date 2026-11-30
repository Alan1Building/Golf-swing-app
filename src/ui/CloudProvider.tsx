/**
 * Keeps track of full sessions sent to the cloud: offers the split for long
 * videos, runs and resumes uploads, checks on processing, and when a session
 * is ready, adds its rallies to the library as clips (with their body
 * tracking already done) grouped by game.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  LONG_VIDEO,
  askForNotice,
  canNotify,
  cloudUrl,
  fetchRally,
  fetchSession,
  getConfig,
  getStatus,
  loadRecords,
  saveRecords,
  upload,
  type CloudRecord,
  type Status,
} from './cloud'
import { CloudContext, type Cloud } from './cloudContext'
import { useWorkspace } from './context'
import { saveAnalysis } from './library'
import { IDLE, newClip, type Clip, type Source } from './model'


/** How often to check on a session being processed. */
const POLL_MS = 8000

export default function CloudProvider({ children }: { children: ReactNode }) {
  const { state, dispatch } = useWorkspace()
  const enabled = useMemo(() => cloudUrl() !== null, [])
  const [records, setRecords] = useState<CloudRecord[]>(() => (enabled ? loadRecords() : []))
  const recordsRef = useRef(records)
  const sourcesRef = useRef(state.sources)
  const clipsRef = useRef(state.clips)
  useEffect(() => {
    recordsRef.current = records
    sourcesRef.current = state.sources
    clipsRef.current = state.clips
  })
  const uploads = useRef(new Map<string, AbortController>())
  // Notices need the service's push key; without one the button stays hidden.
  const [pushReady, setPushReady] = useState(false)
  useEffect(() => {
    if (enabled && canNotify()) void getConfig().then((c) => setPushReady(!!c.vapidPublicKey), () => undefined)
  }, [enabled])
  const importing = useRef(new Set<string>())

  useEffect(() => {
    if (enabled) saveRecords(records)
  }, [records, enabled])

  /** Updates a session's record, creating it the first time (when an offer is taken up or turned down). */
  const patch = useCallback((sourceId: string, p: Partial<CloudRecord>) => {
    setRecords((rs) => {
      if (rs.some((r) => r.sourceId === sourceId)) return rs.map((r) => (r.sourceId === sourceId ? { ...r, ...p, updatedAt: Date.now() } : r))
      const s = sourcesRef.current[sourceId]
      if (!s) return rs
      return [{ sourceId, name: s.name, size: 0, state: 'offered', progress: 0, ...p, updatedAt: Date.now() }, ...rs]
    })
  }, [])

  // Every long video not yet asked about is offered the split. Records of
  // videos deleted before anything was sent are left out.
  const shown = useMemo<CloudRecord[]>(() => {
    if (!enabled) return []
    const known = new Set(records.map((r) => r.sourceId))
    const offers: CloudRecord[] = Object.values(state.sources)
      .filter((s) => s.duration >= LONG_VIDEO && !known.has(s.id))
      .map((s) => ({ sourceId: s.id, name: s.name, size: 0, state: 'offered', progress: 0, updatedAt: s.addedAt }))
    return [...offers, ...records.filter((r) => r.id || state.sources[r.sourceId])]
  }, [records, state.sources, enabled])

  const runUpload = useCallback(
    async (sourceId: string) => {
      const source = sourcesRef.current[sourceId]
      const rec = recordsRef.current.find((r) => r.sourceId === sourceId)
      if (!source || uploads.current.has(sourceId)) return
      const ac = new AbortController()
      uploads.current.set(sourceId, ac)
      try {
        const blob = await (await fetch(source.url)).blob()
        patch(sourceId, { state: 'uploading', size: blob.size, message: undefined })
        let last = 0
        const id = await upload(
          blob,
          `${source.name}`,
          rec?.id,
          (sent, total, sid) => {
            const p = total ? sent / total : 0
            if (p - last >= 0.005 || p === 1 || !rec?.id) {
              last = p
              patch(sourceId, { progress: p, id: sid })
            }
          },
          ac.signal,
        )
        patch(sourceId, { id, state: 'queued', progress: 0, message: 'Waiting for a machine' })
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          patch(sourceId, { state: 'paused', message: `${(err as Error).message} We'll pick up where it stopped.` })
        }
      } finally {
        uploads.current.delete(sourceId)
      }
    },
    [patch],
  )

  const importSession = useCallback(
    async (rec: CloudRecord, status: Status) => {
      if (importing.current.has(rec.sourceId)) return
      importing.current.add(rec.sourceId)
      try {
        const source: Source | undefined = sourcesRef.current[rec.sourceId]
        if (!source) {
          patch(rec.sourceId, { state: 'error', message: 'The video is no longer on this device, so the rallies have nothing to play from.' })
          return
        }
        const session = await fetchSession(status)
        // Rallies already brought in (a second import after a reload) aren't added twice.
        const have = new Set(clipsRef.current.filter((c) => c.session?.id === status.id).map((c) => c.session!.rally))
        const clips: Clip[] = []
        const now = Date.now()
        for (const r of session.rallies) {
          if (have.has(r.n)) continue
          const analysis = await fetchRally(status, r.n)
          const clip: Clip = {
            ...newClip(source, r.start, r.end, `Game ${r.game} · Rally ${r.n}`),
            // Newest first in the library, so count down to keep rallies in order.
            createdAt: now - r.n,
            pops: session.pops ? session.pops.filter((t) => t >= r.start - 1 && t <= r.end + 1) : null,
            session: { id: status.id, game: r.game, rally: r.n, shots: r.hits.length },
          }
          if (analysis?.raw.length) {
            await saveAnalysis(clip.id, analysis.raw, analysis.range)
            clip.analysis = { ...IDLE, status: 'stored' }
          }
          clips.push(clip)
          patch(rec.sourceId, { message: `Bringing in rally ${r.n} of ${session.rallies.length}` })
        }
        if (clips.length) {
          dispatch({ type: 'hydrate', sources: [], clips })
          dispatch({ type: 'assign', pane: 0, clipId: clips[0].id })
          dispatch({ type: 'set', patch: { screen: 'session' } })
        }
        patch(rec.sourceId, { state: 'imported', progress: 1, summary: status.summary, message: undefined })
      } catch (err) {
        patch(rec.sourceId, { message: `Couldn't bring the rallies in yet: ${(err as Error).message}` })
      } finally {
        importing.current.delete(rec.sourceId)
      }
    },
    [dispatch, patch],
  )

  // Pick unfinished uploads back up once the library has loaded the videos.
  useEffect(() => {
    if (!enabled) return
    for (const r of records) {
      if ((r.state === 'uploading' || r.state === 'paused') && state.sources[r.sourceId] && !uploads.current.has(r.sourceId)) {
        void runUpload(r.sourceId)
      }
    }
    // Only when videos arrive or the connection returns, not on every progress tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.sources, enabled, runUpload])

  useEffect(() => {
    const online = () => {
      for (const r of recordsRef.current) if (r.state === 'paused') void runUpload(r.sourceId)
    }
    window.addEventListener('online', online)
    return () => window.removeEventListener('online', online)
  }, [runUpload])

  // Check on sessions being processed.
  useEffect(() => {
    if (!enabled) return
    let stopped = false
    const check = async () => {
      for (const r of recordsRef.current) {
        if (!r.id || !['queued', 'processing', 'done'].includes(r.state)) continue
        try {
          const st = await getStatus(r.id)
          if (stopped) return
          if (st.state === 'done') {
            patch(r.sourceId, { state: 'done', progress: 1, summary: st.summary, message: 'Ready' })
            void importSession(r, st)
          } else if (st.state === 'error') patch(r.sourceId, { state: 'error', message: st.message })
          else if (st.state === 'queued' || st.state === 'processing') {
            patch(r.sourceId, { state: st.state, progress: st.progress ?? 0, message: st.message, stage: st.stage })
          }
        } catch {
          // Offline or the service is busy: try again next round.
        }
      }
    }
    void check()
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') void check()
    }, POLL_MS)
    const onShow = () => document.visibilityState === 'visible' && void check()
    document.addEventListener('visibilitychange', onShow)
    return () => {
      stopped = true
      clearInterval(id)
      document.removeEventListener('visibilitychange', onShow)
    }
  }, [enabled, importSession, patch])

  const start = useCallback(
    (sourceId: string) => {
      patch(sourceId, { state: 'uploading', progress: 0, message: undefined })
      // Let the record update land first.
      setTimeout(() => void runUpload(sourceId), 0)
    },
    [patch, runUpload],
  )

  const dismiss = useCallback(
    (sourceId: string) => {
      uploads.current.get(sourceId)?.abort()
      patch(sourceId, { state: 'dismissed' })
    },
    [patch],
  )

  const notify = useCallback(
    async (sourceId: string) => {
      const rec = recordsRef.current.find((r) => r.sourceId === sourceId)
      if (!rec?.id) return false
      try {
        const ok = await askForNotice(rec.id)
        if (ok) patch(sourceId, { wantsNotice: true })
        return ok
      } catch {
        return false
      }
    },
    [patch],
  )

  const value = useMemo<Cloud>(() => ({ enabled, records: shown, start, dismiss, notify, canNotify: pushReady }), [enabled, shown, start, dismiss, notify, pushReady])
  return <CloudContext.Provider value={value}>{children}</CloudContext.Provider>
}
