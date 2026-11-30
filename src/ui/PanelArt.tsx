import { useId } from 'react'

/** Night mountains in a lavender mist under a glowing gold arc, for the quiet foot of a side panel. */
export default function PanelArt() {
  // Two panels draw this, so each copy gets its own gradient ids.
  const k = useId().replace(/[^a-zA-Z0-9]/g, '')
  return (
    <svg className="panel-art" viewBox="0 0 300 220" preserveAspectRatio="xMidYMax slice" aria-hidden>
      <defs>
        <radialGradient id={`pa-mist-${k}`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#a9a6ff" stopOpacity="0.22" />
          <stop offset="0.4" stopColor="#9a97f6" stopOpacity="0.12" />
          <stop offset="0.75" stopColor="#8f8cf0" stopOpacity="0.03" />
          <stop offset="1" stopColor="#8f8cf0" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`pa-far-${k}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#4a49a4" stopOpacity="0.5" />
          <stop offset="1" stopColor="#1d1e58" stopOpacity="0.05" />
        </linearGradient>
        <linearGradient id={`pa-near-${k}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#191a52" stopOpacity="0.9" />
          <stop offset="1" stopColor="#0a0b26" stopOpacity="1" />
        </linearGradient>
        <linearGradient id={`pa-g-${k}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#c99a4e" stopOpacity="0" />
          <stop offset="0.5" stopColor="#fff0cc" stopOpacity="0.85" />
          <stop offset="1" stopColor="#c99a4e" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`pa-rim-${k}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#c0bfff" stopOpacity="0.1" />
          <stop offset="0.6" stopColor="#d9d3ec" stopOpacity="0.45" />
          <stop offset="1" stopColor="#c0bfff" stopOpacity="0.1" />
        </linearGradient>
        <filter id={`pa-glow-${k}`} x="-10%" y="-10%" width="120%" height="120%">
          <feGaussianBlur stdDeviation="1.8" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <ellipse cx="160" cy="165" rx="210" ry="60" fill={`url(#pa-mist-${k})`} />
      <circle cx="210" cy="190" r="130" fill="none" stroke={`url(#pa-g-${k})`} strokeWidth="0.8" strokeDasharray="300 600" strokeDashoffset="-40" opacity="0.7" filter={`url(#pa-glow-${k})`} />
      <path d="M0 220 L0 160 L40 142 L70 156 L115 112 L150 142 L190 98 L235 150 L270 132 L300 148 L300 220 Z" fill={`url(#pa-far-${k})`} />
      <path d="M0 160 L40 142 L70 156 L115 112 L150 142 L190 98 L235 150 L270 132 L300 148" fill="none" stroke={`url(#pa-rim-${k})`} strokeWidth="0.7" strokeLinejoin="round" opacity="0.55" />
      <path d="M0 220 L0 188 L50 172 L90 186 L140 158 L185 182 L230 166 L300 190 L300 220 Z" fill={`url(#pa-near-${k})`} />
      <path d="M0 188 L50 172 L90 186 L140 158 L185 182 L230 166 L300 190" fill="none" stroke={`url(#pa-rim-${k})`} strokeWidth="0.8" strokeLinejoin="round" />
    </svg>
  )
}
