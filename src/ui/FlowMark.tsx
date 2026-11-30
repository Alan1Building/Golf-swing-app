import { useEffect, useRef } from 'react'

/** Small seeded random generator so the stipple looks the same every time. */
function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * The Paideia Kinesis "flow" mark: a twisting figure-eight ribbon drawn in
 * stippled points, for empty screens. Motion as one continuous loop.
 */
export default function FlowMark({ size = 420, density = 1, className }: { size?: number; density?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const c = ref.current
    if (!c) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const W = size
    const H = size * 0.62
    c.width = W * dpr
    c.height = H * dpr
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.scale(dpr, dpr)
    const rand = rng(7)
    const gauss = () => (rand() + rand() + rand() - 1.5) / 1.5
    const a = W * 0.42
    const cx = W / 2
    const cy = H / 2
    const N = Math.round(5200 * density * (size / 420))
    for (let i = 0; i < N; i++) {
      const t = rand() * Math.PI * 2
      const d = 1 + Math.sin(t) ** 2
      const x = (a * Math.cos(t)) / d
      const y = (a * Math.sin(t) * Math.cos(t)) / d
      // Tangent, for the ribbon's cross direction.
      const dt = 0.001
      const d2 = 1 + Math.sin(t + dt) ** 2
      const tx = (a * Math.cos(t + dt)) / d2 - x
      const ty = (a * Math.sin(t + dt) * Math.cos(t + dt)) / d2 - y
      const len = Math.hypot(tx, ty) || 1
      const nx = -ty / len
      const ny = tx / len
      // The ribbon twists: wide at the loops, narrow where it crosses itself.
      const width = W * (0.012 + 0.05 * Math.abs(Math.cos(t * 1.5)))
      // Points crowd toward the ribbon's edges, which reads as a twisted band.
      const u = rand() < 0.62 ? Math.sign(rand() - 0.5) * (0.75 + 0.25 * rand()) : gauss()
      const px = cx + x + nx * width * u + gauss() * 1.6
      const py = cy + y * 1.15 + ny * width * u + gauss() * 1.6
      const depth = 0.55 + 0.45 * Math.sin(t * 1.5 + 0.6)
      const r = 0.45 + rand() * 0.75 * depth
      const gold = rand() < 0.09
      ctx.fillStyle = gold ? `rgba(240, 210, 140, ${0.5 + 0.45 * depth})` : `rgba(243, 240, 250, ${0.18 + 0.66 * depth * rand()})`
      ctx.beginPath()
      ctx.arc(px, py, r, 0, Math.PI * 2)
      ctx.fill()
    }
    // A loose halo of drifting points around the mark.
    for (let i = 0; i < N * 0.08; i++) {
      const ang = rand() * Math.PI * 2
      const rr = a * (0.55 + rand() * 0.75)
      ctx.fillStyle = rand() < 0.2 ? `rgba(240, 210, 140, ${0.08 + rand() * 0.2})` : `rgba(192, 191, 255, ${0.05 + rand() * 0.18})`
      ctx.beginPath()
      ctx.arc(cx + Math.cos(ang) * rr, cy + Math.sin(ang) * rr * 0.55, 0.3 + rand() * 0.6, 0, Math.PI * 2)
      ctx.fill()
    }
  }, [size, density])

  return <canvas ref={ref} className={className} style={{ width: size, maxWidth: '100%', height: 'auto', aspectRatio: '1 / 0.62' }} aria-hidden />
}
