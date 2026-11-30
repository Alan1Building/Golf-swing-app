# Full sessions in the cloud

Drop in a whole recording (an hour or two, phone propped up by the court) and get back every game, rally and shot, with the dead time cut and the 3D body tracking already done for each rally. Nobody trims anything by hand.

All of this is our own code. The only outside services are rented machines (Modal) and file storage (Cloudflare R2), and both can be swapped: `python cloud/server.py` runs the same service on any one machine.

## How it works

```
 app (browser)                          cloud
 ─────────────                          ─────
 long video added ──► "Split it?" card
 Upload and split ──► 16 MB parts ────► R2 (straight from the browser, resumable)
                       complete ──────► API starts a job
                                        1. read the video, pull out the sound
                                        2. quick look: light pose model, 5 fps, whole video, 5-min chunks in parallel
                                        3. plan (Node, the app's own code): paddle pops + movement → windows of possible play
                                        4. close look: heavy 3D pose model, 30 fps, only those windows, 60 s pieces in parallel
                                        5. finish (Node): rallies and shots (highlights.ts rules), games (long breaks)
 polls every 8 s ◄──────────────────── status; web push notice when done; original video deleted
 rallies become clips, grouped by game, analysis already done
```

| File | What it does |
| --- | --- |
| `src/lib/session.ts` | The decisions: where play might be (quick look + pops), cutting work into pieces, rallies per window, games, packing frames. Unit tested in `session.test.ts`. |
| `cloud/splice.ts` | Node entry for steps 3 and 5. `npm run build:cloud` bundles it with `src/lib` into `cloud/dist/splice.mjs`. |
| `cloud/pose_worker.py` | Decodes a stretch of video with ffmpeg and runs MediaPipe Pose Landmarker on it, in the app's frame format (with 3D skeleton and clothing colours for the close look). |
| `cloud/pipeline.py` | Runs steps 1 to 5 with any "map" (local processes, or Modal machines). `python cloud/pipeline.py video.mp4 --out work/` runs it on this machine. |
| `cloud/server.py` | The web API: resumable uploads, status, notices, results, delete. R2 or a local folder. |
| `cloud/modal_app.py` | The cloud deployment on Modal. |
| `cloud/notify.mjs` | Web push notices with Node's own crypto (RFC 8291 and 8292), no packages. |
| `cloud/setup_r2.py` | One-time bucket setup: CORS for the app, and clean-up rules. |
| `src/ui/cloud.ts`, `CloudProvider.tsx`, `CloudCard.tsx` | The app side: offer, upload and resume, status, notices, bringing rallies in. |
| `public/sw.js` | Shows the "your session is ready" notice. |

Everything is under permissive licences: MediaPipe (Apache 2.0), FastAPI (MIT), boto3 (Apache 2.0), numpy (BSD). ffmpeg runs as a separate program, not linked in.

## Cost

Measured here: the heavy model takes about 0.08 s of one CPU core per frame, the light one about 0.03 s.

For a 2-hour session with about 40 minutes of real play:

| Step | Core time |
| --- | --- |
| Quick look (2 h at 5 fps, light model, plus decoding) | about 0.6 core-hours |
| Close look (about 50 min with padding, 30 fps, heavy model) | about 2 core-hours |

At Modal's $0.0000131 per core-second plus memory, that's roughly **$0.15 to $0.25 per 2-hour session**. Modal's free plan includes $30 of compute a month, which is about 150 sessions. Spread over up to 40 machines, a 2-hour session takes roughly 10 to 20 minutes from upload to done.

R2: originals are deleted right after processing and results are a few tens of MB per session, so the 10 GB free tier covers it for a long while. Downloads from R2 are free.

## Setting it up (one time)

You need a Modal account and a Cloudflare account. Both have free tiers.

1. **R2 bucket.** In Cloudflare: R2 → Create bucket (for example `pk-sessions`). Then R2 → Manage API tokens → create a token with *Object Read & Write* on that bucket. Note the account id, access key id and secret.
2. **Bucket rules.** On any machine with Python and boto3:
   ```bash
   R2_ACCOUNT_ID=… R2_ACCESS_KEY_ID=… R2_SECRET_ACCESS_KEY=… R2_BUCKET=pk-sessions \
     python cloud/setup_r2.py https://alan1building.github.io http://localhost:5173
   ```
3. **Notice keys.** `node cloud/notify.mjs --keys` prints a VAPID key pair.
4. **Modal secrets** (Modal dashboard → Secrets, or `modal secret create`):
   - `pk-r2`: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`
   - `pk-push`: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (a `mailto:` address for push services to reach us), and optionally `ACCESS_CODE` (while testing, only people with the code can upload; they open the app once with `?code=…`) and `ALLOWED_ORIGINS`.
5. **Deploy:** `pip install modal && modal setup`, then `npm run build:cloud && modal deploy cloud/modal_app.py`. Modal prints the API address (`https://…modal.run`).
6. **Point the app at it:** GitHub repo → Settings → Secrets and variables → Actions → Variables → `CLOUD_URL` = that address. The next deploy shows the cloud split. To try it before that, open the app once with `?cloud=<address>`.

## Running it on one machine

```bash
pip install mediapipe numpy "fastapi[standard]"
npm run build:cloud
python cloud/server.py --models <folder with pose_landmarker_lite.task and pose_landmarker_heavy.task>
# then open the app with ?cloud=http://localhost:8787/
```

## Privacy

- A session id is a long random token and the only key to that session. There are no accounts yet.
- The original video is deleted as soon as it's split. Bucket rules delete anything a failed job left behind after 3 days, and results after 30 days.
- The app's "Delete" for a session calls `DELETE /sessions/<id>`, which removes everything at once.

## Limits and next steps

- **Far-side players** are often missed by the pose model (they're small in the frame), so their swings don't count toward finding rallies. Pops from the sound make up for much of it. A crop-and-zoom pass on the far court is the planned fix.
- **Games** are split at long breaks (a minute or more, or three times the usual pause between points). Spotting the switch of ends from players' clothing colours is the next step to make it exact.
- **Tested** on a 6-minute session built from the 30-second doubles test clips with still footage between, not yet on a real 2-hour recording. A real phone-down session would be the best next test.
- **Highlights** (best rallies, longest exchanges, hardest shots) build on the shots and rallies here; that's the next step after this one.
- The video has to stay on the device that uploaded it, because rallies play from the local file. A small rallies-only copy made in the cloud would let any device play them.
