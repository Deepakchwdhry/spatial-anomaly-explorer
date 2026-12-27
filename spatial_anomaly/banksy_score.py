"""BANKSY-style neighbourhood-augmented anomaly scoring for spatial transcriptomics.

Reference: Singhal et al. "BANKSY unifies cell typing and tissue domain segmentation
for scalable spatial omics data analysis." Nature Genetics 56, 431–441 (2024).
https://doi.org/10.1038/s41588-024-01664-3

Core idea: each spot's feature vector is augmented with a weighted average of its
spatial neighbours' embeddings before anomaly scoring. This allows the detector to
catch spots that are transcriptomically unusual *even in the context of their local
spatial microenvironment* — a strictly harder and more biologically meaningful
criterion than global rarity alone.

Mathematical formulation:
    z_aug_i = [(1-λ)·z_i ‖ λ·(1/k)·Σ_{j∈N(i)} z_j]

where z_i ∈ ℝ^d is spot i's PCA embedding, N(i) is its k nearest spatial
neighbours, λ ∈ [0,1] is the neighbourhood weight (default 0.2), and ‖ denotes
concatenation. The augmented features are then passed to an Isolation Forest.
"""
from __future__ import annotations

import numpy as np
from sklearn.ensemble import IsolationForest

from .pipeline import spatial_knn


def score_banksy(
    ad,
    k: int = 6,
    lambda_: float = 0.2,
    n_estimators: int = 300,
    seed: int = 42,
) -> np.ndarray:
    """Return per-spot BANKSY anomaly scores (higher = more anomalous).

    Parameters
    ----------
    ad : AnnData
        Must contain ``obsm["X_pca"]`` and ``obsm["spatial"]``.
    k : int
        Number of spatial nearest neighbours to include in the neighbourhood mean.
    lambda_ : float
        Neighbourhood weight ∈ [0, 1].  λ=0 → plain global Isolation Forest;
        λ=1 → purely neighbourhood-based (not recommended).
    n_estimators : int
        Number of trees in the Isolation Forest ensemble.
    seed : int
        Random seed for reproducibility.

    Returns
    -------
    scores : np.ndarray, shape (n_spots,)
        Anomaly scores; higher values indicate more anomalous spots.
    """
    Z: np.ndarray = ad.obsm["X_pca"]
    xy: np.ndarray = ad.obsm["spatial"]

    # Spatial k-NN indices, shape (n, k)
    idx = spatial_knn(xy, k)

    # Neighbourhood mean, shape (n, d)
    nbr_mean: np.ndarray = Z[idx].mean(axis=1)

    # Augmented feature matrix, shape (n, 2d)
    Z_aug = np.hstack([(1.0 - lambda_) * Z, lambda_ * nbr_mean])

    # Isolation Forest: negate so that higher = more anomalous
    scores = -IsolationForest(
        n_estimators=n_estimators,
        random_state=seed,
        n_jobs=-1,
    ).fit(Z_aug).score_samples(Z_aug)

    return scores
