# Pickleball by Paideia Kinesis

A free web app that gives pickleball players feedback on how their whole body moves. Film yourself playing on any phone, then:

- **Play it back** at 1×, ½×, ¼× or ⅛× speed and step frame by frame.
- **Track every player**: skeletons follow up to four players; pick yourself and the others fade out.
- **Get movement feedback** grounded in fluid, whole-body motion:
  - *Flow*: does each swing build speed in one continuous wave, and do you glide between shots?
  - *Power from the ground up*: do the hips lead the trunk and the trunk lead the arm, do your legs load and drive, does your head stay over your feet, does your trunk stay tall, does the hip extend when you push off?
  - *Posture* (side view): knee bend, hip hinge and head stacked over the trunk when ready.
  - *Base and feet* (front or behind view): stance width and knees tracking over the feet.
  - *Recovery*: how quickly you get back to ready after a shot.
- **Map the court**: tap four court corners once and see your path on a top-down court, distance covered, top speed and time at the kitchen line.
- **Draw** lines, angles (with degrees) and circles over the video.

Everything runs in the browser. Videos are never uploaded. Body tracking uses Google's free [MediaPipe Pose Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker) model (Apache 2.0), served from this site.

On iPhone, open the site in Safari and use **Share → Add to Home Screen** to install it like an app.

## How the analysis works

| File | What it does |
| --- | --- |
| `src/lib/pose.ts` | Runs MediaPipe on every frame (30 per second, first 30 seconds), finding up to four people. |
| `src/lib/tracks.ts` | Links people across frames into players and guesses which one filmed themselves. |
| `src/lib/body.ts` | Cleans up landmarks (fills gaps, smooths jitter) and shared geometry. |
| `src/lib/movement.ts` | Finds shots from paddle-hand speed, detects camera angle and paddle hand, builds the shared context and runs the checks. |
| `src/lib/checks.ts` | The movement checks. Each is a small function that returns metrics with plain-language feedback. Add new checks here. |
| `src/lib/court.ts` | Court homography from four tapped points, zones and movement stats. |

All measurements are 2D estimates from a single camera, scaled by the player's torso length so camera distance doesn't matter.

## Run it locally

```bash
npm install
npm run dev
```

Then open the address it prints. `npm test` runs the unit tests and `npm run build` makes a production build in `dist/`.

## Deploy

Pushes to `main` build and deploy to GitHub Pages through `.github/workflows/deploy.yml`. Pull requests run lint, tests and build only.

## Roadmap

1. Movement feedback, player tracking and court mapping with open-source parts (this release)
2. Ball tracking (TrackNetV3 or VballNet, MIT) and paddle/player detection (RTMDet + ByteTrack), run in the browser with ONNX Runtime Web
3. Deeper movement checks from the movement-principles research, and automatic court line detection
4. Accounts, clip history, side-by-side comparison
5. Native iPhone app, and more sports under the Paideia Kinesis brand

The earlier golf swing version lives in this repository's history (commit `c06b523` on `main`).
