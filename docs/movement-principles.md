# Movement principles for form analysis

This is the reference behind the app's movement checks. It turns ideas from several schools of movement coaching, all focused on whole-body motion, into things a phone-video pose tracker can measure. The tracker gives each body both as points on the picture and as a 3D skeleton. The schools include fascial-chain thinking, gait-based training and martial-arts stance work. All wording here and in the app is our own; no school's coined terms are used.

The full research, with sources and evidence notes, lives in the project doc "Movement principles for form analysis". The code is in `src/lib/checks/`, and each rule below says which metric id implements it.

## The principles in short

- **Ground up.** Power builds from the feet through the hips, trunk and arm to the paddle, like a whip. The hips start the turn while the chest is still back.
- **Hips and chest turn at different times.** The chest winds further than the hips in the backswing, which stretches the trunk across the body. The twist comes from the hips and upper back, not the lower back.
- **Judge rotation by shot type.** Drives, serves and overheads should turn fully. Dinks, resets and blocks should stay compact.
- **Share the bend.** In a crouch, the hips and knees bend together and the trunk tilts about as much as the shins. Don't fold at the waist.
- **Balance over the front of the foot.** Weight sits a little forward of mid-foot, ready to move.
- **Knees follow the toes.** Under load, the knee stays in line with the hip and foot. This is the best-supported check.
- **Lean as one line.** When ready or starting to move, tilt forward from the ankles with ankles, hips and shoulders in line.
- **Push from the hip and the ball of the foot.** When pushing off, the thigh reaches behind the body while the trunk stays steady, and the heel lifts.
- **Stay stacked and quiet.** The head stays over the shoulders, the shoulders stay relaxed, and the head stays quiet through contact.
- **Whole-body bow.** As you load into a shot, the body draws into one long, gently curved line from the heels through the hips and spine to the crown of the head, like a bow being drawn. The shins and trunk lean forward together, the hips sit back over the feet, and the head rides on the end of the spine. The spring is stored along the whole back of the body, not in one joint.
- **Lifted inner ankle.** When a leg takes weight, the inner ankle stays high over the heel rather than rolling in and down. The foot stays springy: the outside of the foot and the big toe both stay in touch with the court.
- **Feet point the way you face.** When set, the feet point roughly where the hips face, turned out only a little, and both alike, so each push goes straight through the foot.
- **Level hips on one leg.** Every step spends a moment on one leg. The hips stay level over the standing leg instead of dropping toward the lifted one.
- **Flow.** Each swing builds speed in one continuous wave, the turn carries on through the ball, and movement between shots glides rather than jerks.

## Measurement rules

L is torso length (mid-shoulder to mid-hip). Ranges are starting points to tune on real footage. Only the knee-tracking numbers come from published data.

| Rule | Metric id | View | Moment | Measurement | Good | Okay |
| --- | --- | --- | --- | --- | --- | --- |
| Bend through legs, not waist | `legs-not-waist` | Side | Ready | Trunk angle minus shin angle, both vs vertical | ≤ 10° | ≤ 20° |
| Soft ready knees | `knee-bend` | Side | Ready | Hip-knee-ankle angle | 130–160° | 120–170° |
| Weight forward on the feet | `weight-forward` | Side | Ready | Balance point (60% mid-hip, 40% mid-shoulder) along heel-to-toe, 0 to 1 | 0.45–0.7 | 0.3–0.8 |
| Lean as one line | `lean-line` | Side | Ready | Mid-ankle to mid-shoulder angle forward of vertical; hip offset from that line ÷ leg length | 5–15°, offset ≤ 0.1 | offset ≤ 0.2 |
| Knees over toes | `knee-tracking` | Front/behind | Loading before shots, push-offs | Frontal knee angle (inward only); knee spacing vs straight-leg spacing | ≤ 8° | ≤ 15° |
| Stance width | `stance-width` | Front/behind | Ready | Ankle spacing ÷ shoulder spacing | 1.2–1.8 | 1.0–2.2 |
| Push off the ball of the foot | `big-toe-push` | Side | Moving, push-off | Heel height above toe ÷ foot length | ≥ 0.15 | ≥ 0.05 |
| Push with the hip | `hip-extension` | Side | Push-off | Thigh angle behind vertical; trunk tipping back vs ready | ≥ 10°, trunk change ≤ 5° | ≥ 5° |
| Ground-up order | `sequence` | Any (3D) | Power shots, loading to contact | Peak turning speed of hips, then shoulders, then peak paddle-hand speed | In order | Hips and shoulders together |
| Chest turns past hips | `chest-past-hips` | Any (3D) | Power shots, half second before contact | Most the shoulder line turns past the hip line in the backswing direction, measured from how they sit when ready | ≥ 15° | ≥ 5° |
| Free arm leads | `free-arm` | Front/behind | Forehand power shots | Free wrist out in front when loading, then pulled toward the body by contact | Both | One |
| Turn, don't side-bend | `side-bend` | Any (3D) | Power contact | Mid-hip to mid-shoulder angle vs vertical, across the body: from the picture when square-on, from the 3D skeleton otherwise | ≤ 15° | ≤ 25° |
| Body powers the drive | `body-powers` | Any (3D) | Power contact | Shoulder line turned back to square or past it | Past square | Near square |
| Finish the turn | `finish-turn` | Any (3D) | 100–200 ms after power contact | Shoulders keep turning; paddle hand crosses the midline; hips move through | All three | Two |
| Soft shots stay compact | `soft-compact` | Any (3D) | Soft shots | Shoulder turn range around contact | < 35° on most | |
| Quiet head | `quiet-head` | Front/behind | ±150 ms around contact | Nose travel ÷ L, sideways and up-down | ≤ 0.10 | ≤ 0.20 |
| Head stacked | `head-stack` | Side | Ready | (Ear x − shoulder x) ÷ L, forward positive | ≤ 0.15 | ≤ 0.25 |
| Level shuffle | `level-shuffle` | Front/behind | Moving sideways | Mid-hip bounce ÷ L; ankles crossing | ≤ 0.08, no cross | ≤ 0.15 |
| Whole-body bow | `whole-body-bow` | Side (whole clip) | Loading, 0.35 s to 0.05 s before contact (ready frames if there are no shots) | Per frame, three parts: trunk leans forward ≥ 10°; trunk and shin lean within 12° of each other; neck lean (shoulders to ears) between 30° more upright and 22° more forward than the trunk (ear points sit a little ahead of the shoulder joints even on a well-carried head). A frame is a whole bow when at least 2.5 of 3 parts hold | Whole bow on ≥ 60% of loading frames | ≥ 35% |
| Lifted inner ankle | `inner-ankle` | Front/behind, player's torso ≥ 12% of picture height | Loading before shots, push-offs | On planted feet, how far the ankle point sits inside the heel point, toward the other foot, ÷ L | ≤ 0.03 | ≤ 0.06 |
| Feet pointing ahead (not switched on yet) | `foot-angle` | Any (3D) | Ready | Heel-to-toe direction against the way the hips face, on the 3D skeleton, average of both feet; difference between feet | 3° in to 18° out, feet within 15° of each other | 8° in to 28° out, within 25° |
| Level hips on one leg | `level-hips` | Any (3D) | Frames where one ankle rises ≥ 6 cm above where it usually rests while the other stays down (at least 12) | Hip line tilt toward the lifted leg, against the player's own tilt with both feet down, on the 3D skeleton with "up" taken from feet to hips | ≤ 5° | ≤ 9° |
| Relaxed shoulders | `relaxed-shoulders` | Front/behind | Ready, contact | Ear-to-shoulder height vs the player's most relaxed moments | ≤ 10% shrink | ≤ 20% |

The bow, inner ankle, foot angle and level hips rules were added later from the same schools' foot and posture work; the code is in `src/lib/checks/ground.ts`.

The app also has these checks from before the research: one continuous swing (`swing-flow`), smooth movement between shots (`movement-flow`), head over the feet at contact (`balance`), legs in power shots (`leg-drive`) and back to ready after a shot (`recovery`).

## How the rules are applied

- **3D skeleton.** Turns of the hips and shoulders, and side bends away from square-on, are measured on the 3D skeleton, so the rules marked "Any (3D)" work from any camera angle. Depth from one camera is good for turns and poor for leaning toward or away from the camera, so the posture rules still read the picture side-on. Analyses saved before 3D tracking fall back to the old flat measures.
- **Camera view.** Front/behind rules run only for that view, side rules only side-on. Each rule uses only the frames where the body is within about 30° of that angle.
- **Shot type.** Rotation rules look only at power shots. Soft shots are checked for staying compact instead.
- **Braking.** Ready-position frames skip the 0.3 s after the player stops running, because braking pulls the weight back.
- **Smooth feet.** Heel and toe points are smoothed over 5 frames. Foot rules only count feet seen side-on.
- **Body lines.** Shoulder and hip line angles are compared modulo 180°, so a left/right swap by the tracker doesn't look like a half turn.
- **Frame rate.** At 30 frames per second, sequencing is scored by order only, not exact timing.
- **Compare to the player.** Where possible, a measurement is compared with the player's own ready position or most relaxed moments rather than fixed angles, because bodies differ.

## The feet and the bow: what a camera can and can't see

The pose model gives each foot three points: the ankle, the heel and the tip of the foot near the second toe. There is no big toe, little toe or arch point, so some foot ideas can only be read through stand-ins.

| Idea | What we measure | How to film it | Limits |
| --- | --- | --- | --- |
| Whole-body bow | Lean of shins, trunk and neck as one line (`whole-body-bow`) | Side-on, whole body in frame | The flat picture only; the 3D skeleton's forward lean was unreliable in testing. Clips filmed from behind are skipped even when the player turns sideways, because from above and at a slant the leans read wrong (we saw shins read 40° the wrong way). A camera at about hip height works best |
| Inner ankle high, no rolling in | Ankle point against the heel point (`inner-ankle`) | Front or behind, close enough that the whole body fills at least 40% of the picture's height. Steady, well lit | Reads the ankle over the heel, not the arch itself. Players far down the court are skipped, because heel and ankle are a few pixels apart there. Shoes hide the foot's shape |
| Foot angle | Heel-to-toe direction on the 3D skeleton (`foot-angle`), written but switched off | Likely a low camera close to the feet; still to be tested | On our test clips (behind the baseline, and side-on at a distance) the 3D foot angles were off from what the video shows by 15° to 40°, even when steady, so the app doesn't report them yet and the session page says why |
| Hips level on one leg | Hip line tilt on the 3D skeleton when one foot is up (`level-hips`) | Any angle, feet in view | Needs moments clearly on one leg; a quick step gives only a few frames |
| Weight on the outside of the foot, big toe down, heel light | Not measured directly | Needs pressure insoles or a force plate | The nearest reads are weight along the foot (`weight-forward`), heel lift on push-off (`big-toe-push`) and the ankle read above |
| Arch height | Not measured | Needs a close, low, barefoot camera | Shoes and distance hide it |

## Not measurable from one camera

Pelvic tilt, spinal curvature, lower versus upper back rotation, arch height, pressure across the foot, fascial tension and breathing mechanics can't be seen reliably from one phone camera, even with the 3D skeleton, so there are no rules for them.

## How strong the evidence is

| Topic | Agreement | Evidence |
| --- | --- | --- |
| Knees track over toes | All agree | Strong (prospective injury study, validated 2D method) |
| Ground-up sequencing | All agree | Moderate; strict order isn't universal in pros |
| Twist from hips and upper back | All agree | Moderate |
| Hips and knees share the bend | All agree no extreme is right | Moderate |
| Hips and chest turning at different times | All agree | Moderate (golf and tennis correlations) |
| Lean from the ankles, weight forward | Broad agreement; braking is the exception | Basics supported |
| Head forward posture | Agree it's poor | Linked with neck pain, not shown to cause it |
| Where pressure sits on the foot | Schools conflict | Opinion only |
| Feet straight vs turned out | Schools conflict | Depends on hip structure; our range allows a little turn-out |
| Inner ankle rolling in under load | Broad agreement it's poor for pushing | Rearfoot and knee rolling in are linked in landing studies; the ankle-over-heel read is our own stand-in |
| Hips level on one leg | Broad agreement | Well described in gait research; ranges are starting guesses |
| Loading as one long line | Shared by several schools in different words | Opinion and coaching experience; no published ranges |
| Force passing along fascial lines | Claimed by some schools | Lines are continuous in anatomy; force transfer in athletes is unproven |

App feedback describes what a player should feel and do in performance terms. It makes no injury or pain claims.

## How feedback is shown

The session page also has a "From the feet up" block that reads the feet and the bow together (`groundRead` in `src/lib/sessionSummary.ts`). Each read is something to act on: what needs work comes first, with what to do and a short drill (steps plus what it should feel like); what's going well says what to keep doing; and any read the footage couldn't show is listed with how to film it next time. Drills live in `DRILLS` in `src/lib/coaching.ts`, and focus cards show the same drill. Highlight reels score a fourth part, rooted, from the same reads at each shot's loading moment: the bow when side-on, the ankles from the front or behind (`rootedScore`, used in `src/lib/reel.ts`).

A session leads with one or two fixes, not every measure. `src/lib/coaching.ts` picks them: measures marked "work on", most important first (the order in `PRIORITY`), with the second fix from a different group where possible so the two don't repeat each other. When nothing needs work, the top "close" measure becomes a single polish tip. One measure that is going well is shown as something to keep. Every check has coaching copy there: a short instruction, what to do or feel, and why it helps, in everyday words with no numbers. The full report, one tap away, keeps every measure with its target and value.
