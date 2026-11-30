/**
 * Club detection in the browser.
 *
 * Runs an object detector (YOLO-style ONNX model) on each analysed frame with
 * ONNX Runtime Web. The model finds three things: the shaft, the club head and
 * the hands. Nothing is uploaded; the model and runtime are served by the app.
 *
 * The model file lives at public/models/club-detector.onnx with a small
 * club-detector.json beside it describing its input size and classes, so a
 * different detector (e.g. one we train ourselves) can be dropped in.
 */
import * as ort from 'onnxruntime-web'
import type { Box, ClubDetection } from './clubTrack'
import { ANALYSIS_FPS } from './pose'

export type ClubModelInfo = {
  /**
   * Output layout. 'detr' (RF-DETR and similar): boxes [1, Q, 4] as normalised
   * centre/size plus class logits [1, Q, C]; input stretched to a square and
   * ImageNet-normalised. 'yolo': [1, 4 + C, anchors] in input pixels; input
   * letterboxed, scaled 0 to 1.
   */
  format: 'detr' | 'yolo'
  /** Square input size in pixels, e.g. 384. */
  imgsz: number
  /** Class index for each part. */
  classes: { shaft: number; head: number; hands: number }
  /** Where the model came from and its license, shown in the app. */
  name: string
  license: string
  source: string
}

type Loaded = { session: ort.InferenceSession; info: ClubModelInfo; inputName: string }

const base = import.meta.env.BASE_URL
let loading: Promise<Loaded | null> | null = null

/** True once we know the model is missing, so the UI can hide club tracking. */
export async function clubModelAvailable(): Promise<ClubModelInfo | null> {
  try {
    const res = await fetch(`${base}models/club-detector.json`)
    if (!res.ok) return null
    return (await res.json()) as ClubModelInfo
  } catch {
    return null
  }
}

export function loadClubModel(): Promise<Loaded | null> {
  if (!loading) {
    loading = (async () => {
      const info = await clubModelAvailable()
      if (!info) return null
      // The JS glue is bundled with onnxruntime-web; only the .wasm binary is served from public/.
      ort.env.wasm.wasmPaths = { wasm: `${base}ort/ort-wasm-simd-threaded.jsep.wasm` }
      // Threads need cross-origin isolation, which GitHub Pages doesn't offer.
      ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1
      const url = `${base}models/club-detector.onnx`
      // WebGPU is many times faster where the browser supports it; fall back to WebAssembly.
      const hasGpu = 'gpu' in navigator
      let session: ort.InferenceSession
      try {
        session = await ort.InferenceSession.create(url, {
          executionProviders: hasGpu ? ['webgpu', 'wasm'] : ['wasm'],
          graphOptimizationLevel: 'all',
        })
      } catch {
        session = await ort.InferenceSession.create(url, { executionProviders: ['wasm'] })
      }
      return { session, info, inputName: session.inputNames[0] }
    })()
    loading.catch(() => {
      loading = null
    })
  }
  return loading
}

type Letterbox = { scale: number; padX: number; padY: number; w: number; h: number }

let canvas: HTMLCanvasElement | null = null

const MEAN = [0.485, 0.456, 0.406]
const STD = [0.229, 0.224, 0.225]

/** Stretches the frame to a square and normalises it the way DETR-style models expect. */
function preprocessDetr(video: HTMLVideoElement, size: number): ort.Tensor {
  if (!canvas) canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(video, 0, 0, size, size)
  const { data } = ctx.getImageData(0, 0, size, size)
  const plane = size * size
  const input = new Float32Array(3 * plane)
  for (let i = 0, p = 0; p < plane; i += 4, p++) {
    input[p] = (data[i] / 255 - MEAN[0]) / STD[0]
    input[p + plane] = (data[i + 1] / 255 - MEAN[1]) / STD[1]
    input[p + 2 * plane] = (data[i + 2] / 255 - MEAN[2]) / STD[2]
  }
  return new ort.Tensor('float32', input, [1, 3, size, size])
}

/**
 * Reads DETR output: boxes [1, Q, 4] (centre x, centre y, width, height, 0 to 1)
 * and logits [1, Q, C]. Keeps the best query per class.
 */
export function decodeDetr(
  boxes: Float32Array,
  logits: Float32Array,
  numQueries: number,
  numClasses: number,
  classes: ClubModelInfo['classes'],
  minScore = 0.15,
): Pick<ClubDetection, 'shaft' | 'head' | 'hands'> {
  const best = (cls: number): Box | null => {
    if (cls >= numClasses) return null
    let bi = -1
    let bs = minScore
    for (let q = 0; q < numQueries; q++) {
      const s = 1 / (1 + Math.exp(-logits[q * numClasses + cls]))
      if (s > bs) {
        bs = s
        bi = q
      }
    }
    if (bi < 0) return null
    const [cx, cy, w, h] = boxes.subarray(bi * 4, bi * 4 + 4)
    const c = (v: number) => Math.min(1, Math.max(0, v))
    return { x1: c(cx - w / 2), y1: c(cy - h / 2), x2: c(cx + w / 2), y2: c(cy + h / 2), score: bs }
  }
  return { shaft: best(classes.shaft), head: best(classes.head), hands: best(classes.hands) }
}

/** Draws the frame into a square, keeping its shape (grey bars fill the rest). */
function preprocess(video: HTMLVideoElement, size: number): { tensor: ort.Tensor; lb: Letterbox } {
  if (!canvas) canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const w = video.videoWidth
  const h = video.videoHeight
  const scale = Math.min(size / w, size / h)
  const dw = Math.round(w * scale)
  const dh = Math.round(h * scale)
  const padX = Math.floor((size - dw) / 2)
  const padY = Math.floor((size - dh) / 2)
  ctx.fillStyle = 'rgb(114,114,114)'
  ctx.fillRect(0, 0, size, size)
  ctx.drawImage(video, padX, padY, dw, dh)
  const { data } = ctx.getImageData(0, 0, size, size)
  const plane = size * size
  const input = new Float32Array(3 * plane)
  for (let i = 0, p = 0; p < plane; i += 4, p++) {
    input[p] = data[i] / 255
    input[p + plane] = data[i + 1] / 255
    input[p + 2 * plane] = data[i + 2] / 255
  }
  return { tensor: new ort.Tensor('float32', input, [1, 3, size, size]), lb: { scale, padX, padY, w, h } }
}

/**
 * Reads YOLO output [1, 4 + classes, anchors] (centre x, centre y, width,
 * height in input pixels, then one score per class) and keeps the single best
 * box per class: one golfer, one club.
 */
export function decodeYolo(
  out: Float32Array,
  dims: readonly number[],
  lb: Letterbox,
  classes: ClubModelInfo['classes'],
  minScore = 0.15,
): Pick<ClubDetection, 'shaft' | 'head' | 'hands'> {
  const channels = dims[1]
  const anchors = dims[2]
  const best = (cls: number): Box | null => {
    const row = (4 + cls) * anchors
    let bi = -1
    let bs = minScore
    for (let a = 0; a < anchors; a++) {
      const s = out[row + a]
      if (s > bs) {
        bs = s
        bi = a
      }
    }
    if (bi < 0 || 4 + cls >= channels) return null
    const cx = out[bi]
    const cy = out[anchors + bi]
    const bw = out[2 * anchors + bi]
    const bh = out[3 * anchors + bi]
    const toX = (x: number) => Math.min(1, Math.max(0, (x - lb.padX) / lb.scale / lb.w))
    const toY = (y: number) => Math.min(1, Math.max(0, (y - lb.padY) / lb.scale / lb.h))
    return { x1: toX(cx - bw / 2), y1: toY(cy - bh / 2), x2: toX(cx + bw / 2), y2: toY(cy + bh / 2), score: bs }
  }
  return { shaft: best(classes.shaft), head: best(classes.head), hands: best(classes.hands) }
}

function seek(video: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((resolve) => {
    if (Math.abs(video.currentTime - t) < 1e-4 && video.readyState >= 2) {
      resolve()
      return
    }
    const done = () => {
      video.removeEventListener('seeked', done)
      resolve()
    }
    video.addEventListener('seeked', done)
    video.currentTime = t
  })
}

/**
 * Detects the club in analysed frames `from` to `to` (frame indices at
 * ANALYSIS_FPS). Frames outside that range are returned empty, so the result
 * lines up one to one with the body-tracking frames.
 */
export async function detectClub(
  video: HTMLVideoElement,
  frameCount: number,
  range: { from: number; to: number },
  onProgress: (fraction: number) => void,
  signal: AbortSignal,
): Promise<ClubDetection[] | null> {
  const model = await loadClubModel()
  if (!model) return null
  const { session, info, inputName } = model
  const out: ClubDetection[] = Array.from({ length: frameCount }, (_, i) => ({
    t: i / ANALYSIS_FPS,
    shaft: null,
    head: null,
    hands: null,
  }))
  const from = Math.max(0, range.from)
  const to = Math.min(frameCount - 1, range.to)
  const total = Math.max(1, to - from + 1)
  const wasMuted = video.muted
  video.pause()
  video.muted = true
  try {
    for (let i = from; i <= to; i++) {
      if (signal.aborted) throw new DOMException('Analysis cancelled', 'AbortError')
      await seek(video, i / ANALYSIS_FPS)
      if (info.format === 'detr') {
        const tensor = preprocessDetr(video, info.imgsz)
        const result = await session.run({ [inputName]: tensor })
        const [boxName, logitName] = session.outputNames
        const b = result[boxName]
        const l = result[logitName]
        const found = decodeDetr(b.data as Float32Array, l.data as Float32Array, l.dims[1], l.dims[2], info.classes)
        out[i] = { t: i / ANALYSIS_FPS, ...found }
        tensor.dispose()
        b.dispose()
        l.dispose()
      } else {
        const { tensor, lb } = preprocess(video, info.imgsz)
        const result = await session.run({ [inputName]: tensor })
        const o = result[session.outputNames[0]]
        const found = decodeYolo(o.data as Float32Array, o.dims, lb, info.classes)
        out[i] = { t: i / ANALYSIS_FPS, ...found }
        tensor.dispose()
        o.dispose()
      }
      onProgress((i - from + 1) / total)
    }
  } finally {
    video.muted = wasMuted
  }
  await seek(video, range.from / ANALYSIS_FPS)
  return out
}
