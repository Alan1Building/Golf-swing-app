/**
 * Plain-language coaching on top of the movement checks.
 *
 * The checks produce many measures. A session leads with only the one or two
 * that matter most, written as a coach would say them: what to do, what it
 * should feel like, and why it helps, in terms of the whole body moving as
 * one fluid piece. The full report keeps every measure for anyone who wants
 * the detail.
 *
 * Wording rules: short, everyday words; no numbers, angles or anatomy terms;
 * no coined terms from any movement school; performance only, never injury
 * or pain claims.
 */
import { PRIORITY } from './checks/index'
import type { Metric, MovementReport } from './movement'

export type Coaching = {
  /** The fix as a short instruction, five or six words. */
  title: string
  /** What to do or feel, in one sentence. */
  cue: string
  /** Why it helps, in one short sentence. */
  why: string
  /** A short practice to groove it, off the court or between points. Not every check has one yet. */
  drill?: Drill
}

/** A short practice: a name, two or three steps, and what it should feel like. */
export type Drill = { name: string; steps: string[]; feel: string }

type Copy = Coaching & { strength: string }

/** Coaching copy per metric id. Checks that can miss in two directions have one entry per variant. */
const COPY: Record<string, Copy | ((m: Metric) => Copy)> = {
  // ---- Power from the ground up ----
  balance: {
    title: 'Step to the ball, don’t reach',
    cue: 'Take one more small step so your head stays between your feet when you hit.',
    why: 'Reaching pulls you off balance and slows your recovery.',
    strength: 'You stay balanced over your feet when you hit.',
  },
  sequence: {
    title: 'Let your hips start the swing',
    cue: 'Turn your hips first and let your chest, arm and paddle follow, one after the other, like a wave.',
    why: 'Power that travels up through the body feels easy and repeats well.',
    strength: 'Your hips lead and the paddle comes last, like a wave.',
  },
  'leg-drive': {
    title: 'Start your drives from the ground',
    cue: 'Sink into your legs as the ball comes, then push the court away as you swing.',
    why: 'Your legs are your biggest source of power, so your arm can stay loose.',
    strength: 'Your drives start from the ground up.',
  },
  'hip-extension': (m) =>
    m.variant === 'trunk-back'
      ? {
          title: 'Push from your hip, not your back',
          cue: 'Keep your ribs stacked over your hips as your back leg pushes behind you.',
          why: 'Your trunk stays steady, so the push carries you forward instead of tipping you back.',
          strength: 'Your push-offs come from the hip.',
        }
      : {
          title: 'Push the court away behind you',
          cue: 'When you push off, let your back leg reach behind your body and your hip open all the way.',
          why: 'Driving from the hip is the strongest, smoothest way to start moving.',
          strength: 'Your push-offs come from the hip.',
        },
  'chest-past-hips': {
    title: 'Wind your chest past your hips',
    cue: 'As you take the paddle back, turn your chest a little further than your hips and feel the stretch across your middle.',
    why: 'That stretch is stored energy you release into the ball.',
    strength: 'You wind up like a spring on the backswing.',
  },
  'body-powers': {
    title: 'Turn your body into the drive',
    cue: 'Let your chest come round to face the ball by the time you hit, so your body swings the arm.',
    why: 'Your arm alone gives less pace and tires quickly.',
    strength: 'Your whole body, not just your arm, powers the drive.',
  },
  'side-bend': {
    title: 'Turn instead of leaning sideways',
    cue: 'Stay tall through your middle and move your feet so the ball comes to you.',
    why: 'Leaning sideways cuts your legs and hips out of the shot.',
    strength: 'You stay tall and turn through your drives.',
  },
  'free-arm': {
    title: 'Let your free arm lead',
    cue: 'Reach your free arm out in front as you load, then draw it in toward you as you swing.',
    why: 'The free arm starts the turn and keeps the swing balanced.',
    strength: 'Your free arm leads the turn.',
  },
  // ---- Flow ----
  'swing-flow': {
    title: 'Make each swing one smooth wave',
    cue: 'Start the swing a little earlier and lower, and stay soft so it never has to stop and restart.',
    why: 'A stall in the middle wastes speed and makes timing harder.',
    strength: 'Your swings build speed in one smooth wave.',
  },
  'finish-turn': {
    title: 'Let the swing flow through the ball',
    cue: 'Keep turning after you hit, finishing with the paddle across your body and your weight on your front foot.',
    why: 'Stopping at the ball means you start slowing down before you hit it.',
    strength: 'Your swing flows on through the ball.',
  },
  'soft-compact': {
    title: 'Keep dinks and resets small',
    cue: 'Keep your chest quiet and the swing short, and lift with your legs instead of turning.',
    why: 'Less body turn means more control on soft shots.',
    strength: 'Your soft shots stay small and controlled.',
  },
  'movement-flow': {
    title: 'Glide between shots',
    cue: 'Stay low and springy and let each step roll into the next, moving from your hips.',
    why: 'Smooth movement gets you set earlier for the next ball.',
    strength: 'You glide smoothly between shots.',
  },
  // ---- Posture ----
  'quiet-head': {
    title: 'Keep your head still as you hit',
    cue: 'Let your body turn underneath a quiet head, with your eyes on the spot where you hit.',
    why: 'A still head keeps your eyes steady on the ball.',
    strength: 'Your head stays quiet as you hit.',
  },
  'legs-not-waist': {
    title: 'Bend with your legs, not your waist',
    cue: 'Sink by bending your hips, knees and ankles together so your back stays long.',
    why: 'Your legs take the load, so you can move faster and longer.',
    strength: 'You share the bend between hips, knees and ankles.',
  },
  'lean-line': (m) => {
    const strength = 'You lean forward from the ankles in one line, ready to move.'
    const why = 'Leaning from the ankles as one piece lets your body fall straight into the first step.'
    switch (m.variant) {
      case 'upright':
        return { title: 'Tilt forward from your ankles', cue: 'Lean forward as one piece, as if you are about to start a run.', why, strength }
      case 'hips-back':
        return { title: 'Bring your hips under you', cue: 'Stop sitting back: tilt from your ankles so your hips line up between your feet and shoulders.', why, strength }
      case 'hips-forward':
        return { title: 'Lean as one straight line', cue: 'Tilt from your ankles as one piece, without pushing your hips forward.', why, strength }
      default:
        return { title: 'Stand up a little taller', cue: 'Ease back from the big forward lean so you stay over your feet.', why, strength }
    }
  },
  'weight-forward': (m) =>
    m.variant === 'back'
      ? {
          title: 'Shift your weight forward',
          cue: 'While you wait, let your weight drift onto the front half of your feet.',
          why: 'Weight just in front of the middle of your feet makes your first step quickest.',
          strength: 'Your weight sits ready on the front of your feet.',
        }
      : {
          title: 'Settle back off your toes',
          cue: 'Ease back a touch so the whole front of your foot carries you, not just your toes.',
          why: 'Weight just in front of the middle of your feet makes your first step quickest.',
          strength: 'Your weight sits ready on the front of your feet.',
        },
  'knee-bend': (m) =>
    m.variant === 'straight'
      ? {
          title: 'Soften your knees',
          cue: 'Unlock your knees while you wait, so you can spring any way the ball goes.',
          why: 'Straight legs have to bend before they can push, which costs you time.',
          strength: 'Your knees are soft and ready to spring.',
        }
      : {
          title: 'Stand a little taller',
          cue: 'Come up a touch while you wait, so your legs stay fresh.',
          why: 'Sitting very low tires your legs and slows your first step.',
          strength: 'Your knees are soft and ready to spring.',
        },
  'head-stack': {
    title: 'Stack your head over your shoulders',
    cue: 'Lengthen the back of your neck so your ears sit over your shoulders.',
    why: 'Your eyes track the ball better from a stacked head.',
    strength: 'Your head sits stacked over your shoulders.',
  },
  'whole-body-bow': (m) => {
    const why = 'Loading as one long line stores spring in the whole back of the body, not just the legs or the arm.'
    const strength = 'You load into shots as one long, curved line, like a drawn bow.'
    switch (m.variant) {
      case 'fold':
        return { title: 'Load as one long bow', cue: 'As the ball comes, let your shins and trunk lean forward together, hips back over your heels, instead of folding at the waist.', why, strength }
      case 'head':
        return { title: 'Let your head finish the line', cue: 'As you load, let your head ride on the end of your spine instead of reaching forward.', why, strength }
      default:
        return { title: 'Draw the bow as you load', cue: 'As the ball comes, sit your hips back and let your shins and trunk tilt forward together, one long line from heels to head.', why, strength }
    }
  },
  'relaxed-shoulders': {
    title: 'Let your shoulders drop',
    cue: 'Breathe out as you hit and let your shoulders hang away from your ears.',
    why: 'Loose shoulders let your arm move freely and the swing flow.',
    strength: 'Your shoulders stay relaxed.',
  },
  // ---- Base and feet ----
  'knee-tracking': {
    title: 'Keep your knees over your toes',
    cue: 'When you load or push off, point your knees the same way as your toes and press your whole foot into the court.',
    why: 'Your push goes straight into the court instead of leaking inward.',
    strength: 'Your knees stay in line with your toes.',
  },
  'stance-width': (m) =>
    m.variant === 'narrow'
      ? {
          title: 'Widen your ready stance',
          cue: 'Set your feet a little wider than your shoulders while you wait.',
          why: 'A wider base lets you push off in any direction and stay balanced when you reach.',
          strength: 'Your ready stance gives you a solid base.',
        }
      : {
          title: 'Bring your feet in a touch',
          cue: 'Narrow your stance a little while you wait, so your first step comes sooner.',
          why: 'A very wide stance slows your first step.',
          strength: 'Your ready stance gives you a solid base.',
        },
  'level-shuffle': (m) =>
    m.variant === 'crossed'
      ? {
          title: 'Shuffle without crossing your feet',
          cue: 'Use small side steps so your feet stay apart and you can stop and hit at any moment.',
          why: 'Crossed feet leave you off balance if the ball comes now.',
          strength: 'You shuffle level and balanced.',
        }
      : {
          title: 'Stay level as you shuffle',
          cue: 'Glide sideways from your hips instead of bobbing up and down.',
          why: 'Staying level means you are balanced the moment you stop.',
          strength: 'You shuffle level and balanced.',
        },
  'inner-ankle': {
    title: 'Keep your inner ankle lifted',
    cue: 'As your leg takes weight, keep the inner ankle high over the heel and feel the outside of the foot and the big toe both on the court.',
    why: 'A lifted ankle keeps the foot springy, so the push comes back up through the whole leg.',
    strength: 'Your inner ankles stay lifted when you load.',
  },
  'foot-angle': (m) => {
    const why = 'A foot that points the way you face sends each push straight through it.'
    const strength = 'Your feet point ahead, the way you face.'
    switch (m.variant) {
      case 'in':
        return { title: 'Let your toes point ahead', cue: 'While you wait, turn your toes out a touch so they point the way your hips face.', why, strength }
      case 'uneven':
        return { title: 'Set both feet the same way', cue: 'While you wait, point both feet ahead alike, neither one splayed out.', why, strength }
      default:
        return { title: 'Point your feet more ahead', cue: 'While you wait, bring your toes round so they point nearly the way your hips face.', why, strength }
    }
  },
  'level-hips': {
    title: 'Keep your hips level on one leg',
    cue: 'When a foot leaves the court, stand tall through the other leg, as if your hips rest on a shelf.',
    why: 'Level hips keep you balanced through every step, so you arrive ready to hit.',
    strength: 'Your hips stay level when you are on one leg.',
  },
  'big-toe-push': {
    title: 'Push off the ball of your foot',
    cue: 'Let your back heel lift and drive through your big toe as you move.',
    why: 'Then the whole leg pushes you, not just the thigh.',
    strength: 'You push off the ball of your foot.',
  },
  // ---- Recovery ----
  recovery: {
    title: 'Get back to ready sooner',
    cue: 'As soon as you finish the swing, bring the paddle back in front of you and reset your feet.',
    why: 'The next ball comes fast, especially up at the kitchen line.',
    strength: 'You get back to ready quickly after each shot.',
  },
}

function copyFor(m: Metric): Copy {
  const c = COPY[m.id]
  if (!c) return { title: m.label, cue: m.feedback, why: '', strength: m.feedback }
  return typeof c === 'function' ? c(m) : c
}

export function coachingFor(m: Metric): Coaching {
  const { title, cue, why } = copyFor(m)
  const drill = drillFor(m)
  return drill ? { title, cue, why, drill } : { title, cue, why }
}

// ---- Drills ---------------------------------------------------------------------
//
// One short practice per check, for the feet, the bow and the posture checks
// they lean on. Same wording rules as the coaching copy: everyday words, what
// to do and what it should feel like, no coined terms, no injury claims.

const BOW_DRILL: Drill = {
  name: 'Wall bow',
  steps: [
    'Stand a foot length in front of a wall, facing away, feet hip-width.',
    'Sit your hips back until they just touch the wall, letting your knees come forward over your toes.',
    'Lean your chest forward until it matches the angle of your shins, head riding on the end of your spine. Hold for three slow breaths, then stand. Five times.',
  ],
  feel: 'A long, even stretch from your heels up the back of your legs and spine, like a bow being drawn.',
}

const DRILLS: Record<string, Drill | ((m: Metric) => Drill)> = {
  'whole-body-bow': (m) =>
    m.variant === 'head'
      ? {
          name: 'Bow with a long neck',
          steps: [
            'Take your ready stance and sit into the bow, shins and chest leaning together.',
            'Tuck your chin a touch and feel the back of your neck lengthen, eyes looking ahead from under your brows.',
            'Shadow ten slow dinks without letting your chin reach forward.',
          ],
          feel: 'Your head floats on the end of your spine, light and still.',
        }
      : BOW_DRILL,
  'inner-ankle': {
    name: 'Ankle lifts on one leg',
    steps: [
      'Stand on one leg, barefoot if you can, holding a fence or wall lightly.',
      'Spread your toes and press the big toe and the outside of the foot down, then lift the inner ankle up and away from the floor without curling your toes.',
      'Hold for a slow count of five, relax, repeat five times, then sink into a small knee bend keeping the ankle lifted.',
    ],
    feel: 'A dome under the inside of your foot, with the outside edge and big toe both rooted.',
  },
  'level-hips': {
    name: 'Shelf stands',
    steps: [
      'Stand tall on one leg with your hands on your hips.',
      'Lift the free knee to hip height while keeping both hands level, as if your hips rest on a shelf.',
      'Hold for ten seconds, then step forward and land on the other leg the same way. Five each side.',
    ],
    feel: 'The standing side of your hip works to hold you tall; the free hip never sags.',
  },
  'foot-angle': {
    name: 'Line-up stance',
    steps: [
      'Stand with your feet either side of a court line, the line running between them and pointing where you face.',
      'Set both feet so the second toe points along the line, or turned out just a touch, both alike.',
      'Bounce lightly ten times and check they still match.',
    ],
    feel: 'Each push goes straight through the middle of the foot.',
  },
  'knee-tracking': {
    name: 'Mini squats with a band',
    steps: [
      'Loop a light band just above your knees, feet hip-width.',
      'Sink into a small squat, keeping your knees pressing gently out against the band, over your second toes.',
      'Ten slow reps, then ten small hops landing the same way.',
    ],
    feel: 'Your knees point the same way as your toes and the whole foot grips the ground.',
  },
  'weight-forward': {
    name: 'Rock to centre',
    steps: [
      'In your ready stance, rock slowly back onto your heels, then forward onto your toes.',
      'Find the point just in front of the middle of your feet where you feel springy but not tipping.',
      'Stay there and shadow a split step. Repeat until you can find it without rocking.',
    ],
    feel: 'Your heels are light, the balls of your feet ready to push.',
  },
  'big-toe-push': {
    name: 'Big-toe push walks',
    steps: [
      'Walk slowly across the court, peeling each back heel up as you go.',
      'Push off the ball of the foot and the big toe last, as if leaving a print of your big toe behind.',
      'Build to quick shuffle steps and short sprints with the same push.',
    ],
    feel: 'The push comes up through the whole back leg, finishing at the big toe.',
  },
  'legs-not-waist': BOW_DRILL,
  'lean-line': {
    name: 'Fall into the first step',
    steps: [
      'Stand tall with your feet under your hips.',
      'Lean forward from the ankles as one straight piece until you have to step to catch yourself.',
      'Do it five times, then do it from your ready stance into a quick first step.',
    ],
    feel: 'Your whole body tips as one line and the step happens by itself.',
  },
}

function drillFor(m: Metric): Drill | null {
  const d = DRILLS[m.id]
  if (!d) return null
  return typeof d === 'function' ? d(m) : d
}

export function strengthFor(m: Metric): string {
  return copyFor(m).strength
}

/** Metric ids that have coaching copy. */
export const COACHED_IDS = Object.keys(COPY)

export type Fix = { metric: Metric; coaching: Coaching }

export type SessionFocus = {
  /** One or two things to work on, most important first. Empty when nothing stands out. */
  fixes: Fix[]
  /** True when the fixes are only small polish (nothing marked "work on"). */
  polish: boolean
  /** One thing that is going well, to keep. */
  strength: { metric: Metric; text: string } | null
  /** A one-line heading for the session. */
  headline: string
}

const rank = (id: string) => (PRIORITY.includes(id) ? PRIORITY.indexOf(id) : PRIORITY.length)

/**
 * Picks what a session leads with: up to two fixes and one strength.
 *
 * Fixes come from measures marked "work on", in priority order. The second
 * fix comes from a different part of the body's movement (a different group)
 * when one is available, so the two don't say the same thing twice. When
 * nothing needs work, the top "close" measure becomes a single polish tip.
 */
export function sessionFocus(report: MovementReport): SessionFocus {
  const sorted = [...report.metrics].sort((a, b) => rank(a.id) - rank(b.id))
  const work = sorted.filter((m) => m.status === 'work')
  let picked: Metric[] = []
  let polish = false
  if (work.length) {
    const first = work[0]
    const second = work.find((m) => m !== first && m.group !== first.group) ?? work.find((m) => m !== first)
    picked = second ? [first, second] : [first]
  } else {
    const close = sorted.find((m) => m.status === 'ok')
    if (close) {
      picked = [close]
      polish = true
    }
  }
  const good = sorted.find((m) => m.status === 'good')
  const fixes = picked.map((metric) => ({ metric, coaching: coachingFor(metric) }))
  const headline =
    report.metrics.length === 0
      ? 'Not enough to go on in this clip'
      : polish
        ? 'Looking good. One thing to polish'
        : fixes.length === 2
          ? 'Two things to work on'
          : fixes.length === 1
            ? 'One thing to work on'
            : 'Everything we checked looks good'
  return { fixes, polish, strength: good ? { metric: good, text: strengthFor(good) } : null, headline }
}
