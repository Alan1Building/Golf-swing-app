/**
 * The ground-up timeline for one shot: a row per link of the chain, hips at
 * the bottom and paddle at the top, each showing that link's speed through
 * the swing with a gold bead at its peak. Threading the beads together shows
 * the wave: in a fluid stroke they climb up and to the right toward contact.
 */
import { useId } from 'react'
import { LINK_LABEL, verdictOf, type ShotSequence } from '../lib/sequencing'

export function VerdictChip({ seq }: { seq: ShotSequence }) {
  const v = verdictOf(seq)
  return <span className={`seq-verdict ${v.tone}`}>{v.label}</span>
}

export default function SequenceGraph({ seq, compact = false }: { seq: ShotSequence; compact?: boolean }) {
  const id = useId().replace(/:/g, '')
  const W = 320
  const labelW = compact ? 54 : 62
  const lane = compact ? 17 : 23
  const top = compact ? 6 : 16
  const axis = compact ? 4 : 18
  const H = top + lane * seq.links.length + axis
  const x0 = labelW
  const x1 = W - 8
  const span = seq.to - seq.from || 1
  const X = (t: number) => x0 + ((t - seq.from) / span) * (x1 - x0)
  // Hips on the bottom row, paddle on the top: the wave rises from the ground.
  const rows = [...seq.links].reverse()
  const base = (r: number) => top + lane * (r + 1) - 3
  const amp = lane - 7
  const dt = span / Math.max(1, rows[0].curve.length - 1)

  const beads = seq.links
    .map((l) => ({ l, r: rows.indexOf(l) }))
    .filter(({ l }) => !l.quiet && l.clear)
    .map(({ l, r }) => ({ link: l.link, x: X(l.peak), y: base(r) - amp * curveAt(l.curve, (l.peak - seq.from) / dt) }))
  const broken = seq.breakAt
  const cx = X(0)

  return (
    <svg
      className={compact ? 'seq-graph compact' : 'seq-graph'}
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`When each part of the body reached top speed. ${seq.line}`}
    >
      <defs>
        <linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--peri-2)" stopOpacity="0.42" />
          <stop offset="100%" stopColor="var(--peri)" stopOpacity="0.02" />
        </linearGradient>
        <filter id={`${id}-glow`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="2.2" />
        </filter>
      </defs>

      {/* Contact. */}
      <line className="seq-contact" x1={cx} x2={cx} y1={top - (compact ? 4 : 6)} y2={base(rows.length - 1) + 1} />
      {!compact && (
        <text className="seq-contact-label" x={cx} y={top - 8} textAnchor="middle">
          contact
        </text>
      )}

      {rows.map((l, r) => {
        const y = base(r)
        const pts = l.curve.map((v, i) => [X(seq.from + i * dt), y - amp * v] as const)
        const line = pts.map(([x, py], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${py.toFixed(1)}`).join('')
        const area = `${line}L${x1},${y}L${x0},${y}Z`
        return (
          <g key={l.link} className={l.quiet || !l.clear ? 'seq-row quiet' : 'seq-row'}>
            <line className="seq-base" x1={x0} x2={x1} y1={y} y2={y} />
            <text className="seq-label" x={labelW - 8} y={y - 2} textAnchor="end">
              {LINK_LABEL[l.link]}
            </text>
            {!l.quiet && l.clear && <path d={area} fill={`url(#${id}-fill)`} />}
            <path className="seq-curve" d={line} />
            {(l.quiet || !l.clear) && !compact && (
              <text className="seq-quiet" x={x1} y={y - 3} textAnchor="end">
                {l.quiet ? 'barely moved' : 'no clear peak'}
              </text>
            )}
          </g>
        )
      })}

      {/* The thread through the peaks: a gold climb when the wave is clean, rose where it breaks. */}
      {beads.slice(1).map((b, i) => {
        const a = beads[i]
        const bad = broken && ((a.link === broken.lower && b.link === broken.upper) || b.x < a.x - 1)
        return <line key={b.link} className={bad ? 'seq-thread bad' : 'seq-thread'} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
      })}
      {beads.map((b) => (
        <g key={b.link} className={broken && b.link === broken.upper ? 'seq-bead bad' : 'seq-bead'}>
          <circle cx={b.x} cy={b.y} r={compact ? 4 : 5} filter={`url(#${id}-glow)`} className="seq-bead-glow" />
          <circle cx={b.x} cy={b.y} r={compact ? 2.4 : 3.1} />
        </g>
      ))}

      {!compact &&
        [-0.4, -0.2].map((t) =>
          t >= seq.from ? (
            <text key={t} className="seq-tick" x={X(t)} y={H - 4} textAnchor="middle">
              {t.toFixed(1)} s
            </text>
          ) : null,
        )}
    </svg>
  )
}

/** A curve's value at a fractional index. */
function curveAt(curve: number[], i: number): number {
  const a = Math.max(0, Math.min(curve.length - 1, Math.floor(i)))
  const b = Math.min(curve.length - 1, a + 1)
  const f = Math.max(0, Math.min(1, i - a))
  return curve[a] + (curve[b] - curve[a]) * f
}
