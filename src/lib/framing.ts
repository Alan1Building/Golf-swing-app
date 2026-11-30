/**
 * Live checks used while lining up a recording, so the video that reaches
 * the analysis is as easy to measure as possible.
 */
import { LM, type Point } from './pose'

export type FilmView = 'face-on' | 'down-the-line'

export type FramingCheck = {
  id: 'found' | 'in-frame' | 'size' | 'centered' | 'angle' | 'light' | 'level'
  ok: boolean
  message: string
}

export type FramingInput = {
  landmarks: Point[] | null
  /** Video width ÷ height. */
  aspect: number
  view: FilmView
  /** Average frame brightness from 0 to 255, if measured. */
  brightness?: number
  /** Phone roll in degrees (0 = level), if the device reports it. */
  roll?: number
}

const KEY_POINTS = [
  LM.nose,
  LM.leftShoulder,
  LM.rightShoulder,
  LM.leftWrist,
  LM.rightWrist,
  LM.leftHip,
  LM.rightHip,
  LM.leftAnkle,
  LM.rightAnkle,
]

/** Shoulder width seen by the camera relative to torso length (x scaled by aspect). */
export function widthRatio(lm: Point[], aspect: number): number {
  const ls = lm[LM.leftShoulder]
  const rs = lm[LM.rightShoulder]
  const lh = lm[LM.leftHip]
  const rh = lm[LM.rightHip]
  const sm = { x: ((ls.x + rs.x) / 2) * aspect, y: (ls.y + rs.y) / 2 }
  const hm = { x: ((lh.x + rh.x) / 2) * aspect, y: (lh.y + rh.y) / 2 }
  const torso = Math.hypot(sm.x - hm.x, sm.y - hm.y) || 1
  return (Math.abs(ls.x - rs.x) * aspect) / torso
}

export function checkFraming({ landmarks: lm, aspect, view, brightness, roll }: FramingInput): FramingCheck[] {
  const checks: FramingCheck[] = []

  if (brightness !== undefined) {
    checks.push({
      id: 'light',
      ok: brightness >= 60,
      message: brightness >= 60 ? 'Lighting is good' : 'Too dark: find more light or face the sun behind the camera',
    })
  }
  if (roll !== undefined) {
    const ok = Math.abs(roll) <= 5
    checks.push({ id: 'level', ok, message: ok ? 'Phone is level' : `Straighten the phone (tilted ${Math.round(Math.abs(roll))}°)` })
  }

  const visible = lm ? KEY_POINTS.filter((k) => (lm[k]?.visibility ?? 1) > 0.5).length : 0
  if (!lm || visible < 6) {
    checks.unshift({ id: 'found', ok: false, message: 'Step into view so your whole body is visible' })
    return checks
  }
  checks.unshift({ id: 'found', ok: true, message: 'Golfer found' })

  // Whole body in frame with a little margin (the club needs room too).
  const xs = KEY_POINTS.map((k) => lm[k].x)
  const top = lm[LM.nose].y - 0.06 // allow for the top of the head
  const bottom = Math.max(lm[LM.leftAnkle].y, lm[LM.rightAnkle].y) + 0.02
  const inFrame = top > 0.02 && bottom < 0.98 && Math.min(...xs) > 0.03 && Math.max(...xs) < 0.97
  checks.push({
    id: 'in-frame',
    ok: inFrame,
    message: inFrame
      ? 'Whole body in frame'
      : top <= 0.02
        ? 'Your head is cut off: tilt the phone up or step back'
        : bottom >= 0.98
          ? 'Your feet are cut off: tilt the phone down or step back'
          : 'Part of you is out of frame: step back or move to the middle',
  })

  // Size: big enough to measure, small enough to leave room for the club.
  const height = bottom - top
  const sizeOk = height >= 0.45 && height <= 0.8
  checks.push({
    id: 'size',
    ok: sizeOk,
    message: sizeOk ? 'Good distance' : height < 0.45 ? 'Move the phone closer' : 'Move the phone back so the club stays in frame',
  })

  const hipX = (lm[LM.leftHip].x + lm[LM.rightHip].x) / 2
  // Down-the-line, the golfer sits off to one side of the target line, so allow more room.
  const margin = view === 'face-on' ? 0.3 : 0.2
  const centered = hipX > margin && hipX < 1 - margin
  checks.push({
    id: 'centered',
    ok: centered,
    message: centered ? 'Centered' : `Move ${hipX <= margin ? 'right' : 'left'} in the picture, or turn the phone`,
  })

  const r = widthRatio(lm, aspect)
  const angleOk = view === 'face-on' ? r >= 0.65 : r <= 0.3
  checks.push({
    id: 'angle',
    ok: angleOk,
    message: angleOk
      ? view === 'face-on'
        ? 'Square face-on'
        : 'Square down-the-line'
      : view === 'face-on'
        ? 'Camera is at an angle: face the camera with your chest'
        : 'Camera is at an angle: put the phone directly behind your hands, pointing at the target',
  })

  return checks
}

export const allOk = (checks: FramingCheck[]) => checks.length > 0 && checks.every((c) => c.ok)

/** Average brightness of a small sample of the frame, 0 to 255. */
export function measureBrightness(ctx: CanvasRenderingContext2D, w: number, h: number): number {
  const { data } = ctx.getImageData(0, 0, w, h)
  let sum = 0
  let n = 0
  for (let i = 0; i < data.length; i += 16) {
    sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
    n++
  }
  return n ? sum / n : 0
}

/**
 * How far the phone is tilted sideways, in degrees, from the gravity reading
 * of a device-motion event. Works for a phone standing upright on a tripod in
 * portrait or landscape. Sign is ignored because iOS and Android disagree on it.
 */
export function tiltFromGravity(x: number | null, y: number | null, screenAngle: number): number | undefined {
  if (x === null || y === null || (x === 0 && y === 0)) return undefined
  const a = ((screenAngle % 360) + 360) % 360
  const landscape = a === 90 || a === 270
  const across = landscape ? Math.abs(y) : Math.abs(x)
  const along = landscape ? Math.abs(x) : Math.abs(y)
  return (Math.atan2(across, along) * 180) / Math.PI
}
