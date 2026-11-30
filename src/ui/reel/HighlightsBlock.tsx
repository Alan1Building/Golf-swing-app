/**
 * "Your most beautiful moments" on the session summary: the moments a reel
 * would use, each with a still, and the doors into the share studio.
 */
import { Film, Image as ImageIcon, Play, Sparkles } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { pickFrom, scoreMoments, type Moment, type ReelSource } from '../../lib/reel'
import type { MovementScore } from '../../lib/sessionSummary'
import type { Derived } from '../analysis'
import { useWorkspace } from '../context'
import { formatTime } from '../format'
import { grabFrame } from '../media'
import type { Clip } from '../model'
import type { ClipTrack } from './compose'
import ShareStudio, { type StudioTab } from './ShareStudio'

type Row = { clip: Clip; derived: Derived | null }

/** A date that still reads right when the card is seen next week. */
const shareDay = (ms: number) => new Date(ms).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })

export default function HighlightsBlock({ rows, score, at }: { rows: Row[]; score: MovementScore | null; at: number }) {
  const ws = useWorkspace()
  const { state } = ws
  const [studio, setStudio] = useState<StudioTab | null>(null)

  const sources: ReelSource[] = useMemo(
    () =>
      rows.flatMap(({ clip, derived }) =>
        derived?.report && derived.frames.length
          ? [{ clipId: clip.id, report: derived.report, frames: derived.frames, offset: derived.offset, aspect: state.sources[clip.sourceId]?.aspect ?? 16 / 9 }]
          : [],
      ),
    [rows, state.sources],
  )
  const scored = useMemo(() => scoreMoments(sources), [sources])
  const picked = useMemo(() => pickFrom(scored, 3), [scored])
  const tracks = useMemo(
    () => Object.fromEntries(sources.map((s): [string, ClipTrack] => [s.clipId, { frames: s.frames, offset: s.offset, aspect: s.aspect, hand: s.report.hand }])),
    [sources],
  )
  const urls = useMemo(
    () => Object.fromEntries(rows.flatMap(({ clip }) => (ws.sourceOf(clip) ? [[clip.id, ws.sourceOf(clip)!.url]] : []))) as Record<string, string>,
    [rows, ws],
  )
  const names = useMemo(() => Object.fromEntries(rows.map(({ clip }) => [clip.id, clip.name])), [rows])

  if (!picked.length) return null
  return (
    <section className="session-block highlights-block">
      <div className="highlights-head">
        <h2 className="block-title">
          <Sparkles size={15} /> Your most beautiful moments
        </h2>
        <div className="highlights-actions">
          <button className="btn small ghost" onClick={() => setStudio('card')} data-testid="open-card">
            <ImageIcon size={14} /> Share card
          </button>
          <button className="btn small accent" onClick={() => setStudio('reel')} data-testid="open-reel">
            <Film size={14} /> Make a highlight reel
          </button>
        </div>
      </div>
      <p className="block-note">Chosen for flow, not for the longest rally: where your whole body moved as one smooth piece, the swing rose from the ground and the head stayed quiet.</p>
      <ol className="moments">
        {picked.map((m, k) => (
          <MomentTile key={`${m.clipId}-${m.index}`} moment={m} best={k === 0} url={urls[m.clipId]} where={names[m.clipId]} />
        ))}
      </ol>
      {studio && (
        <ShareStudio tab={studio} moments={scored} picked={picked} score={score} day={shareDay(at)} tracks={tracks} urls={urls} names={names} onClose={() => setStudio(null)} />
      )}
    </section>
  )
}

function MomentTile({ moment, best, url, where }: { moment: Moment; best: boolean; url: string | undefined; where: string | undefined }) {
  const ws = useWorkspace()
  const [still, setStill] = useState<string | null>(null)
  useEffect(() => {
    if (!url) return
    let live = true
    grabFrame(url, moment.t, 360)
      .then((s) => live && setStill(s))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [url, moment.t])
  return (
    <li className={best ? 'moment best' : 'moment'}>
      <button className="moment-still" onClick={() => ws.openAt(moment.clipId, moment.t - 1)} aria-label={`Watch ${moment.title}`}>
        {still && <img src={still} alt="" draggable={false} />}
        <Play size={15} className="rally-play" />
        {best && <span className="moment-badge">Best</span>}
      </button>
      <div className="moment-text">
        <span className="moment-flow" title="How fluid the movement was, against the rest of the session">
          Flow <b>{Math.round(moment.beauty * 100)}</b>
        </span>
        <strong>{moment.title}</strong>
        <span>{moment.line}</span>
        <small>
          {where} · {formatTime(moment.t, false)}
        </small>
      </div>
    </li>
  )
}
