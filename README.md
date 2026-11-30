# Golf Swing App

A free web app for analyzing a golf swing. Film or upload a swing on any phone or computer, then:

- **Play it back** at 1×, ½×, ¼× or ⅛× speed and step frame by frame.
- **Draw** lines, angles (with degrees) and circles over the video.
- **Track your body**: a skeleton follows your joints through the swing, with the path of your hands traced.

Everything runs in the browser. Videos are never uploaded. Body tracking uses Google's free [MediaPipe Pose Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker) model (Apache 2.0), served from this site.

On iPhone, open the site in Safari and use **Share → Add to Home Screen** to install it like an app.

## Run it locally

```bash
npm install
npm run dev
```

Then open the address it prints. `npm run build` makes a production build in `dist/`.

## Deploy

Pushes to `main` build and deploy to GitHub Pages through `.github/workflows/deploy.yml`. Pull requests run lint and build only.

## Roadmap

1. Live web prototype: player, drawing tools, body tracking (this release)
2. Swing measurements (hip and shoulder turn, spine tilt, head movement, tempo) and feedback
3. Accounts, swing history, side-by-side comparison, AI coaching tips
4. Native iPhone app
