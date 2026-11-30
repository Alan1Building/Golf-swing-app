"""
The web API the app talks to for full sessions: resumable uploads, job
status, "done" notifications and results.

The same API runs two ways:
- in the cloud (cloud/modal_app.py): files in Cloudflare R2, pose work spread
  over many Modal machines;
- on one machine (`python cloud/server.py`): files in a local folder, pose
  work on this machine's cores. Used for testing, and works on a machine of
  our own.

Uploads go straight from the browser to storage in 16 MB parts, so a dropped
connection or a closed tab only loses the part in flight: the app asks which
parts arrived and sends the rest.

A session id is a long random token and is the only key to that session's
video and results (no accounts yet). The original video is deleted as soon
as it has been processed; results are kept for RESULT_DAYS.
"""
from __future__ import annotations

import gzip
import hashlib
import json
import os
import secrets
import shutil
import subprocess
import sys
import threading
import time
import traceback
from pathlib import Path
from typing import Any, Callable, Protocol

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

PART_SIZE = 16 * 1024 * 1024
MAX_BYTES = int(os.environ.get("PK_MAX_GB", "12")) * 1024**3
RESULT_DAYS = 30
# How long a signed download or upload link works.
LINK_SECONDS = 6 * 3600


# ---- Storage ------------------------------------------------------------------


class Storage(Protocol):
    def start_upload(self, key: str, content_type: str) -> str: ...
    def part_urls(self, key: str, upload_id: str, numbers: list[int], base: str) -> dict[int, str]: ...
    def list_parts(self, key: str, upload_id: str) -> list[dict]: ...
    def complete(self, key: str, upload_id: str, parts: list[dict]) -> None: ...
    def read_url(self, key: str, base: str) -> str: ...
    def put_json(self, key: str, path: Path) -> None: ...
    def delete_prefix(self, prefix: str) -> None: ...


class R2Storage:
    """Cloudflare R2 through its S3-compatible API (boto3, Apache 2.0)."""

    def __init__(self, account: str, key_id: str, secret: str, bucket: str):
        import boto3
        from botocore.config import Config

        self.bucket = bucket
        self.s3 = boto3.client(
            "s3",
            endpoint_url=f"https://{account}.r2.cloudflarestorage.com",
            aws_access_key_id=key_id,
            aws_secret_access_key=secret,
            region_name="auto",
            config=Config(signature_version="s3v4"),
        )

    @classmethod
    def from_env(cls) -> "R2Storage":
        e = os.environ
        return cls(e["R2_ACCOUNT_ID"], e["R2_ACCESS_KEY_ID"], e["R2_SECRET_ACCESS_KEY"], e["R2_BUCKET"])

    def start_upload(self, key, content_type):
        return self.s3.create_multipart_upload(Bucket=self.bucket, Key=key, ContentType=content_type)["UploadId"]

    def part_urls(self, key, upload_id, numbers, base):
        return {
            n: self.s3.generate_presigned_url(
                "upload_part",
                Params={"Bucket": self.bucket, "Key": key, "UploadId": upload_id, "PartNumber": n},
                ExpiresIn=LINK_SECONDS,
            )
            for n in numbers
        }

    def list_parts(self, key, upload_id):
        out, marker = [], 0
        while True:
            r = self.s3.list_parts(Bucket=self.bucket, Key=key, UploadId=upload_id, PartNumberMarker=marker)
            out += [{"n": p["PartNumber"], "etag": p["ETag"], "size": p["Size"]} for p in r.get("Parts", [])]
            if not r.get("IsTruncated"):
                return out
            marker = r["NextPartNumberMarker"]

    def complete(self, key, upload_id, parts):
        self.s3.complete_multipart_upload(
            Bucket=self.bucket,
            Key=key,
            UploadId=upload_id,
            MultipartUpload={"Parts": [{"PartNumber": p["n"], "ETag": p["etag"]} for p in sorted(parts, key=lambda p: p["n"])]},
        )

    def read_url(self, key, base):
        return self.s3.generate_presigned_url("get_object", Params={"Bucket": self.bucket, "Key": key}, ExpiresIn=LINK_SECONDS)

    def put_json(self, key, path):
        self.s3.put_object(
            Bucket=self.bucket, Key=key, Body=gzip.compress(path.read_bytes()), ContentType="application/json", ContentEncoding="gzip"
        )

    def delete_prefix(self, prefix):
        token = None
        while True:
            kw = {"Bucket": self.bucket, "Prefix": prefix, **({"ContinuationToken": token} if token else {})}
            r = self.s3.list_objects_v2(**kw)
            keys = [{"Key": o["Key"]} for o in r.get("Contents", [])]
            if keys:
                self.s3.delete_objects(Bucket=self.bucket, Delete={"Objects": keys})
            if not r.get("IsTruncated"):
                break
            token = r["NextContinuationToken"]


class LocalStorage:
    """Files in a folder, served by this same server. For testing and for a machine of our own."""

    def __init__(self, root: Path):
        self.root = root
        root.mkdir(parents=True, exist_ok=True)

    def path(self, key: str) -> Path:
        p = (self.root / key).resolve()
        if self.root.resolve() not in p.parents:
            raise HTTPException(400, "bad key")
        return p

    def start_upload(self, key, content_type):
        upload_id = secrets.token_hex(8)
        (self.path(key).parent / f"parts-{upload_id}").mkdir(parents=True, exist_ok=True)
        return upload_id

    def part_urls(self, key, upload_id, numbers, base):
        return {n: f"{base}local/part/{upload_id}/{n}?key={key}" for n in numbers}

    def save_part(self, key, upload_id, n, data: bytes) -> str:
        d = self.path(key).parent / f"parts-{upload_id}"
        if not d.exists():
            raise HTTPException(404, "no such upload")
        (d / f"{n:05d}").write_bytes(data)
        return f'"{hashlib.md5(data).hexdigest()}"'

    def list_parts(self, key, upload_id):
        d = self.path(key).parent / f"parts-{upload_id}"
        if not d.exists():
            return []
        return [{"n": int(p.name), "etag": f'"{hashlib.md5(p.read_bytes()).hexdigest()}"', "size": p.stat().st_size} for p in sorted(d.iterdir())]

    def complete(self, key, upload_id, parts):
        d = self.path(key).parent / f"parts-{upload_id}"
        with open(self.path(key), "wb") as out:
            for p in sorted(parts, key=lambda p: p["n"]):
                with open(d / f"{p['n']:05d}", "rb") as f:
                    shutil.copyfileobj(f, out)
        shutil.rmtree(d)

    def read_url(self, key, base):
        return f"{base}local/file?key={key}"

    def put_json(self, key, path):
        dest = self.path(key)
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(gzip.compress(path.read_bytes()))

    def delete_prefix(self, prefix):
        p = self.path(prefix.rstrip("/"))
        if p.is_dir():
            shutil.rmtree(p)
        elif p.exists():
            p.unlink()


# ---- Job records ----------------------------------------------------------------


class Jobs(Protocol):
    def get(self, key: str, default: Any = None) -> Any: ...
    def __setitem__(self, key: str, value: Any) -> None: ...


class FileJobs:
    """Job records as small JSON files (Modal uses a modal.Dict instead)."""

    def __init__(self, root: Path):
        self.root = root
        root.mkdir(parents=True, exist_ok=True)
        self.lock = threading.Lock()

    def get(self, key, default=None):
        p = self.root / f"{key}.json"
        return json.loads(p.read_text()) if p.exists() else default

    def __setitem__(self, key, value):
        with self.lock:
            tmp = self.root / f"{key}.tmp"
            tmp.write_text(json.dumps(value))
            tmp.replace(self.root / f"{key}.json")


def update(jobs: Jobs, sid: str, **patch):
    job = jobs.get(sid) or {}
    job.update(patch, updatedAt=time.time())
    jobs[sid] = job
    return job


# ---- Processing -------------------------------------------------------------------

source_key = lambda sid: f"uploads/{sid}/source"  # noqa: E731
result_prefix = lambda sid: f"results/{sid}/"  # noqa: E731


def process(sid: str, video: str, storage: Storage, jobs: Jobs, mapper, work_root: Path, models: Path | None = None):
    """Runs the pipeline on an uploaded video, stores the results and sends the "done" notice."""
    import pipeline

    work = work_root / sid
    job = jobs.get(sid) or {}

    def progress(stage: str, p: float, message: str):
        update(jobs, sid, state="processing", stage=stage, progress=round(p, 3), message=message)

    try:
        update(jobs, sid, state="processing", stage="reading", progress=0, message="Starting")
        session = pipeline.run(video, work, mapper, name=job.get("name"), progress=progress, **({"models": models} if models else {}))
        storage.put_json(result_prefix(sid) + "session.json", work / "out" / "session.json")
        for r in session["rallies"]:
            storage.put_json(result_prefix(sid) + f"rallies/{r['n']}.json", work / "out" / "rallies" / f"{r['n']}.json")
        st = session["stats"]
        summary = {
            "games": len(session["games"]),
            "rallies": len(session["rallies"]),
            "shots": st["shots"],
            "live": round(st["live"]),
            "duration": round(session["source"]["duration"]),
        }
        update(jobs, sid, state="done", stage="done", progress=1, message="Done", summary=summary, doneAt=time.time())
        # The video has served its purpose: don't keep people's footage around.
        storage.delete_prefix(f"uploads/{sid}/")
        notify(jobs.get(sid) or {}, sid, summary)
    except Exception as err:  # noqa: BLE001
        traceback.print_exc()
        update(jobs, sid, state="error", message="Processing failed. Try again, or send us the video so we can look.", detail=str(err)[-500:])
    finally:
        shutil.rmtree(work, ignore_errors=True)


def notify(job: dict, sid: str, summary: dict):
    """Sends a web push notice to every device that asked for one. Best effort."""
    subs = job.get("push") or []
    if not subs or not os.environ.get("VAPID_PRIVATE_KEY"):
        return
    mins = summary["live"] // 60
    payload = {
        "title": "Your session is ready",
        "body": f"{summary['games']} games, {summary['rallies']} rallies, {summary['shots']} shots. {mins} min of play, dead time cut.",
        "session": sid,
    }
    for sub in subs:
        r = subprocess.run(["node", str(HERE / "notify.mjs")], input=json.dumps({"subscription": sub, "payload": payload}), text=True, capture_output=True)
        if r.returncode != 0:
            print("push failed:", r.stderr[-300:], file=sys.stderr)


# ---- The API ----------------------------------------------------------------------


class NewSession(BaseModel):
    name: str
    size: int
    type: str = "video/mp4"


class PartsWanted(BaseModel):
    numbers: list[int]


class Part(BaseModel):
    n: int
    etag: str


class Complete(BaseModel):
    parts: list[Part]


class PushSub(BaseModel):
    subscription: dict


def make_app(storage: Storage, jobs: Jobs, start_job: Callable[[str], None], origins: list[str]) -> FastAPI:
    app = FastAPI(title="Paideia Kinesis sessions")
    app.add_middleware(
        CORSMiddleware, allow_origins=origins, allow_methods=["*"], allow_headers=["*"], expose_headers=["ETag"], max_age=3600
    )
    access = os.environ.get("ACCESS_CODE")

    def check(request: Request, sid: str | None = None) -> dict | None:
        if access and request.headers.get("x-access-code") != access:
            raise HTTPException(401, "This preview needs an access code.")
        if sid is None:
            return None
        job = jobs.get(sid)
        if not job:
            raise HTTPException(404, "No such session.")
        return job

    def base(request: Request) -> str:
        return str(request.base_url)

    @app.get("/config")
    def config(request: Request):
        return {"partSize": PART_SIZE, "maxBytes": MAX_BYTES, "vapidPublicKey": os.environ.get("VAPID_PUBLIC_KEY"), "needsCode": bool(access)}

    @app.post("/sessions")
    def create(body: NewSession, request: Request):
        check(request)
        if body.size <= 0 or body.size > MAX_BYTES:
            raise HTTPException(413, f"Videos up to {MAX_BYTES // 1024**3} GB for now.")
        sid = secrets.token_urlsafe(18)
        upload_id = storage.start_upload(source_key(sid), body.type or "video/mp4")
        parts = (body.size + PART_SIZE - 1) // PART_SIZE
        jobs[sid] = {"state": "uploading", "name": body.name[:200], "size": body.size, "parts": parts, "uploadId": upload_id, "createdAt": time.time()}
        return {"id": sid, "partSize": PART_SIZE, "parts": parts}

    @app.post("/sessions/{sid}/parts")
    def part_urls(sid: str, body: PartsWanted, request: Request):
        job = check(request, sid)
        if job["state"] != "uploading":
            raise HTTPException(409, "This upload is finished.")
        numbers = [n for n in body.numbers if 1 <= n <= job["parts"]][:50]
        return {"urls": storage.part_urls(source_key(sid), job["uploadId"], numbers, base(request))}

    @app.get("/sessions/{sid}/parts")
    def parts_done(sid: str, request: Request):
        job = check(request, sid)
        if job["state"] != "uploading":
            return {"done": [], "state": job["state"]}
        return {"done": storage.list_parts(source_key(sid), job["uploadId"]), "state": job["state"]}

    @app.post("/sessions/{sid}/complete")
    def complete(sid: str, body: Complete, request: Request):
        job = check(request, sid)
        if job["state"] != "uploading":
            return public(sid, job, request)
        if len({p.n for p in body.parts}) != job["parts"]:
            raise HTTPException(400, "Some parts are missing.")
        storage.complete(source_key(sid), job["uploadId"], [p.model_dump() for p in body.parts])
        job = update(jobs, sid, state="queued", stage="queued", progress=0, message="Waiting for a machine")
        start_job(sid)
        return public(sid, job, request)

    @app.post("/sessions/{sid}/notify")
    def subscribe(sid: str, body: PushSub, request: Request):
        job = check(request, sid)
        subs = [s for s in job.get("push", []) if s.get("endpoint") != body.subscription.get("endpoint")]
        update(jobs, sid, push=[*subs, body.subscription][-5:])
        return {"ok": True}

    @app.get("/sessions/{sid}")
    def status(sid: str, request: Request):
        return public(sid, check(request, sid), request)

    @app.delete("/sessions/{sid}")
    def delete(sid: str, request: Request):
        check(request, sid)
        storage.delete_prefix(f"uploads/{sid}/")
        storage.delete_prefix(result_prefix(sid))
        update(jobs, sid, state="deleted", push=[])
        return {"ok": True}

    def public(sid: str, job: dict, request: Request) -> dict:
        out = {k: job.get(k) for k in ("state", "stage", "progress", "message", "name", "summary", "createdAt", "doneAt")}
        out["id"] = sid
        if job.get("state") == "done":
            b = base(request)
            out["session"] = storage.read_url(result_prefix(sid) + "session.json", b)
            out["rallies"] = {
                str(n): storage.read_url(result_prefix(sid) + f"rallies/{n}.json", b) for n in range(1, (job.get("summary") or {}).get("rallies", 0) + 1)
            }
        return out

    if isinstance(storage, LocalStorage):

        @app.put("/local/part/{upload_id}/{n}")
        async def put_part(upload_id: str, n: int, key: str, request: Request):
            etag = storage.save_part(key, upload_id, n, await request.body())
            return Response(status_code=200, headers={"ETag": etag})

        @app.get("/local/file")
        def get_file(key: str):
            p = storage.path(key)
            if not p.exists():
                raise HTTPException(404)
            return Response(p.read_bytes(), media_type="application/json", headers={"Content-Encoding": "gzip"})

    return app


# ---- Running on one machine ---------------------------------------------------------


def local_app(root: Path, workers: int, models: Path | None = None) -> FastAPI:
    import pipeline

    storage = LocalStorage(root / "files")
    jobs = FileJobs(root / "jobs")

    def start(sid: str):
        video = str(storage.path(source_key(sid)))
        threading.Thread(target=process, args=(sid, video, storage, jobs, pipeline.local_mapper(workers), root / "work", models), daemon=True).start()

    origins = os.environ.get("ALLOWED_ORIGINS", "*").split(",")
    return make_app(storage, jobs, start, origins)


if __name__ == "__main__":
    import argparse

    import uvicorn

    ap = argparse.ArgumentParser(description="Run the full-session API on this machine.")
    ap.add_argument("--root", type=Path, default=Path("pk-sessions"))
    ap.add_argument("--port", type=int, default=8787)
    ap.add_argument("--workers", type=int, default=os.cpu_count() or 2)
    ap.add_argument("--models", type=Path, default=None)
    a = ap.parse_args()
    uvicorn.run(local_app(a.root, a.workers, a.models), host="0.0.0.0", port=a.port)
