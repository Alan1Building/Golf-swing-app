import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision'

export type Point = { x: number; y: number; visibility?: number }

/** One analysed video frame: the time it was taken and the body landmarks found. */
export type PoseFrame = { t: number; landmarks: Point[] | null }

/** How many frames per second the analysis samples. */
export const ANALYSIS_FPS = 30
/** Longest stretch of video we analyse, to keep phones responsive. */
export const MAX_ANALYSIS_SECONDS = 30

let landmarkerPromise: Promise<PoseLandmarker> | null = null
// detectForVideo needs strictly increasing timestamps for the life of the
// landmarker, even across different videos, so keep one running clock.
let clockMs = 0

const base = import.meta.env.BASE_URL

export function loadPoseLandmarker(): Promise<PoseLandmarker> {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      const fileset = await FilesetResolver.forVisionTasks(`${base}mediapipe/wasm`)
      const options = (delegate: 'GPU' | 'CPU') => ({
        baseOptions: { modelAssetPath: `${base}models/pose_landmarker_full.task`, delegate },
        runningMode: 'VIDEO' as const,
        numPoses: 1,
        minPoseDetectionConfidence: 0.5,
        minTrackingConfidence: 0.5,
      })
      try {
        return await PoseLandmarker.createFromOptions(fileset, options('GPU'))
      } catch {
        return await PoseLandmarker.createFromOptions(fileset, options('CPU'))
      }
    })()
    landmarkerPromise.catch(() => {
      landmarkerPromise = null
    })
  }
  return landmarkerPromise
}

/** Pose in the current frame of a live or playing video (used by the recording guide). */
export function detectNow(landmarker: PoseLandmarker, source: HTMLVideoElement): Point[] | null {
  clockMs = Math.max(clockMs + 1, performance.now())
  const lm = landmarker.detectForVideo(source, clockMs).landmarks[0]
  return lm ? lm.map((p) => ({ x: p.x, y: p.y, visibility: p.visibility })) : null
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
 * Steps through the video frame by frame and records the golfer's pose in each.
 * Runs entirely in the browser; nothing is uploaded.
 */
export async function analyzeVideo(
  video: HTMLVideoElement,
  onProgress: (fraction: number) => void,
  signal: AbortSignal,
): Promise<PoseFrame[]> {
  const landmarker = await loadPoseLandmarker()
  const duration = Math.min(video.duration, MAX_ANALYSIS_SECONDS)
  const total = Math.max(1, Math.floor(duration * ANALYSIS_FPS))
  const frames: PoseFrame[] = []
  const wasMuted = video.muted
  video.pause()
  video.muted = true

  try {
    for (let i = 0; i < total; i++) {
      if (signal.aborted) throw new DOMException('Analysis cancelled', 'AbortError')
      const t = i / ANALYSIS_FPS
      await seek(video, t)
      clockMs += 1000 / ANALYSIS_FPS
      const result = landmarker.detectForVideo(video, clockMs)
      const lm = result.landmarks[0]
      frames.push({
        t,
        landmarks: lm ? lm.map((p) => ({ x: p.x, y: p.y, visibility: p.visibility })) : null,
      })
      if (i % 3 === 0) onProgress((i + 1) / total)
    }
  } finally {
    video.muted = wasMuted
  }
  onProgress(1)
  await seek(video, 0)
  return frames
}

/** The analysed frame closest to time t. */
export function frameAt(frames: PoseFrame[], t: number): PoseFrame | null {
  if (frames.length === 0) return null
  const i = Math.round(t * ANALYSIS_FPS)
  return frames[Math.min(Math.max(i, 0), frames.length - 1)]
}

// Landmark indices from MediaPipe's pose model.
export const LM = {
  nose: 0,
  leftShoulder: 11,
  rightShoulder: 12,
  leftElbow: 13,
  rightElbow: 14,
  leftWrist: 15,
  rightWrist: 16,
  leftHip: 23,
  rightHip: 24,
  leftKnee: 25,
  rightKnee: 26,
  leftAnkle: 27,
  rightAnkle: 28,
} as const

/** Body connections to draw (face points left out to keep the overlay clean). */
export const BODY_CONNECTIONS: [number, number][] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
  [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [24, 26], [26, 28],
  [27, 31], [28, 32], [27, 29], [28, 30],
]

export function handsMidpoint(lm: Point[]): Point {
  const a = lm[LM.leftWrist]
  const b = lm[LM.rightWrist]
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}
