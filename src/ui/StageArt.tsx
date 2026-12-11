import { useLayoutEffect, useRef, useState, type RefObject } from 'react'

/**
 * The stage backdrop, a splash illustration in the Paideia Kinesis style: rays of
 * light falling from the sky, silk ribbons of wind with a pearl sheen along their
 * folds, thin gold arcs that glow, and three sports drawn in pearl and gold: a
 * pickleball paddle sending a ball up on a lob, a basketball dropping through the
 * net, and a golf flag streaming in the wind above the hole.
 *
 * The sky is drawn in a fixed 1200 x 700 frame that covers the stage. The sports are
 * drawn in the stage's own pixels and placed against the real panes (stagePlaces.ts),
 * so they sit in the open space around the empty panes' words at any window size and
 * glide to their new places when the layout changes. The art sits on its own layer
 * behind the video panes and never takes pointer events.
 */

/** Measures the stage, again whenever it resizes. */
function useStageSize(svg: RefObject<SVGSVGElement | null>) {
  const [size, setSize] = useState<[number, number] | null>(null)
  useLayoutEffect(() => {
    const stage = svg.current?.parentElement
    if (!stage) return
    const measure = () => {
      const s = stage.getBoundingClientRect()
      setSize([Math.max(1, s.width), Math.max(1, s.height)])
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(stage)
    return () => ro.disconnect()
  }, [svg])
  return size
}

// A four-pointed glint of light.
const SPARK = 'M0 -7 C0.6 -1.6 1.6 -0.6 7 0 C1.6 0.6 0.6 1.6 0 7 C-0.6 1.6 -1.6 0.6 -7 0 C-1.6 -0.6 -0.6 -1.6 0 -7 Z'

const r1 = (n: number) => Math.round(n * 10) / 10
const rad = (deg: number) => (deg * Math.PI) / 180

// Rays of light fanning down from a point above the top of the stage.
const SKY = { x: 610, y: -90 }
const RAYS: [number, number, number][] = [
  // angle from straight down (degrees), half width (degrees), strength
  [-58, 1.6, 0.7],
  [-44, 2.6, 1],
  [-33, 1.1, 0.6],
  [-22, 3.2, 0.9],
  [-9, 1.4, 0.7],
  [3, 2.4, 1],
  [15, 1, 0.55],
  [27, 3, 0.85],
  [40, 1.5, 0.7],
  [53, 2.4, 0.8],
]
const RAY_PATHS = RAYS.map(([a, w, s]) => {
  const L = 1100
  const p = (deg: number) => `${r1(SKY.x + Math.sin(rad(deg)) * L)} ${r1(SKY.y + Math.cos(rad(deg)) * L)}`
  return { d: `M${SKY.x} ${SKY.y} L${p(a - w)} L${p(a + w)} Z`, s }
})

const STARS: [number, number, number][] = [
  [140, 110, 1.2],
  [250, 60, 0.8],
  [430, 150, 1],
  [700, 30, 0.8],
  [1100, 330, 0.9],
  [1050, 40, 1.1],
  [90, 300, 0.9],
  [1150, 470, 0.7],
  [380, 30, 0.8],
  [760, 300, 0.7],
  [300, 650, 0.8],
  [980, 560, 0.8],
]

// Silk ribbons, each drawn as many fine strands between two edge curves (two joined
// cubic segments, seven points). Where the edges cross, the strands pinch together
// like a twist in the fabric. Strand brightness rises in two bands, the sheen on the folds.
type Edge = number[]
type Ribbon = { top: Edge; bottom: Edge; strands: number; opacity: number; paint: string }

const RIBBONS: Ribbon[] = [
  // The swing: rising from low on the left, through the middle and away to the top right.
  {
    top: [-80, 620, 160, 560, 330, 420, 540, 330, 740, 240, 860, 90, 1280, 50],
    bottom: [-80, 700, 180, 640, 380, 470, 570, 380, 770, 290, 920, 110, 1280, 26],
    strands: 30,
    opacity: 0.6,
    paint: 'url(#sa-silk-a)',
  },
  // The wind across the foot of the stage.
  {
    top: [-80, 500, 200, 590, 420, 560, 620, 610, 780, 640, 940, 560, 1280, 590],
    bottom: [-80, 540, 220, 630, 440, 610, 640, 650, 800, 680, 960, 600, 1280, 640],
    strands: 18,
    opacity: 0.5,
    paint: 'url(#sa-silk-b)',
  },
  // A thin streamer high in the sky.
  {
    top: [-40, 210, 140, 160, 280, 230, 440, 180, 580, 120, 700, 80, 900, 110],
    bottom: [-40, 224, 140, 178, 280, 242, 440, 194, 580, 134, 700, 94, 900, 118],
    strands: 9,
    opacity: 0.4,
    paint: 'url(#sa-silk-a)',
  },
]

const curve = (e: Edge) => `M${r1(e[0])} ${r1(e[1])} C${e.slice(2, 8).map(r1).join(' ')} C${e.slice(8, 14).map(r1).join(' ')}`
const reversed = (e: Edge): Edge => {
  const pts: number[][] = []
  for (let i = 0; i < e.length; i += 2) pts.push([e[i], e[i + 1]])
  return pts.reverse().flat()
}
const lerp = (a: Edge, b: Edge, f: number): Edge => a.map((v, i) => v + (b[i] - v) * f)
const sheen = (f: number) => 0.25 + 0.75 * Math.min(1, Math.exp(-(((f - 0.3) / 0.17) ** 2)) + 0.55 * Math.exp(-(((f - 0.76) / 0.11) ** 2)))
const outline = (r: Pick<Ribbon, 'top' | 'bottom'>) =>
  `${curve(r.top)} L${r.bottom[12]} ${r.bottom[13]} ${curve(reversed(r.bottom)).replace(/^M[^C]*/, '')} Z`
const silk = (r: Ribbon) => ({
  ...r,
  body: outline(r),
  lines: Array.from({ length: r.strands }, (_, i) => {
    const f = i / (r.strands - 1)
    return { d: curve(lerp(r.top, r.bottom, f)), o: r1(r.opacity * sheen(f) * 100) / 100 }
  }),
})
const SILK = RIBBONS.map(silk)

export default function StageArt() {
  const ref = useRef<SVGSVGElement>(null)
  const [W, H] = useStageSize(ref) ?? [1200, 700]
  return (
    <svg ref={ref} className="stage-art" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" aria-hidden>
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
        <linearGradient id="sa-silk-b" gradientUnits="userSpaceOnUse" x1="-60" y1="0" x2="1260" y2="0">
          <stop offset="0" stopColor="#9294ff" stopOpacity="0" />
          <stop offset="0.25" stopColor="#a9a6ff" stopOpacity="0.24" />
          <stop offset="0.55" stopColor="#e6e1fa" stopOpacity="0.44" />
          <stop offset="0.8" stopColor="#b7b4ff" stopOpacity="0.22" />
          <stop offset="1" stopColor="#9294ff" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="sa-rays" gradientUnits="userSpaceOnUse" cx={SKY.x} cy={SKY.y} r="900">
          <stop offset="0" stopColor="#efeaff" stopOpacity="0.2" />
          <stop offset="0.3" stopColor="#d6d2ff" stopOpacity="0.13" />
          <stop offset="0.6" stopColor="#b7b4ff" stopOpacity="0.06" />
          <stop offset="0.85" stopColor="#a9a6ff" stopOpacity="0.015" />
          <stop offset="1" stopColor="#a9a6ff" stopOpacity="0" />
        </radialGradient>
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
        <filter id="sa-soft" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="7" />
        </filter>
      </defs>

      {/* The sky, in a fixed frame that covers the stage */}
      <svg width={W} height={H} viewBox="0 0 1200 700" preserveAspectRatio="xMidYMid slice">
        {/* Moonlight, and rays falling from the sky */}
        <circle cx="790" cy="230" r="330" fill="url(#sa-moon)" />
        <g fill="url(#sa-rays)" filter="url(#sa-soft)">
          {RAY_PATHS.map((r, i) => (
            <path key={i} d={r.d} opacity={r.s} />
          ))}
        </g>

        {/* Stars */}
        {STARS.map(([x, y, r]) => (
          <g key={`${x}-${y}`}>
            <circle cx={x} cy={y} r={r * 5} fill="url(#sa-star)" opacity="0.45" />
            <circle cx={x} cy={y} r={r} fill="#f3f0fa" opacity="0.7" />
          </g>
        ))}

        {/* A bank of luminous cloud along the foot of the stage */}
        <ellipse cx="600" cy="700" rx="820" ry="120" fill="url(#sa-mist)" />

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
          <circle cx="600" cy="330" r="390" strokeWidth="1" strokeDasharray="1500 950" strokeDashoffset="-280" opacity="0.5" />
          <circle cx="790" cy="230" r="220" strokeWidth="0.6" strokeDasharray="260 1120" strokeDashoffset="-820" opacity="0.45" />
          <path d="M-40 690 C 300 480, 700 340, 1240 270" strokeWidth="0.9" opacity="0.4" />
        </g>
        <g fill="#fff4d6" filter="url(#sa-glow)">
          <path d={SPARK} transform="translate(149 548) scale(0.55)" opacity="0.7" />
          <path d={SPARK} transform="translate(1046 352) scale(0.6)" opacity="0.6" />
          <path d={SPARK} transform="translate(318 168) scale(0.5)" opacity="0.6" />
        </g>
      </svg>

    </svg>
  )
}
