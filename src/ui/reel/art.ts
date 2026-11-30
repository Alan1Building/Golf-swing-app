/**
 * The Paideia Kinesis look, drawn on a canvas for reels and share cards: the
 * indigo night with soft lights and grain, silk ribbons, thin gold arcs with a
 * travelling glint, the chrome wordmark, Messapia and Hanken type, and the gold
 * score ring. Colours match src/index.css and StageArt.tsx exactly.
 */
import logoUrl from '../../assets/brand/paideia-kinesis-b-chrome.svg'
import grainUrl from '../../assets/grain.png'

export const HEAD = 'Messapia, "Times New Roman", serif'
export const BODY = '"Hanken Grotesk Variable", "Hanken Grotesk", system-ui, sans-serif'

export const C = {
  text: '#f1eef8',
  text2: '#aaa8d2',
  text3: '#706f9f',
  gold: '#dcb86c',
  gold2: '#f3dca4',
  peri: '#9294ff',
  peri2: '#c0bfff',
  good: '#7fe3bd',
  ok: '#f0c46e',
  work: '#ff8ea4',
}

export type Art = { logo: HTMLImageElement; grain: HTMLImageElement }

function image(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error(`Could not load ${src}`))
    img.src = src
  })
}

let loading: Promise<Art> | null = null

/** Loads the wordmark, the grain and both typefaces, once. */
export function loadArt(): Promise<Art> {
  loading ??= (async () => {
    const [logo, grain] = await Promise.all([image(logoUrl), image(grainUrl)])
    await Promise.all([
      document.fonts.load(`400 64px ${HEAD}`),
      document.fonts.load(`700 64px ${HEAD}`),
      document.fonts.load(`300 32px ${BODY}`),
      document.fonts.load(`500 32px ${BODY}`),
    ]).catch(() => undefined)
    return { logo, grain }
  })()
  return loading
}

const ease = (t: number) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3
export const easeOut = ease

/** A radial light that fades on an eased curve, like the CSS glows. */
function glow(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, rgb: string, a: number) {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(1, ry / rx)
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx)
  for (const s of [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9, 1]) g.addColorStop(s, `rgba(${rgb}, ${(a * (1 - s) ** 2).toFixed(4)})`)
  ctx.fillStyle = g
  ctx.fillRect(-rx, -rx, rx * 2, rx * 2)
  ctx.restore()
}

/**
 * The background: indigo deepening to navy, three soft lights, silk ribbons
 * drifting with time, gold arcs, a few stars and the grain on top.
 */
export function drawBackdrop(ctx: CanvasRenderingContext2D, W: number, H: number, art: Art, time = 0) {
  const base = ctx.createLinearGradient(0, 0, 0, H)
  base.addColorStop(0, '#0c0d2d')
  base.addColorStop(0.42, '#090a22')
  base.addColorStop(1, '#06071a')
  ctx.fillStyle = base
  ctx.fillRect(0, 0, W, H)
  const u = Math.max(W, H)
  glow(ctx, W * 0.5, -H * 0.06, u * 0.75, u * 0.38, '170, 166, 255', 0.22)
  glow(ctx, 0, H, u * 0.62, u * 0.5, '112, 104, 236', 0.17)
  glow(ctx, W, H * 0.92, u * 0.5, u * 0.4, '243, 220, 164', 0.07)
  drawSilk(ctx, W, H, time)
  drawArcs(ctx, W, H, time)
  drawStars(ctx, W, H, time)
  drawGrain(ctx, W, H, art)
}

export function drawGrain(ctx: CanvasRenderingContext2D, W: number, H: number, art: Art, alpha = 0.55) {
  const pat = ctx.createPattern(art.grain, 'repeat')
  if (!pat) return
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.globalCompositeOperation = 'soft-light'
  ctx.fillStyle = pat
  ctx.fillRect(0, 0, W, H)
  ctx.restore()
}

/** Silk: bundles of fine strokes along a slow wave, pearl at the crest and periwinkle at the edges. */
function drawSilk(ctx: CanvasRenderingContext2D, W: number, H: number, time: number) {
  const ribbons = [
    { y: 0.3, amp: 0.07, tilt: -0.1, phase: 0, width: 0.06, alpha: 0.5 },
    { y: 0.74, amp: 0.05, tilt: 0.12, phase: 2.1, width: 0.045, alpha: 0.38 },
  ]
  ctx.save()
  ctx.globalCompositeOperation = 'screen'
  for (const r of ribbons) {
    const strands = 26
    for (let s = 0; s < strands; s++) {
      const k = s / (strands - 1)
      const off = (k - 0.5) * r.width * H
      // Brightest in the middle of the ribbon, like light on a fold.
      const lift = Math.exp(-(((k - 0.55) / 0.22) ** 2))
      const g = ctx.createLinearGradient(0, 0, W, 0)
      g.addColorStop(0, 'rgba(146, 148, 255, 0)')
      g.addColorStop(0.25, `rgba(169, 166, 255, ${(0.05 + 0.1 * lift) * r.alpha})`)
      g.addColorStop(0.55, `rgba(246, 243, 255, ${(0.04 + 0.26 * lift) * r.alpha})`)
      g.addColorStop(0.8, `rgba(192, 191, 255, ${(0.04 + 0.1 * lift) * r.alpha})`)
      g.addColorStop(1, 'rgba(146, 148, 255, 0)')
      ctx.strokeStyle = g
      ctx.lineWidth = Math.max(1, H * 0.0016)
      ctx.beginPath()
      for (let i = 0; i <= 48; i++) {
        const x = (i / 48) * W * 1.1 - W * 0.05
        const w = Math.sin((i / 48) * Math.PI * 1.6 + r.phase + time * 0.35 + k * 0.5)
        const y = r.y * H + r.tilt * (x - W / 2) + r.amp * H * w + off * (1 + 0.35 * Math.sin(i / 7 + time * 0.2))
        if (i === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.stroke()
    }
  }
  ctx.restore()
}

/** Thin gold arcs with a soft glow and a glint that travels along them. */
function drawArcs(ctx: CanvasRenderingContext2D, W: number, H: number, time: number) {
  const u = Math.min(W, H)
  const arcs = [
    // Kept to the corners, clear of the wordmark and the words.
    { x: W * 1.04, y: -H * 0.01, r: u * 0.3, a0: 1.75, a1: 3.0, alpha: 0.5 },
    { x: -W * 0.06, y: H * 1.02, r: u * 0.34, a0: 4.85, a1: 6.1, alpha: 0.38 },
  ]
  ctx.save()
  for (const a of arcs) {
    goldArc(ctx, a.x, a.y, a.r, a.a0, a.a1, a.alpha, Math.max(1, u * 0.0019))
    const g = a.a0 + ((time * 0.18 + a.r) % 1) * (a.a1 - a.a0)
    glint(ctx, a.x + Math.cos(g) * a.r, a.y + Math.sin(g) * a.r, u * 0.012, a.alpha)
  }
  ctx.restore()
}

export function goldArc(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, a0: number, a1: number, alpha: number, width: number) {
  ctx.save()
  const g = ctx.createLinearGradient(x - r, y - r, x + r, y + r)
  g.addColorStop(0, `rgba(201, 154, 78, ${alpha * 0.3})`)
  g.addColorStop(0.45, `rgba(255, 243, 212, ${alpha})`)
  g.addColorStop(1, `rgba(201, 154, 78, ${alpha * 0.3})`)
  ctx.strokeStyle = g
  ctx.lineWidth = width
  ctx.shadowColor = `rgba(243, 220, 164, ${alpha * 0.8})`
  ctx.shadowBlur = width * 5
  ctx.beginPath()
  ctx.arc(x, y, r, a0, a1)
  ctx.stroke()
  ctx.restore()
}

/** A four-pointed glint of light. */
export function glint(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, alpha = 1) {
  ctx.save()
  ctx.translate(x, y)
  ctx.globalAlpha = alpha
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, s * 2.4)
  g.addColorStop(0, 'rgba(255, 246, 220, 0.9)')
  g.addColorStop(1, 'rgba(255, 246, 220, 0)')
  ctx.fillStyle = g
  ctx.fillRect(-s * 2.4, -s * 2.4, s * 4.8, s * 4.8)
  ctx.fillStyle = '#fff6dc'
  ctx.beginPath()
  ctx.moveTo(0, -s)
  ctx.bezierCurveTo(s * 0.09, -s * 0.23, s * 0.23, -s * 0.09, s, 0)
  ctx.bezierCurveTo(s * 0.23, s * 0.09, s * 0.09, s * 0.23, 0, s)
  ctx.bezierCurveTo(-s * 0.09, s * 0.23, -s * 0.23, s * 0.09, -s, 0)
  ctx.bezierCurveTo(-s * 0.23, -s * 0.09, -s * 0.09, -s * 0.23, 0, -s)
  ctx.fill()
  ctx.restore()
}

function drawStars(ctx: CanvasRenderingContext2D, W: number, H: number, time: number) {
  ctx.save()
  for (let i = 0; i < 26; i++) {
    // Fixed positions from a simple hash, twinkling slowly.
    const x = ((i * 7919) % 1000) / 1000
    const y = ((i * 104729) % 1000) / 1000
    const tw = 0.35 + 0.35 * Math.sin(time * 1.4 + i * 1.7)
    ctx.fillStyle = `rgba(232, 228, 255, ${tw * 0.6})`
    ctx.beginPath()
    ctx.arc(x * W, y * H * 0.9, Math.max(0.8, Math.min(W, H) * 0.0014 * (1 + (i % 3))), 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

/** The chrome wordmark, centred on x at width w. */
export function drawLogo(ctx: CanvasRenderingContext2D, art: Art, cx: number, y: number, w: number, alpha = 1) {
  const h = (w * art.logo.naturalHeight) / art.logo.naturalWidth || w * (530 / 4347)
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.shadowColor = 'rgba(4, 4, 18, 0.5)'
  ctx.shadowBlur = h * 0.15
  ctx.drawImage(art.logo, cx - w / 2, y, w, h)
  ctx.restore()
  return h
}

/** A short gold rule with a glint at its centre, the brand's hairline. */
export function hairline(ctx: CanvasRenderingContext2D, cx: number, y: number, w: number, alpha = 1, glintAt = 0.5) {
  ctx.save()
  const g = ctx.createLinearGradient(cx - w / 2, 0, cx + w / 2, 0)
  g.addColorStop(0, 'rgba(201, 154, 78, 0)')
  g.addColorStop(0.3, `rgba(226, 191, 120, ${0.8 * alpha})`)
  g.addColorStop(0.5, `rgba(255, 243, 212, ${alpha})`)
  g.addColorStop(0.7, `rgba(226, 191, 120, ${0.8 * alpha})`)
  g.addColorStop(1, 'rgba(201, 154, 78, 0)')
  ctx.fillStyle = g
  ctx.fillRect(cx - w / 2, y, w, Math.max(1, w * 0.004))
  ctx.restore()
  glint(ctx, cx - w / 2 + w * glintAt, y + 1, w * 0.02, alpha)
}

export function text(
  ctx: CanvasRenderingContext2D,
  s: string,
  x: number,
  y: number,
  o: { font: string; color: string; align?: CanvasTextAlign; spacing?: number; alpha?: number; shadow?: boolean; maxWidth?: number },
) {
  ctx.save()
  ctx.font = o.font
  if (o.maxWidth) {
    // Shrink the type until the words fit.
    const w = ctx.measureText(s).width
    if (w > o.maxWidth) ctx.font = o.font.replace(/(\d+(?:\.\d+)?)px/, (_, n) => `${Math.floor((Number(n) * o.maxWidth!) / w)}px`)
  }
  ctx.fillStyle = o.color
  ctx.textAlign = o.align ?? 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.globalAlpha = o.alpha ?? 1
  if (o.spacing) ctx.letterSpacing = `${o.spacing}px`
  if (o.shadow) {
    ctx.shadowColor = 'rgba(4, 4, 18, 0.6)'
    ctx.shadowBlur = 12
  }
  ctx.fillText(s, x, y)
  ctx.restore()
}

/** Wraps text to a width; returns the lines. */
export function wrap(ctx: CanvasRenderingContext2D, s: string, font: string, width: number): string[] {
  ctx.save()
  ctx.font = font
  const out: string[] = []
  let line = ''
  for (const word of s.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word
    if (ctx.measureText(next).width > width && line) {
      out.push(line)
      line = word
    } else line = next
  }
  if (line) out.push(line)
  ctx.restore()
  return out
}

export function paragraph(
  ctx: CanvasRenderingContext2D,
  s: string,
  x: number,
  y: number,
  width: number,
  lineHeight: number,
  o: { font: string; color: string; align?: CanvasTextAlign; alpha?: number; maxLines?: number },
): number {
  const lines = wrap(ctx, s, o.font, width).slice(0, o.maxLines ?? 99)
  lines.forEach((l, i) => text(ctx, l, x, y + i * lineHeight, o))
  return lines.length * lineHeight
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

/** A gold gradient for metal strokes and fills. */
export function goldGradient(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1)
  g.addColorStop(0, '#f9ebc4')
  g.addColorStop(0.5, '#dab268')
  g.addColorStop(1, '#ab7e3c')
  return g
}

/** A framed picture panel: soft drop shadow, the picture clipped to a rounded box, and a gold hairline border. */
export function panel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, paint: () => void) {
  ctx.save()
  ctx.shadowColor = 'rgba(2, 2, 12, 0.7)'
  ctx.shadowBlur = Math.min(w, h) * 0.06
  ctx.shadowOffsetY = Math.min(w, h) * 0.02
  ctx.fillStyle = '#0b0c26'
  roundRect(ctx, x, y, w, h, r)
  ctx.fill()
  ctx.restore()
  ctx.save()
  roundRect(ctx, x, y, w, h, r)
  ctx.clip()
  paint()
  // Indigo at the foot of the picture, so captions and the border sit softly on it.
  const scrim = ctx.createLinearGradient(0, y + h * 0.62, 0, y + h)
  scrim.addColorStop(0, 'rgba(7, 8, 25, 0)')
  scrim.addColorStop(1, 'rgba(7, 8, 25, 0.55)')
  ctx.fillStyle = scrim
  ctx.fillRect(x, y, w, h)
  ctx.restore()
  ctx.save()
  const g = ctx.createLinearGradient(x, y, x + w, y + h)
  g.addColorStop(0, 'rgba(249, 235, 196, 0.85)')
  g.addColorStop(0.35, 'rgba(171, 126, 60, 0.45)')
  g.addColorStop(0.65, 'rgba(218, 178, 104, 0.55)')
  g.addColorStop(1, 'rgba(249, 235, 196, 0.8)')
  ctx.strokeStyle = g
  ctx.lineWidth = Math.max(1.5, Math.min(w, h) * 0.0028)
  roundRect(ctx, x, y, w, h, r)
  ctx.stroke()
  ctx.restore()
}

/** The gold score ring with the number inside. `fill` (0 to 1) animates the arc. */
export function scoreRing(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, score: number, fill = 1, label = 'Movement score') {
  const w = r * 0.085
  ctx.save()
  ctx.strokeStyle = 'rgba(196, 192, 255, 0.13)'
  ctx.lineWidth = w
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.stroke()
  const a = (score / 100) * fill * Math.PI * 2
  ctx.strokeStyle = goldGradient(ctx, cx - r, cy - r, cx + r, cy + r)
  ctx.lineCap = 'round'
  ctx.shadowColor = 'rgba(243, 220, 164, 0.55)'
  ctx.shadowBlur = w * 1.6
  ctx.beginPath()
  ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + a)
  ctx.stroke()
  ctx.restore()
  if (fill > 0.02) glint(ctx, cx + Math.cos(-Math.PI / 2 + a) * r, cy + Math.sin(-Math.PI / 2 + a) * r, w * 1.2, Math.min(1, fill * 2))
  const shown = Math.round(score * Math.min(1, fill))
  text(ctx, String(shown), cx, cy + r * 0.2, { font: `400 ${Math.round(r * 0.62)}px ${HEAD}`, color: C.text, align: 'center' })
  text(ctx, label.toUpperCase(), cx, cy + r * 0.47, { font: `500 ${Math.round(r * 0.1)}px ${BODY}`, color: C.gold2, align: 'center', spacing: r * 0.018 })
}

/** One part of the score: name, a thin bar and the number. */
export function partBar(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, name: string, value: number, size: number, fill = 1) {
  text(ctx, name, x, y, { font: `300 ${size}px ${BODY}`, color: C.text2 })
  text(ctx, String(value), x + w, y, { font: `500 ${size}px ${BODY}`, color: C.text, align: 'right' })
  const by = y + size * 0.55
  const bh = Math.max(2, size * 0.16)
  ctx.save()
  ctx.fillStyle = 'rgba(196, 192, 255, 0.12)'
  roundRect(ctx, x, by, w, bh, bh / 2)
  ctx.fill()
  ctx.fillStyle = goldGradient(ctx, x, 0, x + w, 0)
  roundRect(ctx, x, by, Math.max(bh, (w * value * Math.min(1, fill)) / 100), bh, bh / 2)
  ctx.fill()
  ctx.restore()
}
