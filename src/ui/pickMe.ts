/**
 * Pure helpers for "this is me": where each player sits on screen so they can
 * be tapped, a colour to show for them, and when to ask who you are.
 */
import type { Point } from '../lib/pose'
import type { Track } from '../lib/tracks'
import { findPerson, type Clip, type Me } from './model'

/** A box on the video, 0 to 1 across and down. */
export type Box = { x: number; y: number; w: number; h: number }

/** Smallest a tap target may be, as a share of the video's width and height. */
const MIN_W = 0.07
const MIN_H = 0.14

/**
 * A comfortable tap target around a body: the visible joints, padded a little
 * (more above, for the head), never smaller than a fingertip on a far player.
 */
export function playerBox(lm: Point[]): Box | null {
  const pts = lm.filter((p) => (p.visibility ?? 1) > 0.4 && p.x > -0.1 && p.x < 1.1 && p.y > -0.1 && p.y < 1.1)
  if (pts.length < 4) return null
  let x0 = Math.min(...pts.map((p) => p.x))
  let x1 = Math.max(...pts.map((p) => p.x))
  let y0 = Math.min(...pts.map((p) => p.y))
  let y1 = Math.max(...pts.map((p) => p.y))
  const w = x1 - x0
  const h = y1 - y0
  x0 -= w * 0.18
  x1 += w * 0.18
  y0 -= h * 0.12
  y1 += h * 0.05
  const cx = (x0 + x1) / 2
  const cy = (y0 + y1) / 2
  const bw = Math.max(MIN_W, x1 - x0)
  const bh = Math.max(MIN_H, y1 - y0)
  const box = { x: cx - bw / 2, y: cy - bh / 2, w: bw, h: bh }
  // Keep it on the video.
  box.x = Math.min(Math.max(0, box.x), 1 - box.w)
  box.y = Math.min(Math.max(0, box.y), 1 - box.h)
  return box
}

/** The shirt colour from a clothing signature, as CSS, or null when it wasn't seen. */
export function shirtColor(look: number[] | undefined): string | null {
  if (!look || look[3] < 0) return null
  const [r, g, b] = look.slice(3, 6).map((c) => Math.round(c * 255))
  return `rgb(${r}, ${g}, ${b})`
}

/**
 * Whether to ask "Which one is you?" on a clip: there's more than one player,
 * and we either haven't met you yet or can't spot you in this clip, and you
 * haven't said "not now" here.
 */
export function shouldAsk(clip: Pick<Clip, 'pickSkipped' | 'analysis'>, tracks: Pick<Track, 'look'>[], me: Me | null): boolean {
  if (clip.analysis.status !== 'done' || clip.pickSkipped || tracks.length < 2) return false
  if (!me) return true
  // An analysis without clothing colours can't be matched; don't nag about it.
  if (!tracks.some((t) => t.look)) return false
  return findPerson(tracks, me.look) < 0
}

/** True when the chosen track in a clip is the person picked as you. */
export function isMe(tracks: Pick<Track, 'look'>[], chosen: number, me: Me | null): boolean {
  return !!me && findPerson(tracks, me.look) === chosen && chosen >= 0
}
