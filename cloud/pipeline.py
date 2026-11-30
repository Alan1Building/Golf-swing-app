"""
The full-session pipeline: one long video in, games, rallies and shots out.

    python cloud/pipeline.py session.mp4 --out work/ [--workers 4]

runs everything on this machine (handy for testing, or for running on a
machine of our own). cloud/modal_app.py runs the same steps in the cloud and
spreads the pose work over many machines.

Steps (see src/lib/session.ts for the reasoning):
1. probe the video and pull out its sound;
2. quick look: light pose model, 5 frames a second, whole video, in chunks;
3. plan (Node, the app's own code): pops from the sound, live windows, pieces;
4. close look: heavy pose model, 30 frames a second, only the live pieces;
5. finish (Node): rallies, shots and games -> out/session.json + out/rallies/<n>.json
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from typing import Callable, Iterable

sys.path.insert(0, str(Path(__file__).resolve().parent))
import pose_worker  # noqa: E402

HERE = Path(__file__).resolve().parent
SCAN_FPS = 5  # keep in step with SCAN_FPS in src/lib/session.ts
CLOSE_FPS = 30  # ANALYSIS_FPS in src/lib/pose.ts
SCAN_CHUNK = 300  # seconds of quick look per job
MODELS = Path(os.environ.get("PK_MODELS", HERE / "models"))
SPLICE = Path(os.environ.get("PK_SPLICE", HERE / "dist" / "splice.mjs"))

Progress = Callable[[str, float, str], None]
# Runs a function over a list of argument tuples, in parallel if it can, returning results in order.
Mapper = Callable[[Callable, list[tuple]], Iterable]


def scan_job(video: str, start: float, end: float, models: str) -> list[dict]:
    return pose_worker.track(video, start, end, SCAN_FPS, f"{models}/pose_landmarker_lite.task", close=False)


def close_job(video: str, start: float, end: float, models: str) -> list[dict]:
    return pose_worker.track(video, start, end, CLOSE_FPS, f"{models}/pose_landmarker_heavy.task", close=True)


def node(cmd: str, work: Path) -> str:
    r = subprocess.run(["node", "--max-old-space-size=3072", str(SPLICE), cmd, str(work)], capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"splice {cmd} failed: {r.stderr.strip()[-2000:]}")
    return r.stdout.strip()


def local_mapper(workers: int) -> Mapper:
    def run(fn, args):
        with ProcessPoolExecutor(max_workers=workers) as pool:
            yield from pool.map(fn, *zip(*args)) if args else iter(())
    return run


def run(video: str, work: Path, mapper: Mapper, name: str | None = None, models: Path = MODELS, progress: Progress | None = None) -> dict:
    """Runs every step; returns the session summary. `video` may be a path or an https URL."""
    say = progress or (lambda stage, p, msg: print(f"[{stage} {p:4.0%}] {msg}", flush=True))
    work.mkdir(parents=True, exist_ok=True)
    (work / "pieces").mkdir(exist_ok=True)
    t0 = time.time()

    say("reading", 0.0, "Reading the video")
    info = pose_worker.probe(video)
    has_audio = info.has_audio and pose_worker.audio(video, str(work / "audio.f32"))
    source = {"name": name or Path(video.split("?")[0]).name, "duration": info.duration, "aspect": info.aspect, "hasAudio": has_audio}
    (work / "source.json").write_text(json.dumps(source))
    say("reading", 0.05, f"{info.duration / 60:.1f} min, {info.width}x{info.height}, {'with' if has_audio else 'no'} sound")

    chunks = [(video, s, min(info.duration, s + SCAN_CHUNK), str(models)) for s in range(0, int(info.duration + 0.999), SCAN_CHUNK)]
    scan: list[dict] = []
    for i, frames in enumerate(mapper(scan_job, chunks)):
        scan += frames
        say("scanning", 0.05 + 0.25 * (i + 1) / len(chunks), f"Quick look {i + 1} of {len(chunks)}")
    (work / "scan.json").write_text(json.dumps(scan, separators=(",", ":")))

    say("planning", 0.3, node("plan", work))
    plan = json.loads((work / "plan.json").read_text())
    pieces = [(video, p["start"], p["end"], str(models)) for p in plan["pieces"]]
    say("tracking", 0.3, f"Close look on {len(pieces)} pieces")
    for i, frames in enumerate(mapper(close_job, pieces)):
        (work / "pieces" / f"{i}.json").write_text(json.dumps(frames, separators=(",", ":")))
        say("tracking", 0.3 + 0.65 * (i + 1) / max(1, len(pieces)), f"Close look {i + 1} of {len(pieces)}")

    say("splitting", 0.96, node("finish", work))
    session = json.loads((work / "out" / "session.json").read_text())
    say("done", 1.0, f"Done in {time.time() - t0:.0f} s")
    return session


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("video")
    ap.add_argument("--out", required=True, type=Path)
    ap.add_argument("--workers", type=int, default=os.cpu_count() or 2)
    ap.add_argument("--models", type=Path, default=MODELS)
    a = ap.parse_args()
    if not SPLICE.exists():
        sys.exit(f"{SPLICE} is missing: run `npm run build:cloud` first")
    if shutil.which("ffmpeg") is None:
        sys.exit("ffmpeg is needed")
    s = run(a.video, a.out, local_mapper(a.workers), models=a.models)
    for g in s["games"]:
        print(f"Game {g['n']}: {len(g['rallies'])} rallies, {g['start'] / 60:.1f}-{g['end'] / 60:.1f} min")


if __name__ == "__main__":
    main()
