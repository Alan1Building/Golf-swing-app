import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { Layout } from './model'
import { usePhone } from './phone'
import { placeSports, placeSportsPhone, type Place, type StageGeo } from './stagePlaces'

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

const place = (p: Place) => ({
  transform: `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) rotate(${p.turn}deg) scale(${(p.flip ? -p.scale : p.scale).toFixed(3)}, ${p.scale.toFixed(3)})`,
  opacity: p.hidden ? 0 : 1,
})

/** Measures the stage, its panes and an empty pane's words, again whenever any of them resizes. */
function useStageGeo(svg: RefObject<SVGSVGElement | null>, layout: Layout) {
  const [geo, setGeo] = useState<StageGeo | null>(null)
  useLayoutEffect(() => {
    const stage = svg.current?.parentElement
    const panes = stage?.querySelector<HTMLElement>('.panes')
    if (!stage || !panes) return
    const measure = () => {
      const s = stage.getBoundingClientRect()
      const p = panes.getBoundingClientRect()
      const words = stage.querySelector('.pane-empty')?.getBoundingClientRect()
      const pane = stage.querySelector('.pane')?.getBoundingClientRect()
      setGeo({
        W: s.width,
        H: s.height,
        panes: { x: p.left - s.left, y: p.top - s.top, w: p.width, h: p.height },
        gap: parseFloat(getComputedStyle(panes).columnGap) || 10,
        words:
          words && pane
            ? { w: words.width, h: words.height, dy: words.top + words.height / 2 - (pane.top + pane.height / 2) }
            : { w: 280, h: 280, dy: 30 },
      })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(stage)
    ro.observe(panes)
    return () => ro.disconnect()
  }, [svg, layout])
  return geo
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

// --- Pickleball: drawn around the paddle's throat, head up ---------------------------
const PADDLE_EDGE =
  'M38 -16 C62 -24 78 -40 78 -64 V-170 C78 -197 62 -215 36 -215 H-36 C-62 -215 -78 -197 -78 -170 V-64 C-78 -40 -62 -24 -38 -16'
const PADDLE_OUTLINE =
  'M-17 122 V6 C-17 -2 -24 -10 -38 -16 C-62 -24 -78 -40 -78 -64 V-170 C-78 -197 -62 -215 -36 -215 H36 C62 -215 78 -197 78 -170 V-64 C78 -40 62 -24 38 -16 C24 -10 17 -2 17 6 V122 Z'
const PADDLE_INNER =
  'M31 -25 C53 -32 70 -46 70 -67 V-168 C70 -190 57 -207 34 -207 H-34 C-57 -207 -70 -190 -70 -168 V-67 C-70 -46 -53 -32 -31 -25 Z'
const GRIP = Array.from({ length: 9 }, (_, i) => 18 + i * 11.5)
  .map((y) => `M-17 ${y + 6} L17 ${y - 4}`)
  .join(' ')
// The infinity mark of the wordmark, on the paddle face.
const INFINITY = 'M0 0 C-6 -8 -16 -12 -22 -6 C-28 0 -22 10 -14 9 C-8 8 -4 4 0 0 C4 -4 8 -8 14 -9 C22 -10 28 0 22 6 C16 12 6 8 0 0 Z'

const LAUNCH = { x: 62, y: -206 }
const BALL = { x: 150, y: -380, r: 27 }
// Gold dust kicked up along the ball's flight.
const DUST: [number, number, number][] = [
  [112, -300, 1.2],
  [92, -268, 0.8],
  [134, -252, 1],
  [70, -236, 0.7],
  [182, -332, 0.9],
  [204, -414, 1.1],
  [118, -424, 0.8],
  [60, -300, 0.9],
  [160, -290, 0.7],
]
// The holes on a pickleball, foreshortened toward the rim of the sphere.
const BALL_HOLES = [
  { rho: 0, n: 1, phase: 0, h: 3.4 },
  { rho: 0.48, n: 6, phase: -90, h: 3 },
  { rho: 0.84, n: 11, phase: -73, h: 2.6 },
].flatMap(({ rho, n, phase, h }) =>
  Array.from({ length: n }, (_, i) => {
    const deg = phase + (360 / n) * i
    return { x: r1(Math.cos(rad(deg)) * rho * BALL.r), y: r1(Math.sin(rad(deg)) * rho * BALL.r), rx: h, ry: r1(h * Math.sqrt(1 - rho * rho)), rot: r1(deg) }
  }),
)
// The ball's tail points back down its path to the paddle.
const TAIL = (() => {
  const dx = LAUNCH.x - BALL.x
  const dy = LAUNCH.y - BALL.y
  const len = Math.hypot(dx, dy)
  const [ux, uy] = [dx / len, dy / len]
  const [px, py] = [-uy, ux]
  const end = { x: r1(BALL.x + ux * len * 0.92), y: r1(BALL.y + uy * len * 0.92) }
  const w = BALL.r * 0.9
  const streak = (off: number, k: number) =>
    `M${r1(BALL.x + px * off + ux * BALL.r * 0.6)} ${r1(BALL.y + py * off + uy * BALL.r * 0.6)} L${r1(BALL.x + px * off * 0.3 + ux * len * k)} ${r1(BALL.y + py * off * 0.3 + uy * len * k)}`
  return {
    body: `M${r1(BALL.x + px * w)} ${r1(BALL.y + py * w)} L${end.x} ${end.y} L${r1(BALL.x - px * w)} ${r1(BALL.y - py * w)} Z`,
    streaks: [streak(-18, 0.55), streak(-7, 0.85), streak(6, 0.72), streak(17, 0.45)].join(' '),
    end,
  }
})()

// --- Basketball: drawn around the middle of the rim -----------------------------------
const NET_N = 14
const ring = (cy: number, rx: number, ry: number) => (a: number) => [r1(Math.cos(a) * rx), r1(cy + Math.sin(a) * ry)]
const NET_TOP = ring(0, 52, 10)
const NET_MID = ring(42, 41, 7.5)
const NET_LOW = ring(82, 31, 5.5)
const net = (front: boolean) =>
  Array.from({ length: NET_N }, (_, i) => {
    const a = (Math.PI * 2 * i) / NET_N
    const s = Math.PI / NET_N
    if (Math.sin(a) > -0.05 !== front) return ''
    const [tx, ty] = NET_TOP(a)
    const [lx, ly] = NET_LOW(a)
    const [m1x, m1y] = NET_MID(a + s)
    const [m2x, m2y] = NET_MID(a - s)
    return `M${tx} ${ty} L${m1x} ${m1y} L${lx} ${ly} M${tx} ${ty} L${m2x} ${m2y} L${lx} ${ly}`
  }).join(' ')
const NET_BACK = net(false)
const NET_FRONT = net(true)

// --- Golf: drawn around the hole, the flag streaming right from the top of the pin ----
const PIN = 200
const FLAG = {
  top: [1, -PIN, 28, -PIN - 16, 56, -PIN + 18, 88, -PIN + 6, 114, -PIN - 8, 134, -PIN + 22, 158, -PIN + 14],
  bottom: [1, -PIN + 60, 30, -PIN + 44, 58, -PIN + 74, 90, -PIN + 62, 114, -PIN + 50, 134, -PIN + 68, 152, -PIN + 56],
}
const FLAG_BODY = outline(FLAG)
const FLAG_FOLDS = [0.22, 0.42, 0.62, 0.8].map((f) => curve(lerp(FLAG.top, FLAG.bottom, f)))

export default function StageArt({ layout = 2 }: { layout?: Layout }) {
  const ref = useRef<SVGSVGElement>(null)
  const geo = useStageGeo(ref, layout)
  const phone = usePhone()
  const at = geo && (phone ? placeSportsPhone(geo, layout) : placeSports(geo, layout))
  const [W, H] = geo ? [Math.max(1, geo.W), Math.max(1, geo.H)] : [1200, 700]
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
        {/* Solid gold leaf for edges and rims: bright on top, deeper below. */}
        <linearGradient id="sa-leaf" x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0" stopColor="#fff3d4" />
          <stop offset="0.35" stopColor="#f0d595" />
          <stop offset="0.7" stopColor="#dcb86c" />
          <stop offset="1" stopColor="#b8893f" />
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
        {/* The flag: gold silk that pales to pearl where it catches the wind. */}
        <linearGradient id="sa-flag" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#e2bf78" stopOpacity="0.7" />
          <stop offset="0.14" stopColor="#fffaf0" stopOpacity="1" />
          <stop offset="0.36" stopColor="#c99a4e" stopOpacity="0.22" />
          <stop offset="0.58" stopColor="#fff6dc" stopOpacity="0.95" />
          <stop offset="0.8" stopColor="#c99a4e" stopOpacity="0.2" />
          <stop offset="1" stopColor="#f0d595" stopOpacity="0.55" />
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
        {/* A warm halo behind each sport. */}
        <radialGradient id="sa-halo" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#f6e7c1" stopOpacity="0.2" />
          <stop offset="0.3" stopColor="#d9c7ff" stopOpacity="0.11" />
          <stop offset="0.65" stopColor="#a9a6ff" stopOpacity="0.035" />
          <stop offset="1" stopColor="#a9a6ff" stopOpacity="0" />
        </radialGradient>
        {/* Pearl: a white sheen at the top left, cooling to periwinkle in the shadow. */}
        <linearGradient id="sa-pearl" x1="0.1" y1="0" x2="0.9" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.6" />
          <stop offset="0.3" stopColor="#ece8f7" stopOpacity="0.3" />
          <stop offset="0.38" stopColor="#ffffff" stopOpacity="0.5" />
          <stop offset="0.48" stopColor="#d9d3ec" stopOpacity="0.2" />
          <stop offset="1" stopColor="#9294ff" stopOpacity="0.1" />
        </linearGradient>
        <linearGradient id="sa-glass" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f6f3ff" stopOpacity="0.2" />
          <stop offset="0.5" stopColor="#c9c4f4" stopOpacity="0.08" />
          <stop offset="1" stopColor="#9294ff" stopOpacity="0.05" />
        </linearGradient>
        <radialGradient id="sa-ball" cx="0.36" cy="0.32" r="0.72">
          <stop offset="0" stopColor="#ffffff" stopOpacity="1" />
          <stop offset="0.45" stopColor="#ece8f7" stopOpacity="0.95" />
          <stop offset="1" stopColor="#a9a6ff" stopOpacity="0.85" />
        </radialGradient>
        <radialGradient id="sa-hoopball" cx="0.36" cy="0.32" r="0.72">
          <stop offset="0" stopColor="#fff6dc" stopOpacity="0.95" />
          <stop offset="0.5" stopColor="#ecd29a" stopOpacity="0.8" />
          <stop offset="1" stopColor="#b8893f" stopOpacity="0.7" />
        </radialGradient>
        <linearGradient id="sa-tail" gradientUnits="userSpaceOnUse" x1={BALL.x} y1={BALL.y} x2={TAIL.end.x} y2={TAIL.end.y}>
          <stop offset="0" stopColor="#f6f3ff" stopOpacity="0.55" />
          <stop offset="0.5" stopColor="#c9c4f4" stopOpacity="0.18" />
          <stop offset="1" stopColor="#9294ff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="sa-streak" gradientUnits="userSpaceOnUse" x1={BALL.x} y1={BALL.y} x2={TAIL.end.x} y2={TAIL.end.y}>
          <stop offset="0" stopColor="#fff3d4" stopOpacity="0.9" />
          <stop offset="0.6" stopColor="#e2bf78" stopOpacity="0.3" />
          <stop offset="1" stopColor="#e2bf78" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="sa-green" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#c0bfff" stopOpacity="0.34" />
          <stop offset="0.5" stopColor="#9a97f6" stopOpacity="0.17" />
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
        {/* A tighter glow for the edges of the sports, so they stay crisp. */}
        <filter id="sa-glint" x="-10%" y="-10%" width="120%" height="120%">
          <feGaussianBlur stdDeviation="1.4" result="b" />
          <feMerge>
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

      {at && (
        <>
          {/* Golf: a pin in the hole on a lit green, its silk flag streaming in the wind */}
          <g className="sport" style={place(at.golf)}>
            <ellipse cx="0" cy="4" rx="170" ry="34" fill="url(#sa-green)" />
            <ellipse cx="0" cy="4" rx="128" ry="17" fill="none" stroke="url(#sa-gold)" strokeWidth="1" opacity="0.75" filter="url(#sa-glow)" />
            <path d="M108 12 Q 76 4 48 4" fill="none" stroke="#f3dca4" strokeWidth="1" strokeDasharray="1.5 6" strokeLinecap="round" opacity="0.7" />
            <ellipse cx="0" cy="2" rx="11" ry="3.2" fill="#070819" fillOpacity="0.85" stroke="url(#sa-leaf)" strokeWidth="1" />
            <path d={`M0 2 V${-PIN - 4}`} stroke="#f3f0fa" strokeWidth="2.2" strokeLinecap="round" opacity="0.9" />
            <path d={FLAG_BODY} fill="url(#sa-flag)" opacity="0.4" filter="url(#sa-haze)" />
            <path d={FLAG_BODY} fill="url(#sa-flag)" opacity="0.72" />
            <path d={FLAG_BODY} fill="none" stroke="url(#sa-leaf)" strokeWidth="1.3" strokeLinejoin="round" filter="url(#sa-glint)" />
            <g fill="none" stroke="#fffaf0" strokeWidth="0.6">
              {FLAG_FOLDS.map((d, i) => (
                <path key={i} d={d} opacity={0.22 + 0.1 * (i % 2)} />
              ))}
            </g>
            <circle cx="0" cy={-PIN - 6} r="3.6" fill="url(#sa-leaf)" filter="url(#sa-glint)" />
            <path d={SPARK} transform={`translate(0 ${-PIN - 6}) scale(0.9)`} fill="#fff4d6" filter="url(#sa-glow)" />
            <g transform="translate(40 2)">
              <circle r="8.5" fill="url(#sa-ball)" />
              <g fill="#4a49a4" opacity="0.35">
                <circle cx="-2" cy="-2" r="0.9" />
                <circle cx="2" cy="-3" r="0.9" />
                <circle cx="1" cy="1.5" r="0.9" />
                <circle cx="-3" cy="2" r="0.8" />
                <circle cx="4" cy="1" r="0.7" />
              </g>
            </g>
          </g>

          {/* Basketball: a glass backboard, and a ball dropping through the net */}
          <g className="sport" style={place(at.hoop)} strokeLinecap="round" strokeLinejoin="round">
            <circle cx="0" cy="-50" r="190" fill="url(#sa-halo)" />
            <rect x="-118" y="-168" width="236" height="146" rx="7" fill="url(#sa-glass)" stroke="#e6e1fa" strokeWidth="1.4" opacity="0.75" />
            <rect x="-110" y="-160" width="220" height="130" rx="4" fill="none" stroke="url(#sa-leaf)" strokeWidth="0.7" opacity="0.45" />
            <path d="M-111 -167.3 H111" stroke="#ffffff" strokeWidth="1" opacity="0.5" />
            <path d="M-94 -50 L-58 -150 M-80 -42 L-46 -136" stroke="#ffffff" strokeWidth="2" opacity="0.18" />
            <rect x="-40" y="-88" width="80" height="62" fill="none" stroke="url(#sa-leaf)" strokeWidth="1.5" opacity="0.9" />
            <path d="M-13 -22 L-8 -8 H8 L13 -22" fill="none" stroke="url(#sa-leaf)" strokeWidth="1.4" />
            {/* Back of the rim and net, then the ball, then the front of the net over it */}
            <path d="M-52 0 A52 10 0 0 1 52 0" fill="none" stroke="url(#sa-leaf)" strokeWidth="2.6" opacity="0.8" />
            <path d={NET_BACK} fill="none" stroke="#e6e1fa" strokeWidth="0.7" opacity="0.4" />
            <g transform="translate(-2 34) rotate(-18)">
              <circle r="30" fill="url(#sa-hoopball)" />
              <g fill="none" stroke="#2c2d7a" strokeWidth="1.3" opacity="0.5">
                <ellipse rx="30" ry="7" />
                <ellipse rx="8" ry="30" />
                <path d="M-21 -21 Q-9 0 -21 21 M21 -21 Q9 0 21 21" />
              </g>
            </g>
            <path d={NET_FRONT} fill="none" stroke="#f3f0fa" strokeWidth="0.85" opacity="0.85" />
            <path d="M52 0 A52 10 0 0 1 -52 0" fill="none" stroke="url(#sa-leaf)" strokeWidth="3" filter="url(#sa-glint)" />
            <path d={SPARK} transform="translate(52 0) scale(0.8)" fill="#fff4d6" filter="url(#sa-glow)" />
          </g>

          {/* Pickleball: a paddle swung up through the silk, sending the ball away on a lob */}
          <g className="sport" style={place(at.pickleball)}>
            <circle cx="0" cy="-110" r="210" fill="url(#sa-halo)" />
            <path d={`M${LAUNCH.x} ${LAUNCH.y} Q ${BALL.x - 30} ${BALL.y - 10} ${BALL.x + 150} ${BALL.y - 40}`} fill="none" stroke="#f3dca4" strokeWidth="1" strokeDasharray="1.5 7" strokeLinecap="round" opacity="0.5" />
            <path d={TAIL.body} fill="url(#sa-tail)" />
            <path d={TAIL.streaks} fill="none" stroke="url(#sa-streak)" strokeWidth="1.1" strokeLinecap="round" />
            <g strokeLinejoin="round">
              <path d={PADDLE_OUTLINE} fill="url(#sa-pearl)" stroke="#e6e1fa" strokeWidth="1.2" />
              <path d={PADDLE_INNER} fill="none" stroke="#f3f0fa" strokeWidth="0.6" opacity="0.5" />
              <path d={PADDLE_EDGE} fill="none" stroke="url(#sa-leaf)" strokeWidth="3" strokeLinecap="round" filter="url(#sa-glint)" />
              <path d={PADDLE_EDGE} fill="none" stroke="#fff6dc" strokeWidth="0.7" strokeLinecap="round" opacity="0.8" />
              <path d={INFINITY} transform="translate(0 -112) scale(1.5)" fill="none" stroke="url(#sa-leaf)" strokeWidth="1" opacity="0.85" />
              <rect x="-19" y="2" width="38" height="9" rx="2.5" fill="none" stroke="url(#sa-leaf)" strokeWidth="1.3" />
              <path d={GRIP} fill="none" stroke="#e6e1fa" strokeWidth="0.8" opacity="0.5" />
              <rect x="-21" y="120" width="42" height="12" rx="5" fill="url(#sa-pearl)" stroke="url(#sa-leaf)" strokeWidth="1.3" />
            </g>
            <circle cx={BALL.x} cy={BALL.y} r={BALL.r * 2.6} fill="url(#sa-halo)" />
            <g fill="#fff3d4">
              {DUST.map(([x, y, r], i) => (
                <circle key={i} cx={x} cy={y} r={r} opacity={0.35 + (i % 3) * 0.15} />
              ))}
            </g>
            <g transform={`translate(${BALL.x} ${BALL.y})`}>
              <circle r={BALL.r} fill="url(#sa-ball)" stroke="#fff3d4" strokeWidth="1" />
              <g fill="#3a3a8e" opacity="0.4">
                {BALL_HOLES.map((h, i) => (
                  <ellipse key={i} cx={h.x} cy={h.y} rx={h.ry} ry={h.rx} transform={`rotate(${h.rot} ${h.x} ${h.y})`} />
                ))}
              </g>
              <path d={SPARK} transform="translate(20 -22) scale(1.1)" fill="#fff4d6" filter="url(#sa-glow)" opacity="0.9" />
            </g>
          </g>
        </>
      )}
    </svg>
  )
}
