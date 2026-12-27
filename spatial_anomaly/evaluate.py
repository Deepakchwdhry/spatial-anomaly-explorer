"""Benchmark for the research paper: inject known anomalies, measure AUROC / AP per method.

Usage:
    python -m spatial_anomaly.evaluate --demo synthetic --seeds 5 --out benchmark.csv
    python -m spatial_anomaly.evaluate --demo visium_mouse_brain --seeds 5 --out results.csv

Anomaly types injected:
  single  : 40 isolated spots with random genes up-regulated 3-fold
  blob    : 4 compact spatial blobs of 7 spots each, same perturbation

Metrics reported:
  AUROC   : Area Under Receiver Operating Characteristic curve
  AP      : Average Precision (area under precision-recall curve)
  F1      : F1-score at the optimal threshold (by Youden's J statistic)

Subsets evaluated:
  all     : all anomaly types vs normal
  single  : isolated spots vs normal
  blob    : blob spots vs normal
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.metrics import (
    average_precision_score,
    f1_score,
    roc_auc_score,
    roc_curve,
)

from . import pipeline as P


# ── Anomaly injection ─────────────────────────────────────────────────────────

def inject(
    ad,
    rng: np.random.Generator,
    n_single: int = 40,
    n_blobs: int = 4,
    blob_size: int = 7,
    n_genes: int = 150,
    fold: float = 3.0,
) -> "sc.AnnData":  # type: ignore[name-defined]  # noqa: F821
    """Perturb random genes in (a) isolated spots and (b) small spatial blobs.

    Parameters
    ----------
    ad : AnnData with raw counts in .X and obsm["spatial"]
    rng : numpy random generator
    n_single : number of isolated anomalous spots
    n_blobs : number of spatial blob centres
    blob_size : number of spots per blob (including centre)
    n_genes : number of genes to perturb per anomalous spot
    fold : expression fold-change applied as Poisson rate multiplier

    Returns
    -------
    perturbed AnnData with obs["truth"] column ("normal" | "single" | "blob")
    """
    ad = ad.copy()
    X = ad.X.toarray() if hasattr(ad.X, "toarray") else np.array(ad.X)
    xy = ad.obsm["spatial"]
    kind = np.array(["normal"] * ad.n_obs, dtype=object)

    # Single-spot anomalies
    single_idx = rng.choice(ad.n_obs, n_single, replace=False)
    kind[single_idx] = "single"

    # Blob anomalies (avoid already-anomalous spots as centres)
    normal_mask = kind == "normal"
    blob_centres = rng.choice(np.where(normal_mask)[0], n_blobs, replace=False)
    for c in blob_centres:
        blob_members = np.argsort(np.linalg.norm(xy - xy[c], axis=1))[:blob_size]
        kind[blob_members] = "blob"

    # Up-regulate random genes in all anomalous spots
    anomaly_mask = kind != "normal"
    for i in np.where(anomaly_mask)[0]:
        g = rng.choice(ad.n_vars, n_genes, replace=False)
        X[i, g] = rng.poisson(X[i, g] * fold + 1)

    ad.X = X.astype(np.float32)
    ad.obs["truth"] = kind
    return ad


# ── Optimal F1 at Youden threshold ───────────────────────────────────────────

def _optimal_f1(y_true: np.ndarray, y_score: np.ndarray) -> float:
    """F1 at the threshold that maximises Youden's J statistic."""
    fpr, tpr, thresholds = roc_curve(y_true, y_score)
    j = tpr - fpr
    best_thresh = thresholds[np.argmax(j)]
    y_pred = (y_score >= best_thresh).astype(int)
    return f1_score(y_true, y_pred, zero_division=0)


# ── Main benchmark loop ───────────────────────────────────────────────────────

def run_benchmark(
    demo: str = "synthetic",
    file: str | None = None,
    seeds: int = 3,
    methods: tuple[str, ...] | None = None,
    progress_cb=None,
) -> pd.DataFrame:
    """Run the full benchmark and return a tidy DataFrame.

    Parameters
    ----------
    demo : str
        Dataset identifier passed to :func:`pipeline.load_adata`.
    file : str | None
        Optional path to a custom .h5ad file.
    seeds : int
        Number of random seeds (= benchmark repetitions).
    methods : tuple | None
        Subset of methods to evaluate; defaults to all + baseline.
    progress_cb : callable(float, str) | None
        Optional callback invoked after each seed with (fraction_done, msg).

    Returns
    -------
    pd.DataFrame with columns: seed, method, subset, auroc, ap, f1
    """
    if methods is None:
        methods = tuple(P.METHODS) + ("notebook_baseline",)

    base = P.load_adata(file, demo)
    rows = []
    total = seeds * len(methods)
    done = 0

    for seed in range(seeds):
        rng = np.random.default_rng(seed)
        ad = P.preprocess(inject(base, rng))
        scores = P.score_spots(ad, with_baseline=True)
        kind = ad.obs["truth"].values

        for m in methods:
            if m not in scores:
                continue
            s = scores[m]
            for sub in ("all", "single", "blob"):
                if sub == "all":
                    keep = np.ones(len(kind), bool)
                else:
                    keep = (kind == sub) | (kind == "normal")
                y = (kind[keep] != "normal").astype(int)

                if y.sum() == 0 or y.sum() == len(y):
                    continue  # degenerate subset

                rows.append(
                    dict(
                        seed=seed,
                        method=m,
                        subset=sub,
                        auroc=roc_auc_score(y, s[keep]),
                        ap=average_precision_score(y, s[keep]),
                        f1=_optimal_f1(y, s[keep]),
                    )
                )
            done += 1
            if progress_cb:
                progress_cb(done / total, f"Seed {seed+1}/{seeds} — {m}")

    return pd.DataFrame(rows)


# ── CLI entry point ───────────────────────────────────────────────────────────

def main():
    ap = argparse.ArgumentParser(
        description="Benchmark spatial anomaly detection methods (AUROC / AP / F1)."
    )
    ap.add_argument("--demo", default="synthetic", help="'synthetic' or 'visium_mouse_brain'")
    ap.add_argument("--file", default=None, help="Path to custom .h5ad file")
    ap.add_argument("--seeds", type=int, default=3, help="Number of random seeds")
    ap.add_argument("--out", default="benchmark.csv", help="Output CSV path")
    ap.add_argument("--json", default=None, help="Optional JSON output path")
    a = ap.parse_args()

    def progress(frac, msg):
        bar = "█" * int(frac * 30) + "░" * (30 - int(frac * 30))
        print(f"\r[{bar}] {frac*100:.0f}%  {msg}", end="", flush=True)

    df = run_benchmark(demo=a.demo, file=a.file, seeds=a.seeds, progress_cb=progress)
    print()  # newline after progress bar

    summary = df.groupby(["method", "subset"])[["auroc", "ap", "f1"]].agg(
        ["mean", "std"]
    ).round(3)
    print("\n" + summary.to_string())

    df.to_csv(a.out, index=False)
    print(f"\nRaw results saved to {a.out}")

    if a.json:
        summary_dict = summary.reset_index().to_dict(orient="records")
        Path(a.json).write_text(json.dumps(summary_dict, indent=2))
        print(f"JSON summary saved to {a.json}")


if __name__ == "__main__":
    main()
