/**
 * A small colour signature for each person found in a frame (hat or hair,
 * shirt, shorts, socks), so the tracker can tell players apart when they cross
 * or come back into view after a few seconds away.
 */
import { LM, type Point } from './pose'

/** Pixels of one video frame, as from a canvas's getImageData. */
export type Pixels = { data: Uint8ClampedArray | Uint8Array; width: number; height: number }

/** Width the frame is shrunk to before sampling: plenty for clothing colours, cheap to read. */
export const LOOK_WIDTH = 256

/** Body regions in a signature, each three numbers (red, green, blue, 0 to 1), or -1s if unseen. */
const REGIONS = ['head', 'torso', 'shorts', 'shins'] as const
/** How much each region counts when comparing: a hat or hair colour is the most telling. */
const WEIGHTS = [1.5, 1, 1, 0.5]

type P = { x: number; y: number }
const lerp = (a: P, b: P, t: number): P => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
const mid = (a: P, b: P) => lerp(a, b, 0.5)

function median(v: number[]): number {
  const s = [...v].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]
}

/** Points (0 to 1 across the frame) to sample for each region. */
function samplePoints(lm: Point[]): P[][] {
  const ls = lm[LM.leftShoulder]
  const rs = lm[LM.rightShoulder]
  const lh = lm[LM.leftHip]
  const rh = lm[LM.rightHip]
  const S = mid(ls, rs)
  const ears = mid(lm[LM.leftEar], lm[LM.rightEar])
  // Top of the head: above the ears by about half the ear-to-shoulder drop.
  const drop = Math.max(0.005, S.y - ears.y)
  const crown = { x: ears.x, y: ears.y - drop * 0.45 }
  const headW = Math.abs(lm[LM.leftEar].x - lm[LM.rightEar].x) * 0.25
  const head = [crown, { x: crown.x - headW, y: crown.y }, { x: crown.x + headW, y: crown.y }, lerp(crown, ears, 0.5)]

  const torso: P[] = []
  for (const down of [0.25, 0.5, 0.75])
    for (const across of [0.3, 0.5, 0.7]) torso.push(lerp(lerp(ls, lh, down), lerp(rs, rh, down), across))

  const lk = lm[LM.leftKnee]
  const rk = lm[LM.rightKnee]
  const shorts = [lerp(lh, lk, 0.35), lerp(rh, rk, 0.35), lerp(lh, lk, 0.5), lerp(rh, rk, 0.5), lerp(mid(lh, rh), mid(lk, rk), 0.3)]
  const shins = [lerp(lk, lm[LM.leftAnkle], 0.5), lerp(rk, lm[LM.rightAnkle], 0.5), lerp(lk, lm[LM.leftAnkle], 0.7), lerp(rk, lm[LM.rightAnkle], 0.7)]
  return [head, torso, shorts, shins]
}

/** Colour signature of one person: 12 numbers, rounded to keep saved analyses small. */
export function sampleLook(px: Pixels, lm: Point[]): number[] {
  const { data, width, height } = px
  const channels = data.length / (width * height)
  const out: number[] = []
  for (const pts of samplePoints(lm)) {
    const r: number[] = []
    const g: number[] = []
    const b: number[] = []
    for (const p of pts) {
      const cx = Math.round(p.x * (width - 1))
      const cy = Math.round(p.y * (height - 1))
      if (cx < 1 || cy < 1 || cx >= width - 1 || cy >= height - 1) continue
      // Average a 3×3 patch to smooth over compression noise.
      let sr = 0
      let sg = 0
      let sb = 0
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const k = ((cy + dy) * width + cx + dx) * channels
          sr += data[k]
          sg += data[k + 1]
          sb += data[k + 2]
        }
      r.push(sr / 9)
      g.push(sg / 9)
      b.push(sb / 9)
    }
    // Most points inside the region must be in frame, or it isn't trusted.
    if (r.length * 2 < pts.length) out.push(-1, -1, -1)
    else out.push(...[median(r), median(g), median(b)].map((c) => Math.round((c / 255) * 1000) / 1000))
  }
  return out
}

/**
 * How different two signatures look, 0 (same colours) to about 1. NaN when no
 * region was seen in both.
 */
export function lookDistance(a: number[], b: number[]): number {
  let sum = 0
  let weight = 0
  for (let r = 0; r < REGIONS.length; r++) {
    const i = r * 3
    if (a[i] < 0 || b[i] < 0) continue
    const d = Math.hypot(a[i] - b[i], a[i + 1] - b[i + 1], a[i + 2] - b[i + 2]) / Math.sqrt(3)
    sum += d * WEIGHTS[r]
    weight += WEIGHTS[r]
  }
  return weight ? sum / weight : NaN
}

/** Typical signature over many frames: the median of each number, ignoring unseen regions. */
export function typicalLook(looks: number[][]): number[] {
  const out: number[] = []
  for (let r = 0; r < REGIONS.length; r++) {
    const seen = looks.filter((l) => l[r * 3] >= 0)
    if (!seen.length) out.push(-1, -1, -1)
    else for (let c = 0; c < 3; c++) out.push(median(seen.map((l) => l[r * 3 + c])))
  }
  return out
}
