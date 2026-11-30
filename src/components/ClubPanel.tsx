import type { ClubSummary } from '../lib/clubMetrics'

const STATUS_LABEL = { good: 'Good', ok: 'Close', work: 'Work on' } as const

type Props = {
  summary: ClubSummary | null
  error: string | null
  show: boolean
  onShow: (v: boolean) => void
}

export default function ClubPanel({ summary, error, show, onShow }: Props) {
  return (
    <section className="panel report">
      <div className="row">
        <span className="label">Club tracking</span>
        {summary && (
          <label className="toggle">
            <input type="checkbox" checked={show} onChange={(e) => onShow(e.target.checked)} />
            Club and path
          </label>
        )}
      </div>
      {error && <p className="error">{error}</p>}
      {summary && (
        <>
          <p className="hint">
            Club head found in {Math.round(summary.coverage * 100)}% of swing frames. The green line is the club-head
            path; faded dots are frames where the head was blurred and its position was filled in.
            {summary.planeLines && ' Dashed lines: yellow along the shaft at address, red from the ball through your neck.'}
          </p>
          {summary.coverage < 0.5 && (
            <p className="error">
              The club was hard to see in this video, so club measurements are left out. Good light, a plain background
              and a faster shutter (slow-motion mode) help.
            </p>
          )}
          {summary.coverage >= 0.5 && (
            <ul className="metrics">
              {summary.metrics.map((m) => (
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
          )}
        </>
      )}
    </section>
  )
}
