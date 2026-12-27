"""Spatial transcriptomics anomaly detection — core pipeline.

Six scoring methods are available:

  global      : Isolation Forest on PCA embeddings.  Detects globally rare spots.
  local       : L₂ distance from k-NN spatial neighbourhood mean.
  spatial     : √(ρ_global × ρ_local), geometric mean of rank percentiles.
                Flags spots that are BOTH globally rare AND locally deviant —
                avoids mislabelling coherent anatomical domains.
  banksy      : Isolation Forest on BANKSY-augmented features
                [(1−λ)·z_i ‖ λ·mean_N(i)(z)].  Inspired by Singhal et al. 2024.
  graph_ae    : Graph Autoencoder reconstruction error.
                Multi-layer k-NN smoothing + PCA encode/decode; anomaly score
                = ‖z_original − ẑ_reconstructed‖₂.
  lof_spatial : Local Outlier Factor on PCA ⊕ normalised spatial coordinates.
"""
from __future__ import annotations

import numpy as np
import pandas as pd
import scanpy as sc
from scipy.stats import rankdata
from sklearn.cluster import KMeans
from sklearn.ensemble import IsolationForest
from sklearn.neighbors import LocalOutlierFactor, NearestNeighbors
from sklearn.preprocessing import StandardScaler

METHODS = ("spatial", "global", "local", "banksy", "graph_ae", "lof_spatial")

# Human-readable metadata exposed via /api/methods
METHOD_INFO = {
    "global": {
        "display": "Global IF",
        "description": "Isolation Forest on PCA embeddings. Detects globally rare spots regardless of their spatial position.",
        "best_for": "Isolated rare cells",
        "category": "classical",
    },
    "local": {
        "display": "Local Distance",
        "description": "L₂ distance from mean of k spatial neighbours. Detects spots that differ from their immediate tissue surroundings.",
        "best_for": "Boundary artefacts",
        "category": "classical",
    },
    "spatial": {
        "display": "Spatial Composite ★",
        "description": "Geometric mean of global and local rank percentiles: √(ρ_global × ρ_local). Requires a spot to be BOTH globally rare AND locally deviant — avoids false positives on coherent tissue domains.",
        "best_for": "General purpose (recommended)",
        "category": "composite",
    },
    "banksy": {
        "display": "BANKSY-IF",
        "description": "Isolation Forest on neighbourhood-augmented features [(1−λ)·z ‖ λ·mean_neighbours(z)]. Inspired by Singhal et al. Nature Genetics 2024.",
        "best_for": "Microenvironment-aware detection",
        "category": "graph",
    },
    "graph_ae": {
        "display": "Graph Autoencoder",
        "description": "k-NN graph smoothing + PCA autoencoder. Anomaly score = reconstruction error between original and neighbourhood-smoothed embeddings.",
        "best_for": "Compact spatial blobs",
        "category": "graph",
    },
    "lof_spatial": {
        "display": "LOF-Spatial",
        "description": "Local Outlier Factor on PCA ⊕ normalised spatial coordinates. Combines expression density and physical position.",
        "best_for": "Density-based outliers",
        "category": "classical",
    },
}


# ── Synthetic demo data ──────────────────────────────────────────────────────

def make_synthetic(n_side: int = 45, n_genes: int = 1500, seed: int = 0) -> sc.AnnData:
    """Offline test data: 3 tissue domains on a regular grid."""
    rng = np.random.default_rng(seed)
    xs, ys = np.meshgrid(np.arange(n_side), np.arange(n_side))
    xy = np.c_[xs.ravel(), ys.ravel()].astype(float)
    dom = (xy[:, 0] // (n_side / 3)).astype(int)
    mu = rng.gamma(2, 1, size=(3, n_genes))[dom]
    ad = sc.AnnData(rng.poisson(mu * 2).astype(np.float32))
    ad.var_names = [f"Gene{i}" for i in range(n_genes)]
    ad.obs_names = [f"spot{i}" for i in range(ad.n_obs)]
    ad.obsm["spatial"] = xy
    return ad


# ── Data loading ─────────────────────────────────────────────────────────────

def load_adata(path: str | None = None, demo: str = "synthetic") -> sc.AnnData:
    if path:
        ad = sc.read_h5ad(path)
    elif demo == "visium_mouse_brain":
        ad = sc.datasets.visium_sge("V1_Mouse_Brain_Sagittal_Anterior")
    else:
        ad = make_synthetic()
    ad.var_names_make_unique()
    if "spatial" not in ad.obsm:
        raise ValueError("adata.obsm['spatial'] (spot coordinates) is required")
    return ad


# ── Preprocessing ────────────────────────────────────────────────────────────

def preprocess(ad, n_hvg: int = 2000, n_pcs: int = 30, min_genes: int = 200):
    """Expects raw counts in .X.  Stores log-normalised values in layers['lognorm']."""
    ad = ad.copy()

    # ── Adaptive cell filtering: lower threshold until we keep >=50 spots ──
    for mg in (min_genes, 100, 50, 10, 1):
        tmp = ad.copy()
        sc.pp.filter_cells(tmp, min_genes=mg)
        if tmp.n_obs >= 50:
            ad = tmp
            break

    # ── Gene filter: keep genes in >=3 cells (or >=1 if very few spots) ───
    min_cells = min(3, max(1, ad.n_obs // 20))
    sc.pp.filter_genes(ad, min_cells=min_cells)

    sc.pp.normalize_total(ad, target_sum=1e4)
    sc.pp.log1p(ad)

    # ── HVG selection with multiple fallbacks ──────────────────────────────
    n_top = max(10, min(n_hvg, ad.n_vars - 1))
    hvg_done = False
    for flavor in ("seurat", "cell_ranger"):
        try:
            sc.pp.highly_variable_genes(ad, n_top_genes=n_top, flavor=flavor)
            if ad.var.get("highly_variable", pd.Series(dtype=bool)).sum() > 0:
                hvg_done = True
                break
        except Exception:
            continue
    if not hvg_done:
        ad.var["highly_variable"] = True  # fallback: use all genes

    ad = ad[:, ad.var["highly_variable"]].copy()
    ad.layers["lognorm"] = ad.X.copy()
    sc.pp.scale(ad, max_value=10)

    # ── PCA: n_comps must be < min(n_obs, n_vars) ─────────────────────────
    n_comps = max(2, min(n_pcs, ad.n_vars - 1, ad.n_obs - 1))
    sc.pp.pca(ad, n_comps=n_comps, random_state=0)
    return ad


# ── Spatial k-NN ─────────────────────────────────────────────────────────────

def spatial_knn(xy: np.ndarray, k: int) -> np.ndarray:
    """Return indices of k spatial nearest neighbours (excluding self)."""
    _, idx = NearestNeighbors(n_neighbors=k + 1).fit(xy).kneighbors(xy)
    return idx[:, 1:]


# ── Scoring methods ──────────────────────────────────────────────────────────

def _score_lof_spatial(ad, k: int = 6, spatial_weight: float = 0.3) -> np.ndarray:
    """LOF on PCA ⊕ normalised spatial coordinates."""
    Z = ad.obsm["X_pca"]
    xy = ad.obsm["spatial"]
    xy_norm = StandardScaler().fit_transform(xy) * spatial_weight
    Z_aug = np.hstack([Z, xy_norm])
    lof = LocalOutlierFactor(n_neighbors=max(k, 5), novelty=False, n_jobs=-1)
    lof.fit(Z_aug)
    return -lof.negative_outlier_factor_


def score_spots(
    ad,
    k: int = 6,
    seed: int = 42,
    with_baseline: bool = False,
) -> dict[str, np.ndarray]:
    """Compute anomaly scores for all enabled methods.

    Returns
    -------
    dict mapping method name → float array (n_spots,), higher = more anomalous.
    """
    # Lazy imports of new modules to keep the original import chain intact
    from .banksy_score import score_banksy
    from .graph_ae import score_graph_ae

    Z: np.ndarray = ad.obsm["X_pca"]
    xy: np.ndarray = ad.obsm["spatial"]

    # ── Classical methods ──────────────────────────────────────────────────
    g = -IsolationForest(
        n_estimators=300, random_state=seed, n_jobs=-1
    ).fit(Z).score_samples(Z)

    local = np.linalg.norm(Z - Z[spatial_knn(xy, k)].mean(axis=1), axis=1)

    pct = lambda v: rankdata(v) / len(v)  # noqa: E731
    spatial_score = np.sqrt(pct(g) * pct(local))

    out: dict[str, np.ndarray] = {
        "global": g,
        "local": local,
        "spatial": spatial_score,
        # ── New methods ───────────────────────────────────────────────────
        "banksy": score_banksy(ad, k=k, seed=seed),
        "graph_ae": score_graph_ae(ad, k=k, seed=seed),
        "lof_spatial": _score_lof_spatial(ad, k=k),
    }

    if with_baseline:
        # Original notebook baseline: IF on raw HVG matrix without spatial info
        X = ad.layers["lognorm"]
        X = X.toarray() if hasattr(X, "toarray") else np.asarray(X)
        out["notebook_baseline"] = -IsolationForest(
            n_estimators=200, random_state=seed, n_jobs=-1
        ).fit(X).score_samples(X)

    return out


# ── Main analysis run ─────────────────────────────────────────────────────────

def run(
    ad,
    method: str = "spatial",
    top_pct: float = 5.0,
    n_hvg: int = 2000,
    n_pcs: int = 30,
    k: int = 6,
    n_genes: int = 20,
    n_clusters: int = 8,
) -> dict:
    """Full analysis pipeline: preprocess → score → DE genes → return result dict."""
    if method not in METHODS:
        raise ValueError(f"method must be one of {METHODS}")

    ad = preprocess(ad, n_hvg, n_pcs)
    scores_all = score_spots(ad, k=k, seed=42)
    score = scores_all[method]

    flag = score >= np.percentile(score, 100 - top_pct)
    ad.obs["anomaly"] = pd.Categorical(np.where(flag, "anomalous", "normal"))
    ad.obs["cluster"] = (
        KMeans(n_clusters, n_init=10, random_state=0)
        .fit_predict(ad.obsm["X_pca"])
        .astype(str)
    )

    # ── Differential expression ────────────────────────────────────────────
    genes, expr = [], {}
    if flag.sum() >= 3:
        sc.tl.rank_genes_groups(
            ad, "anomaly",
            groups=["anomalous"],
            reference="normal",
            method="wilcoxon",
            layer="lognorm",
            use_raw=False,
        )
        de = sc.get.rank_genes_groups_df(ad, "anomalous")
        de = de[(de.pvals_adj < 0.05) & (de.logfoldchanges > 0.5)].head(n_genes)
        genes = [
            dict(
                gene=r.names,
                lfc=float(r.logfoldchanges),
                padj=float(r.pvals_adj),
                score=float(r.scores),
            )
            for r in de.itertuples()
        ]
        if genes:
            M = ad[:, [g["gene"] for g in genes]].layers["lognorm"]
            M = M.toarray() if hasattr(M, "toarray") else np.asarray(M)
            expr = {g["gene"]: np.round(M[:, i], 3).tolist() for i, g in enumerate(genes)}

    # ── Cluster summary ────────────────────────────────────────────────────
    ct = pd.crosstab(ad.obs["cluster"], ad.obs["anomaly"])
    if "anomalous" not in ct:
        ct["anomalous"] = 0
    clusters = [
        dict(
            cluster=c,
            spots=int(ct.loc[c].sum()),
            flagged=int(ct.loc[c, "anomalous"]),
            frac=float(ct.loc[c, "anomalous"] / ct.loc[c].sum()),
        )
        for c in ct.index
    ]

    xy = ad.obsm["spatial"]

    # Include all method scores for the colour-by dropdown
    all_scores = {m: np.round(scores_all[m], 4).tolist() for m in METHODS}

    return dict(
        n_spots=int(ad.n_obs),
        n_flagged=int(flag.sum()),
        method=method,
        spots=dict(
            id=ad.obs_names.tolist(),
            x=xy[:, 0].tolist(),
            y=xy[:, 1].tolist(),
            score=np.round(score, 4).tolist(),
            anomaly=flag.tolist(),
            cluster=ad.obs["cluster"].tolist(),
            all_scores=all_scores,
        ),
        genes=genes,
        expr=expr,
        clusters=sorted(clusters, key=lambda c: -c["frac"]),
    )
