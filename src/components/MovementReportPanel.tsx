import type { Group, Hand, MovementReport, View } from '../lib/movement'

const STATUS_LABEL = { good: 'Good', ok: 'Close', work: 'Work on' } as const
const GROUPS: Group[] = ['Flow', 'Power from the ground up', 'Posture', 'Base and feet', 'Recovery']

type Props = {
  report: MovementReport
  onJump: (t: number) => void
  onView: (v: View | undefined) => void
  onHand: (h: Hand | undefined) => void
}

export default function MovementReportPanel({ report, onJump, onView, onHand }: Props) {
  return (
    <section className="panel report">
      {report.shots.length > 0 && (
        <div className="row">
          <span className="label">Shots</span>
          {report.shots.map((s, i) => (
            <button key={s.frame} className="chip" onClick={() => onJump(s.t)} title={s.power ? 'Power shot' : 'Soft shot'}>
              {s.power ? '●' : '○'} {i + 1}
            </button>
          ))}
        </div>
      )}

      <div className="row">
        <span className="label">Camera</span>
        <select
          value={report.view}
          onChange={(e) => onView(e.target.value === report.autoView ? undefined : (e.target.value as View))}
        >
          <option value="front-back">Front or behind{report.autoView === 'front-back' ? ' (detected)' : ''}</option>
          <option value="side">Side-on{report.autoView === 'side' ? ' (detected)' : ''}</option>
        </select>
        <select
          value={report.hand}
          onChange={(e) => onHand(e.target.value === report.autoHand ? undefined : (e.target.value as Hand))}
        >
          <option value="right">Paddle in right hand{report.autoHand === 'right' ? ' (detected)' : ''}</option>
          <option value="left">Paddle in left hand{report.autoHand === 'left' ? ' (detected)' : ''}</option>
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

      {GROUPS.map((g) => {
        const items = report.metrics.filter((m) => m.group === g)
        if (!items.length) return null
        return (
          <div key={g} className="metric-group">
            <h3>{g}</h3>
            <ul className="metrics">
              {items.map((m) => (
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
          </div>
        )
      })}
      <p className="hint">
        Measured from one camera in 2D, so treat numbers as estimates and look at trends over several clips. Filmed
        from behind or in front, we check your base, knees, turn and head; filmed side-on, we check posture, weight,
        lean and push-off. ● marks power shots and ○ soft shots.
      </p>
    </section>
  )
}
