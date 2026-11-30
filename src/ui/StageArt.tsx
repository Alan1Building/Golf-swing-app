/**
 * The stage backdrop, in the Paideia Kinesis style: a night sky with moonlight,
 * silk ribbons of wind with a pearl sheen along their folds, thin gold arcs that
 * glow, mist on the horizon and two ranges of mountains. It's drawn faintly behind
 * the video panes, sits on its own layer, and never takes pointer events.
 */

// Ridge lines, shared by the mountain fills and the light along their crests.
const FAR = 'M0 560 L70 540 L130 556 L210 500 L270 528 L340 470 L410 520 L480 498 L560 540 L650 500 L740 452 L800 486 L880 430 L960 488 L1040 462 L1120 500 L1200 480'
const NEAR = 'M0 622 L80 598 L140 612 L200 590 L320 590 L380 556 L450 600 L520 584 L600 630 L690 590 L770 548 L830 578 L920 532 L1000 590 L1080 568 L1200 620'

// A four-pointed glint of light.
const SPARK = 'M0 -7 C0.6 -1.6 1.6 -0.6 7 0 C1.6 0.6 0.6 1.6 0 7 C-0.6 1.6 -1.6 0.6 -7 0 C-1.6 -0.6 -0.6 -1.6 0 -7 Z'

// Sport silhouettes set into the landscape, faint like a splash illustration:
// a pickleball net in the left valley with a ball on a lob, a golf flag on a
// far summit, and a basketball hoop on the right-hand ridge.
const COURT = { x: 260, y: 590 } // on the flat stretch of the near range
const NET_MESH = Array.from({ length: 13 }, (_, i) => -36 + i * 6)
const HOOP_AT = { x: 940, y: 547 } // on the right-hand ridge
const FLAG_AT = { x: 650, y: 500 } // a far summit

const STARS: [number, number, number][] = [
  [140, 120, 1.2],
  [260, 80, 0.8],
  [520, 140, 1],
  [980, 90, 1.3],
  [1100, 180, 0.9],
  [640, 60, 0.7],
  [880, 330, 0.8],
  [60, 300, 0.9],
  [1160, 330, 0.7],
  [380, 40, 0.8],
]

// Silk ribbons, each drawn as many fine strands between two edge curves (two joined
// cubic segments, seven points). Where the edges cross, the strands pinch together
// like a twist in the fabric. Strand brightness rises in two bands, the sheen on the folds.
type Edge = number[]
type Ribbon = { top: Edge; bottom: Edge; strands: number; opacity: number; paint: string }

const RIBBONS: Ribbon[] = [
  {
    top: [-60, 560, 180, 470, 330, 520, 520, 430, 710, 340, 860, 230, 1260, 260],
    bottom: [-60, 650, 200, 560, 380, 560, 560, 470, 720, 390, 900, 250, 1260, 228],
    strands: 30,
    opacity: 0.7,
    paint: 'url(#sa-silk-a)',
  },
  {
    top: [1260, 520, 1040, 470, 900, 560, 720, 520, 540, 480, 420, 330, 120, 300],
    bottom: [1260, 575, 1060, 520, 920, 600, 730, 565, 560, 534, 400, 350, 100, 335],
    strands: 20,
    opacity: 0.55,
    paint: 'url(#sa-silk-b)',
  },
  {
    top: [-40, 220, 160, 160, 300, 260, 460, 200, 620, 140, 760, 90, 980, 140],
    bottom: [-40, 236, 160, 180, 300, 272, 460, 214, 620, 156, 760, 104, 980, 150],
    strands: 9,
    opacity: 0.45,
    paint: 'url(#sa-silk-a)',
  },
]

const r1 = (n: number) => Math.round(n * 10) / 10
const curve = (e: Edge) => `M${r1(e[0])} ${r1(e[1])} C${e.slice(2, 8).map(r1).join(' ')} C${e.slice(8, 14).map(r1).join(' ')}`
const reversed = (e: Edge): Edge => {
  const pts: number[][] = []
  for (let i = 0; i < e.length; i += 2) pts.push([e[i], e[i + 1]])
  return pts.reverse().flat()
}
const lerp = (a: Edge, b: Edge, f: number): Edge => a.map((v, i) => v + (b[i] - v) * f)
const sheen = (f: number) => 0.25 + 0.75 * Math.min(1, Math.exp(-(((f - 0.3) / 0.17) ** 2)) + 0.55 * Math.exp(-(((f - 0.76) / 0.11) ** 2)))

const SILK = RIBBONS.map((r) => ({
  ...r,
  body: `${curve(r.top)} L${r.bottom[12]} ${r.bottom[13]} ${curve(reversed(r.bottom)).replace(/^M[^C]*/, '')} Z`,
  lines: Array.from({ length: r.strands }, (_, i) => {
    const f = i / (r.strands - 1)
    return { d: curve(lerp(r.top, r.bottom, f)), o: r1(r.opacity * sheen(f) * 100) / 100 }
  }),
}))

export default function StageArt() {
  return (
    <svg className="stage-art" viewBox="0 0 1200 700" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <defs>
        {/* Gold leaf for the arcs: dark at the ends, a pale bright core. */}
        <linearGradient id="sa-gold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#c99a4e" stopOpacity="0" />
          <stop offset="0.3" stopColor="#e2bf78" stopOpacity="0.8" />
          <stop offset="0.5" stopColor="#fff3d4" stopOpacity="1" />
          <stop offset="0.7" stopColor="#e2bf78" stopOpacity="0.8" />
          <stop offset="1" stopColor="#c99a4e" stopOpacity="0" />
        </linearGradient>
        {/* Silk: periwinkle at the ends, pearl where the fold catches the light. */}
        <linearGradient id="sa-silk-a" gradientUnits="userSpaceOnUse" x1="-60" y1="0" x2="1260" y2="0">
          <stop offset="0" stopColor="#9294ff" stopOpacity="0" />
          <stop offset="0.16" stopColor="#9294ff" stopOpacity="0.2" />
          <stop offset="0.38" stopColor="#c9c4f4" stopOpacity="0.46" />
          <stop offset="0.52" stopColor="#f6f3ff" stopOpacity="0.62" />
          <stop offset="0.68" stopColor="#c0bfff" stopOpacity="0.36" />
          <stop offset="0.88" stopColor="#9294ff" stopOpacity="0.14" />
          <stop offset="1" stopColor="#9294ff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="sa-silk-b" gradientUnits="userSpaceOnUse" x1="1260" y1="0" x2="100" y2="0">
          <stop offset="0" stopColor="#9294ff" stopOpacity="0" />
          <stop offset="0.25" stopColor="#a9a6ff" stopOpacity="0.24" />
          <stop offset="0.5" stopColor="#e6e1fa" stopOpacity="0.44" />
          <stop offset="0.75" stopColor="#b7b4ff" stopOpacity="0.22" />
          <stop offset="1" stopColor="#9294ff" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="sa-moon" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#d6d2ff" stopOpacity="0.26" />
          <stop offset="0.3" stopColor="#c0bfff" stopOpacity="0.16" />
          <stop offset="0.6" stopColor="#a9a6ff" stopOpacity="0.06" />
          <stop offset="1" stopColor="#a9a6ff" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="sa-mist" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#b3afff" stopOpacity="0.3" />
          <stop offset="0.35" stopColor="#a29fff" stopOpacity="0.2" />
          <stop offset="0.7" stopColor="#8f8cf0" stopOpacity="0.06" />
          <stop offset="1" stopColor="#8f8cf0" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="sa-far" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#4b4aa6" stopOpacity="0.62" />
          <stop offset="0.45" stopColor="#2c2d7a" stopOpacity="0.4" />
          <stop offset="1" stopColor="#1a1b55" stopOpacity="0.1" />
        </linearGradient>
        <linearGradient id="sa-near" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1b1c58" stopOpacity="0.96" />
          <stop offset="1" stopColor="#090a24" stopOpacity="1" />
        </linearGradient>
        <linearGradient id="sa-rim" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#c0bfff" stopOpacity="0.1" />
          <stop offset="0.6" stopColor="#d9d3ec" stopOpacity="0.55" />
          <stop offset="1" stopColor="#c0bfff" stopOpacity="0.15" />
        </linearGradient>
        <linearGradient id="sa-flag" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#f3dca4" stopOpacity="0.42" />
          <stop offset="1" stopColor="#dcb86c" stopOpacity="0.16" />
        </linearGradient>
        <radialGradient id="sa-ball" cx="0.35" cy="0.3" r="0.75">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.95" />
          <stop offset="1" stopColor="#c9c4f4" stopOpacity="0.7" />
        </radialGradient>
        <radialGradient id="sa-star" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#f3f0fa" stopOpacity="0.5" />
          <stop offset="1" stopColor="#f3f0fa" stopOpacity="0" />
        </radialGradient>
        {/* A soft halo under a crisp line, so the gold reads as light. */}
        <filter id="sa-glow" x="-10%" y="-10%" width="120%" height="120%">
          <feGaussianBlur stdDeviation="2.6" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <filter id="sa-haze" x="-10%" y="-30%" width="120%" height="160%">
          <feGaussianBlur stdDeviation="16" />
        </filter>
      </defs>

      {/* Moonlight */}
      <circle cx="790" cy="230" r="330" fill="url(#sa-moon)" />

      {/* Stars */}
      {STARS.map(([x, y, r]) => (
        <g key={`${x}-${y}`}>
          <circle cx={x} cy={y} r={r * 5} fill="url(#sa-star)" opacity="0.45" />
          <circle cx={x} cy={y} r={r} fill="#f3f0fa" opacity="0.7" />
        </g>
      ))}

      {/* Mist on the horizon, behind the far range */}
      <ellipse cx="600" cy="520" rx="780" ry="130" fill="url(#sa-mist)" />

      {/* Far mountains, pale with distance, moonlight on the crest */}
      <path d={`${FAR} L1200 700 L0 700 Z`} fill="url(#sa-far)" />
      <path d={FAR} fill="none" stroke="url(#sa-rim)" strokeWidth="0.8" strokeLinejoin="round" opacity="0.5" />

      {/* Golf: a flag on a far summit */}
      <g className="sport" opacity="0.75" transform={`translate(${FLAG_AT.x} ${FLAG_AT.y})`}>
        <path d="M0 1 V-46" stroke="#e6e1fa" strokeWidth="0.9" strokeLinecap="round" opacity="0.7" />
        <path d="M0 -45 C 9 -48, 17 -42, 28 -45 L 28 -31 C 17 -28, 9 -34, 0 -31 Z" fill="url(#sa-flag)" stroke="#f7e4b2" strokeWidth="0.8" strokeLinejoin="round" filter="url(#sa-glow)" />
        <circle cx="0" cy="-47" r="1.2" fill="#f3dca4" />
      </g>

      {/* Mist drifting in front of the far range gives the valley depth */}
      <ellipse cx="560" cy="600" rx="720" ry="70" fill="url(#sa-mist)" opacity="0.8" />

      {/* Silk ribbons: a hazy glow of the whole ribbon, a faint body, then the strands */}
      {SILK.map((r, i) => (
        <g key={i}>
          <path d={r.body} fill={r.paint} opacity={0.5 * r.opacity} filter="url(#sa-haze)" />
          <path d={r.body} fill={r.paint} opacity={0.22 * r.opacity} />
          <g fill="none" stroke={r.paint} strokeWidth="0.7">
            {r.lines.map((l, j) => (
              <path key={j} d={l.d} opacity={l.o} />
            ))}
          </g>
        </g>
      ))}

      {/* Gold arcs, glowing softly */}
      <g fill="none" stroke="url(#sa-gold)" strokeLinecap="round" filter="url(#sa-glow)">
        <circle cx="780" cy="270" r="330" strokeWidth="1.1" strokeDasharray="1300 800" strokeDashoffset="-180" opacity="0.6" />
        <circle cx="360" cy="430" r="250" strokeWidth="0.9" strokeDasharray="700 900" strokeDashoffset="420" opacity="0.5" />
        <circle cx="790" cy="230" r="210" strokeWidth="0.6" strokeDasharray="260 1060" strokeDashoffset="-820" opacity="0.45" />
        <path d="M-40 640 C 260 420, 620 300, 1240 120" strokeWidth="1" opacity="0.55" />
        <path d="M80 -20 C 360 160, 520 420, 560 720" strokeWidth="0.7" opacity="0.3" />
      </g>

      {/* Glints where the light catches the gold */}
      <g fill="#fff4d6" filter="url(#sa-glow)">
        <path d={SPARK} transform="translate(470 157) scale(0.9)" opacity="0.85" />
        <path d={SPARK} transform="translate(552 591) scale(0.7)" opacity="0.75" />
        <path d={SPARK} transform="translate(149 519) scale(0.55)" opacity="0.7" />
        <path d={SPARK} transform="translate(978 198) scale(0.6)" opacity="0.6" />
      </g>

      {/* Near mountains: dark silhouettes, with moonlight along the crest */}
      <path d={`${NEAR} L1200 700 L0 700 Z`} fill="url(#sa-near)" />
      <path d={NEAR} fill="none" stroke="url(#sa-rim)" strokeWidth="1" strokeLinejoin="round" />

      {/* Pickleball: a net on the flat stretch, and a ball on a lob over it */}
      <g className="sport" transform={`translate(${COURT.x} ${COURT.y})`}>
        <g opacity="0.5" stroke="#e6e1fa" fill="none" strokeLinecap="round">
          <path d="M-40 0 V-20 M40 0 V-20" strokeWidth="1" />
          <path d={NET_MESH.map((x) => `M${x} ${r1(-17 + Math.sin(((x + 40) / 80) * Math.PI) * 2)} V-5`).join(' ')} strokeWidth="0.45" opacity="0.7" />
          <path d="M-40 -11 Q 0 -9 40 -11" strokeWidth="0.45" opacity="0.7" />
          <path d="M-40 -19 Q 0 -15 40 -19" stroke="#f3dca4" strokeWidth="1" />
        </g>
        <path d="M-96 -4 Q 0 -72 96 -4" fill="none" stroke="#f3dca4" strokeWidth="0.8" strokeDasharray="1.5 6" strokeLinecap="round" opacity="0.45" />
        <g opacity="0.6" transform="translate(-6 -37)">
          <circle r="5.5" fill="url(#sa-ball)" />
          <g fill="#3a3a8e" opacity="0.45">
            <circle cx="0" cy="0" r="0.9" />
            <circle cx="-2.7" cy="-1.9" r="0.8" />
            <circle cx="2.6" cy="-2" r="0.8" />
            <circle cx="2.9" cy="1.9" r="0.8" />
            <circle cx="-2.6" cy="2.2" r="0.8" />
            <circle cx="0.2" cy="-3.9" r="0.65" />
          </g>
        </g>
      </g>

      {/* Basketball: a hoop standing on the right-hand ridge */}
      <g className="sport" opacity="0.4" strokeLinecap="round" strokeLinejoin="round" fill="none" transform={`translate(${HOOP_AT.x} ${HOOP_AT.y})`}>
        <path d="M0 0 V-70" stroke="#e6e1fa" strokeWidth="1.3" />
        <rect x="-30" y="-108" width="60" height="38" rx="2" fill="#1b1c58" fillOpacity="0.55" stroke="#e6e1fa" strokeWidth="0.9" />
        <rect x="-11" y="-92" width="22" height="15" stroke="#e6e1fa" strokeWidth="0.6" opacity="0.8" />
        <path
          d="M-12 -72 L-7.5 -55 M-4 -71.5 L-2.7 -54 M4 -71.5 L2.7 -54 M12 -72 L7.5 -55 M-9.6 -63 H9.6 M-7.5 -55 H7.5"
          stroke="#e6e1fa"
          strokeWidth="0.5"
          opacity="0.8"
        />
        <ellipse cx="0" cy="-72" rx="12.5" ry="2.8" stroke="#f3dca4" strokeWidth="1.1" />
      </g>
    </svg>
  )
}
