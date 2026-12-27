"""Graph Autoencoder for spatial transcriptomics anomaly detection.

Architecture overview
---------------------
A graph autoencoder (GAE) learns to reconstruct each spot's PCA embedding
from a latent code that is derived from spatially-smoothed features.  Spots
whose original expression profile contradicts their spatial context incur a
high reconstruction error and are flagged as anomalous.

Two-phase pipeline:
  1. Graph smoothing  (L rounds of mean aggregation over the spatial k-NN graph)
        z̃_i^(0) = z_i
        z̃_i^(l) = (z̃_i^(l-1) + Σ_{j∈N(i)} z̃_j^(l-1)) / (k + 1)   for l = 1…L

  2. Linear encoder–decoder (fit on smoothed representations)
        enc(·) = PCA down-projection: ℝ^d → ℝ^r
        dec(·) = PCA inverse projection: ℝ^r → ℝ^d
        ẑ_i   = dec(enc(z̃_i))

  3. Reconstruction error as anomaly score
        s_i = ‖z_i − ẑ_i‖₂

A spot is anomalous when its *original* embedding z_i is far from what the
decoder predicts for a spatially-smoothed neighbourhood-consistent version z̃_i.

References
----------
- Kipf & Welling, "Variational Graph Auto-Encoders," NeurIPS Workshop 2016.
  https://arxiv.org/abs/1611.07308
- Dong & Li, "SEDR: deep learning-based data embedding for spatial transcriptomics
  analysis," PLOS Computational Biology 2022.
- Zhao et al., "SpaGCN," Nature Methods 2021.
"""
from __future__ import annotations

import numpy as np
from sklearn.decomposition import PCA

from .pipeline import spatial_knn


def score_graph_ae(
    ad,
    k: int = 6,
    n_latent: int = 10,
    n_layers: int = 2,
    seed: int = 42,
) -> np.ndarray:
    """Compute per-spot Graph Autoencoder reconstruction errors.

    Parameters
    ----------
    ad : AnnData
        Must contain ``obsm["X_pca"]`` (PCA coordinates) and
        ``obsm["spatial"]`` (2-D tissue coordinates).
    k : int
        Spatial neighbourhood size (number of nearest neighbours).
    n_latent : int
        Dimensionality of the latent (bottleneck) space.
    n_layers : int
        Number of graph-smoothing rounds (depth of the 'encoder graph').
    seed : int
        Random seed for PCA.

    Returns
    -------
    scores : np.ndarray, shape (n_spots,)
        Per-spot reconstruction errors; higher = more anomalous.

    Notes
    -----
    * The encoder and decoder are both linear (PCA), making the approach
      fully interpretable and free of deep-learning dependencies.
    * The encoder is **fit on the smoothed representation** z̃, so it learns
      what is 'normal' for a spatially consistent spot.  Truly anomalous spots
      have a large gap between z (original) and ẑ (decoded from z̃).
    """
    Z: np.ndarray = ad.obsm["X_pca"].copy()
    xy: np.ndarray = ad.obsm["spatial"]
    idx = spatial_knn(xy, k)  # shape (n, k)

    # ── 1. Multi-layer graph smoothing ────────────────────────────────────
    Z_smooth = Z.copy()
    for _ in range(n_layers):
        # Aggregate: own features + sum of neighbour features, then normalise
        nbr_sum = Z_smooth[idx].sum(axis=1)          # (n, d)
        Z_smooth = (Z_smooth + nbr_sum) / (k + 1)   # (n, d)

    # ── 2. PCA encoder / decoder (fit on smoothed representations) ────────
    r = min(n_latent, Z_smooth.shape[1] - 1, Z_smooth.shape[0] - 1)
    if r < 1:
        # Degenerate case: fall back to zero scores
        return np.zeros(len(Z))

    pca = PCA(n_components=r, random_state=seed)
    Z_latent = pca.fit_transform(Z_smooth)        # encode z̃ → latent
    Z_hat = pca.inverse_transform(Z_latent)       # decode latent → ẑ

    # ── 3. Reconstruction error on ORIGINAL embeddings ───────────────────
    scores: np.ndarray = np.linalg.norm(Z - Z_hat, axis=1)
    return scores
