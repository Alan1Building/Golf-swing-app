import type { Handed, PhaseName, SwingReport, View } from '../lib/metrics'

const PHASES: { key: PhaseName; label: string }[] = [
  { key: 'address', label: 'Address' },
  { key: 'top', label: 'Top' },
  { key: 'impact', label: 'Impact' },
  { key: 'finish', label: 'Finish' },
]

const STATUS_LABEL = { good: 'Good', ok: 'Close', work: 'Work on' } as const

type Props = {
  report: SwingReport
  onJump: (t: number) => void
  onView: (v: View | undefined) => void
  onHanded: (h: Handed | undefined) => void
}

export default function SwingReportPanel({ report, onJump, onView, onHanded }: Props) {
  return (
    <section className="panel report">
      <div className="row">
        <span className="label">Key positions</span>
        {PHASES.map((p) => (
          <button key={p.key} className="chip" onClick={() => onJump(report.times[p.key])}>
            {p.label}
          </button>
        ))}
      </div>

      <div className="row">
        <span className="label">Camera</span>
        <select
          value={report.view}
          onChange={(e) => onView(e.target.value === report.autoView ? undefined : (e.target.value as View))}
        >
          <option value="face-on">Face-on{report.autoView === 'face-on' ? ' (detected)' : ''}</option>
          <option value="down-the-line">Down-the-line{report.autoView === 'down-the-line' ? ' (detected)' : ''}</option>
        </select>
        <select
          value={report.handed}
          onChange={(e) => onHanded(e.target.value === report.autoHanded ? undefined : (e.target.value as Handed))}
        >
          <option value="right">Right-handed{report.autoHanded === 'right' ? ' (detected)' : ''}</option>
          <option value="left">Left-handed{report.autoHanded === 'left' ? ' (detected)' : ''}</option>
        </select>
      </div>

      {report.warnings.map((w) => (
        <p key={w} className="error">
          {w}
        </p>
      ))}

      {report.focus && (
        <div className={`focus ${report.focus.status}`}>
          <strong>Biggest opportunity: {report.focus.label.toLowerCase()}</strong>
          <p>{report.focus.feedback}</p>
        </div>
      )}

      <ul className="metrics">
        {report.metrics.map((m) => (
          <li key={m.id} className={m.status}>
            <div className="metric-head">
              <span className="dot" aria-hidden />
              <span className="metric-label">{m.label}</span>
              <span className="metric-value">{m.display}</span>
            </div>
            <div className="metric-sub">
              <span className="badge">{STATUS_LABEL[m.status]}</span> Target: {m.target}
            </div>
            <p>{m.feedback}</p>
          </li>
        ))}
      </ul>
      <p className="hint">
        Measured from one camera in 2D, so treat numbers as estimates. Distances assume a typical adult torso
        length. Film straight face-on or straight down-the-line for the best results.
      </p>
    </section>
  )
}
