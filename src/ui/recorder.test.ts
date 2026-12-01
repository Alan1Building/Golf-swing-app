import { describe, expect, it } from 'vitest'
import { clock, extensionFor, levelFromGravity, pickMime, recordingName } from './recorder'
import { isIOS } from './phone'

describe('pickMime', () => {
  it('takes MP4 where the browser records it (Safari)', () => {
    expect(pickMime((t) => t.startsWith('video/mp4'))).toBe('video/mp4;codecs=avc1.640028,mp4a.40.2')
  })
  it('falls back to WebM (Chrome, Firefox)', () => {
    expect(pickMime((t) => t === 'video/webm;codecs=vp8,opus' || t === 'video/webm')).toBe('video/webm;codecs=vp8,opus')
  })
  it('lets the browser choose when it names nothing', () => {
    expect(pickMime(() => false)).toBe('')
  })
  it('names the file to match', () => {
    expect(extensionFor('video/mp4;codecs=avc1')).toBe('mp4')
    expect(extensionFor('video/webm')).toBe('webm')
  })
})

describe('clock', () => {
  it('reads minutes and seconds, then hours', () => {
    expect(clock(0)).toBe('0:00')
    expect(clock(75.9)).toBe('1:15')
    expect(clock(3723)).toBe('1:02:03')
  })
})

describe('recordingName', () => {
  it('names a take by its day and time', () => {
    const name = recordingName(new Date(2026, 10, 30, 16, 12), 'en-US')
    expect(name).toMatch(/^Session · /)
    expect(name).toContain('Nov')
    expect(name).toContain('4:12')
  })
})

describe('levelFromGravity', () => {
  const g = 9.81
  it('is level for an upright phone', () => {
    expect(levelFromGravity(0, g, 0, 0)).toEqual({ roll: 0, pitch: 0 })
  })
  it('reads a tilt either way, upright', () => {
    const s = Math.sin((5 * Math.PI) / 180) * g
    const c = Math.cos((5 * Math.PI) / 180) * g
    expect(levelFromGravity(s, c, 0, 0).roll).toBeCloseTo(-5, 0)
    expect(levelFromGravity(-s, c, 0, 0).roll).toBeCloseTo(5, 0)
  })
  it('is level for a sideways phone, either way round', () => {
    expect(levelFromGravity(g, 0, 0, 90).roll).toBe(0)
    expect(levelFromGravity(-g, 0, 0, 270).roll).toBe(0)
  })
  it('never reads more than a quarter turn', () => {
    expect(Math.abs(levelFromGravity(0, -g, 0, 0).roll)).toBeLessThanOrEqual(90)
  })
  it('reads the camera looking down as positive pitch', () => {
    const t = (20 * Math.PI) / 180
    expect(levelFromGravity(0, Math.cos(t) * g, Math.sin(t) * g, 0).pitch).toBeCloseTo(20, 0)
  })
})

describe('isIOS', () => {
  it('knows iPhones and iPads, including iPads that say they are Macs', () => {
    expect(isIOS('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5)).toBe(true)
    expect(isIOS('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe(true)
    expect(isIOS('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)).toBe(false)
    expect(isIOS('Mozilla/5.0 (Linux; Android 15; Pixel 9)', 5)).toBe(false)
  })
})
