import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision'
import { LOOK_WIDTH, sampleLook } from './appearance'

/** x and y run 0 to 1 across the video; z is MediaPipe's rough depth, on about the same scale as x. */
export type Point = { x: number; y: number; z?: number; visibility?: number }

/** One analysed video frame for one player: the time it was taken and their body landmarks. */
export type PoseFrame = { t: number; landmarks: Point[] | null }

/**
 * One analysed video frame with every person found in it, and each person's
 * clothing colours (see appearance.ts) for telling players apart. Analyses
 * saved before colours were sampled have no looks.
 */
export type RawFrame = { t: number; people: Point[][]; looks?: number[][] }

/** Most people we look for in one frame (four players in doubles). */
export const MAX_PEOPLE = 4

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
        numPoses: MAX_PEOPLE,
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

/** Part of a video to analyse, in seconds of the source video. */
export type TimeRange = { start: number; end: number }

/**
 * Steps through the video frame by frame and records every player's pose in each.
 * Runs entirely in the browser; nothing is uploaded.
 *
 * With a range (a trimmed clip), analysis starts at range.start and frame times
 * are measured from there, so frame 0 is always t = 0.
 */
export async function analyzeVideo(
  video: HTMLVideoElement,
  onProgress: (fraction: number) => void,
  signal: AbortSignal,
  range?: TimeRange,
): Promise<RawFrame[]> {
  const landmarker = await loadPoseLandmarker()
  const start = Math.max(0, range?.start ?? 0)
  const end = Math.min(video.duration, range?.end ?? video.duration)
  const duration = Math.min(Math.max(0, end - start), MAX_ANALYSIS_SECONDS)
  const total = Math.max(1, Math.floor(duration * ANALYSIS_FPS))
  const frames: RawFrame[] = []
  const wasMuted = video.muted
  // A small copy of each frame to read clothing colours from.
  const canvas = document.createElement('canvas')
  canvas.width = LOOK_WIDTH
  canvas.height = Math.max(1, Math.round((LOOK_WIDTH * video.videoHeight) / (video.videoWidth || 1)))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  video.pause()
  video.muted = true

  try {
    for (let i = 0; i < total; i++) {
      if (signal.aborted) throw new DOMException('Analysis cancelled', 'AbortError')
      const t = i / ANALYSIS_FPS
      await seek(video, start + t)
      clockMs += 1000 / ANALYSIS_FPS
      const result = landmarker.detectForVideo(video, clockMs)
      const people = result.landmarks.map((lm) => lm.map((p) => ({ x: p.x, y: p.y, z: p.z, visibility: p.visibility })))
      let looks: number[][] | undefined
      if (ctx && people.length) {
        try {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
          const px = ctx.getImageData(0, 0, canvas.width, canvas.height)
          looks = people.map((lm) => sampleLook(px, lm))
        } catch {
          // Colours are a help, not a need: track on position alone if the frame can't be read.
        }
      }
      frames.push(looks ? { t, people, looks } : { t, people })
      if (i % 3 === 0) onProgress((i + 1) / total)
    }
  } finally {
    video.muted = wasMuted
  }
  onProgress(1)
  await seek(video, start)
  return frames
}

/** The analysed frame closest to time t. */
export function frameAt<F extends { t: number }>(frames: F[], t: number): F | null {
  if (frames.length === 0) return null
  const i = Math.round(t * ANALYSIS_FPS)
  return frames[Math.min(Math.max(i, 0), frames.length - 1)]
}

// Landmark indices from MediaPipe's pose model.
export const LM = {
  nose: 0,
  leftEar: 7,
  rightEar: 8,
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
  leftHeel: 29,
  rightHeel: 30,
  leftFootIndex: 31,
  rightFootIndex: 32,
} as const

/** Body connections to draw (face points left out to keep the overlay clean). */
export const BODY_CONNECTIONS: [number, number][] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
  [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [24, 26], [26, 28],
  [27, 31], [28, 32], [27, 29], [28, 30],
]

/** Where the player stands: midway between the ankles. */
export function feetMidpoint(lm: Point[]): Point {
  const a = lm[LM.leftAnkle]
  const b = lm[LM.rightAnkle]
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}
