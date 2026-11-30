import { COURT, type CourtMode, type CourtStats, type Pt, type Zone } from '../lib/court'

type Props = {
  mode: CourtMode
  onMode: (m: CourtMode) => void
  marking: boolean
  hasCourt: boolean
  error: string | null
  showCourt: boolean
  onShowCourt: (v: boolean) => void
  onStart: () => void
  onCancel: () => void
  stats: CourtStats | null
  current: Pt | null
  tracked: boolean
}

const ZONES: { key: Zone; label: string }[] = [
  { key: 'kitchen line', label: 'At the kitchen line' },
  { key: 'kitchen', label: 'In the kitchen' },
  { key: 'transition', label: 'Transition zone' },
  { key: 'baseline', label: 'Baseline area' },
]

export default function CourtPanel(props: Props) {
  const { mode, onMode, marking, hasCourt, error, showCourt, onShowCourt, onStart, onCancel, stats, current, tracked } =
    props
  return (
    <section className="panel">
      <div className="row">
        <span className="label">Court</span>
        {marking ? (
          <button onClick={onCancel}>Cancel</button>
        ) : (
          <button className={hasCourt ? '' : 'primary'} onClick={onStart}>
            {hasCourt ? 'Mark again' : 'Mark the court'}
          </button>
        )}
        <select value={mode} onChange={(e) => onMode(e.target.value as CourtMode)} disabled={marking}>
          <option value="full">Tap the 4 outer corners</option>
          <option value="near-half">Tap my baseline and kitchen line</option>
        </select>
        {hasCourt && (
          <label className="toggle">
            <input type="checkbox" checked={showCourt} onChange={(e) => onShowCourt(e.target.checked)} />
            Show lines
          </label>
        )}
      </div>
      {error && <p className="error">{error}</p>}
      {!hasCourt && !marking && (
        <p className="hint">
          With the phone on a tripod or propped still, tap the court corners once. We can then show where you stand,
          how far you move and how much time you spend at the kitchen line.
        </p>
      )}
      {hasCourt && !tracked && <p className="hint">Run the movement analysis to see your court position.</p>}
      {stats && (
        <div className="court-stats">
          <CourtDiagram path={stats.path} current={current} />
          <ul className="stat-list">
            <li>
              <span>Distance covered</span>
              <strong>{stats.distance.toFixed(0)} ft</strong>
            </li>
            <li>
              <span>Top speed</span>
              <strong>{stats.topSpeed.toFixed(1)} ft/s</strong>
            </li>
            {ZONES.map((z) => (
              <li key={z.key}>
                <span>{z.label}</span>
                <strong>{Math.round(stats.zones[z.key] * 100)}%</strong>
              </li>
            ))}
            <li className="note">
              Kitchen line means within 3 ft behind it, where most points are won. Assumes the camera stays still.
            </li>
          </ul>
        </div>
      )}
    </section>
  )
}

/** A top-down court with the player's path, near baseline at the bottom. */
function CourtDiagram({ path, current }: { path: (Pt | null)[]; current: Pt | null }) {
  const pad = 4
  const W = COURT.width
  const L = COURT.length
  const sy = (y: number) => L - y + pad
  const sx = (x: number) => x + pad
  const pts = path.filter((p): p is Pt => p !== null)
  const k1 = COURT.net - COURT.kitchen
  const k2 = COURT.net + COURT.kitchen
  return (
    <svg className="court-diagram" viewBox={`0 0 ${W + pad * 2} ${L + pad * 2}`} role="img" aria-label="Your path on the court">
      <rect x={sx(0)} y={sy(L)} width={W} height={L} className="court-surface" />
      <rect x={sx(0)} y={sy(k2)} width={W} height={k2 - k1} className="court-kitchen" />
      <g className="court-lines">
        <rect x={sx(0)} y={sy(L)} width={W} height={L} fill="none" />
        <line x1={sx(0)} x2={sx(W)} y1={sy(k1)} y2={sy(k1)} />
        <line x1={sx(0)} x2={sx(W)} y1={sy(k2)} y2={sy(k2)} />
        <line x1={sx(W / 2)} x2={sx(W / 2)} y1={sy(0)} y2={sy(k1)} />
        <line x1={sx(W / 2)} x2={sx(W / 2)} y1={sy(k2)} y2={sy(L)} />
      </g>
      <line className="court-net" x1={sx(-1.5)} x2={sx(W + 1.5)} y1={sy(COURT.net)} y2={sy(COURT.net)} />
      {pts.length > 1 && (
        <polyline className="court-path" points={pts.map((p) => `${sx(p.x).toFixed(2)},${sy(p.y).toFixed(2)}`).join(' ')} />
      )}
      {current && <circle className="court-you" cx={sx(current.x)} cy={sy(current.y)} r={1.1} />}
    </svg>
  )
}
