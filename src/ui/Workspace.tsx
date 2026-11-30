import { CircleHelp, Columns2, LayoutGrid, Plus, ShieldCheck, SlidersHorizontal, Sparkles, Square } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useDerived } from './analysis'
import { useWorkspace } from './context'
import Guide from './Guide'
import { shouldAutoOpen } from './guide'
import InstallCard from './InstallCard'
import LibraryPanel from './LibraryPanel'
import type { Layout } from './model'
import { usePhone, type PhoneTab } from './phone'
import PhoneNav from './PhoneNav'
import Recorder from './Recorder'
import { recoverTakes } from './recorder'
import SessionView from './SessionView'
import StageArt from './StageArt'
import wordmark from '../assets/brand/paideia-kinesis-b-chrome.svg'
import SummaryBar from './SummaryBar'
import ToolPill from './ToolPill'
import ToolsPanel, { Rail } from './ToolsPanel'
import Transport from './Transport'
import VideoPane from './VideoPane'

const LAYOUTS: [Layout, ReactNode, string][] = [
  [1, <Square key="1" size={15} />, 'Single'],
  [2, <Columns2 key="2" size={15} />, 'Split'],
  [4, <LayoutGrid key="4" size={15} />, 'Grid'],
]

export function BrandMark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="brand-mark">
      <defs>
        <linearGradient id="pk-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f7e4b2" />
          <stop offset="1" stopColor="#c99a4e" />
        </linearGradient>
      </defs>
      <path
        d="M16 16c-3.2-4.6-6.1-6.4-8.6-6.4A6.4 6.4 0 0 0 1 16a6.4 6.4 0 0 0 6.4 6.4c2.5 0 5.4-1.8 8.6-6.4Zm0 0c3.2 4.6 6.1 6.4 8.6 6.4A6.4 6.4 0 0 0 31 16a6.4 6.4 0 0 0-6.4-6.4c-2.5 0-5.4 1.8-8.6 6.4Z"
        fill="none"
        stroke="url(#pk-g)"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <circle cx="24.6" cy="16" r="2.2" fill="#f3f0fa" />
    </svg>
  )
}

function TopBar({ onGuide }: { onGuide: () => void }) {
  const { state, dispatch, pickFiles } = useWorkspace()
  return (
    <header className="topbar">
      <div className="brand">
        <BrandMark />
        <img className="wordmark" src={wordmark} alt="Paideia Kinesis" width="222" height="27" draggable={false} />
        <span className="app-pill">
          <span className="ball" aria-hidden />
          Pickleball
          <small>Beta</small>
        </span>
      </div>
      <div className="top-mid">
      <div className="seg screen-seg" role="radiogroup" aria-label="Summary or tools">
        <button className={state.screen === 'session' ? 'on' : ''} role="radio" aria-checked={state.screen === 'session'} onClick={() => dispatch({ type: 'set', patch: { screen: 'session' } })}>
          <Sparkles size={15} />
          <span>Session</span>
        </button>
        <button className={state.screen === 'tools' ? 'on' : ''} role="radio" aria-checked={state.screen === 'tools'} onClick={() => dispatch({ type: 'set', patch: { screen: 'tools' } })}>
          <SlidersHorizontal size={15} />
          <span>Tools</span>
        </button>
      </div>
      <div className={state.screen === 'session' ? 'seg layout-seg off' : 'seg layout-seg'} role="radiogroup" aria-label="Screen layout">
        {LAYOUTS.map(([l, icon, label]) => (
          <button key={l} className={state.layout === l ? 'on' : ''} onClick={() => dispatch({ type: 'set', patch: { layout: l } })} role="radio" aria-checked={state.layout === l} title={`${label} (${l})`}>
            {icon}
            <span>{label}</span>
          </button>
        ))}
      </div>
      </div>
      <div className="top-right">
        <span className="device-chip" title="Videos and analysis never leave this device">
          <ShieldCheck size={14} /> On-device
        </span>
        <button className="btn ghost guide-btn" onClick={onGuide} title="How to film and use the app" aria-label="Open the guide">
          <CircleHelp size={15} /> <span>Guide</span>
        </button>
        <button className="btn" onClick={pickFiles}>
          <Plus size={15} /> Add videos
        </button>
      </div>
    </header>
  )
}

export default function Workspace() {
  const ws = useWorkspace()
  const { state, dispatch } = ws
  const activeDerived = useDerived(ws.activeClip, ws.sourceOf(ws.activeClip))
  const centerRef = useRef<HTMLDivElement>(null)
  const [center, setCenter] = useState({ w: 0, h: 0 })
  // The guided first run opens on a first visit and from the Guide button any time.
  const [guide, setGuide] = useState(() => shouldAutoOpen(window.location.search) && !new URLSearchParams(window.location.search).has('record'))
  const phone = usePhone()
  const [tab, setTab] = useState<PhoneTab>('watch')
  // The home screen's "Record" shortcut opens straight to the camera.
  const [recording, setRecording] = useState(() => new URLSearchParams(window.location.search).has('record'))

  // On a phone, the tab bar picks the screen. The session summary and the tools are
  // the same two screens as on a computer; Watch and Tools both show the video.
  const goTab = (t: PhoneTab) => {
    setTab(t)
    if (t === 'session' && state.screen !== 'session') dispatch({ type: 'set', patch: { screen: 'session' } })
    if ((t === 'watch' || t === 'tools') && state.screen !== 'tools') dispatch({ type: 'set', patch: { screen: 'tools' } })
  }
  // Follow the app when it moves on its own: to the summary after an analysis, and to
  // the video when a clip opens from the library or a new recording lands.
  const [seenScreen, setSeenScreen] = useState(state.screen)
  if (seenScreen !== state.screen) {
    setSeenScreen(state.screen)
    if (state.screen === 'session') setTab('session')
    else if (tab === 'session') setTab('watch')
  }
  const activeClipId = state.panes[state.active]?.clipId ?? null
  const lastClip = useRef(activeClipId)
  const toWatch = useRef(false)
  useEffect(() => {
    if (lastClip.current === activeClipId) return
    lastClip.current = activeClipId
    if (activeClipId && (tab === 'clips' || toWatch.current)) {
      toWatch.current = false
      setTab('watch')
      if (state.screen !== 'tools') dispatch({ type: 'set', patch: { screen: 'tools' } })
    }
  }, [activeClipId, tab, state.screen, dispatch])

  // A phone opens on one big pane until there's something to compare.
  const emptyPanes = !state.panes.some((p) => p.clipId)
  useEffect(() => {
    if (phone && emptyPanes && state.layout !== 1) dispatch({ type: 'set', patch: { layout: 1 } })
    // Only when the phone layout first appears or the panes empty, not on every layout change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phone, emptyPanes])

  // Put back any recording that was cut off (the page closed mid-session).
  const { addFiles } = ws
  useEffect(() => {
    void recoverTakes().then((files) => files.length && addFiles(files))
  }, [addFiles])

  useEffect(() => {
    const el = centerRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setCenter({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Give the panes just the height their videos need and the summary bar the rest.
  const aspects = Array.from({ length: state.layout }, (_, i) => ws.sourceOf(ws.clipAt(i))?.aspect ?? 16 / 9)
  const narrowest = Math.min(...aspects)
  const cols = state.layout === 1 ? 1 : 2
  const rows = state.layout === 4 ? 2 : 1
  const paneW = (center.w - 76 - (cols - 1) * 10) / cols - 16
  const chrome = 40 + (state.layout === 4 ? 50 : 58) + 4
  const stageH = rows * (paneW / narrowest + chrome) + (rows - 1) * 10 + 22 + 62
  // With no video showing, the panes keep most of the room for the welcome art.
  const anyClip = state.panes.slice(0, state.layout).some((p) => p.clipId)
  const minStage = center.h * (anyClip ? 0.42 : 0.66)
  const fitHeight = center.h ? Math.round(center.h - Math.max(stageH, minStage) - 8) : 260

  // Keyboard shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || e.metaKey || e.ctrlKey || e.altKey) return
      const clip = ws.activeClip
      const v = ws.videos[state.active]
      const k = e.key.toLowerCase()
      if (e.key === ' ') {
        e.preventDefault()
        ws.toggle(state.active)
      } else if (e.key === 'ArrowRight') ws.step(state.active, 1)
      else if (e.key === 'ArrowLeft') ws.step(state.active, -1)
      else if (k === 'i' && clip && v) dispatch({ type: 'patchClip', id: clip.id, patch: { start: v.currentTime } })
      else if (k === 'o' && clip && v) dispatch({ type: 'patchClip', id: clip.id, patch: { end: v.currentTime } })
      else if (k === 's' && clip && v) dispatch({ type: 'split', id: clip.id, at: v.currentTime })
      else if (k === 'n') ws.jumpShot(state.active, 1)
      else if (k === 'p') ws.jumpShot(state.active, -1)
      else if (e.key === 'Escape') dispatch({ type: 'set', patch: { tool: 'none', markingCourt: false, picking: null } })
      else if (k === '1' || k === '2' || k === '4') dispatch({ type: 'set', patch: { layout: Number(k) as Layout } })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ws, state.active, dispatch])

  // Expose the active pane's analysis for debugging and automated checks (?debug in the URL).
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has('debug')) return
    const d = activeDerived
    ;(window as unknown as { __clip: unknown }).__clip = {
      raw: ws.activeClip?.analysis.raw ?? [],
      tracks: d?.tracks ?? [],
      frames: d?.frames ?? [],
      aspect: ws.sourceOf(ws.activeClip)?.aspect ?? 16 / 9,
      report: d?.report ?? null,
      stats: d?.stats ?? null,
      courtTaps: ws.activeClip?.court.taps ?? [],
      courtAuto: ws.activeClip?.court.auto,
      courtFrom: d?.courtFrom ?? null,
      highlights: d?.highlights ?? null,
      offset: d?.offset ?? 0,
    }
  }, [activeDerived, ws])

  return (
    <div className={phone ? `ws is-phone ph-${tab}` : 'ws'}>
      <TopBar onGuide={() => setGuide(true)} />
      <div className={state.screen === 'session' ? 'ws-main on-session' : 'ws-main'}>
        <Rail />
        <ToolsPanel />
        <div className="center" ref={centerRef}>
          <div className="stage">
            <StageArt layout={state.layout} />
            <div className={`panes n${state.layout}`}>
              {Array.from({ length: state.layout }, (_, i) => (
                <VideoPane key={state.panes[i].id} index={i} />
              ))}
            </div>
            <ToolPill />
            <Transport />
          </div>
          <SummaryBar fitHeight={fitHeight} />
        </div>
        {state.screen === 'session' && <SessionView />}
        {phone && tab === 'clips' && <InstallCard />}
        <LibraryPanel />
      </div>
      {phone && <PhoneNav tab={tab} onTab={goTab} onRecord={() => setRecording(true)} />}
      {recording && (
        <Recorder
          onSaved={() => (toWatch.current = true)}
          onClose={() => {
            setRecording(false)
            if (new URLSearchParams(window.location.search).has('record')) window.history.replaceState(null, '', window.location.pathname)
          }}
        />
      )}
      {guide && <Guide onClose={() => setGuide(false)} />}
    </div>
  )
}
