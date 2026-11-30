/**
 * The movement checks. Each check is a small function that reads the shared
 * analysis context (see CheckContext in movement.ts) and returns metrics with
 * plain-language feedback, or nothing when the clip can't support it.
 *
 * To add a check: write a function of type Check in one of these files (or a
 * new one), add it to CHECKS, and add its metric ids to PRIORITY, most
 * important first, so the report can pick the biggest opportunity.
 *
 * Gating rules every check follows:
 * - Camera view: front/behind checks run only for that view, side checks only
 *   side-on, and each uses frames where the body is within about 30° of that
 *   angle (see inView in helpers.ts).
 * - Shot type: rotation checks look only at power shots; soft shots are
 *   checked for staying compact instead.
 * - Feet: checks that read the heel and ankle points skip players too small
 *   in the picture to show them (see ground.ts).
 * - Braking: ready-position frames skip the 0.3 s after the player stops running.
 * - Ranges are starting points to tune on real footage, except knee tracking,
 *   which follows published landing research.
 */
import type { Check } from '../movement'
import { baseAndFeet, pushOff } from './feet'
import { flow, recovery, relaxedShoulders } from './flow'
import { ground } from './ground'
import { posture } from './posture'
import { strokes } from './strokes'

export const CHECKS: Check[] = [flow, strokes, pushOff, posture, baseAndFeet, ...ground, relaxedShoulders, recovery]

export const PRIORITY = [
  'balance',
  'sequence',
  'swing-flow',
  'knee-tracking',
  'whole-body-bow',
  'inner-ankle',
  'leg-drive',
  'hip-extension',
  'chest-past-hips',
  'body-powers',
  'side-bend',
  'level-hips',
  'legs-not-waist',
  'lean-line',
  'weight-forward',
  'quiet-head',
  'finish-turn',
  'soft-compact',
  'stance-width',
  'knee-bend',
  'big-toe-push',
  'free-arm',
  'level-shuffle',
  'head-stack',
  'movement-flow',
  'relaxed-shoulders',
  'recovery',
]
