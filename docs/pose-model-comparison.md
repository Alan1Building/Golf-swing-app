# Pose model comparison (MediaPipe full vs heavy)

Run on 2026-11-30 against three free Mixkit test clips (about 5 seconds each, 30 analysed frames per second), in headless Chromium with software graphics. On a phone with a GPU, both should be much faster; only the ratio matters here.

| Clip | Model | Time | Leg jitter (lower is better) | Hand acceleration, median (lower is smoother) |
| --- | --- | --- | --- | --- |
| Face-on adult | full | 38 s | 0.005 | 0.034 |
| Face-on adult | heavy | 97 s | 0.004 | 0.031 |
| Face-on junior (fast, blurry) | full | 36 s | 0.063 | 0.068 |
| Face-on junior (fast, blurry) | heavy | 101 s | 0.010 | 0.059 |
| Down-the-line junior | full | 33 s | 0.010 | 0.027 |
| Down-the-line junior | heavy | 89 s | 0.010 | 0.022 |

Findings:

- Both models found the golfer in every frame.
- Heavy is about 2.6× slower but steadier, especially on the fast junior swing. There, the full model glitched on the legs, and checking frames by eye showed it lost an arm early in the downswing, where heavy kept both arms correct.
- Neither model tracks the arms reliably in motion-blurred downswing frames from 30 fps stock video. Slow-motion input matters more than the choice of model.
- Key-position timing was the same within one frame for both models.

Decision on the `accuracy-model` branch: heavy is the default for offline analysis, full for the live recording guide. Users can switch to "Faster".

Not done: RTMPose and ViTPose. Their weights are hosted on download.openmmlab.com and huggingface.co, which this cloud environment blocked at the time. The plan was to run them in the browser with onnxruntime-web, as a top-down model cropped using MediaPipe's bounding box.
