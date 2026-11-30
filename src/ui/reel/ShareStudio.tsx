/**
 * The share studio: a highlight reel of the session's most beautiful moments
 * and a still card with the movement score, both in the brand look, made in
 * the browser and saved as files (or sent to the share sheet on phones).
 */
import { Check, Download, Film, Image as ImageIcon, LoaderCircle, Share2, Sparkles, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { reelPlan, type Moment } from '../../lib/reel'
import type { MovementScore } from '../../lib/sessionSummary'
import { Seg } from '../controls'
import { formatTime } from '../format'
import { FORMAT_LABEL, type ClipTrack, type Format } from './compose'
import { onOverlaysChange, reelOverlays } from './overlays'
import { canvasBlob, renderCard, renderReel, saveFile } from './render'

export type StudioTab = 'reel' | 'card'

type Props = {
  tab: StudioTab
  /** Every scored moment, best first; the first few are picked to start with. */
  moments: Moment[]
  picked: Moment[]
  score: MovementScore | null
  day: string
  tracks: Record<string, ClipTrack>
  urls: Record<string, string>
  names: Record<string, string>
  onClose: () => void
}

const MAX = 4
/** Picked moments are renamed copies, so moments are matched by where they are, not by identity. */
const keyOf = (m: Moment) => `${m.clipId}:${m.index}`
const canShareFiles = typeof navigator !== 'undefined' && !!navigator.canShare && /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent)

function useOverlays() {
  return useSyncExternalStore(onOverlaysChange, reelOverlays, reelOverlays)
}

export default function ShareStudio(p: Props) {
  const [tab, setTab] = useState<StudioTab>(p.tab)
  const [fmt, setFmt] = useState<Format>('story')
  const overlays = useOverlays()
  const [overlayId, setOverlayId] = useState<string | null>(null)
  const overlay = overlays.find((o) => o.id === overlayId) ?? overlays[0]
  const [chosen, setChosen] = useState<Moment[]>(p.picked)
  const best = chosen[0] ?? p.moments[0] ?? null

  // Close on Escape.
  const { onClose } = p
  useEffect(() => {
    // Caught first, so the workspace's own shortcuts don't act while the studio is open.
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      e.stopPropagation()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [onClose])

  return (
    <div className="share-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="share-studio" role="dialog" aria-modal="true" aria-label="Share your session">
        <button className="guide-x" onClick={onClose} aria-label="Close">
          <X size={18} />
        </button>
        <header className="share-head">
          <span className="guide-kicker">Share</span>
          <h2>Your most beautiful moments</h2>
          <p>Picked for how fluidly your whole body moved, not how long the rally lasted: the smoothest paths, the cleanest ground-up waves and the quietest head.</p>
        </header>
        <div className="share-body">
          <div className="share-controls">
            <Seg
              label="What to make"
              value={tab}
              onChange={setTab}
              options={[
                { value: 'reel', label: <><Film size={14} /> Reel</> },
                { value: 'card', label: <><ImageIcon size={14} /> Card</> },
              ]}
            />
            <div className="share-field">
              <span className="share-label">Shape</span>
              <Seg label="Shape" value={fmt} onChange={setFmt} options={(['story', 'square'] as Format[]).map((f) => ({ value: f, label: FORMAT_LABEL[f] }))} />
            </div>
            {overlays.length > 1 && (
              <div className="share-field">
                <span className="share-label">On the body</span>
                <Seg label="Body overlay" value={overlay.id} onChange={setOverlayId} options={overlays.map((o) => ({ value: o.id, label: o.label }))} />
              </div>
            )}
            <div className="share-field">
              <span className="share-label">{tab === 'reel' ? `Moments in the reel (up to ${MAX})` : 'The moment on the card'}</span>
              <ul className="share-moments">
                {p.moments.slice(0, 8).map((raw) => {
                  const mine = chosen.find((c) => keyOf(c) === keyOf(raw))
                  const m = mine ?? raw
                  const on = tab === 'reel' ? !!mine : !!best && keyOf(m) === keyOf(best)
                  return (
                    <li key={`${m.clipId}-${m.index}`}>
                      <button
                        className={on ? 'share-moment on' : 'share-moment'}
                        aria-pressed={on}
                        onClick={() => {
                          if (tab === 'card') setChosen([m, ...chosen.filter((c) => keyOf(c) !== keyOf(m))].slice(0, Math.max(1, chosen.length)))
                          else if (on) {
                            if (chosen.length > 1) setChosen(chosen.filter((c) => keyOf(c) !== keyOf(m)))
                          }
                          else if (chosen.length < MAX) setChosen([...chosen, m].sort((a, b) => b.beauty - a.beauty))
                        }}
                      >
                        <span className="tick">{on && <Check size={12} />}</span>
                        <span className="share-moment-text">
                          <strong>{m.title}</strong>
                          <small>
                            {p.names[m.clipId] ?? 'Clip'} · {formatTime(m.t, false)} · {m.shot.power ? 'drive' : 'soft shot'}
                          </small>
                        </span>
                        <span className="share-beauty" title="How fluid the movement was, against the rest of the session">
                          {Math.round(m.beauty * 100)}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          </div>
          {tab === 'card' ? (
            <CardPane key={`card-${fmt}`} {...p} fmt={fmt} moment={best} overlay={overlay} />
          ) : (
            <ReelPane key={`reel-${fmt}-${overlay.id}-${chosen.map((m) => m.t).join()}`} {...p} fmt={fmt} inReel={chosen} overlay={overlay} />
          )}
        </div>
      </div>
    </div>
  )
}

type PaneProps = Props & { fmt: Format; overlay: ReturnType<typeof reelOverlays>[number] }

function CardPane({ fmt, moment, overlay, score, day, tracks, urls }: PaneProps & { moment: Moment | null }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    let live = true
    setReady(false)
    void renderCard(c, fmt, { score, day, moment, track: moment ? tracks[moment.clipId] : null, overlay }, moment ? urls[moment.clipId] : null).then(() => live && setReady(true))
    return () => {
      live = false
    }
  }, [fmt, moment, overlay, score, day, tracks, urls])
  const save = async () => {
    if (!ref.current) return
    await saveFile(await canvasBlob(ref.current), `paideia-kinesis-${fmt}.png`, canShareFiles)
  }
  return (
    <div className="share-preview">
      <div className={`share-frame ${fmt}`}>
        <canvas ref={ref} className={ready ? 'ready' : ''} aria-label="Share card preview" />
        {!ready && <LoaderCircle className="spin share-wait" size={22} />}
      </div>
      <div className="share-actions">
        <button className="btn accent big" disabled={!ready} onClick={() => void save()} data-testid="save-card">
          {canShareFiles ? <Share2 size={16} /> : <Download size={16} />} {canShareFiles ? 'Share card' : 'Save card'}
        </button>
        <span className="share-note">PNG, {fmt === 'story' ? '1080 × 1920' : '1080 × 1080'}</span>
      </div>
    </div>
  )
}

type Made = { url: string; blob: Blob; ext: string }

function ReelPane({ fmt, inReel: moments, overlay, score, day, tracks, urls }: PaneProps & { inReel: Moment[] }) {
  const plan = useMemo(() => reelPlan(moments), [moments])
  const [progress, setProgress] = useState<number | null>(null)
  const [made, setMade] = useState<Made | null>(null)
  const [error, setError] = useState<string | null>(null)
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])
  useEffect(() => () => void (made && URL.revokeObjectURL(made.url)), [made])

  const make = async () => {
    const ac = new AbortController()
    abort.current = ac
    setError(null)
    setProgress(0)
    try {
      const out = await renderReel(fmt, { plan, score, day, clips: tracks, overlay }, urls, { onProgress: setProgress, signal: ac.signal })
      setMade({ url: URL.createObjectURL(out.blob), blob: out.blob, ext: out.ext })
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        console.error(e)
        setError((e as Error).message || 'The reel could not be made.')
      }
    } finally {
      setProgress(null)
    }
  }

  return (
    <div className="share-preview">
      <div className={`share-frame ${fmt}`}>
        {made ? (
          <video src={made.url} autoPlay loop muted playsInline controls aria-label="Your highlight reel" />
        ) : (
          <div className="share-reel-empty">
            <Sparkles size={22} />
            <strong>{moments.length} {moments.length === 1 ? 'moment' : 'moments'}, {Math.round(plan.duration)} seconds</strong>
            <span>In slow motion with your body lines, building to your best moment, then your movement score.</span>
            {progress !== null && (
              <div className="share-progress" role="progressbar" aria-valuenow={Math.round(progress * 100)}>
                <i style={{ width: `${progress * 100}%` }} />
              </div>
            )}
            {error && <span className="share-error">{error}</span>}
          </div>
        )}
      </div>
      <div className="share-actions">
        {made ? (
          <>
            <button className="btn accent big" onClick={() => void saveFile(made.blob, `paideia-kinesis-reel-${fmt}.${made.ext}`, canShareFiles)} data-testid="save-reel">
              {canShareFiles ? <Share2 size={16} /> : <Download size={16} />} {canShareFiles ? 'Share reel' : 'Save reel'}
            </button>
            <span className="share-note">{made.ext.toUpperCase()}, {fmt === 'story' ? '1080 × 1920' : '1080 × 1080'}, {Math.round(plan.duration)} s</span>
          </>
        ) : progress !== null ? (
          <>
            <button className="btn big" onClick={() => abort.current?.abort()}>
              Stop
            </button>
            <span className="share-note">
              <LoaderCircle size={13} className="spin" /> Making your reel, {Math.round(progress * 100)}%
            </span>
          </>
        ) : (
          <>
            <button className="btn accent big" disabled={!moments.length} onClick={() => void make()} data-testid="make-reel">
              <Film size={16} /> Make the reel
            </button>
            <span className="share-note">Made on this device. Nothing is uploaded.</span>
          </>
        )}
      </div>
    </div>
  )
}
