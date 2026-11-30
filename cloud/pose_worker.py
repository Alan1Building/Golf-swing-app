"""
Body tracking for the cloud worker: runs Google's MediaPipe Pose Landmarker
(Apache 2.0) over a stretch of a video and returns every person found in
each frame, in the app's own frame format, packed to keep files small.

The same model files the web app uses, so a rally analysed here looks exactly
like one analysed in the browser:
- the quick look uses the lite model a few times a second;
- the close look uses the heavy model at 30 frames a second, with the 3D
  skeleton and each person's clothing colours (see src/lib/appearance.ts).

Packed frame: {"t": source seconds, "p": [[x, y, z, visibility] * 33 flattened
per person], "w": same for the 3D skeleton (close look only), "l": [12 colour
numbers per person] (close look only)}. src/lib/session.ts unpacks it.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path

import numpy as np

# MediaPipe logs a lot to stderr; keep warnings and errors only.
os.environ.setdefault("GLOG_minloglevel", "2")

MAX_PEOPLE = 4
# Frames are shrunk to this height first: the pose model looks at a 256 px
# crop of each person, so more pixels only cost decoding time.
MAX_HEIGHT = 720
LOOK_WIDTH = 256


@dataclass
class VideoInfo:
    width: int
    height: int
    duration: float
    fps: float
    has_audio: bool

    @property
    def aspect(self) -> float:
        return self.width / self.height

    def scaled(self) -> tuple[int, int]:
        h = min(MAX_HEIGHT, self.height)
        w = int(round(self.width * h / self.height / 2)) * 2
        return w, h - h % 2


def probe(video: str) -> VideoInfo:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-print_format", "json", "-show_format", "-show_streams", video],
        check=True, capture_output=True, text=True,
    ).stdout
    info = json.loads(out)
    v = next(s for s in info["streams"] if s["codec_type"] == "video")
    w, h = int(v["width"]), int(v["height"])
    # Phones store portrait video as landscape plus a rotation; ffmpeg turns it upright when decoding.
    rot = 0
    for sd in v.get("side_data_list", []):
        if "rotation" in sd:
            rot = int(sd["rotation"])
    rot = int(v.get("tags", {}).get("rotate", rot))
    if abs(rot) % 180 == 90:
        w, h = h, w
    num, den = (v.get("avg_frame_rate") or "30/1").split("/")
    fps = float(num) / float(den) if float(den) else 30.0
    duration = float(info["format"].get("duration") or v.get("duration") or 0)
    has_audio = any(s["codec_type"] == "audio" for s in info["streams"])
    return VideoInfo(w, h, duration, fps, has_audio)


def frames(video: str, info: VideoInfo, start: float, end: float, fps: float, width: int, height: int):
    """Yields (index, RGB array) for frames sampled every 1/fps seconds from start."""
    cmd = [
        "ffmpeg", "-v", "error", "-nostdin",
        "-ss", f"{start:.4f}", "-i", video, "-t", f"{end - start:.4f}",
        "-an", "-vf", f"fps={fps},scale={width}:{height}",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-",
    ]
    size = width * height * 3
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE)
    try:
        i = 0
        while True:
            buf = p.stdout.read(size)
            if len(buf) < size:
                break
            yield i, np.frombuffer(buf, np.uint8).reshape(height, width, 3)
            i += 1
    finally:
        p.stdout.close()
        p.kill()
        p.wait()


# ---- Clothing colours (a port of sampleLook in src/lib/appearance.ts) --------

L_SH, R_SH, L_HIP, R_HIP, L_EAR, R_EAR = 11, 12, 23, 24, 7, 8
L_KNEE, R_KNEE, L_ANK, R_ANK = 25, 26, 27, 28


def _lerp(a, b, t):
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)


def _mid(a, b):
    return _lerp(a, b, 0.5)


def _sample_points(lm):
    ls, rs, lh, rh = lm[L_SH], lm[R_SH], lm[L_HIP], lm[R_HIP]
    s = _mid(ls, rs)
    ears = _mid(lm[L_EAR], lm[R_EAR])
    drop = max(0.005, s[1] - ears[1])
    crown = (ears[0], ears[1] - drop * 0.45)
    head_w = abs(lm[L_EAR][0] - lm[R_EAR][0]) * 0.25
    head = [crown, (crown[0] - head_w, crown[1]), (crown[0] + head_w, crown[1]), _lerp(crown, ears, 0.5)]
    torso = [_lerp(_lerp(ls, lh, d), _lerp(rs, rh, d), a) for d in (0.25, 0.5, 0.75) for a in (0.3, 0.5, 0.7)]
    lk, rk = lm[L_KNEE], lm[R_KNEE]
    shorts = [_lerp(lh, lk, 0.35), _lerp(rh, rk, 0.35), _lerp(lh, lk, 0.5), _lerp(rh, rk, 0.5), _lerp(_mid(lh, rh), _mid(lk, rk), 0.3)]
    shins = [_lerp(lk, lm[L_ANK], 0.5), _lerp(rk, lm[R_ANK], 0.5), _lerp(lk, lm[L_ANK], 0.7), _lerp(rk, lm[R_ANK], 0.7)]
    return [head, torso, shorts, shins]


def sample_look(img: np.ndarray, lm) -> list[float]:
    """12 numbers: median colour (0 to 1) of head, torso, shorts and shins, or -1s if unseen."""
    h, w = img.shape[:2]
    out: list[float] = []
    for pts in _sample_points(lm):
        cols = []
        for x, y in pts:
            cx, cy = round(x * (w - 1)), round(y * (h - 1))
            if cx < 1 or cy < 1 or cx >= w - 1 or cy >= h - 1:
                continue
            cols.append(img[cy - 1:cy + 2, cx - 1:cx + 2].reshape(-1, 3).mean(axis=0))
        if len(cols) * 2 < len(pts):
            out += [-1, -1, -1]
        else:
            c = np.array(cols)
            # The same "upper median" as the TypeScript version.
            med = [np.sort(c[:, k])[len(c) // 2] for k in range(3)]
            out += [round(float(m) / 255, 3) for m in med]
    return out


# ---- Pose ---------------------------------------------------------------------


def _landmarker(model: str):
    import mediapipe as mp  # noqa: F401  (imported here so probing needs no model)
    from mediapipe.tasks.python import BaseOptions, vision

    return vision.PoseLandmarker.create_from_options(
        vision.PoseLandmarkerOptions(
            base_options=BaseOptions(model_asset_path=model),
            running_mode=vision.RunningMode.VIDEO,
            num_poses=MAX_PEOPLE,
            min_pose_detection_confidence=0.5,
            min_tracking_confidence=0.5,
        )
    )


def _pack(lms, digits=4):
    out = []
    for p in lms:
        out += [round(p.x, digits), round(p.y, digits), round(p.z, digits), round(p.visibility or 0, 3)]
    return out


def track(video: str, start: float, end: float, fps: float, model: str, close: bool, info: VideoInfo | None = None, on_progress=None) -> list[dict]:
    """
    Every person in every frame from start to end (source seconds), sampled
    fps times a second. Returns one packed frame per sample time, empty ones
    included, so frame k is always at start + k / fps.
    """
    import mediapipe as mp

    info = info or probe(video)
    width, height = info.scaled()
    total = max(1, int(round((end - start) * fps)))
    lm = _landmarker(model)
    out: list[dict] = []
    look_h = max(2, round(LOOK_WIDTH * height / width))
    try:
        for i, img in frames(video, info, start, end, fps, width, height):
            if i >= total:
                break
            result = lm.detect_for_video(mp.Image(image_format=mp.ImageFormat.SRGB, data=img), int(round(i * 1000 / fps)))
            f: dict = {"t": round(start + i / fps, 4), "p": [_pack(p) for p in result.pose_landmarks]}
            if close and result.pose_landmarks:
                f["w"] = [_pack(p, 5) for p in result.pose_world_landmarks]
                small = img[:: max(1, height // look_h), :: max(1, width // LOOK_WIDTH)]
                f["l"] = [sample_look(small, [(q.x, q.y) for q in p]) for p in result.pose_landmarks]
            out.append(f)
            if on_progress and i % 30 == 0:
                on_progress(i / total)
    finally:
        lm.close()
    # A short read at the end of the file: fill in empty frames so timing stays on the grid.
    while len(out) < total:
        out.append({"t": round(start + len(out) / fps, 4), "p": []})
    return out


def audio(video: str, path: str, rate: int = 16000) -> bool:
    """Writes the sound as mono 32-bit floats. False when there's no sound to hear."""
    r = subprocess.run(
        ["ffmpeg", "-v", "error", "-nostdin", "-y", "-i", video, "-vn", "-ac", "1", "-ar", str(rate), "-f", "f32le", path],
        capture_output=True,
    )
    if r.returncode != 0 or not Path(path).exists() or Path(path).stat().st_size < rate * 4:
        return False
    a = np.fromfile(path, dtype=np.float32)
    # Some phones record a silent track.
    return bool(np.abs(a[::97]).max() >= 1e-3)


if __name__ == "__main__":
    # python cloud/pose_worker.py video start end fps model close out.json
    video, start, end, fps, model, close, out = sys.argv[1:8]
    res = track(video, float(start), float(end), float(fps), model, close == "1")
    Path(out).write_text(json.dumps(res, separators=(",", ":")))
