"""FastAPI backend for Spatial Anomaly Explorer.

Run from project root:
    uvicorn backend.main:app --reload            # development (Vite serves frontend)
    uvicorn backend.main:app --port 8000         # production (serves frontend/dist)

Environment variables:
    ENTREZ_EMAIL    Your email for NCBI PubMed queries (required by Entrez)
    NCBI_API_KEY    Optional NCBI API key for 10 req/s (vs 3/s default)
    USE_SCIBERT     Set to '1' to use SciBERT semantic scoring (requires torch)
"""
from __future__ import annotations

import asyncio
import csv
import io
import json
import os
import tempfile
import threading
import uuid
from pathlib import Path
from typing import Any, AsyncGenerator

from fastapi import BackgroundTasks, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles

from spatial_anomaly import literature, pipeline
from spatial_anomaly.pipeline import METHOD_INFO, METHODS

# ── App setup ─────────────────────────────────────────────────────────────────

app = FastAPI(
    title="Spatial Anomaly Explorer",
    description="Spot-level anomaly detection for spatial transcriptomics (Visium-style).",
    version="2.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# In-memory job store  {job_id: JobDict}
JOBS: dict[str, dict[str, Any]] = {}


# ── Helper: Analysis job ──────────────────────────────────────────────────────

def _work(job_id: str, path: str | None, demo: str, params: dict) -> None:
    """Background worker for analysis jobs."""
    try:
        JOBS[job_id]["message"] = "Loading data…"
        ad = pipeline.load_adata(path, demo)
        JOBS[job_id]["message"] = "Running anomaly detection…"
        result = pipeline.run(ad, **params)
        JOBS[job_id] = {"status": "done", "result": result, "progress": 1.0, "message": "Done"}
    except Exception as exc:
        JOBS[job_id] = {
            "status": "error",
            "error": f"{type(exc).__name__}: {exc}",
            "progress": 0.0,
            "message": "",
        }
    finally:
        if path and os.path.exists(path):
            os.remove(path)


# ── Analysis job endpoints ────────────────────────────────────────────────────

@app.post("/api/jobs", summary="Create analysis job")
async def create_job(
    tasks: BackgroundTasks,
    file: UploadFile | None = File(None),
    demo: str = Form("synthetic"),
    method: str = Form("spatial"),
    top_pct: float = Form(5.0),
    n_pcs: int = Form(30),
    k: int = Form(6),
):
    """Submit an anomaly detection job.  Returns ``{job_id}`` immediately."""
    if method not in METHODS:
        raise HTTPException(400, f"method must be one of {list(METHODS)}")
    if not 0.5 <= top_pct <= 30:
        raise HTTPException(400, "top_pct must be between 0.5 and 30")

    path = None
    if file and file.filename:
        if not file.filename.endswith(".h5ad"):
            raise HTTPException(400, "Upload an .h5ad file (AnnData with obsm['spatial'])")
        with tempfile.NamedTemporaryFile(delete=False, suffix=".h5ad") as f:
            f.write(await file.read())
            path = f.name

    job_id = uuid.uuid4().hex[:10]
    JOBS[job_id] = {"status": "running", "progress": 0.1, "message": "Queued"}
    tasks.add_task(
        _work, job_id, path, demo,
        dict(method=method, top_pct=top_pct, n_pcs=n_pcs, k=k),
    )
    return {"job_id": job_id}


@app.get("/api/jobs/{job_id}", summary="Poll job status")
def get_job(job_id: str):
    """Poll job status.  Result field is populated when status == 'done'."""
    if job_id not in JOBS:
        raise HTTPException(404, "Unknown job_id")
    return JOBS[job_id]


@app.get("/api/jobs/{job_id}/stream", summary="Stream job status via SSE")
async def stream_job(job_id: str):
    """Server-Sent Events stream for a job.  Closes when status is done/error."""
    if job_id not in JOBS:
        raise HTTPException(404, "Unknown job_id")

    async def generator() -> AsyncGenerator[str, None]:
        while True:
            job = JOBS.get(job_id, {})
            yield f"data: {json.dumps(job)}\n\n"
            if job.get("status") in ("done", "error"):
                break
            await asyncio.sleep(0.4)

    return StreamingResponse(generator(), media_type="text/event-stream")


@app.get("/api/jobs/{job_id}/export", summary="Download results as CSV")
def export_job(job_id: str):
    """Download the spot-level analysis results as a CSV file."""
    if job_id not in JOBS:
        raise HTTPException(404, "Unknown job_id")
    job = JOBS[job_id]
    if job.get("status") != "done":
        raise HTTPException(409, "Job is not done yet")

    result = job["result"]
    spots = result["spots"]
    buf = io.StringIO()
    writer = csv.writer(buf)

    # Header
    header = ["id", "x", "y", "anomaly_score", "is_anomalous", "cluster"]
    for m in METHODS:
        header.append(f"score_{m}")
    writer.writerow(header)

    all_scores = spots.get("all_scores", {})
    for i, spot_id in enumerate(spots["id"]):
        row = [
            spot_id,
            spots["x"][i],
            spots["y"][i],
            spots["score"][i],
            int(spots["anomaly"][i]),
            spots["cluster"][i],
        ]
        for m in METHODS:
            row.append(all_scores.get(m, [None] * len(spots["id"]))[i])
        writer.writerow(row)

    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename=anomaly_{job_id}.csv"},
    )


# ── Literature endpoint ───────────────────────────────────────────────────────

@app.get("/api/literature", summary="PubMed gene context lookup")
def get_literature(gene: str, context: str = "brain"):
    """Fetch PubMed papers and biological concept tags for a DE gene."""
    try:
        return literature.lookup(gene.strip(), context.strip())
    except Exception as exc:
        raise HTTPException(502, f"PubMed lookup failed: {exc}")


# ── Methods metadata endpoint ─────────────────────────────────────────────────

@app.get("/api/methods", summary="List all scoring methods with metadata")
def get_methods():
    """Return display names, descriptions, and categories for all methods."""
    return [{"name": name, **info} for name, info in METHOD_INFO.items()]


# ── Benchmark endpoint (SSE streaming) ───────────────────────────────────────

# Benchmark job store (separate from analysis jobs)
BENCHMARKS: dict[str, dict[str, Any]] = {}


def _bench_work(bench_id: str, demo: str, seeds: int, methods: list[str] | None) -> None:
    """Background worker for the benchmark endpoint."""
    from spatial_anomaly.evaluate import run_benchmark

    rows: list[dict] = []
    summary: dict = {}

    def cb(frac: float, msg: str) -> None:
        BENCHMARKS[bench_id].update({"progress": frac, "message": msg})

    try:
        BENCHMARKS[bench_id].update({"status": "running", "progress": 0.0, "message": "Starting…"})
        df = run_benchmark(
            demo=demo,
            seeds=seeds,
            methods=tuple(methods) if methods else None,
            progress_cb=cb,
        )
        # Build summary
        grp = df.groupby(["method", "subset"])[["auroc", "ap", "f1"]].agg(["mean", "std"]).round(3)
        grp.columns = [f"{m}_{s}" for m, s in grp.columns]
        grp = grp.reset_index()
        summary = grp.to_dict(orient="records")
        rows = df.to_dict(orient="records")
        BENCHMARKS[bench_id].update({
            "status": "done",
            "progress": 1.0,
            "message": "Benchmark complete",
            "rows": rows,
            "summary": summary,
        })
    except Exception as exc:
        BENCHMARKS[bench_id].update({
            "status": "error",
            "error": f"{type(exc).__name__}: {exc}",
            "progress": 0.0,
        })


@app.post("/api/benchmark", summary="Launch benchmark job")
async def create_benchmark(tasks: BackgroundTasks, demo: str = Form("synthetic"),
                           seeds: int = Form(3)):
    """Start a benchmark run.  Returns ``{bench_id}`` immediately."""
    if seeds > 10:
        raise HTTPException(400, "Max 10 seeds")
    bench_id = uuid.uuid4().hex[:10]
    BENCHMARKS[bench_id] = {"status": "queued", "progress": 0.0, "message": "Queued"}
    tasks.add_task(_bench_work, bench_id, demo, seeds, None)
    return {"bench_id": bench_id}


@app.get("/api/benchmark/{bench_id}", summary="Poll benchmark status")
def get_benchmark(bench_id: str):
    if bench_id not in BENCHMARKS:
        raise HTTPException(404, "Unknown bench_id")
    return BENCHMARKS[bench_id]


@app.get("/api/benchmark/{bench_id}/stream", summary="Stream benchmark progress via SSE")
async def stream_benchmark(bench_id: str):
    if bench_id not in BENCHMARKS:
        raise HTTPException(404, "Unknown bench_id")

    async def generator() -> AsyncGenerator[str, None]:
        while True:
            job = BENCHMARKS.get(bench_id, {})
            # Don't stream the full rows list — just progress
            payload = {k: v for k, v in job.items() if k != "rows"}
            yield f"data: {json.dumps(payload)}\n\n"
            if job.get("status") in ("done", "error"):
                break
            await asyncio.sleep(0.5)

    return StreamingResponse(generator(), media_type="text/event-stream")


# ── Static frontend ───────────────────────────────────────────────────────────

# Serve built React app (frontend/dist) when available; fall back to old frontend/
_DIST = Path(__file__).resolve().parent.parent / "frontend" / "dist"
_LEGACY = Path(__file__).resolve().parent.parent / "frontend"

if _DIST.exists():
    app.mount("/", StaticFiles(directory=_DIST, html=True), name="ui")
else:
    app.mount("/", StaticFiles(directory=_LEGACY, html=True), name="ui")
