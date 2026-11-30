import { Pause, Play } from 'lucide-react'
import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { Highlights } from '../lib/highlights'
import type { Shot } from '../lib/movement'
import { useVideoClock, useWorkspace } from './context'
import { formatTime } from './format'
import { setVideoTime, useFilmstrip } from './media'
import { clipLength, type Clip, type Source } from './model'

type Props = {
  pane: number
  clip: Clip
  source: Source
  video: HTMLVideoElement | null
  shots: Shot[]
  shotOffset: number
  /** Everyone's shots and the rallies, drawn as bands on the filmstrip. */
  highlights: Highlights | null
  /** Track index of the chosen player, whose own shots are already marked by `shots`. */
  chosen: number
  analyzed: { start: number; end: number } | null
  compact?: boolean
}

type Drag = 'in' | 'out' | 'scrub' | null

/**
 * The pane's footer: play button, time, and a filmstrip of the whole video
 * with the trim window on top. Drag the handles to set in and out points;
 * tap or drag anywhere else to scrub.
 */
export default function TrimBar({ pane, clip, source, video, shots, shotOffset, highlights, chosen, analyzed, compact }: Props) {
  const { dispatch, seek, toggle, state } = useWorkspace()
  const { t, paused } = useVideoClock(video)
  const frames = useFilmstrip(source.url, source.duration, compact ? 10 : 14)
  const trackRef = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<Drag>(null)
  const D = source.duration || 1
  const pct = (x: number) => `${(Math.min(Math.max(x, 0), D) / D) * 100}%`

  function timeAt(e: ReactPointerEvent) {
    const r = trackRef.current!.getBoundingClientRect()
    return (Math.min(Math.max(e.clientX - r.left, 0), r.width) / r.width) * D
  }

  function onDown(e: ReactPointerEvent, kind: Exclude<Drag, null>) {
    e.stopPropagation()
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    if (state.active !== pane) dispatch({ type: 'set', patch: { active: pane } })
    setDrag(kind)
    apply(kind, timeAt(e))
  }

  function apply(kind: Exclude<Drag, null>, x: number) {
    if (kind === 'in') {
      const start = Math.min(x, clip.end - 0.2)
      dispatch({ type: 'patchClip', id: clip.id, patch: { start } })
      if (video) {
        video.pause()
        setVideoTime(video, Math.max(0, start))
      }
    } else if (kind === 'out') {
      const end = Math.max(x, clip.start + 0.2)
      dispatch({ type: 'patchClip', id: clip.id, patch: { end } })
      if (video) {
        video.pause()
        setVideoTime(video, Math.min(D, end))
      }
    } else {
      seek(pane, Math.min(Math.max(x, clip.start), clip.end))
    }
  }

  const rel = Math.max(0, t - clip.start)

  return (
    <div className={compact ? 'pane-foot compact' : 'pane-foot'}>
      <button
        className="icon-btn play-sm"
        onClick={(e) => {
          e.stopPropagation()
          toggle(pane)
        }}
        aria-label={paused ? 'Play' : 'Pause'}
      >
        {paused ? <Play size={14} fill="currentColor" /> : <Pause size={14} fill="currentColor" />}
      </button>
      <span className="pane-time">
        {formatTime(rel)}
        <i>/ {formatTime(clipLength(clip))}</i>
      </span>
      <div
        className={drag ? 'trim dragging' : 'trim'}
        ref={trackRef}
        onPointerDown={(e) => onDown(e, 'scrub')}
        onPointerMove={(e) => drag && apply(drag, timeAt(e))}
        onPointerUp={() => setDrag(null)}
        onPointerCancel={() => setDrag(null)}
        role="slider"
        aria-label={`Scrub and trim clip ${clip.name}`}
        aria-valuemin={0}
        aria-valuemax={D}
        aria-valuenow={t}
      >
        <div className="trim-film">
          {frames.map((f, i) => (
            <img key={i} src={f} alt="" draggable={false} />
          ))}
        </div>
        <div className="trim-shade" style={{ left: 0, width: pct(clip.start) }} />
        <div className="trim-shade" style={{ left: pct(clip.end), right: 0 }} />
        {analyzed && (
          <div
            className="trim-analyzed"
            style={{ left: pct(analyzed.start), width: `${((analyzed.end - analyzed.start) / D) * 100}%` }}
            title="Analyzed part"
          />
        )}
        <div className="trim-window" style={{ left: pct(clip.start), width: `${(clipLength(clip) / D) * 100}%` }}>
          <span
            className={drag === 'in' ? 'trim-handle in on' : 'trim-handle in'}
            onPointerDown={(e) => onDown(e, 'in')}
            aria-label="Trim start"
          >
            {drag === 'in' && <em>{formatTime(clip.start)}</em>}
          </span>
          <span
            className={drag === 'out' ? 'trim-handle out on' : 'trim-handle out'}
            onPointerDown={(e) => onDown(e, 'out')}
            aria-label="Trim end"
          >
            {drag === 'out' && <em>{formatTime(clip.end)}</em>}
          </span>
        </div>
        {highlights?.rallies.map((r) => (
          <div key={r.start} className="trim-rally" style={{ left: pct(r.start), width: `${((r.end - r.start) / D) * 100}%` }} title={`Rally, ${r.hits.length} shots`} />
        ))}
        {highlights?.hits
          .filter((h) => h.player !== chosen)
          .map((h) => (
            <span key={h.t} className="trim-shot other" style={{ left: pct(h.t) }} title="Shot by another player" />
          ))}
        {shots.map((s) => (
          <span
            key={s.frame}
            className={s.power ? 'trim-shot power' : 'trim-shot'}
            style={{ left: pct(shotOffset + s.t) }}
            title={s.power ? 'Power shot' : 'Soft shot'}
          />
        ))}
        <div className="trim-playhead" style={{ left: pct(t) }} />
      </div>
    </div>
  )
}
