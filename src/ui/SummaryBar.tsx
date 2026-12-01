import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, LoaderCircle, Sparkles, Target } from 'lucide-react'
import { useRef, useState, type CSSProperties } from 'react'
import { sessionFocus, type Fix } from '../lib/coaching'
import type { Group, MovementReport, Status } from '../lib/movement'
import { representative } from '../lib/sequencing'
import { useDerived } from './analysis'
import DrillBox from './DrillBox'
import SequenceGraph from './SequenceGraph'
import { useWorkspace } from './context'
import { PANE_COLORS, PANE_LETTERS, analysisOutOfDate, type SummaryTab } from './model'

const STATUS_LABEL: Record<Status, string> = { good: 'Good', ok: 'Close', work: 'Work on' }
const GROUPS: Group[] = ['Flow', 'Power from the ground up', 'Posture', 'Base and feet', 'Recovery']
const RANK: Record<Status, number> = { work: 0, ok: 1, good: 2 }

const TABS: [SummaryTab, string][] = [
  ['summary', 'Your focus'],
  ['compare', 'Compare'],
  ['report', 'Full report'],
]

/** The bottom bar: the analysis summary for each pane, split to match the panes above. */
export default function SummaryBar({ fitHeight }: { fitHeight: number }) {
  const { state, dispatch } = useWorkspace()
  // Until the user drags the bar, it takes whatever height the panes leave free.
  const [userHeight, setHeight] = useState<number | null>(null)
  const height = Math.max(180, userHeight ?? fitHeight)
  const [collapsed, setCollapsed] = useState(false)
  const dragRef = useRef<{ y: number; h: number } | null>(null)
  const panes = Array.from({ length: state.layout }, (_, i) => i)

  return (
    <section className={collapsed ? 'summary collapsed' : 'summary'} style={{ '--sum-h': `${height}px` } as CSSProperties}>
      <div
        className="sum-resize"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          dragRef.current = { y: e.clientY, h: height }
        }}
        onPointerMove={(e) => {
          if (!dragRef.current) return
          const h = dragRef.current.h + (dragRef.current.y - e.clientY)
          setHeight(Math.min(Math.max(h, 140), window.innerHeight * 0.6))
          if (collapsed) setCollapsed(false)
        }}
        onPointerUp={() => (dragRef.current = null)}
        aria-hidden
      />
      <header className="sum-head">
        <div className="tabs">
          {TABS.map(([t, label]) => (
            <button
              key={t}
              className={state.summary === t ? 'on' : ''}
              onClick={() => {
                dispatch({ type: 'set', patch: { summary: t } })
                setCollapsed(false)
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="sum-hint">Measured in 3D from one camera. Treat numbers as estimates and watch the trend across clips.</span>
        <button className="icon-btn ghost" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? 'Expand summary' : 'Collapse summary'}>
          {collapsed ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>
      </header>
      {!collapsed && (
        <div className="sum-body">
          {state.summary === 'compare' ? (
            <CompareTable rows={panes} />
          ) : (
            <div className={`sum-cols n${state.layout}`}>
              {panes.map((i) => (
                <PaneSummary key={i} index={i} full={state.summary === 'report'} />
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  )
}

function useReport(index: number) {
  const ws = useWorkspace()
  const clip = ws.clipAt(index)
  const derived = useDerived(clip, ws.sourceOf(clip))
  return { clip, derived, report: derived?.report ?? null }
}

function counts(report: MovementReport) {
  const c = { good: 0, ok: 0, work: 0 }
  for (const m of report.metrics) c[m.status]++
  return c
}

function PaneSummary({ index, full }: { index: number; full: boolean }) {
  const ws = useWorkspace()
  const { clip, derived, report } = useReport(index)
  const tag = { '--tag': PANE_COLORS[index] } as CSSProperties
  const a = clip?.analysis
  const busy = a?.status === 'queued' || a?.status === 'running'
  const active = ws.state.active === index

  return (
    <div className={active ? 'sum-col active' : 'sum-col'} style={tag} onClick={() => !active && ws.dispatch({ type: 'set', patch: { active: index } })}>
      <div className="sum-col-head">
        <span className="pane-tag">{PANE_LETTERS[index]}</span>
        <span className="sum-name">{clip?.name ?? 'Empty pane'}</span>
        {report && report.shots.length > 0 && (
          <span className="shot-chips">
            {report.shots.map((s, k) => (
              <button
                key={s.frame}
                className={s.power ? 'shot-chip power' : 'shot-chip'}
                onClick={(e) => {
                  e.stopPropagation()
                  ws.seek(index, (derived?.offset ?? 0) + s.t)
                }}
                title={`${s.power ? 'Power' : 'Soft'} shot ${k + 1}: jump to it`}
              >
                {k + 1}
              </button>
            ))}
          </span>
        )}
      </div>

      {!clip ? (
        <p className="sum-empty">Add a clip to this pane to compare.</p>
      ) : busy ? (
        <div className="sum-empty busy">
          <LoaderCircle size={14} className="spin" /> Tracking players… {Math.round((a?.progress ?? 0) * 100)}%
        </div>
      ) : !report ? (
        <div className="sum-empty">
          <span>{a?.error ?? 'Analyze this clip to see how your whole body moves.'}</span>
          <button
            className="btn small accent"
            onClick={(e) => {
              e.stopPropagation()
              ws.analyze(index)
            }}
          >
            <Sparkles size={13} /> Analyze
          </button>
        </div>
      ) : full ? (
        <FullReport report={report} />
      ) : (
        <Overview report={report} stale={analysisOutOfDate(clip)} />
      )}
    </div>
  )
}

function Overview({ report, stale }: { report: MovementReport; stale: boolean }) {
  const { dispatch } = useWorkspace()
  const focus = sessionFocus(report)
  const c = counts(report)
  return (
    <div className="coach">
      <div className="coach-head">
        <h4 className="coach-headline">{focus.headline}</h4>
        {stale && <span className="stale">Trim changed</span>}
      </div>
      {focus.fixes.length > 0 && (
        <ol className={`fixes n${focus.fixes.length}`}>
          {focus.fixes.map((f, k) => (
            <FixCard key={f.metric.id} fix={f} report={report} label={focus.polish ? 'To polish' : focus.fixes.length > 1 ? `Focus ${k + 1}` : 'Your focus'} />
          ))}
        </ol>
      )}
      {focus.strength && (
        <p className="keep good">
          <span className="dot" aria-hidden />
          <span>
            <b>Keep doing this:</b> {focus.strength.text}
          </span>
        </p>
      )}
      {report.warnings.map((w) => (
        <p key={w} className="note warn">
          {w}
        </p>
      ))}
      <button
        className="see-all"
        onClick={(e) => {
          e.stopPropagation()
          dispatch({ type: 'set', patch: { summary: 'report' } })
        }}
      >
        <span>See all {report.metrics.length} checks</span>
        <span className="see-all-counts">
          {c.good} good · {c.ok} close · {c.work} to work on
        </span>
        <ChevronRight size={15} aria-hidden />
      </button>
    </div>
  )
}

/** For the ground-up check, a small timeline of the shot that shows it best, so the fix can be seen as well as read. */
function SequenceFigure({ report, want }: { report: MovementReport; want: 'problem' | 'best' }) {
  const seq = representative(report.sequences, want)
  if (!seq) return null
  const k = report.sequences.indexOf(seq)
  return (
    <figure className="seq-figure">
      <SequenceGraph seq={seq} compact />
      <figcaption>
        Shot {k + 1}: {seq.verdict === 'wave' ? 'each part peaks just after the one below.' : 'the gold beads should climb from hips to paddle.'}
      </figcaption>
    </figure>
  )
}

export function FixCard({ fix, label, report }: { fix: Fix; label: string; report: MovementReport }) {
  const { title, cue, why } = fix.coaching
  return (
    <li className="focus fix">
      <span className="focus-label">
        <Target size={13} /> {label}
      </span>
      <strong>{title}</strong>
      <p className="fix-cue">{cue}</p>
      {why && <p className="fix-why">{why}</p>}
      {fix.coaching.drill && <DrillBox drill={fix.coaching.drill} />}
      {fix.metric.id === 'sequence' && <SequenceFigure report={report} want={fix.metric.status === 'good' ? 'best' : 'problem'} />}
    </li>
  )
}

function FullReport({ report }: { report: MovementReport }) {
  const { dispatch } = useWorkspace()
  const focus = sessionFocus(report)
  const focusIndex = (id: string) => focus.fixes.findIndex((f) => f.metric.id === id)
  return (
    <div className="full-report">
      <div className="report-head">
        <button
          className="back-link"
          onClick={(e) => {
            e.stopPropagation()
            dispatch({ type: 'set', patch: { summary: 'summary' } })
          }}
        >
          <ChevronLeft size={15} aria-hidden /> Back to your focus
        </button>
        <span className="report-count">{report.metrics.length} checks</span>
      </div>
      {GROUPS.map((g) => {
        const items = report.metrics.filter((m) => m.group === g).sort((a, b) => RANK[a.status] - RANK[b.status])
        if (!items.length) return null
        return (
          <div key={g} className="metric-group">
            <h5>{g}</h5>
            <ul className="metrics">
              {items.map((m) => {
                const k = focusIndex(m.id)
                return (
                  <li key={m.id} className={k >= 0 ? `${m.status} in-focus` : m.status}>
                    <div className="metric-head">
                      <span className="dot" aria-hidden />
                      <span className="metric-label">{m.label}</span>
                      {k >= 0 && <span className="focus-tag">{focus.polish ? 'To polish' : focus.fixes.length > 1 ? `Focus ${k + 1}` : 'Your focus'}</span>}
                      <span className="metric-value">{m.display}</span>
                    </div>
                    <div className="metric-sub">
                      <span className="badge">{STATUS_LABEL[m.status]}</span> Target: {m.target}
                    </div>
                    <p>{m.feedback}</p>
                    {m.id === 'sequence' && <SequenceFigure report={report} want={m.status === 'good' ? 'best' : 'problem'} />}
                  </li>
                )
              })}
            </ul>
          </div>
        )
      })}
    </div>
  )
}

function CompareTable({ rows }: { rows: number[] }) {
  // One hook call per possible pane keeps hook order stable as the layout changes.
  const r0 = useReport(0)
  const r1 = useReport(1)
  const r2 = useReport(2)
  const r3 = useReport(3)
  const all = [r0, r1, r2, r3]
  const cols = rows.map((i) => ({ i, ...all[i] })).filter((c) => c.report)
  if (cols.length < 2) {
    return (
      <p className="sum-empty center">
        Analyze clips in two panes to compare them metric by metric: two camera angles, or you now against an earlier session.
      </p>
    )
  }
  const ids: { id: string; label: string; group: Group }[] = []
  for (const c of cols) for (const m of c.report!.metrics) if (!ids.some((x) => x.id === m.id)) ids.push({ id: m.id, label: m.label, group: m.group })
  ids.sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group))

  return (
    <div className="compare">
      <table>
        <thead>
          <tr>
            <th>Measure</th>
            {cols.map((c) => (
              <th key={c.i} style={{ '--tag': PANE_COLORS[c.i] } as CSSProperties}>
                <span className="pane-tag">{PANE_LETTERS[c.i]}</span> {c.clip?.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <span className="cmp-label">Shots found</span>
            </td>
            {cols.map((c) => (
              <td key={c.i}>
                <span className="cmp-val">{c.report!.shots.length}</span>
              </td>
            ))}
          </tr>
          {ids.map((row) => (
            <tr key={row.id}>
              <td>
                <span className="cmp-label">{row.label}</span>
                <small>{row.group}</small>
              </td>
              {cols.map((c) => {
                const m = c.report!.metrics.find((x) => x.id === row.id)
                return (
                  <td key={c.i}>
                    {m ? (
                      <span className={`cmp-val ${m.status}`} title={m.feedback}>
                        <span className="dot" /> {m.display}
                      </span>
                    ) : (
                      <span className="cmp-na">Not measured</span>
                    )}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
