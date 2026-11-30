import { useId } from 'react'

/** A lavender glow with a few silk strands and glowing gold arcs, for the quiet foot of a side panel. */
const STRANDS = Array.from({ length: 9 }, (_, i) => {
  const f = i / 8
  const y0 = 196 - f * 18
  const y1 = 150 - f * 22
  return { d: `M-10 ${y0} C 70 ${y0 - 34}, 150 ${y1 + 30}, 310 ${y1}`, o: Math.round((0.12 + 0.3 * Math.exp(-(((f - 0.35) / 0.22) ** 2))) * 100) / 100 }
})

export default function PanelArt() {
  // Two panels draw this, so each copy gets its own gradient ids.
  const k = useId().replace(/[^a-zA-Z0-9]/g, '')
  return (
    <svg className="panel-art" viewBox="0 0 300 220" preserveAspectRatio="xMidYMax slice" aria-hidden>
      <defs>
        <radialGradient id={`pa-mist-${k}`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#a9a6ff" stopOpacity="0.24" />
          <stop offset="0.4" stopColor="#9a97f6" stopOpacity="0.13" />
          <stop offset="0.75" stopColor="#8f8cf0" stopOpacity="0.03" />
          <stop offset="1" stopColor="#8f8cf0" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`pa-silk-${k}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#9294ff" stopOpacity="0" />
          <stop offset="0.45" stopColor="#e6e1fa" stopOpacity="0.9" />
          <stop offset="1" stopColor="#9294ff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`pa-g-${k}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#c99a4e" stopOpacity="0" />
          <stop offset="0.5" stopColor="#fff0cc" stopOpacity="0.85" />
          <stop offset="1" stopColor="#c99a4e" stopOpacity="0" />
        </linearGradient>
        <filter id={`pa-glow-${k}`} x="-10%" y="-10%" width="120%" height="120%">
          <feGaussianBlur stdDeviation="1.8" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <ellipse cx="150" cy="200" rx="230" ry="80" fill={`url(#pa-mist-${k})`} />
      <g fill="none" stroke={`url(#pa-silk-${k})`} strokeWidth="0.6">
        {STRANDS.map((s, i) => (
          <path key={i} d={s.d} opacity={s.o} />
        ))}
      </g>
      <g fill="none" stroke={`url(#pa-g-${k})`} filter={`url(#pa-glow-${k})`}>
        <circle cx="210" cy="200" r="130" strokeWidth="0.8" strokeDasharray="300 600" strokeDashoffset="-40" opacity="0.7" />
        <circle cx="60" cy="250" r="110" strokeWidth="0.6" strokeDasharray="160 600" strokeDashoffset="-250" opacity="0.5" />
      </g>
      <path
        d="M0 -5 C0.4 -1.2 1.2 -0.4 5 0 C1.2 0.4 0.4 1.2 0 5 C-0.4 1.2 -1.2 0.4 -5 0 C-1.2 -0.4 -0.4 -1.2 0 -5 Z"
        transform="translate(232 82)"
        fill="#fff4d6"
        opacity="0.8"
        filter={`url(#pa-glow-${k})`}
      />
    </svg>
  )
}
