import { describe, expect, it } from 'vitest'
import { allOk, checkFraming, tiltFromGravity, widthRatio } from './framing'
import { LM, type Point } from './pose'

/** A standing golfer in normalized image coordinates. */
function golfer({ cx = 0.5, scale = 1, shoulderHalf = 0.09, hipHalf = 0.06 } = {}): Point[] {
  const lm: Point[] = Array.from({ length: 33 }, () => ({ x: cx, y: 0.5, visibility: 0.99 }))
  const at = (k: number, dx: number, y: number) => (lm[k] = { x: cx + dx * scale, y: 0.5 + (y - 0.5) * scale, visibility: 0.99 })
  at(LM.nose, 0, 0.2)
  at(LM.leftShoulder, shoulderHalf, 0.3)
  at(LM.rightShoulder, -shoulderHalf, 0.3)
  at(LM.leftHip, hipHalf, 0.55)
  at(LM.rightHip, -hipHalf, 0.55)
  at(LM.leftWrist, 0.02, 0.6)
  at(LM.rightWrist, -0.02, 0.6)
  at(LM.leftKnee, 0.05, 0.72)
  at(LM.rightKnee, -0.05, 0.72)
  at(LM.leftAnkle, 0.06, 0.88)
  at(LM.rightAnkle, -0.06, 0.88)
  return lm
}

const byId = (checks: ReturnType<typeof checkFraming>, id: string) => checks.find((c) => c.id === id)!

describe('checkFraming', () => {
  it('passes a well-framed face-on golfer', () => {
    const checks = checkFraming({ landmarks: golfer(), aspect: 1, view: 'face-on', brightness: 120, roll: 1 })
    expect(checks.filter((c) => !c.ok)).toEqual([])
    expect(allOk(checks)).toBe(true)
  })

  it('asks the golfer to step into view when nobody is found', () => {
    const checks = checkFraming({ landmarks: null, aspect: 1, view: 'face-on' })
    expect(byId(checks, 'found').ok).toBe(false)
    expect(allOk(checks)).toBe(false)
  })

  it('flags feet cut off at the bottom', () => {
    const lm = golfer()
    lm[LM.leftAnkle].y = 0.99
    expect(byId(checkFraming({ landmarks: lm, aspect: 1, view: 'face-on' }), 'in-frame').message).toMatch(/feet/)
  })

  it('asks to move closer or back based on size', () => {
    expect(byId(checkFraming({ landmarks: golfer({ scale: 0.5 }), aspect: 1, view: 'face-on' }), 'size').message).toMatch(/closer/)
    expect(byId(checkFraming({ landmarks: golfer({ scale: 1.25 }), aspect: 1, view: 'face-on' }), 'size').message).toMatch(/back/)
  })

  it('asks the golfer to move toward the middle', () => {
    expect(byId(checkFraming({ landmarks: golfer({ cx: 0.22 }), aspect: 1, view: 'face-on' }), 'centered').ok).toBe(false)
  })

  it('checks the camera angle for the chosen view', () => {
    const square = golfer({ shoulderHalf: 0.09 }) // width ratio about 0.72
    const side = golfer({ shoulderHalf: 0.02, hipHalf: 0.015 }) // about 0.16
    expect(byId(checkFraming({ landmarks: square, aspect: 1, view: 'face-on' }), 'angle').ok).toBe(true)
    expect(byId(checkFraming({ landmarks: side, aspect: 1, view: 'face-on' }), 'angle').ok).toBe(false)
    expect(byId(checkFraming({ landmarks: side, aspect: 1, view: 'down-the-line' }), 'angle').ok).toBe(true)
    expect(byId(checkFraming({ landmarks: square, aspect: 1, view: 'down-the-line' }), 'angle').ok).toBe(false)
  })

  it('accounts for the video aspect ratio', () => {
    const lm = golfer({ shoulderHalf: 0.09 })
    expect(widthRatio(lm, 1)).toBeCloseTo(0.72, 1)
    expect(widthRatio(lm, 9 / 16)).toBeLessThan(0.45)
  })

  it('flags dark video and a tilted phone', () => {
    const checks = checkFraming({ landmarks: golfer(), aspect: 1, view: 'face-on', brightness: 30, roll: 12 })
    expect(byId(checks, 'light').ok).toBe(false)
    expect(byId(checks, 'level').message).toMatch(/12°/)
  })
})

describe('tiltFromGravity', () => {
  it('reads level and tilted phones in portrait and landscape', () => {
    expect(tiltFromGravity(0, -9.8, 0)).toBeCloseTo(0)
    expect(tiltFromGravity(9.8 * Math.sin(Math.PI / 18), -9.8 * Math.cos(Math.PI / 18), 0)).toBeCloseTo(10)
    expect(tiltFromGravity(-9.8, 0.5, 90)).toBeCloseTo(2.9, 1)
    expect(tiltFromGravity(null, null, 0)).toBeUndefined()
  })
})
