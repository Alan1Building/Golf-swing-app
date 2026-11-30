import { createContext, useContext, useEffect, useState } from 'react'
import type { Action, Clip, Pane, Source, State } from './model'

export type Workspace = {
  state: State
  dispatch: (a: Action) => void
  videos: (HTMLVideoElement | null)[]
  setVideo: (pane: number, el: HTMLVideoElement | null) => void
  /** Play or pause a pane, or every visible pane when playback is linked. */
  toggle: (pane: number) => void
  pause: () => void
  /** Seek a pane to a time in its source video; linked panes follow. */
  seek: (pane: number, t: number) => void
  step: (pane: number, frames: number) => void
  /** Seek a pane to just before its next (1) or previous (-1) shot. */
  jumpShot: (pane: number, dir: 1 | -1) => void
  /** Show a clip in the tools, playhead at a source time (from the session summary). */
  openAt: (clipId: string, t: number) => void
  addFiles: (files: FileList | File[] | null | undefined) => void
  pickFiles: () => void
  removeClip: (id: string) => void
  analyze: (pane: number) => void
  analyzeAll: () => void
  cancel: (pane: number) => void
  clipAt: (pane: number) => Clip | null
  sourceOf: (clip: Clip | null) => Source | null
  activePane: Pane
  activeClip: Clip | null
  persistent: boolean
}

export const WorkspaceContext = createContext<Workspace | null>(null)

export function useWorkspace(): Workspace {
  const ws = useContext(WorkspaceContext)
  if (!ws) throw new Error('useWorkspace needs a WorkspaceProvider')
  return ws
}

/** The current time of a video element, updated every frame while it plays. */
export function useVideoClock(video: HTMLVideoElement | null): { t: number; paused: boolean } {
  const [clock, setClock] = useState({ t: 0, paused: true })
  useEffect(() => {
    if (!video) return
    let raf = 0
    const read = () => setClock({ t: video.currentTime, paused: video.paused })
    const loop = () => {
      read()
      raf = requestAnimationFrame(loop)
    }
    const onPlay = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(loop)
    }
    const onStop = () => {
      cancelAnimationFrame(raf)
      read()
    }
    const events: [string, () => void][] = [
      ['play', onPlay],
      ['pause', onStop],
      ['ended', onStop],
      ['seeked', read],
      ['loadedmetadata', read],
      ['timeupdate', () => video.paused && read()],
    ]
    for (const [e, f] of events) video.addEventListener(e, f)
    if (!video.paused) onPlay()
    else read()
    return () => {
      cancelAnimationFrame(raf)
      for (const [e, f] of events) video.removeEventListener(e, f)
    }
  }, [video])
  return video ? clock : { t: 0, paused: true }
}
