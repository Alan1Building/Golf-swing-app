import { COURT, type Pt } from '../lib/court'

/** A top-down court with the player's path, near baseline at the bottom. */
export default function CourtDiagram({ path, current }: { path: (Pt | null)[]; current: Pt | null }) {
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
