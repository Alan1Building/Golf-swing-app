import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react'
import { shotJump, skipTo } from '../lib/highlights'
import { analyzeClip, cancelAnalysis, highlightsOf, restoreAnalysis } from './analysis'
import { WorkspaceContext, type Workspace } from './context'
import { deleteClip, loadLibrary, loadMe, loadSession, saveClips, saveMe, saveSession, saveSource } from './library'
import { grabFrame, probe, releaseSource, setVideoRate } from './media'
import { clipLength, initialState, newClip, reducer, uid, type Clip, type Source, type State } from './model'

const FRAME = 1 / 30
/** How far a linked pane may drift from the leader before it is pulled back. */
const MAX_DRIFT = 0.12

const isVideo = (f: File) => f.type.startsWith('video/') || /\.(mov|mp4|m4v|webm)$/i.test(f.name)

export default function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, undefined, () => ({ ...initialState(), me: loadMe() }))
  const [videos, setVideos] = useState<(HTMLVideoElement | null)[]>([null, null, null, null])
  const [persistent, setPersistent] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const stateRef = useRef<State>(state)
  const videosRef = useRef(videos)
  const inputRef = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    stateRef.current = state
    videosRef.current = videos
  })

  const clipAt = useCallback(
    (pane: number) => {
      const id = state.panes[pane]?.clipId
      return id ? (state.clips.find((c) => c.id === id) ?? null) : null
    },
    [state.panes, state.clips],
  )
  const sourceOf = useCallback((clip: Clip | null) => (clip ? (state.sources[clip.sourceId] ?? null) : null), [state.sources])

  // ---- Library on this device -------------------------------------------------
  useEffect(() => {
    let alive = true
    void loadLibrary().then(({ sources, clips }) => {
      if (!alive) return
      setPersistent(typeof indexedDB !== 'undefined')
      const session = loadSession()
      if (sources.length) dispatch({ type: 'hydrate', sources, clips, panes: session?.panes, layout: session?.layout })
      setLoaded(true)
    })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    if (!loaded) return
    const id = setTimeout(() => void saveClips(state.clips), 400)
    return () => clearTimeout(id)
  }, [state.clips, loaded])

  useEffect(() => {
    if (loaded) saveMe(state.me)
  }, [state.me, loaded])

  useEffect(() => {
    if (loaded) saveSession(state.panes.map((p) => p.clipId), state.layout)
  }, [state.panes, state.layout, loaded])

  // Load saved analysis for clips as they appear in a pane.
  useEffect(() => {
    for (const p of state.panes.slice(0, state.layout)) {
      const c = p.clipId ? state.clips.find((x) => x.id === p.clipId) : null
      if (c?.analysis.status === 'stored') void restoreAnalysis(c, dispatch)
    }
  }, [state.panes, state.layout, state.clips])

  // Thumbnails for clips that don't have one yet (new files, split halves).
  const thumbing = useRef(new Set<string>())
  useEffect(() => {
    for (const c of state.clips) {
      if (c.thumb || thumbing.current.has(c.id)) continue
      const src = state.sources[c.sourceId]
      if (!src) continue
      thumbing.current.add(c.id)
      grabFrame(src.url, c.start + Math.min(0.4, clipLength(c) / 2))
        .then((thumb) => dispatch({ type: 'patchClip', id: c.id, patch: { thumb } }))
        .catch(() => undefined)
    }
  }, [state.clips, state.sources])

  const addFiles = useCallback(async (list: FileList | File[] | null | undefined) => {
    const files = Array.from(list ?? []).filter(isVideo).slice(0, 8)
    const sources: Source[] = []
    const clips: Clip[] = []
    for (const file of files) {
      const url = URL.createObjectURL(file)
      try {
        const { duration, aspect } = await probe(url)
        const source: Source = { id: uid(), url, name: file.name.replace(/\.[^.]+$/, ''), duration, aspect, addedAt: Date.now() }
        sources.push(source)
        clips.push(newClip(source))
        void saveSource(source, file)
      } catch {
        URL.revokeObjectURL(url)
      }
    }
    if (clips.length) dispatch({ type: 'addClips', sources, clips })
  }, [])

  const removeClip = useCallback((id: string) => {
    const s = stateRef.current
    const clip = s.clips.find((c) => c.id === id)
    if (!clip) return
    cancelAnalysis(id)
    const shared = s.clips.some((c) => c.id !== id && c.sourceId === clip.sourceId)
    deleteClip(id, shared ? null : clip.sourceId)
    if (!shared) {
      const src = s.sources[clip.sourceId]
      if (src) setTimeout(() => releaseSource(src.url), 0)
    }
    dispatch({ type: 'removeClip', id })
  }, [])

  // ---- Playback ---------------------------------------------------------------
  const setVideo = useCallback((pane: number, el: HTMLVideoElement | null) => {
    setVideos((v) => (v[pane] === el ? v : v.map((x, i) => (i === pane ? el : x))))
  }, [])

  /** Visible panes that have a clip and a video element. */
  const group = useCallback(() => {
    const s = stateRef.current
    const out: { i: number; clip: Clip; v: HTMLVideoElement }[] = []
    s.panes.slice(0, s.layout).forEach((p, i) => {
      const clip = p.clipId ? s.clips.find((c) => c.id === p.clipId) : null
      const v = videosRef.current[i]
      if (clip && v) out.push({ i, clip, v })
    })
    return out
  }, [])

  const targets = useCallback(
    (pane: number) => {
      const all = group()
      return stateRef.current.linked ? all : all.filter((x) => x.i === pane)
    },
    [group],
  )

  const pause = useCallback(() => group().forEach(({ v }) => v.pause()), [group])

  const toggle = useCallback(
    (pane: number) => {
      const list = targets(pane)
      if (!list.length) return
      const me = list.find((x) => x.i === pane) ?? list[0]
      if (!me.v.paused) {
        list.forEach(({ v }) => v.pause())
        return
      }
      const speed = stateRef.current.speed
      // Linked panes start together, each from the same distance into its own trim.
      let rel = me.v.currentTime - me.clip.start
      if (rel < 0 || me.v.currentTime >= me.clip.end - 0.03) rel = 0
      for (const { v, clip } of list) {
        const t = clip.start + rel
        v.currentTime = Math.min(t, clip.end - 0.01)
        v.playbackRate = speed
        if (t < clip.end - 0.03) void v.play().catch(() => undefined)
      }
    },
    [targets],
  )

  const seek = useCallback(
    (pane: number, t: number) => {
      const list = targets(pane)
      const me = list.find((x) => x.i === pane)
      if (!me) return
      const rel = t - me.clip.start
      for (const { v, clip, i } of list) {
        v.pause()
        const want = i === pane ? t : clip.start + rel
        v.currentTime = Math.min(Math.max(want, clip.start), clip.end)
      }
    },
    [targets],
  )

  const step = useCallback(
    (pane: number, n: number) => {
      const me = group().find((x) => x.i === pane)
      if (me) seek(pane, me.v.currentTime + n * FRAME)
    },
    [group, seek],
  )

  const jumpShot = useCallback(
    (pane: number, dir: 1 | -1) => {
      const me = group().find((x) => x.i === pane)
      const h = me ? highlightsOf(me.clip.id) : null
      if (!me || !h) return
      const t = shotJump(h.hits, me.v.currentTime, dir)
      if (t !== null) seek(pane, Math.max(me.clip.start, t))
    },
    [group, seek],
  )

  useEffect(() => {
    for (const v of videos) if (v) setVideoRate(v, state.speed)
  }, [state.speed, videos])

  // Keeps playback inside each clip's trim, loops, keeps linked panes in step,
  // and with "rallies only" on, jumps over the dead time between rallies.
  useEffect(() => {
    let raf = 0
    const skip = (clip: Clip, t: number) => {
      if (!stateRef.current.skipDead) return null
      const h = highlightsOf(clip.id)
      return h ? skipTo(h.rallies, t) : null
    }
    const tick = () => {
      const s = stateRef.current
      const list = group()
      const playing = list.filter((x) => !x.v.paused)
      if (playing.length) {
        if (s.linked && list.length > 1) {
          const leader = list.reduce((a, b) => (clipLength(b.clip) > clipLength(a.clip) ? b : a))
          if (!leader.v.paused) {
            const jump = skip(leader.clip, leader.v.currentTime)
            if (typeof jump === 'number') leader.v.currentTime = jump
            if (leader.v.currentTime >= leader.clip.end - 0.01 || jump === 'end') {
              for (const { v, clip } of list) {
                v.currentTime = clip.start
                if (!s.loop) v.pause()
                else if (v.paused) void v.play().catch(() => undefined)
              }
            } else {
              const rel = leader.v.currentTime - leader.clip.start
              for (const f of list) {
                if (f === leader) continue
                const target = f.clip.start + rel
                if (target >= f.clip.end - 0.01) {
                  if (!f.v.paused) f.v.pause()
                } else {
                  if (f.v.paused) {
                    f.v.playbackRate = s.speed
                    void f.v.play().catch(() => undefined)
                  }
                  if (Math.abs(f.v.currentTime - target) > MAX_DRIFT * Math.max(1, s.speed * 2)) f.v.currentTime = target
                }
              }
            }
          }
        } else {
          for (const { v, clip } of playing) {
            const jump = skip(clip, v.currentTime)
            if (typeof jump === 'number') v.currentTime = jump
            else if (v.currentTime >= clip.end - 0.01 || jump === 'end') {
              v.currentTime = clip.start
              if (!s.loop) v.pause()
            } else if (v.currentTime < clip.start - 0.05) {
              v.currentTime = clip.start
            }
          }
        }
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [group])

  // When a trim changes, pull the playhead back inside it.
  useEffect(() => {
    for (const { v, clip } of group()) {
      if (v.paused && (v.currentTime < clip.start - 0.01 || v.currentTime > clip.end + 0.01)) {
        v.currentTime = Math.min(Math.max(v.currentTime, clip.start), clip.end)
      }
    }
  }, [state.clips, videos, group])

  const openAt = useCallback((clipId: string, t: number) => {
    const s = stateRef.current
    let pane = s.panes.slice(0, s.layout).findIndex((p) => p.clipId === clipId)
    if (pane < 0) {
      pane = s.active
      dispatch({ type: 'assign', pane, clipId })
    }
    dispatch({ type: 'set', patch: { active: pane, screen: 'tools', mode: 'shots' } })
    // Seek once the pane's video has loaded this clip's source.
    const until = performance.now() + 5000
    const tryIt = () => {
      const st = stateRef.current
      const clip = st.clips.find((c) => c.id === clipId)
      const src = clip ? st.sources[clip.sourceId] : null
      const v = videosRef.current[pane]
      if (clip && src && v && st.panes[pane].clipId === clipId && v.src === src.url && v.readyState >= 1) {
        v.pause()
        v.currentTime = Math.min(Math.max(t, clip.start), clip.end)
        return
      }
      if (performance.now() < until) requestAnimationFrame(tryIt)
    }
    requestAnimationFrame(tryIt)
  }, [])

  // Land on the session summary when the analyses running finish.
  const wasBusy = useRef(false)
  useEffect(() => {
    // A restore from this device shows as running at full progress; only real runs count.
    const busy = state.clips.some((c) => c.analysis.status === 'queued' || (c.analysis.status === 'running' && c.analysis.progress < 1))
    if (wasBusy.current && !busy && state.clips.some((c) => c.analysis.status === 'done' && c.analysis.raw.length > 0)) {
      dispatch({ type: 'set', patch: { screen: 'session' } })
    }
    wasBusy.current = busy
  }, [state.clips])

  // ---- Analysis -----------------------------------------------------------------
  const analyze = useCallback(
    (pane: number) => {
      const clip = clipAt(pane)
      const src = sourceOf(clip)
      if (clip && src) analyzeClip(clip, src, dispatch)
    },
    [clipAt, sourceOf],
  )
  const analyzeAll = useCallback(() => {
    state.panes.slice(0, state.layout).forEach((_, i) => {
      const c = clipAt(i)
      if (c && (c.analysis.status === 'idle' || c.analysis.status === 'error')) analyze(i)
    })
  }, [state.panes, state.layout, clipAt, analyze])
  const cancel = useCallback(
    (pane: number) => {
      const c = clipAt(pane)
      if (c) cancelAnalysis(c.id)
    },
    [clipAt],
  )

  const activePane = state.panes[state.active]
  const activeClip = clipAt(state.active)

  const ws: Workspace = useMemo(
    () => ({
      state,
      dispatch,
      videos,
      setVideo,
      toggle,
      pause,
      seek,
      step,
      jumpShot,
      openAt,
      addFiles: (f) => void addFiles(f),
      pickFiles: () => inputRef.current?.click(),
      removeClip,
      analyze,
      analyzeAll,
      cancel,
      clipAt,
      sourceOf,
      activePane,
      activeClip,
      persistent,
    }),
    [state, videos, setVideo, toggle, pause, seek, step, jumpShot, openAt, addFiles, removeClip, analyze, analyzeAll, cancel, clipAt, sourceOf, activePane, activeClip, persistent],
  )

  return (
    <WorkspaceContext.Provider value={ws}>
      {children}
      <input
        ref={inputRef}
        type="file"
        accept="video/*"
        multiple
        hidden
        data-testid="file-input"
        onChange={(e) => {
          void addFiles(e.target.files)
          e.target.value = ''
        }}
      />
    </WorkspaceContext.Provider>
  )
}
