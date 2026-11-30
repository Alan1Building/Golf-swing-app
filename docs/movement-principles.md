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
| Relaxed shoulders | `relaxed-shoulders` | Front/behind | Ready, contact | Ear-to-shoulder height vs the player's most relaxed moments | ≤ 10% shrink | ≤ 20% |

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

## Not measurable from one camera

Pelvic tilt, spinal curvature, lower versus upper back rotation, arch height, fascial tension and breathing mechanics can't be seen reliably from one phone camera, even with the 3D skeleton, so there are no rules for them.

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
| Feet straight vs turned out | Schools conflict | Depends on hip structure |
| Force passing along fascial lines | Claimed by some schools | Lines are continuous in anatomy; force transfer in athletes is unproven |

App feedback describes what a player should feel and do in performance terms. It makes no injury or pain claims.

## How feedback is shown

A session leads with one or two fixes, not every measure. `src/lib/coaching.ts` picks them: measures marked "work on", most important first (the order in `PRIORITY`), with the second fix from a different group where possible so the two don't repeat each other. When nothing needs work, the top "close" measure becomes a single polish tip. One measure that is going well is shown as something to keep. Every check has coaching copy there: a short instruction, what to do or feel, and why it helps, in everyday words with no numbers. The full report, one tap away, keeps every measure with its target and value.
