# Pickleball by Paideia Kinesis

A free web app that gives pickleball players feedback on how their whole body moves. Film yourself playing on any phone, then:

- **Compare side by side**: one, two or four video panes with synced playback, so you can put two camera angles, or yourself now and yourself last month, next to each other. Each pane has its own trim, overlays and analysis.
- **Cut your clips**: drag the in and out handles on each pane's filmstrip, split at the playhead, or save a trim as a new clip. Nothing is re-encoded, so cuts are instant.
- **Keep a clip library**: clips, trims and analysis are saved on your device (IndexedDB) so earlier sessions are there next time. Nothing is uploaded.
- **Play it back** at 1×, ½×, ¼× or ⅛× speed and step frame by frame.
- **Track every player**: skeletons follow up to four players; pick yourself and the others fade out.
- **Get movement feedback** grounded in fluid, whole-body motion:
  - *Flow*: one continuous swing, smooth movement between shots, finishing the turn, compact soft shots.
  - *Power from the ground up*: hips lead then chest then arm, chest turning past the hips, the body (not the arm) powering drives, the free arm leading, turning rather than side-bending, leg drive, a quiet head over the feet, pushing off the ball of the foot and from the hip.
  - *Posture* (side view): soft knees, bending through the legs rather than the waist, weight toward the front of the feet, leaning forward as one line, head stacked over the shoulders, relaxed shoulders.
  - *Base and feet* (front or behind view): stance width, knees over toes, a level shuffle.
  - *Recovery*: how quickly you get back to ready after a shot.
- **Jump to every shot**: the Shots tools list every shot by anyone on court, grouped into rallies. Tap a shot to jump to it, press **N** / **P** (or the skip buttons) for the next or previous shot, or turn on **Rallies** to play the points and skip the dead time between them. Rallies show as gold bands under the filmstrip.
- **Map the court**: the app finds the court lines by itself and shows your path on a top-down court, distance covered, top speed and time at the kitchen line. When it isn't sure it asks you to check, and you can always tap the four corners instead.
- **Draw** lines, angles (with degrees) and circles over the video.

Everything runs in the browser. Videos are never uploaded. Body tracking uses Google's free [MediaPipe Pose Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker) heavy model (Apache 2.0), which finds each body's joints in 3D, served from this site.

On iPhone, open the site in Safari and use **Share → Add to Home Screen** to install it like an app.

## How the analysis works

| File | What it does |
| --- | --- |
| `src/lib/pose.ts` | Runs MediaPipe's heavy pose model on every frame (30 per second, first 30 seconds), finding up to four people, each as points on the picture and as a 3D skeleton. |
| `src/lib/tracks.ts` | Links people across frames into players and guesses which one filmed themselves. |
| `src/lib/body.ts` | Cleans up landmarks (fills gaps, smooths jitter) and shared geometry. |
| `src/lib/body3d.ts` | The 3D skeleton: cleans it up the same way, puts back left and right when the tracker swaps them, and measures turns, side bends and joint angles that hold from any camera angle. |
| `src/lib/movement.ts` | Finds shots from paddle-hand speed, detects camera angle and paddle hand, builds the shared context and runs the checks. |
| `docs/movement-principles.md` | The movement principles and measurement rules the checks implement. |
| `src/lib/checks/` | The movement checks, grouped by file (strokes, posture, feet, flow). Each is a small function that returns metrics with plain-language feedback; `index.ts` lists them and explains the gating rules. Add new checks here. |
| `src/lib/court.ts` | Court homography from four tapped points, zones and movement stats. |
| `src/lib/courtDetect.ts` | Finds the court with no trained model: picks out thin white line pixels (dropping net mesh, fences and leaves), finds straight lines, tries each pair of lines as each pair of court lines, keeps the guess whose court lines land on painted lines, and polishes it. Pools frames from a still camera and checks that frames agree. |
| `src/lib/highlights.ts` | Shot highlights: swings by every tracked player, paddle pops heard in the video's sound (which also cover past the tracked part), rallies, and the dead time between them. |

## How the screens are built

| File | What it does |
| --- | --- |
| `src/ui/model.ts` | Workspace state: sources, clips (trimmed ranges of a source), the four panes, layout and playback settings. |
| `src/ui/WorkspaceProvider.tsx` | Owns the state, keeps linked panes in step during playback, loops inside each trim, and saves the library. |
| `src/ui/analysis.ts` | Runs body tracking per clip on a hidden video (one clip at a time), then finds the court and listens for shots, and derives players, report, court data and highlights for the panes and panels. |
| `src/ui/scan.ts` | Grabs still frames for court finding and decodes a video's sound for paddle pops. |
| `src/ui/library.ts` | Saves clips, video files and analysis on the device with IndexedDB. |
| `src/ui/VideoPane.tsx`, `TrimBar.tsx` | One video pane: overlays, drawing, court taps, and the filmstrip trim bar. |
| `src/ui/ToolsPanel.tsx`, `LibraryPanel.tsx`, `SummaryBar.tsx` | Left tools (trim, analyze, shots, court, draw), right clip library, bottom summary with side-by-side compare. |
| `src/ui/StageArt.tsx`, `PanelArt.tsx`, `src/index.css` | The look: layered indigo gradients with soft eased glows, pearl and gold-leaf controls, and a night sky of silk ribbons, gold arcs and stars behind the panes, with a pickleball paddle, a hoop and a golf flag. A small tiling grain image (`src/assets/grain.png`) dithers the dark gradients so they don't band. |
| `src/ui/Guide.tsx`, `guide.ts` | The guided first run: welcome, how to film, adding a clip, then a spotlight tour of the workspace that follows the first analysis live. Opens on a first visit (`?noguide` turns it off, `?guide` forces it) and from **Guide** in the top bar. |
| `src/ui/stagePlaces.ts` | Places the sports art around the empty panes' words at any window size, measured from the real panes. |
| `src/assets/brand/`, `src/assets/fonts/` | The Paideia Kinesis wordmark (porcelain chrome SVGs, one-line and stacked) and the self-hosted Messapia headline font. Body text is Hanken Grotesk Light, bundled from `@fontsource-variable/hanken-grotesk`. All fonts are under the SIL Open Font License; the licence sits beside each font. |

All measurements are estimates from a single camera. Turns and side bends come from the 3D skeleton, so they work from any angle; distances on the picture are scaled by the player's torso length so camera distance doesn't matter.

## Run it locally

```bash
npm install
npm run dev
```

Then open the address it prints. `npm test` runs the unit tests and `npm run build` makes a production build in `dist/`. Before `dev` and `build`, `scripts/fetch-models.mjs` downloads the heavy pose model, too big for the repository, into `public/models/` (from this repository's `models-v1` release, or Google's copy) and checks them.

## Deploy

Pushes to `main` build and deploy to GitHub Pages through `.github/workflows/deploy.yml`. Pull requests run lint, tests and build only.

## Roadmap

1. Movement feedback, player tracking and court mapping with open-source parts (this release)
2. Ball tracking (TrackNetV3 or VballNet, MIT) and paddle/player detection (RTMDet + ByteTrack), run in the browser with ONNX Runtime Web
3. Deeper movement checks from the movement-principles research, and following the court when the camera pans or zooms
4. Accounts, clip history, side-by-side comparison
5. Native iPhone app, and more sports under the Paideia Kinesis brand

The earlier golf swing version lives in this repository's history (commit `c06b523` on `main`).
