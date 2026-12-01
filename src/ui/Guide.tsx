import { ArrowLeft, ArrowRight, Check, Plus, Smartphone, Sparkles, Upload, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { MAX_ANALYSIS_SECONDS } from '../lib/pose'
import { useWorkspace, type Workspace } from './context'
import { dockCard, markGuideSeen, placeCard, type Box, type Placement } from './guide'

/*
 * The guided first run. Three short pages (welcome, how to film, add a clip), then a
 * tour of the real workspace: a spotlight moves from part to part with a small card
 * beside it. The tour reads the live state, so once a clip is in it talks about that
 * clip, and the analyze step shows the analysis running. Nothing is blocked: the
 * person can use whatever the spotlight is on while the card is open.
 */

type Ctx = {
  ws: Workspace
  hasClip: boolean
  status: string
  progress: number
  error: string | null
  touch: boolean
  phone: boolean
}

type Step = {
  id: string
  target: (c: Ctx) => string
  title: (c: Ctx) => string
  body: (c: Ctx) => ReactNode
  action?: (c: Ctx) => { label: string; icon: ReactNode; run: () => void } | null
  enter?: (c: Ctx) => void
  skip?: (c: Ctx) => boolean
}

const analyzed = (c: Ctx) => c.status === 'done'
const working = (c: Ctx) => c.status === 'running' || c.status === 'queued'

const STEPS: Step[] = [
  {
    id: 'pane',
    target: (c) => `.panes > .pane:nth-child(${c.ws.state.active + 1})`,
    title: (c) => (c.hasClip ? 'Here is your clip' : 'Your video goes here'),
    body: (c) =>
      c.hasClip ? (
        c.touch ? (
          <>Tap play to watch it, and use the arrows under the video to step one frame at a time. ½× and ¼× slow it down.</>
        ) : (
          <>
            Press <kbd>Space</kbd> to play and <kbd>←</kbd> <kbd>→</kbd> to step one frame. ½× and ¼× under the video slow it down.
          </>
        )
      ) : (
        <>Drop a video on the pane, or add one from your phone or computer. It stays on this device and is never uploaded.</>
      ),
    action: (c) => (c.hasClip ? null : { label: 'Add a video', icon: <Plus size={15} />, run: c.ws.pickFiles }),
  },
  {
    id: 'trim',
    enter: (c) => c.ws.dispatch({ type: 'set', patch: { mode: 'trim' } }),
    target: (c) => (c.hasClip ? `.panes > .pane:nth-child(${c.ws.state.active + 1}) .trim` : '.rail button:nth-child(1), .phone-nav button:nth-child(4)'),
    title: () => 'Trim to one rally',
    body: (c) =>
      c.hasClip ? (
        <>Drag the gold handles on the filmstrip to keep just the rally or drill you want feedback on. Only the first {MAX_ANALYSIS_SECONDS} seconds of a trim are analyzed.</>
      ) : (
        <>The Trim tools cut a long video down to one rally or drill. Only the first {MAX_ANALYSIS_SECONDS} seconds of a trim are analyzed, so keep it short.</>
      ),
  },
  {
    id: 'analyze',
    target: () => '.tools .cta, .phone-nav button:nth-child(4)',
    title: (c) => (analyzed(c) ? 'Analysis done' : working(c) ? 'Analyzing your movement' : c.status === 'error' ? 'That did not work' : 'Analyze your movement'),
    body: (c) =>
      c.status === 'error' ? (
        <>{c.error ?? 'The analysis stopped.'} A shorter clip where every player stays in frame can also help.</>
      ) : analyzed(c) ? (
        <>Every player on court has been tracked through the clip. Next, check that it found you.</>
      ) : working(c) ? (
        <>
          <span className="guide-progress" aria-hidden>
            <span style={{ width: `${Math.round(c.progress * 100)}%` }} />
          </span>
          Tracking every player, frame by frame, right here on your device. {Math.round(c.progress * 100)}% done. You can keep watching the clip meanwhile.
        </>
      ) : c.hasClip ? (
        <>Press the gold button. Body tracking runs on your device, so it takes about twice as long as the clip and nothing is uploaded.</>
      ) : (
        <>Once a clip is in, the gold button tracks how your whole body moves through every shot. It runs on your device, so nothing is uploaded.</>
      ),
    action: (c) =>
      c.hasClip && !analyzed(c) && !working(c) ? { label: c.status === 'error' ? 'Try again' : 'Analyze now', icon: <Sparkles size={15} />, run: () => c.ws.analyze(c.ws.state.active) } : null,
  },
  {
    id: 'player',
    skip: (c) => !analyzed(c),
    enter: (c) => {
      c.ws.videos[c.ws.state.active]?.pause()
      c.ws.dispatch({ type: 'set', patch: { mode: 'analyze', picking: c.ws.state.active } })
    },
    target: (c) => `.panes > .pane:nth-child(${c.ws.state.active + 1}) .pane-frame`,
    title: () => 'Tap yourself',
    body: () => (
      <>
        The app follows everyone on court. Tap yourself on the video once, and every clip, rally, shot and report follows you, while your partner and opponents fade back. You
        can change it any time from the You button above the video.
      </>
    ),
  },
  {
    id: 'summary',
    target: () => '.summary',
    title: () => 'Read your feedback',
    body: (c) =>
      analyzed(c) ? (
        <>Your feedback is here, starting with what to work on first. The full report has every check, with what was measured and why it matters.</>
      ) : (
        <>After the analysis, your feedback shows up here, starting with what to work on first. The full report has every check.</>
      ),
  },
  {
    id: 'shots',
    target: () => '.rail button:nth-child(3), .phone-nav button:nth-child(4)',
    title: () => 'Jump to every shot',
    body: () => (
      <>Shots lists every shot by anyone on court, grouped into rallies. Tap one to jump to it, press N for the next, or turn on Rallies to skip the time between points.</>
    ),
  },
  {
    id: 'court',
    target: () => '.rail button:nth-child(4), .phone-nav button:nth-child(4)',
    title: () => 'Map the court',
    body: () => <>The app finds the court lines for you and shows your path from above, with distance covered, top speed and time at the kitchen line. If it can't, tap the four corners once.</>,
  },
  {
    id: 'compare',
    target: () => '.layout-seg',
    title: () => 'Compare side by side',
    body: () => <>Switch to Split or Grid and put another clip in the next pane: a second camera angle, or yourself from an earlier session. Linked panes play in step.</>,
  },
  {
    id: 'library',
    target: () => '.library, .phone-nav button:nth-child(5)',
    title: () => 'Your clip library',
    body: () => <>Every clip, trim and analysis is kept here on this device, so earlier sessions are waiting next time. Drag a clip onto any pane to load it.</>,
  },
  {
    id: 'record',
    target: () => '.pn-record',
    title: () => 'Record right here',
    body: () => (
      <>Tap Record to film without leaving the app. A guide shows where the court should sit and a level turns gold when the phone is straight. Long sessions are fine: we cut them into games and rallies for you.</>
    ),
    skip: (c) => !c.phone,
  },
  {
    id: 'replay',
    target: () => '.guide-btn',
    title: () => 'You are all set',
    body: () => <>Open this guide again from here whenever you like, including the filming tips. Enjoy your session.</>,
  },
]

function useMedia(query: string) {
  const [match, setMatch] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const m = window.matchMedia(query)
    const on = () => setMatch(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [query])
  return match
}

export default function Guide({ onClose }: { onClose: () => void }) {
  const ws = useWorkspace()
  const [page, setPage] = useState(0)
  const [tour, setTour] = useState<number | null>(null)
  const phone = useMedia('(max-width: 960px)')
  const touch = useMedia('(hover: none)')
  const clip = ws.activeClip
  const ctx: Ctx = {
    ws,
    hasClip: !!clip,
    status: clip?.analysis.status ?? 'idle',
    progress: clip?.analysis.progress ?? 0,
    error: clip?.analysis.error ?? null,
    touch,
    phone,
  }

  const close = useCallback(() => {
    markGuideSeen()
    onClose()
  }, [onClose])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [close])

  const startTour = () => setTour(0)

  if (tour === null) {
    return <Intro page={page} setPage={setPage} onSkip={close} onTour={startTour} onAdd={() => (ws.pickFiles(), startTour())} hasClip={ctx.hasClip} />
  }
  return <Tour ctx={ctx} index={tour} setIndex={setTour} onClose={close} onBackToIntro={() => (setTour(null), setPage(2))} />
}

// ---- Intro pages ------------------------------------------------------------------

function Intro({
  page,
  setPage,
  onSkip,
  onTour,
  onAdd,
  hasClip,
}: {
  page: number
  setPage: (p: number) => void
  onSkip: () => void
  onTour: () => void
  onAdd: () => void
  hasClip: boolean
}) {
  const primary = useRef<HTMLButtonElement>(null)
  useEffect(() => primary.current?.focus(), [page])
  const pages = 3

  return (
    <div className="guide-scrim">
      <div className="guide-dialog" role="dialog" aria-modal="true" aria-labelledby="guide-title">
        <button className="guide-x" onClick={onSkip} aria-label="Close the guide">
          <X size={16} />
        </button>

        {page === 0 && (
          <div className="guide-page">
            <span className="guide-kicker">Welcome</span>
            <h2 id="guide-title">See how your whole body moves</h2>
            <p className="guide-lead">Film a rally, add the video and get feedback on how your body flows through every shot. It takes three steps.</p>
            <ol className="guide-steps">
              <li>
                <span className="guide-step-icon">
                  <Smartphone size={18} />
                </span>
                <strong>Film</strong>
                <span>Prop your phone behind the baseline</span>
              </li>
              <li>
                <span className="guide-step-icon">
                  <Upload size={18} />
                </span>
                <strong>Add</strong>
                <span>Load the video. It never leaves your device</span>
              </li>
              <li>
                <span className="guide-step-icon">
                  <Sparkles size={18} />
                </span>
                <strong>Analyze</strong>
                <span>See what to work on first</span>
              </li>
            </ol>
          </div>
        )}

        {page === 1 && (
          <div className="guide-page">
            <span className="guide-kicker">Step 1 · Film</span>
            <h2 id="guide-title">Set up your phone</h2>
            <div className="guide-film">
              <figure className="guide-fig">
                <CourtPlan />
                <figcaption>
                  <span className="key gold" /> Behind the baseline, centered
                  <br />
                  <span className="key peri" /> Optional side view, level with the kitchen line
                </figcaption>
              </figure>
              <div className="guide-film-side">
                <figure className="guide-fig small">
                  <FramePreview />
                  <figcaption>Every player in frame, head to toe</figcaption>
                </figure>
                <ul className="guide-tips">
                  <li>
                    <strong>Keep it still.</strong> Lean the phone on the fence, a bag or a small tripod, about chest height. A moving camera blurs the analysis.
                  </li>
                  <li>
                    <strong>Turn it sideways.</strong> Landscape fits the whole court and every player.
                  </li>
                  <li>
                    <strong>Short and bright.</strong> One rally or drill per clip, under {MAX_ANALYSIS_SECONDS} seconds, in good light. Slow motion helps.
                  </li>
                </ul>
              </div>
            </div>
          </div>
        )}

        {page === 2 && (
          <div className="guide-page">
            <span className="guide-kicker">Step 2 · Add</span>
            <h2 id="guide-title">{hasClip ? 'Your clip is in' : 'Add your first clip'}</h2>
            <p className="guide-lead">
              {hasClip
                ? 'Take a quick tour of the workspace, and it will walk you through your first analysis.'
                : 'Pick a video from your phone or computer, or drop it onto a pane. Then the tour walks you through your first analysis.'}
            </p>
            <p className="guide-note">Videos and results are saved in this browser only. Nothing is uploaded.</p>
          </div>
        )}

        <div className="guide-foot">
          <div className="guide-dots" aria-label={`Page ${page + 1} of ${pages}`}>
            {Array.from({ length: pages }, (_, i) => (
              <span key={i} className={i === page ? 'on' : ''} />
            ))}
          </div>
          <div className="guide-actions">
            {page === 0 ? (
              <button className="btn ghost" onClick={onSkip}>
                Skip for now
              </button>
            ) : (
              <button className="btn ghost" onClick={() => setPage(page - 1)}>
                <ArrowLeft size={15} /> Back
              </button>
            )}
            {page < 2 ? (
              <button ref={primary} className="btn accent" onClick={() => setPage(page + 1)}>
                {page === 0 ? 'Show me how' : 'Next'} <ArrowRight size={15} />
              </button>
            ) : hasClip ? (
              <button ref={primary} className="btn accent" onClick={onTour}>
                Start the tour <ArrowRight size={15} />
              </button>
            ) : (
              <>
                <button className="btn" onClick={onTour}>
                  Tour first
                </button>
                <button ref={primary} className="btn accent" onClick={onAdd}>
                  <Plus size={15} /> Add a video
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

// ---- Tour -------------------------------------------------------------------------

const PAD = 6

function sameBox(a: Box | null, b: Box | null) {
  if (!a || !b) return a === b
  return Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.w - b.w) < 0.5 && Math.abs(a.h - b.h) < 0.5
}

function findTarget(selector: string): Element | null {
  // A list of selectors means "the first of these that is on screen".
  for (const s of selector.split(',')) {
    const el = document.querySelector(s.trim())
    if (el && el.getClientRects().length) return el
  }
  return null
}

function Tour({ ctx, index, setIndex, onClose, onBackToIntro }: { ctx: Ctx; index: number; setIndex: (i: number) => void; onClose: () => void; onBackToIntro: () => void }) {
  const steps = STEPS.filter((s) => !s.skip?.(ctx))
  const step = steps[Math.min(index, steps.length - 1)]
  const selector = step.target(ctx)
  const [box, setBox] = useState<Box | null>(null)
  const [view, setView] = useState({ w: window.innerWidth, h: window.innerHeight })
  const [cardSize, setCardSize] = useState({ w: 340, h: 180 })
  const card = useRef<HTMLDivElement>(null)
  const next = useRef<HTMLButtonElement>(null)

  // Run each step's set-up (like opening the right tool) once, as the step opens.
  const entered = useRef<string | null>(null)
  useEffect(() => {
    if (entered.current === step.id) return
    entered.current = step.id
    step.enter?.(ctx)
    next.current?.focus({ preventScroll: true })
    // On a phone the workspace scrolls, so bring the part into view first.
    const el = findTarget(step.target(ctx))
    if (el && ctx.phone) el.scrollIntoView({ block: 'center', behavior: 'smooth' })
  })

  // Follow the target every frame, so the spotlight keeps up with layout changes,
  // scrolling and the summary bar resizing.
  useEffect(() => {
    let raf = 0
    let last: Box | null = null
    const tick = () => {
      const el = findTarget(selector)
      const r = el?.getBoundingClientRect()
      const b = r && r.width > 0 ? { x: r.left - PAD, y: r.top - PAD, w: r.width + PAD * 2, h: r.height + PAD * 2 } : null
      if (!sameBox(b, last)) {
        last = b
        setBox(b)
      }
      raf = requestAnimationFrame(tick)
    }
    tick()
    const onResize = () => setView({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', onResize)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', onResize)
    }
  }, [selector])

  // Measure the card so it can sit beside the target without running off screen.
  useLayoutEffect(() => {
    const el = card.current
    if (!el) return
    const read = () => setCardSize((s) => (s.w === el.offsetWidth && s.h === el.offsetHeight ? s : { w: el.offsetWidth, h: el.offsetHeight }))
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const isLast = index >= steps.length - 1
  const action = step.action?.(ctx)
  let place: Placement | null = null
  let dock: 'top' | 'bottom' | null = null
  if (ctx.phone) dock = dockCard(box, view)
  else if (box) place = placeCard(box, cardSize, view)

  const style = dock ? undefined : place ? { left: place.x, top: place.y } : { left: (view.w - cardSize.w) / 2, top: (view.h - cardSize.h) / 2 }

  return (
    <div className="guide-tour">
      {box ? (
        <div className="guide-spot" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} aria-hidden />
      ) : (
        <div className="guide-dim" aria-hidden />
      )}
      <div
        ref={card}
        className={['guide-card', dock && `dock-${dock}`, place && `side-${place.side}`].filter(Boolean).join(' ')}
        style={style}
        role="dialog"
        aria-labelledby="guide-card-title"
        aria-live="polite"
      >
        <div className="guide-card-head">
          <span className="guide-count">
            {Math.min(index, steps.length - 1) + 1} of {steps.length}
          </span>
          <button className="guide-x small" onClick={onClose} aria-label="End the tour">
            <X size={14} />
          </button>
        </div>
        <h3 id="guide-card-title">{step.title(ctx)}</h3>
        <p>{step.body(ctx)}</p>
        <div className="guide-card-foot">
          <button className="btn ghost small" onClick={() => (index === 0 ? onBackToIntro() : setIndex(index - 1))}>
            <ArrowLeft size={14} /> Back
          </button>
          <span className="guide-card-gap" />
          {action && (
            <button className="btn small" onClick={action.run}>
              {action.icon} {action.label}
            </button>
          )}
          <button ref={next} className="btn accent small" onClick={() => (isLast ? onClose() : setIndex(index + 1))}>
            {isLast ? (
              <>
                <Check size={14} /> Finish
              </>
            ) : (
              <>
                Next <ArrowRight size={14} />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  )
}

// ---- Diagrams ---------------------------------------------------------------------

/** A court from above, with where the main and the optional side camera go. */
function CourtPlan() {
  return (
    <svg viewBox="0 0 240 300" className="guide-svg" role="img" aria-label="Court seen from above. The main phone stands behind the near baseline, centered, facing the whole court. An optional second phone stands at the side, level with the kitchen line.">
      <defs>
        <linearGradient id="gd-cone" x1="0.5" y1="1" x2="0.5" y2="0">
          <stop offset="0" stopColor="#f3dca4" stopOpacity="0.42" />
          <stop offset="1" stopColor="#f3dca4" stopOpacity="0.02" />
        </linearGradient>
        <linearGradient id="gd-side" x1="1" y1="0.5" x2="0" y2="0.5">
          <stop offset="0" stopColor="#c0bfff" stopOpacity="0.32" />
          <stop offset="1" stopColor="#c0bfff" stopOpacity="0.02" />
        </linearGradient>
        <linearGradient id="gd-court" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#282b61" />
          <stop offset="1" stopColor="#1c1f4c" />
        </linearGradient>
      </defs>
      <polygon points="120,272 28,14 212,14" fill="url(#gd-cone)" />
      <polygon points="214,176 70,112 70,240" fill="url(#gd-side)" />
      <polygon points="214,176 70,112 70,240" fill="none" stroke="#c0bfff" strokeOpacity="0.5" strokeDasharray="3 4" />
      <g stroke="#d9d3ec" strokeOpacity="0.8" strokeWidth="1.4" fill="none">
        <rect x="70" y="30" width="100" height="220" fill="url(#gd-court)" />
        <line x1="70" y1="105" x2="170" y2="105" />
        <line x1="70" y1="175" x2="170" y2="175" />
        <line x1="120" y1="30" x2="120" y2="105" />
        <line x1="120" y1="175" x2="120" y2="250" />
      </g>
      <line x1="62" y1="140" x2="178" y2="140" stroke="#f3f0fa" strokeWidth="2.2" />
      <g fill="#f3f0fa">
        <circle cx="98" cy="70" r="4.5" opacity="0.7" />
        <circle cx="146" cy="58" r="4.5" opacity="0.7" />
        <circle cx="100" cy="196" r="5" />
        <circle cx="143" cy="222" r="5" />
      </g>
      <g>
        <rect x="108" y="272" width="24" height="14" rx="3.5" fill="#dcb86c" />
        <rect x="111" y="275" width="18" height="8" rx="1.5" fill="#241a06" opacity="0.55" />
        <circle cx="120" cy="272" r="2.2" fill="#f9ebc4" />
      </g>
      <g>
        <rect x="212" y="164" width="12" height="24" rx="3" fill="#9294ff" opacity="0.85" />
        <circle cx="212" cy="176" r="2" fill="#f3f0fa" />
      </g>
    </svg>
  )
}

/** What the phone should see: a landscape frame with the whole court and four full figures. */
function FramePreview() {
  const figure = (x: number, foot: number, h: number, o = 1) => (
    <g key={`${x}-${foot}`} opacity={o} stroke="#f3f0fa" strokeLinecap="round" fill="none" strokeWidth={h / 14}>
      <circle cx={x} cy={foot - h * 0.9} r={h * 0.1} fill="#f3f0fa" stroke="none" />
      <line x1={x} y1={foot - h * 0.78} x2={x} y2={foot - h * 0.42} />
      <line x1={x} y1={foot - h * 0.42} x2={x - h * 0.13} y2={foot} />
      <line x1={x} y1={foot - h * 0.42} x2={x + h * 0.13} y2={foot} />
      <line x1={x} y1={foot - h * 0.7} x2={x - h * 0.2} y2={foot - h * 0.5} />
      <line x1={x} y1={foot - h * 0.7} x2={x + h * 0.22} y2={foot - h * 0.56} />
    </g>
  )
  return (
    <svg viewBox="0 0 320 180" className="guide-svg" role="img" aria-label="A phone held sideways. The screen shows the whole court with all four players fully in frame.">
      <defs>
        <linearGradient id="gd-screen" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#14173d" />
          <stop offset="1" stopColor="#282b61" />
        </linearGradient>
      </defs>
      <rect x="4" y="4" width="312" height="172" rx="22" fill="#0e1030" stroke="#d9d3ec" strokeOpacity="0.55" strokeWidth="2" />
      <rect x="20" y="16" width="280" height="148" rx="10" fill="url(#gd-screen)" />
      <g stroke="#d9d3ec" strokeOpacity="0.75" strokeWidth="1.3" fill="none">
        <polygon points="116,46 204,46 268,156 52,156" />
        <line x1="98" y1="77" x2="222" y2="77" />
        <line x1="80" y1="108" x2="240" y2="108" />
        <line x1="160" y1="46" x2="160" y2="66" />
        <line x1="160" y1="122" x2="160" y2="156" />
      </g>
      <line x1="90" y1="90" x2="230" y2="90" stroke="#f3f0fa" strokeWidth="2" />
      {figure(136, 62, 18, 0.75)}
      {figure(186, 58, 17, 0.75)}
      {figure(118, 132, 40)}
      {figure(200, 148, 42)}
      <g stroke="#dcb86c" strokeWidth="2.2" fill="none" strokeLinecap="round">
        <path d="M30 38 V26 H42" />
        <path d="M278 26 H290 V38" />
        <path d="M290 142 V154 H278" />
        <path d="M42 154 H30 V142" />
      </g>
    </svg>
  )
}
