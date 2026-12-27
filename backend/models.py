"""Pydantic models for request/response validation."""
from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field


class JobCreate(BaseModel):
    demo: str = "synthetic"
    method: str = "spatial"
    top_pct: float = Field(5.0, ge=0.5, le=30.0)
    n_pcs: int = Field(30, ge=10, le=50)
    k: int = Field(6, ge=3, le=15)


class JobStatus(BaseModel):
    status: str  # "running" | "done" | "error"
    result: dict[str, Any] | None = None
    error: str | None = None
    progress: float = 0.0  # 0.0–1.0
    message: str = ""


class BenchmarkRequest(BaseModel):
    demo: str = "synthetic"
    seeds: int = Field(3, ge=1, le=10)
    methods: list[str] | None = None


class MethodInfo(BaseModel):
    name: str
    display: str
    description: str
    best_for: str
    category: str


class LiteratureResult(BaseModel):
    gene: str
    papers: list[dict[str, Any]]
    concepts: list[dict[str, Any]]
    backend: str = "keywords"
