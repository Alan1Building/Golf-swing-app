/**
 * Paints the movement wave (see flowWave.ts) as luminous silk.
 *
 * The light is painted on its own canvas that sits over the video with a
 * "screen" blend, and everything on it is added together ("lighter"), so
 * brightness is visibility: a still body leaves a faint indigo thread and a
 * moving one pours pearl light over the picture. Layers, bottom to top:
 *
 * 1. A soft dark veil under the line, so it reads over bright courts.
 * 2. Bloom: the line again, thick and drawn on a small canvas, then
 *    stretched over the pane, which blurs it for free.
 * 3. The silk sheet the paddle sweeps through, fading behind it.
 * 4. The ribbon itself, with two fine threads drifting around it.
 * 5. The crest, the fracture at a break, the gold flourish and the label.
 *
 * Everything is a handful of strokes per frame, so it keeps up at 60fps.
 */
import { ALONG, type V2, type WaveFrame, type WaveNode } from './flowWave'

type Size = { w: number; h: number }

// The brand palette, as RGB. Brightness rises from deep indigo to pearl.
const RAMP: [number, [number, number, number]][] = [
  [0, [24, 22, 74]],
  [0.3, [70, 72, 196]],
  [0.55, [146, 148, 255]],
  [0.78, [205, 200, 255]],
  [0.92, [243, 240, 250]],
  [1, [255, 247, 226]],
]
const GOLD: [number, number, number] = [243, 220, 164]
const GOLD_DEEP: [number, number, number] = [220, 184, 108]
const ROSE: [number, number, number] = [255, 142, 164]

function ramp(v: number): [number, number, number] {
  const x = Math.min(1, Math.max(0, v))
  for (let i = 1; i < RAMP.length; i++) {
    const [b, cb] = RAMP[i]
    const [a, ca] = RAMP[i - 1]
    if (x <= b) {
      const k = (x - a) / (b - a)
      return [ca[0] + (cb[0] - ca[0]) * k, ca[1] + (cb[1] - ca[1]) * k, ca[2] + (cb[2] - ca[2]) * k]
    }
  }
  return RAMP[RAMP.length - 1][1]
}

const mix = (a: [number, number, number], b: [number, number, number], k: number): [number, number, number] => [
  a[0] + (b[0] - a[0]) * k,
  a[1] + (b[1] - a[1]) * k,
  a[2] + (b[2] - a[2]) * k,
]
const scale = (c: [number, number, number], k: number): [number, number, number] => [c[0] * k, c[1] * k, c[2] * k]
const rgb = (c: [number, number, number]) => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`
const rgba = (c: [number, number, number], a: number) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a.toFixed(3)})`

/** Small stable random numbers, so sparks don't flicker between frames. */
function rand(seed: number) {
  let s = (seed * 2654435761) >>> 0 || 1
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return ((s >>> 0) % 10000) / 10000
  }
}

// ---- Geometry -------------------------------------------------------------------

type Sample = { x: number; y: number; s: number; e: number; nx: number; ny: number }

/** Centripetal Catmull-Rom through the nodes, in pixels, with brightness and position along the line carried through. */
function spline(nodes: WaveNode[], toPx: (p: V2) => V2, per = 12): Sample[] {
  if (nodes.length < 2) return []
  const pts = nodes.map((n) => ({ ...toPx(n.p), s: n.s, e: n.e }))
  const ext = [
    { ...pts[0], x: 2 * pts[0].x - pts[1].x, y: 2 * pts[0].y - pts[1].y },
    ...pts,
    { ...pts[pts.length - 1], x: 2 * pts[pts.length - 1].x - pts[pts.length - 2].x, y: 2 * pts[pts.length - 1].y - pts[pts.length - 2].y },
  ]
  const out: Sample[] = []
  for (let i = 1; i < ext.length - 2; i++) {
    const p0 = ext[i - 1]
    const p1 = ext[i]
    const p2 = ext[i + 1]
    const p3 = ext[i + 2]
    const d = (a: V2, b: V2) => Math.pow(Math.hypot(b.x - a.x, b.y - a.y) || 1e-3, 0.5)
    const t1 = d(p0, p1)
    const t2 = t1 + d(p1, p2)
    const t3 = t2 + d(p2, p3)
    for (let j = 0; j < per; j++) {
      const k = j / per
      const t = t1 + (t2 - t1) * k
      const A1 = lerp2(p0, p1, (t - 0) / t1)
      const A2 = lerp2(p1, p2, (t - t1) / (t2 - t1))
      const A3 = lerp2(p2, p3, (t - t2) / (t3 - t2))
      const B1 = lerp2(A1, A2, t / t2)
      const B2 = lerp2(A2, A3, (t - t1) / (t3 - t1))
      const C = lerp2(B1, B2, (t - t1) / (t2 - t1))
      const ke = k * k * (3 - 2 * k)
      out.push({ x: C.x, y: C.y, s: p1.s + (p2.s - p1.s) * k, e: p1.e + (p2.e - p1.e) * ke, nx: 0, ny: 0 })
    }
  }
  const last = pts[pts.length - 1]
  out.push({ x: last.x, y: last.y, s: last.s, e: last.e, nx: 0, ny: 0 })
  for (let i = 0; i < out.length; i++) {
    const a = out[Math.max(0, i - 1)]
    const b = out[Math.min(out.length - 1, i + 1)]
    const dx = b.x - a.x
    const dy = b.y - a.y
    const l = Math.hypot(dx, dy) || 1
    out[i].nx = -dy / l
    out[i].ny = dx / l
  }
  return out
}
const lerp2 = (a: V2, b: V2, k: number): V2 => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k })

// ---- Brightness along the line ------------------------------------------------------

type Look = { bright: number; gold: number; rose: number; gap: number }

/** Final brightness and tint at a point along the line, from its own speed plus the shot's crest, flash or break. */
function lookAt(sm: Sample, f: WaveFrame): Look {
  const shot = f.shot
  let bright = 0.13 + sm.e * 0.87
  let gold = 0
  let rose = 0
  let gap = 0
  if (shot) {
    if (shot.crest !== null && shot.crestPower > 0) {
      const d = sm.s - shot.crest
      // A sharp leading edge and a long comet tail behind it.
      const c = d > 0 ? Math.exp(-((d / 0.035) ** 2)) : Math.exp(d / 0.16) * 0.75
      bright += c * shot.crestPower * 0.7
      gold += Math.max(0, c - 0.2) * shot.crestPower * 1.2
    }
    if (shot.flash > 0) bright += shot.flash * 0.75
    if (shot.lowDim > 0 && sm.s < ALONG.shoulder) bright *= 1 - shot.lowDim * (sm.s < ALONG.trunk ? 1 : 0.5)
    if (shot.early && sm.s > shot.early.from) {
      bright += shot.early.power * 0.7
      rose += shot.early.power * 0.8
    }
    if (shot.fracture) {
      const d = Math.abs(sm.s - shot.fracture.s)
      gap = shot.fracture.power * (d < 0.04 ? 1 : 0)
      // Above the break, the line runs dimmer: the speed didn't arrive from below.
      if (sm.s > shot.fracture.s) {
        bright *= 1 - 0.45 * shot.fracture.power
        rose = Math.max(rose, 0.35 * shot.fracture.power)
      }
    }
  }
  return { bright: Math.min(1.25, bright), gold: Math.min(1, gold), rose: Math.min(1, rose), gap }
}

function colourOf(l: Look): [number, number, number] {
  let c = ramp(Math.min(1, l.bright))
  if (l.rose > 0) c = mix(c, scale(ROSE, Math.min(1, 0.45 + l.bright * 0.6)), l.rose)
  if (l.gold > 0) c = mix(c, GOLD, l.gold * 0.85)
  return c
}

/** Ribbon width at a point: thicker where it's bright, tapering to fine ends at the foot and paddle. */
function widthOf(sm: Sample, l: Look, L: number): number {
  const taper = sm.s < 0.1 ? 0.55 + sm.s * 4.5 : sm.s > 0.86 ? 1 - (sm.s - 0.86) * 4.2 : 1
  return L * (0.02 + 0.042 * Math.min(1, l.bright)) * Math.max(0.3, taper)
}

// ---- Layers --------------------------------------------------------------------------

type Layers = { core: HTMLCanvasElement; bloom: HTMLCanvasElement; wide: HTMLCanvasElement }
const layerCache = new WeakMap<HTMLCanvasElement, Layers>()

function layersFor(canvas: HTMLCanvasElement): Layers {
  let l = layerCache.get(canvas)
  if (!l) {
    l = { core: document.createElement('canvas'), bloom: document.createElement('canvas'), wide: document.createElement('canvas') }
    layerCache.set(canvas, l)
  }
  const fit = (c: HTMLCanvasElement, k: number) => {
    const w = Math.max(1, Math.round(canvas.width / k))
    const h = Math.max(1, Math.round(canvas.height / k))
    if (c.width !== w || c.height !== h) {
      c.width = w
      c.height = h
    }
  }
  fit(l.core, 1)
  fit(l.bloom, 5)
  fit(l.wide, 14)
  return l
}

/** Strokes the ribbon as short round-capped pieces, each in its own colour and width. */
function strokeRibbon(ctx: CanvasRenderingContext2D, pts: Sample[], looks: Look[], L: number, widthMul: number, minW: number) {
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]
    const b = pts[i]
    const la = looks[i - 1]
    const lb = looks[i]
    if (la.gap > 0.5 && lb.gap > 0.5) continue
    const l: Look = { bright: (la.bright + lb.bright) / 2, gold: (la.gold + lb.gold) / 2, rose: (la.rose + lb.rose) / 2, gap: 0 }
    ctx.strokeStyle = rgb(colourOf(l))
    ctx.lineWidth = Math.max(minW, widthOf(b, l, L) * widthMul)
    ctx.beginPath()
    ctx.moveTo(a.x, a.y)
    ctx.lineTo(b.x, b.y)
    ctx.stroke()
  }
}

/** Two fine threads that drift around the ribbon like loose silk. */
function strokeThreads(ctx: CanvasRenderingContext2D, pts: Sample[], looks: Look[], L: number, t: number, dpr: number) {
  ctx.lineCap = 'round'
  for (const [phase, amp, speed] of [
    [0, 1.25, 2.3],
    [2.1, 1.6, -1.7],
  ] as const) {
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]
      const b = pts[i]
      const lb = looks[i]
      if (lb.gap > 0.5) continue
      const wob = (p: Sample, l: Look) => {
        const o = Math.sin(p.s * 17 + phase + t * speed) * amp * widthOf(p, l, L)
        return { x: p.x + p.nx * o, y: p.y + p.ny * o }
      }
      const A = wob(a, looks[i - 1])
      const B = wob(b, lb)
      ctx.strokeStyle = rgb(scale(colourOf(lb), 0.38 + 0.5 * Math.min(1, lb.bright)))
      ctx.lineWidth = Math.max(0.8 * dpr, L * 0.006)
      ctx.beginPath()
      ctx.moveTo(A.x, A.y)
      ctx.lineTo(B.x, B.y)
      ctx.stroke()
    }
  }
}

/**
 * The silk the paddle sweeps through: fine strands traced by points along the
 * forearm-and-paddle line over the last moment, brightest at the paddle edge
 * and fading behind, like a ribbon caught in the wind.
 */
function drawSheet(ctx: CanvasRenderingContext2D, f: WaveFrame, toPx: (p: V2) => V2, L: number, dpr: number) {
  const tr = f.trail
  if (tr.length < 2) return
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  ctx.lineCap = 'round'
  const STRANDS = 9
  for (let k = 0; k < STRANDS; k++) {
    const frac = 0.25 + (0.75 * k) / (STRANDS - 1)
    const edge = k === STRANDS - 1
    let prev: V2 | null = null
    for (let i = 0; i < tr.length; i++) {
      const p = tr[i]
      const w = toPx(p.wrist)
      const h = toPx(p.head)
      const q = { x: w.x + (h.x - w.x) * frac, y: w.y + (h.y - w.y) * frac }
      if (prev && i > 0) {
        const strength = Math.min(tr[i - 1].e, p.e) * Math.pow(1 - p.age, 1.4)
        if (strength > 0.03) {
          const c = edge ? mix([205, 200, 255], GOLD, strength) : ramp(0.45 + 0.45 * frac)
          ctx.strokeStyle = rgb(scale(c, (edge ? 0.3 + 0.7 * strength : (0.14 + 0.5 * frac * frac) * strength)))
          ctx.lineWidth = edge ? Math.max(1, L * 0.014 * (1 - p.age * 0.7)) : Math.max(0.7 * dpr, L * 0.006)
          ctx.beginPath()
          ctx.moveTo(prev.x, prev.y)
          ctx.lineTo(q.x, q.y)
          ctx.stroke()
        }
      }
      prev = q
    }
  }
  ctx.restore()
}

/** Point on the line at a given position along it. */
function pointAt(pts: Sample[], s: number): Sample {
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].s >= s) {
      const a = pts[i - 1]
      const b = pts[i]
      const k = b.s > a.s ? (s - a.s) / (b.s - a.s) : 0
      return { ...a, x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }
    }
  }
  return pts[pts.length - 1]
}

function glowDot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, inner: [number, number, number], outer: [number, number, number], a: number) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r)
  g.addColorStop(0, rgba(inner, a))
  g.addColorStop(0.25, rgba(outer, a * 0.55))
  g.addColorStop(1, rgba(outer, 0))
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
}

/** The crest bead, the fracture, and the gold flourish. */
function drawAccents(ctx: CanvasRenderingContext2D, pts: Sample[], f: WaveFrame, L: number, dpr: number) {
  const shot = f.shot
  if (!shot || !pts.length) return
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  if (shot.crest !== null && shot.crestPower > 0.02) {
    const p = pointAt(pts, shot.crest)
    glowDot(ctx, p.x, p.y, L * 0.22, [255, 250, 235], GOLD_DEEP, 0.85 * shot.crestPower)
    glowDot(ctx, p.x, p.y, L * 0.07, [255, 255, 255], GOLD, shot.crestPower)
  }
  if (shot.fracture && shot.fracture.power > 0.02) {
    const p = pointAt(pts, shot.fracture.s)
    const a = shot.fracture.power
    const r = rand(shot.seed)
    // Two torn ends, pulled apart along the line.
    glowDot(ctx, p.x, p.y, L * 0.3, [255, 214, 222], ROSE, 0.6 * a)
    glowDot(ctx, p.x, p.y, L * 0.08, [255, 240, 244], ROSE, 0.9 * a)
    ctx.lineCap = 'round'
    const burst = Math.min(1, shot.fracture.age / 0.35)
    for (let i = 0; i < 9; i++) {
      const ang = r() * Math.PI * 2
      const len = L * (0.08 + r() * 0.2) * (0.4 + burst)
      const x0 = p.x + Math.cos(ang) * L * 0.03
      const y0 = p.y + Math.sin(ang) * L * 0.03
      ctx.strokeStyle = rgba(mix(ROSE, [255, 236, 240], r()), a * (1 - burst * 0.6))
      ctx.lineWidth = Math.max(1, dpr * (0.8 + r()))
      ctx.beginPath()
      ctx.moveTo(x0, y0)
      ctx.lineTo(x0 + Math.cos(ang) * len, y0 + Math.sin(ang) * len)
      ctx.stroke()
    }
  }
  if (shot.burst !== null) {
    const k = shot.burst
    const p = pts[pts.length - 1]
    const q = pts[Math.max(0, pts.length - 6)]
    const dir = Math.atan2(p.y - q.y, p.x - q.x)
    const ease = 1 - Math.pow(1 - k, 3)
    const a = Math.pow(1 - k, 1.5)
    glowDot(ctx, p.x, p.y, L * (0.2 + 0.25 * ease), [255, 248, 228], GOLD_DEEP, 0.7 * a)
    // Sweeping gold arcs opening out from the paddle, in the brand's hairline style.
    ctx.lineCap = 'round'
    for (const [rad, span, off, w] of [
      [0.6, 1.7, -0.2, 1.4],
      [0.95, 1.2, 0.35, 1],
      [1.3, 0.9, -0.5, 0.7],
    ] as const) {
      const R = L * rad * (0.35 + 0.65 * ease)
      const g = ctx.createLinearGradient(p.x - R, p.y, p.x + R, p.y)
      g.addColorStop(0, rgba(GOLD_DEEP, 0))
      g.addColorStop(0.5, rgba(GOLD, a))
      g.addColorStop(1, rgba(GOLD_DEEP, 0))
      ctx.strokeStyle = g
      ctx.lineWidth = Math.max(1.5, dpr * w * 2.2)
      ctx.beginPath()
      ctx.arc(p.x, p.y, R, dir + off - span / 2, dir + off + span / 2)
      ctx.stroke()
    }
    const r = rand(shot.seed + 7)
    for (let i = 0; i < 7; i++) {
      const ang = dir + (r() - 0.5) * 2.4
      const d = L * (0.25 + r() * 0.6) * ease
      glowDot(ctx, p.x + Math.cos(ang) * d, p.y + Math.sin(ang) * d, L * 0.035, [255, 255, 240], GOLD, a * (0.5 + r() * 0.5))
    }
  }
  ctx.restore()
}

/** The verdict in a small pill beside the trunk: what the wave just did, in words. */
function drawLabel(ctx: CanvasRenderingContext2D, f: WaveFrame, toPx: (p: V2) => V2, L: number, s: Size) {
  const shot = f.shot
  if (!shot || shot.labelPower < 0.02 || shot.verdict === 'unclear') return
  const c = toPx(f.centre)
  const size = Math.max(10, Math.min(Math.round(s.w / 70), Math.round(L * 0.16)))
  ctx.save()
  ctx.globalAlpha = shot.labelPower
  ctx.font = `600 ${size}px 'Hanken Grotesk Variable', system-ui, sans-serif`
  ctx.letterSpacing = `${size * 0.06}px`
  const w = ctx.measureText(shot.label).width + size * 1.6
  const h = size * 1.9
  let x = c.x - f.side * (L * 0.55 + w / 2)
  x = Math.min(Math.max(x, w / 2 + 6), s.w - w / 2 - 6)
  const y = Math.min(Math.max(c.y - L * 0.15, h), s.h - h)
  const tone = shot.tone === 'good' ? GOLD : shot.tone === 'work' ? ROSE : shot.tone === 'ok' ? [240, 196, 110] as [number, number, number] : [192, 191, 255] as [number, number, number]
  ctx.fillStyle = 'rgba(12, 11, 40, 0.72)'
  ctx.strokeStyle = rgba(tone, 0.85)
  ctx.lineWidth = Math.max(1, s.w / 1100)
  ctx.beginPath()
  ctx.roundRect(x - w / 2, y - h / 2, w, h, h / 2)
  ctx.fill()
  ctx.stroke()
  // A small dot in the tone, like the shot chips.
  ctx.fillStyle = rgb(tone)
  ctx.beginPath()
  ctx.arc(x - w / 2 + size * 0.75, y, size * 0.2, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#f1eef8'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(shot.label, x + size * 0.3, y + 1)
  ctx.restore()
}

/**
 * Paints one frame of the wave. `ctx` is the normal overlay (the veil and the
 * label go there); `light` is the screen-blended light canvas above it, the
 * same size, already cleared.
 */
export function drawWave(ctx: CanvasRenderingContext2D, light: CanvasRenderingContext2D, f: WaveFrame, s: Size, aspect: number) {
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
  const toPx = (p: V2): V2 => ({ x: (p.x / aspect) * s.w, y: p.y * s.h })
  const L = f.L * s.h
  const main = spline(f.main, toPx)
  const support = spline(f.support, toPx, 10)
  if (main.length < 2) return
  const mainLooks = main.map((m) => lookAt(m, f))
  const supLooks = support.map((m) => {
    const l = lookAt(m, f)
    return { ...l, bright: l.bright * 0.8, gap: 0 }
  })

  // 1. The veil.
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = 'rgba(8, 7, 32, 0.22)'
  ctx.lineWidth = L * 0.16
  for (const line of [support, main]) {
    if (line.length < 2) continue
    ctx.beginPath()
    ctx.moveTo(line[0].x, line[0].y)
    for (const p of line) ctx.lineTo(p.x, p.y)
    ctx.stroke()
  }
  ctx.restore()

  const layers = layersFor(light.canvas)
  // Only the box around the player is composited: most of the pane has no light in it.
  const xs: number[] = []
  const ys: number[] = []
  for (const p of [...main, ...support]) {
    xs.push(p.x)
    ys.push(p.y)
  }
  for (const p of f.trail) {
    const h = toPx(p.head)
    xs.push(h.x)
    ys.push(h.y)
  }
  const pad = L * 0.9
  const box = {
    x: Math.max(0, Math.floor(Math.min(...xs) - pad)),
    y: Math.max(0, Math.floor(Math.min(...ys) - pad)),
    x1: Math.min(s.w, Math.ceil(Math.max(...xs) + pad)),
    y1: Math.min(s.h, Math.ceil(Math.max(...ys) + pad)),
  }
  if (box.x1 <= box.x || box.y1 <= box.y) return
  const bw = box.x1 - box.x
  const bh = box.y1 - box.y

  // 2. Bloom, on two small canvases stretched back up.
  for (const [layer, k, mul, alpha] of [
    [layers.wide, 14, 4.6, 0.6],
    [layers.bloom, 5, 2.4, 0.7],
  ] as const) {
    const g = layer.getContext('2d')
    if (!g) continue
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.clearRect(0, 0, layer.width, layer.height)
    g.setTransform(1 / k, 0, 0, 1 / k, 0, 0)
    strokeRibbon(g, support, supLooks, L, mul, 0)
    strokeRibbon(g, main, mainLooks, L, mul, 0)
    light.save()
    light.globalCompositeOperation = 'lighter'
    light.globalAlpha = alpha
    light.imageSmoothingEnabled = true
    light.imageSmoothingQuality = 'low'
    light.drawImage(layer, box.x / k, box.y / k, bw / k, bh / k, box.x, box.y, bw, bh)
    light.restore()
  }

  // 3 and 4. The silk sheet, then the ribbon and its threads, on one full-size layer added on top.
  const g = layers.core.getContext('2d')
  if (!g) return
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.globalCompositeOperation = 'source-over'
  g.clearRect(0, 0, layers.core.width, layers.core.height)
  drawSheet(g, f, toPx, L, dpr)
  strokeRibbon(g, support, supLooks, L, 1, dpr)
  strokeRibbon(g, main, mainLooks, L, 1, dpr)
  // A bright inner filament down the middle of the ribbon, like the sheen on silk.
  g.save()
  g.globalCompositeOperation = 'lighter'
  const sheen = mainLooks.map((l) => ({ ...l, bright: l.bright * l.bright * 0.45 }))
  strokeRibbon(g, main, sheen, L, 0.28, dpr * 0.6)
  strokeThreads(g, main, mainLooks, L, f.t, dpr)
  g.restore()
  light.save()
  light.globalCompositeOperation = 'lighter'
  light.drawImage(layers.core, box.x, box.y, bw, bh, box.x, box.y, bw, bh)
  light.restore()

  // 5. Accents and the label.
  drawAccents(light, main, f, L, dpr)
  drawLabel(ctx, f, toPx, L, s)
}
