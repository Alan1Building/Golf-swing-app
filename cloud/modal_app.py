"""
The full-session service on Modal (modal.com): the API from server.py, plus
the pipeline with its pose work spread over many machines at once.

Deploy (see cloud/README.md for the one-time setup):

    npm run build:cloud
    modal deploy cloud/modal_app.py

Costs are per second of machine time, and nothing runs (or costs) while
nobody is uploading. Videos and results live in Cloudflare R2.
"""
from __future__ import annotations

import os
from pathlib import Path

import modal

HERE = Path(__file__).resolve().parent
MODELS = "/models"
MODEL_URL = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_{m}/float16/latest/pose_landmarker_{m}.task"

image = (
    modal.Image.debian_slim(python_version="3.12")
    # ffmpeg decodes the video; the GL libraries are needed by MediaPipe even on CPU; Node runs the app's own rally code.
    .apt_install("ffmpeg", "libegl1", "libgles2", "libgl1", "nodejs", "curl")
    .pip_install("mediapipe==1.2.3", "numpy<3", "boto3", "fastapi[standard]")
    .run_commands(*[f"mkdir -p {MODELS} && curl -fsSL -o {MODELS}/pose_landmarker_{m}.task {MODEL_URL.format(m=m)}" for m in ("lite", "heavy")])
    .env({"PK_MODELS": MODELS, "PK_SPLICE": "/root/cloud/dist/splice.mjs", "GLOG_minloglevel": "2"})
    .add_local_dir(HERE, "/root/cloud", ignore=["__pycache__", "*.pyc", "models", "work*"])
)

app = modal.App("pk-sessions", image=image)
secrets = [modal.Secret.from_name("pk-r2"), modal.Secret.from_name("pk-push")]
jobs = modal.Dict.from_name("pk-session-jobs", create_if_missing=True)

# Pose runs on one core per piece (MediaPipe uses about one), so many small machines beat one big one.
POSE = dict(cpu=1.0, memory=2048, timeout=45 * 60, retries=2, max_containers=40)


def _path():
    import sys

    sys.path.insert(0, "/root/cloud")


@app.function(**POSE)
def scan_piece(video: str, start: float, end: float, models: str) -> list[dict]:
    _path()
    import pipeline

    return pipeline.scan_job(video, start, end, models)


@app.function(**POSE)
def close_piece(video: str, start: float, end: float, models: str) -> list[dict]:
    _path()
    import pipeline

    return pipeline.close_job(video, start, end, models)


def _mapper(fn, args):
    remote = {"scan_job": scan_piece, "close_job": close_piece}[fn.__name__]
    return remote.starmap(args, order_outputs=True)


@app.function(secrets=secrets, cpu=2.0, memory=4096, timeout=4 * 3600, ephemeral_disk=20 * 1024)
def process_session(sid: str):
    _path()
    import server

    storage = server.R2Storage.from_env()
    # Every machine reads the video straight from storage over a signed link, fetching only the parts it needs.
    video = storage.read_url(server.source_key(sid), "")
    server.process(sid, video, storage, jobs, _mapper, Path("/tmp/work"))


@app.function(secrets=secrets, cpu=0.25, memory=512, scaledown_window=300)
@modal.concurrent(max_inputs=50)
@modal.asgi_app()
def api():
    _path()
    import server

    origins = os.environ.get("ALLOWED_ORIGINS", "https://alan1building.github.io,http://localhost:5173,http://localhost:4173").split(",")
    return server.make_app(server.R2Storage.from_env(), jobs, lambda sid: process_session.spawn(sid), origins)
