# Spatial Anomaly Explorer

Spot-level anomaly detection for spatial transcriptomics (Visium-style) + DE genes + PubMed context.

## Run
```bash
pip install -r requirements.txt
export ENTREZ_EMAIL=you@example.com      # PubMed asks for a real email
uvicorn backend.main:app --reload        # open http://127.0.0.1:8000
```
UI: pick demo data (or upload `.h5ad` with raw counts in `.X` and `obsm['spatial']`), choose method, run, click genes.

## Paper benchmark
```bash
python -m spatial_anomaly.evaluate --demo visium_mouse_brain --seeds 5 --out benchmark.csv
```
Injects known anomalies (isolated spots + small blobs) and reports AUROC / AP for: notebook baseline, global, local, spatial.

## Optional SciBERT scoring
`pip install torch transformers` then `USE_SCIBERT=1 uvicorn backend.main:app`. Default is keyword scoring (no 440 MB download).
