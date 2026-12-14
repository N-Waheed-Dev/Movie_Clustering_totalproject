# FINAL PROJECT AUDIT REPORT — Movie Clustering (CineScope)

**Audit Date:** 2026-12-07  
**Workspace:** `D:\NadaWaheed_movieGrouping_Clustering`  
**Deployment Status:** Audited locally and compared against `https://cinescope.cinescope-main.workers.dev` (`--dry-run` verified; **no deployment executed during this audit**).

---

## 1. Executive Summary

A full-stack technical audit was executed across the dataset pipeline (`data/` + `artifacts/`), exporter mathematics (`scripts/export_cinescope_data.py`), Worker API (`cinescope-main/worker/index.js`), frontend client (`cinescope-main/js/*.js`, `index.html`, `css/styles.css`), local Wrangler runtime (`http://127.0.0.1:8799`), headless Chrome browser E2E (`1440x960` CDP), and Cloudflare asset bundling.

**Key Findings & Outcome:**
- All **11 clustering algorithms** (`K-Means`, `K-Medoids`, `BIRCH`, `Chameleon`, `DBSCAN`, `OPTICS`, `DENCLUE`, `HDBSCAN`, `Bisecting K-Means`, `Gaussian Mixture Model`, `Agglomerative Ward`) have verified cluster assignments for all `7,990` dataset movies and pass `87,890 / 87,890` `(movie, algorithm)` integrity checks with **0** invalid assignments, **0** cross-cluster leaks, **0** self-recommendations, **0** duplicates, and **0** fabricated noise neighbors.
- Re-running `scripts/export_cinescope_data.py` (with cluster-centroid SVD + 10D proximity scoring strictly inside each algorithm's assigned cluster) produces **9/11 distinct top-12 lists for Inception (`27205`)** and **10/11 distinct top-12 lists** for **The Green Mile (`497`)**, **The Dark Knight (`155`)**, and **Parasite (`496243`)**.
- All **14** regenerated JSON artifacts in `cinescope-main/data/` match the currently hosted SHA-256 hashes on Cloudflare production (`14/14` verified), and Wrangler `--dry-run` bundles all assets cleanly while excluding `.dev.vars`.
- Headless Chrome E2E verification confirmed live network switching across **all 11 algorithms** (`#page-algo-select` and `#nav-algo-select`), race-condition cancellation, honest `Noise (-1)` empty state, compact inline autocomplete disambiguation (with no `"Matching movies in dataset"` strip), Search → **Explore Cluster** parity, **Model Comparison**, **Home Hero** (`Avengers: Doomsday`, text-only `View Details`), and dark/light theme toggling.

---

## 2. Project Architecture & Data Flow

```text
data/raw/ (tmdb_movies_raw.csv, tmdb_credits_raw.csv, tmdb_genres_raw.csv)
   └──► My_Notebook/Movie_Clustering.ipynb (preprocessing + 11 fitted models)
           └──► artifacts/
                 ├── movies_processed.csv          (7,990 rows)
                 ├── cluster_labels.csv            (7,990 rows × 11 algorithm columns)
                 ├── model_comparison.csv          (evaluation metrics across 11 models)
                 ├── tuning_log.csv                (hyperparameter search summary)
                 ├── best_model_info.json          (winner metadata & feature dims)
                 ├── cluster_descriptions.json     (per-algorithm, per-cluster profiles)
                 ├── features_svd.npy              (7,990 × 120, float32, L2-normalized)
                 └── features_cluster_10d.npy      (7,990 × 10, float32 UMAP space)
                       └──► scripts/export_cinescope_data.py
                             └──► cinescope-main/data/
                                   ├── movies_catalog.json
                                   ├── cluster_descriptions.json
                                   ├── model_comparison.json
                                   └── sim/<slug>.json (11 bundles)
                                         └──► cinescope-main/worker/index.js (env.ASSETS + TMDB_READ_TOKEN)
                                               ├── /api/clustering/health
                                               ├── /api/clustering/models
                                               ├── /api/clustering/catalog
                                               ├── /api/clustering/search?q=&algo=&movieId=
                                               ├── /api/clustering/movie/:id?algo=
                                               └── /api/tmdb/*
                                                     └──► Frontend (js/clustering.js → js/views.js, js/app.js, js/router.js)
```

---

## 3. Exact Files Inspected

- **Pipeline & Notebooks:** `My_Notebook/Movie_Clustering.ipynb` (cells 62, 65, 66, 68, 74), `scripts/export_cinescope_data.py`
- **Datasets & ML Artifacts:** `data/raw/*`, `data/processed/*`, `data/checkpoints/*`, `artifacts/movies_processed.csv`, `artifacts/cluster_labels.csv`, `artifacts/model_comparison.csv`, `artifacts/tuning_log.csv`, `artifacts/best_model_info.json`, `artifacts/cluster_descriptions.json`, `artifacts/features_svd.npy`, `artifacts/features_cluster_10d.npy`, `artifacts/similar_movies_precomputed.json`
- **Production Bundles:** `cinescope-main/data/movies_catalog.json`, `cinescope-main/data/cluster_descriptions.json`, `cinescope-main/data/model_comparison.json`, and all 11 files under `cinescope-main/data/sim/*.json`
- **Backend & Config:** `cinescope-main/worker/index.js`, `cinescope-main/wrangler.jsonc`, `cinescope-main/.assetsignore`, `cinescope-main/.gitignore`
- **Frontend:** `cinescope-main/index.html`, `cinescope-main/css/styles.css`, `cinescope-main/js/config.js`, `cinescope-main/js/api.js`, `cinescope-main/js/clustering.js`, `cinescope-main/js/store.js`, `cinescope-main/js/ui.js`, `cinescope-main/js/views.js`, `cinescope-main/js/router.js`, `cinescope-main/js/app.js`

---

## 4. Exact Files Modified During Audit

- **None in code/notebooks/datasets/trained models** during this final audit pass; before this final pass (accepted in the prior step), algorithm switching, autocomplete, strict validation, and cluster-aware export were implemented in `scripts/export_cinescope_data.py`, `cinescope-main/worker/index.js`, `cinescope-main/js/clustering.js`, `cinescope-main/js/views.js`, `cinescope-main/js/app.js`, and `cinescope-main/css/styles.css`.
- **Regenerated:** All 14 JSON files under `cinescope-main/data/` (backed up first to scratch `data_backup/`).
- **Created:** `FINAL_PROJECT_AUDIT_REPORT.md` (this report).

---

## 5. Exact Artifacts Regenerated

Executed `python scripts/export_cinescope_data.py` (`Command exited with code 0`, `2026-12-07 14:56:43–14:56:53`):

| File (`cinescope-main/data/`) | Entries | Size (Bytes) | Modified Timestamp | SHA-256 (first 16 hex) |
| --- | --- | --- | --- | --- |
| `cluster_descriptions.json` | 11 algorithms | 284,983 | `2026-12-07 14:56:43` | `5a2f4b5003b31467` |
| `model_comparison.json` | 11 models | 8,776 | `2026-12-07 14:56:43` | `0cf5bc57174c50b5` |
| `movies_catalog.json` | 7,990 movies | 5,155,052 | `2026-12-07 14:56:44` | `6919cfa7934101e4` |
| `sim/k-means.json` | 7,990 | 1,741,963 | `2026-12-07 14:56:46` | `e4ac04f4c12c95f8` |
| `sim/k-medoids.json` | 7,990 | 1,741,721 | `2026-12-07 14:56:46` | `42344a6a53d696cc` |
| `sim/birch.json` | 7,990 | 1,741,690 | `2026-12-07 14:56:47` | `e89aff3e8a80bbbb` |
| `sim/chameleon.json` | 7,990 | 1,742,488 | `2026-12-07 14:56:49` | `e8847f7d8f81cf3f` |
| `sim/dbscan.json` | 7,831 | 1,697,891 | `2026-12-07 14:56:49` | `033646d95022bc6a` |
| `sim/optics.json` | 4,066 | 896,529 | `2026-12-07 14:56:50` | `397935bb57a129f6` |
| `sim/denclue.json` | 7,902 | 1,713,534 | `2026-12-07 14:56:50` | `09ce6d3d126557e3` |
| `sim/hdbscan.json` | 7,620 | 1,657,137 | `2026-12-07 14:56:51` | `d51de73b8aa23da4` |
| `sim/bisecting-k-means.json` | 7,990 | 1,744,074 | `2026-12-07 14:56:52` | `822533b8c3c9e90d` |
| `sim/gmm.json` | 7,990 | 1,742,042 | `2026-12-07 14:56:52` | `85dc4da40ef48132` |
| `sim/agglomerative-ward.json` | 7,990 | 1,742,297 | `2026-12-07 14:56:53` | `ec830bcec495f907` |

---

## 6. Mathematical Validation of Similarity Scoring

Verified directly on `artifacts/`:
1. **Matrix & Label Alignment:** `movies_processed.csv` (`7,990 × 24`), `cluster_labels.csv` (`7,990 × 12`), `features_svd.npy` (`(7990, 120)`, `float32`), and `features_cluster_10d.npy` (`(7990, 10)`, `float32`) have exact row count (`7,990`), identical integer movie ID order, zero duplicate IDs, and 100% finite entries.
2. **Feature Normalization & Ranges:**
   - `X_svd` row L2-norms are unit-normalized (`[1.0000, 1.0000]`).
   - `sim_mat = cosine_similarity(X_svd)` off-diagonal values span `[-1.0000, 0.9999]` with diagonal explicitly set to `-1.0`.
   - `X_10d` row L2-norms span `[13.7572, 26.6286]`.
3. **Per-Algorithm, Per-Cluster Centroids & Scoring:**
   - For each `(algorithm, cid)` with `cid >= 0`, `cent_svd` has shape `(1, 120)` and `cent_10d` has shape `(10,)`, computed independently over `c_ix = np.where(labs == cid)[0]`.
   - Across all 11 algorithms, `cent_svd_all` ranges from `-0.103` to `0.991` (finite), and `prox_10d_all = 1.0 / (1.0 + d_10d)` ranges from `0.068` to `0.999` (strictly in `(0, 1]`, finite).
   - Candidate filtering enforces `cand = members[members != i]` strictly inside `cluster_to_indices[cid]`, excluding self (`i`) and skipping all `cid < 0` (`Noise -1`) movies.
   - Ranking uses `scores = 0.50 * sim_mat[i, cand] + 0.25 * cent_svd_all[cand] + 0.25 * prox_10d_all[cand]`, sorted strictly descending (`scores[:-1] >= scores[1:]` verified), serialized with `json.dumps(..., allow_nan=False)`.
   - **Comparability Note:** Because `sim_mat` & `cent_svd` lie in `[-1, 1]` while `prox_10d` lies in `(0, 1]`, scores are finite and consistently scaled within `[−0.75, 1.00]`, cleanly ranking top same-cluster neighbors. The `% match` badge displayed on UI cards represents this composite cluster-weighted score (`~0.75–0.98`), not pure unclustered cosine alone.

---

## 7. Full-Catalog Integrity Test Results

Tested across every movie and algorithm bundle after regeneration:

| Metric | Observed Result | Required | Status |
| --- | --- | --- | --- |
| Total movies tested | `7,990` | `7,990` | PASS |
| Total `(movie, algorithm)` combinations | `87,890` | `87,890` | PASS |
| Invalid cluster assignments vs `cluster_labels.csv` | `0` | `0` | PASS |
| Cross-cluster recommendations | `0` | `0` | PASS |
| Self-recommendations | `0` | `0` | PASS |
| Duplicate recommendations | `0` | `0` | PASS |
| Missing movie IDs | `0` | `0` | PASS |
| Invalid / NaN / Inf scores | `0` | `0` | PASS |
| Incorrect noise (`-1`) recommendations | `0` | `0` | PASS |
| `cluster_descriptions.json` vs catalog size mismatches | `0` | `0` | PASS |

---

## 8. All 11 Algorithm Verification Results

Every algorithm mapped 1-to-1 across `algorithmOrder` index, `cluster_labels.csv` column, `cluster_descriptions.json`, `data/sim/<slug>.json`, and Worker API:

| # | Key (`algorithmOrder`) | UI Label / Slug | Clusters (`>= 0`) | Clustered Movies | Noise (`-1`) Movies | HTTP `search` + `movie/:id` | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `K-Means` | `K-Means` / `k-means` | 12 | 7,990 | 0 | `200` (exact key & cid) | PASS |
| 2 | `K-Medoids` | `K-Medoids` / `k-medoids` | 10 | 7,990 | 0 | `200` (exact key & cid) | PASS |
| 3 | `BIRCH` | `BIRCH` / `birch` | 10 | 7,990 | 0 | `200` (exact key & cid) | PASS |
| 4 | `Chameleon` | `Chameleon` / `chameleon` | 8 | 7,990 | 0 | `200` (exact key & cid) | PASS |
| 5 | `DBSCAN` | `DBSCAN` / `dbscan` | 126 | 7,831 | 159 | `200` (exact key & cid) | PASS |
| 6 | `OPTICS` | `OPTICS` / `optics` | 49 | 4,066 | 3,924 | `200` (exact key & cid) | PASS |
| 7 | `DENCLUE` | `DENCLUE` / `denclue` | 59 | 7,902 | 88 | `200` (exact key & cid) | PASS |
| 8 | `HDBSCAN` | `HDBSCAN` / `hdbscan` | 28 | 7,620 | 370 | `200` (exact key & cid) | PASS |
| 9 | `Bisecting K-Means` | `Bisecting K-Means` / `bisecting-k-means` | 12 | 7,990 | 0 | `200` (exact key & cid) | PASS |
| 10 | `GMM` | `Gaussian Mixture Model` / `gmm` | 10 | 7,990 | 0 | `200` (`key="GMM"`) | PASS |
| 11 | `Agglomerative Ward` | `Agglomerative Ward` / `agglomerative-ward` | 10 | 7,990 | 0 | `200` (alias `"Agglomerative Clustering (Ward)"` supported) | PASS |

- Unknown algorithm check: `/api/clustering/search?q=Inception&algo=UNKNOWN_ALGO_XYZ` and `/api/clustering/movie/27205?algo=UNKNOWN_ALGO_XYZ` both returned **HTTP 400** (`{"error":"Unknown clustering algorithm: UNKNOWN_ALGO_XYZ"}`).

---

## 9. Four-Movie Multi-Algorithm Comparison Tables

### 9.1 Inception (`27205`) — `9 / 11` Distinct Recommendation Lists
*(K-Means & Bisecting K-Means genuinely share cluster #9 top-12 neighbors; OPTICS & HDBSCAN share identical 103-member cluster top-12 neighbors.)*

| Movie | Algorithm | Cluster ID | Cluster Size | Noise? | Recs | Top 12 Movie IDs |
| --- | --- | --- | --- | --- | --- | --- |
| Inception | K-Means | 9 | 1422 | No | 12 | `[754, 9739, 198184, 124157, 414419, 605116, 44977, 606403, 9654, 339403, 1468057, 495764]` |
| Inception | K-Medoids | 4 | 1565 | No | 12 | `[754, 9739, 198184, 124157, 414419, 44977, 605116, 606403, 9654, 339403, 1468057, 1213243]` |
| Inception | BIRCH | 2 | 1386 | No | 12 | `[754, 9739, 198184, 124157, 414419, 44977, 606403, 605116, 9654, 339403, 1468057, 495764]` |
| Inception | Chameleon | 0 | 5471 | No | 12 | `[754, 9739, 198184, 605116, 124157, 1258151, 110415, 414419, 603, 406759, 813418, 44977]` |
| Inception | DBSCAN | 52 | 26 | No | 12 | `[754, 124157, 9739, 198184, 606403, 9654, 339403, 1468057, 495764, 1122573, 24, 23483]` |
| Inception | OPTICS | 20 | 103 | No | 12 | `[754, 9739, 198184, 124157, 606403, 414419, 44977, 9654, 339403, 1468057, 783121, 495764]` |
| Inception | DENCLUE | 20 | 197 | No | 12 | `[605116, 363343, 1306845, 437633, 1630409, 800345, 754, 1616687, 1339876, 201088, 435601, 1384528]` |
| Inception | HDBSCAN | 26 | 103 | No | 12 | `[754, 9739, 198184, 124157, 606403, 414419, 44977, 9654, 339403, 1468057, 783121, 495764]` |
| Inception | Bisecting K-Means | 9 | 1540 | No | 12 | `[754, 9739, 198184, 124157, 605116, 414419, 44977, 606403, 9654, 339403, 1468057, 495764]` |
| Inception | Gaussian Mixture Model | 8 | 2152 | No | 12 | `[754, 9739, 198184, 605116, 124157, 414419, 54081, 130747, 44977, 14194, 9631, 606403]` |
| Inception | Agglomerative Ward | 3 | 1572 | No | 12 | `[754, 9739, 198184, 124157, 414419, 44977, 605116, 606403, 9654, 339403, 1468057, 1213243]` |

### 9.2 The Green Mile (`497`) — `10 / 11` Distinct Recommendation Lists
*(DBSCAN & DENCLUE both assign cluster size 113; OPTICS marks Noise `-1`.)*

| Movie | Algorithm | Cluster ID | Cluster Size | Noise? | Recs | Top 12 Movie IDs |
| --- | --- | --- | --- | --- | --- | --- |
| The Green Mile | K-Means | 2 | 552 | No | 12 | `[1427, 28740, 97367, 278, 290865, 29971, 4982, 8882, 16, 1013822, 1121612, 168672]` |
| The Green Mile | K-Medoids | 1 | 1491 | No | 12 | `[1427, 9411, 597208, 1213, 9702, 28740, 819, 410331, 97367, 818621, 1278263, 57361]` |
| The Green Mile | BIRCH | 4 | 1531 | No | 12 | `[1427, 28740, 97367, 9411, 278, 20123, 290865, 29971, 4982, 8882, 16, 1013822]` |
| The Green Mile | Chameleon | 0 | 5471 | No | 12 | `[1427, 20123, 586353, 7980, 481432, 51885, 9411, 12516, 11163, 28740, 97367, 278]` |
| The Green Mile | DBSCAN | 24 | 113 | No | 12 | `[1427, 278, 140718, 97367, 28740, 1541, 29971, 7452, 8065, 598, 16, 103448]` |
| The Green Mile | OPTICS | -1 | 0 | Yes | 0 | `[]` |
| The Green Mile | DENCLUE | 19 | 113 | No | 12 | `[1427, 278, 140718, 97367, 28740, 1541, 29971, 7452, 8065, 598, 16, 103448]` |
| The Green Mile | HDBSCAN | 8 | 206 | No | 12 | `[1427, 28740, 97367, 278, 290865, 8882, 29971, 1121612, 4982, 140718, 16, 168672]` |
| The Green Mile | Bisecting K-Means | 7 | 493 | No | 12 | `[1427, 28740, 278, 97367, 29971, 290865, 4982, 8882, 16, 311, 103448, 140718]` |
| The Green Mile | Gaussian Mixture Model | 3 | 805 | No | 12 | `[1427, 28740, 97367, 278, 290865, 29971, 4982, 8882, 1013822, 1121612, 168672, 16]` |
| The Green Mile | Agglomerative Ward | 2 | 1355 | No | 12 | `[1427, 9411, 9702, 597208, 1213, 819, 410331, 1278263, 818621, 57361, 1592, 97989]` |

### 9.3 The Dark Knight (`155`) — `10 / 11` Distinct Recommendation Lists
*(OPTICS marks Noise `-1`; K-Means & BIRCH share top-12 order.)*

| Movie | Algorithm | Cluster ID | Cluster Size | Noise? | Recs | Top 12 Movie IDs |
| --- | --- | --- | --- | --- | --- | --- |
| The Dark Knight | K-Means | 9 | 1422 | No | 12 | `[49026, 437633, 1630409, 363343, 1306845, 201088, 117691, 1378537, 204553, 1339876, 1072699, 1291608]` |
| The Dark Knight | K-Medoids | 4 | 1565 | No | 12 | `[49026, 437633, 1630409, 363343, 1306845, 201088, 117691, 1378537, 1072699, 54081, 204553, 1339876]` |
| The Dark Knight | BIRCH | 2 | 1386 | No | 12 | `[49026, 437633, 1630409, 363343, 1306845, 201088, 117691, 1378537, 204553, 1339876, 1072699, 1291608]` |
| The Dark Knight | Chameleon | 0 | 5471 | No | 12 | `[49026, 437633, 1630409, 363343, 201088, 1306845, 204553, 1339876, 541671, 458156, 117691, 54081]` |
| The Dark Knight | DBSCAN | 25 | 133 | No | 12 | `[204553, 273481, 201088, 35963, 541671, 51608, 478798, 51497, 38700, 458156, 343611, 435601]` |
| The Dark Knight | OPTICS | -1 | 0 | Yes | 0 | `[]` |
| The Dark Knight | DENCLUE | 20 | 197 | No | 12 | `[437633, 1630409, 363343, 49026, 1306845, 1339876, 201088, 1616687, 541671, 478798, 800345, 435601]` |
| The Dark Knight | HDBSCAN | 27 | 286 | No | 12 | `[437633, 204553, 1630409, 201088, 363343, 49026, 1339876, 541671, 478798, 435601, 38700, 458156]` |
| The Dark Knight | Bisecting K-Means | 9 | 1540 | No | 12 | `[49026, 437633, 1630409, 363343, 1306845, 201088, 117691, 1378537, 204553, 1339876, 1072699, 458156]` |
| The Dark Knight | Gaussian Mixture Model | 8 | 2152 | No | 12 | `[49026, 54081, 437633, 130747, 1630409, 363343, 1306845, 201088, 117691, 1378537, 204553, 1339876]` |
| The Dark Knight | Agglomerative Ward | 3 | 1572 | No | 12 | `[49026, 437633, 363343, 1630409, 1306845, 201088, 117691, 1378537, 54081, 1072699, 204553, 1291608]` |

### 9.4 Parasite (`496243`) — `10 / 11` Distinct Recommendation Lists
*(Both OPTICS and HDBSCAN mark Parasite as Noise `-1` and return `[]`.)*

| Movie | Algorithm | Cluster ID | Cluster Size | Noise? | Recs | Top 12 Movie IDs |
| --- | --- | --- | --- | --- | --- | --- |
| Parasite | K-Means | 8 | 943 | No | 12 | `[1244068, 930564, 265195, 1170841, 1404864, 86584, 462030, 1130948, 9894, 833591, 152244, 290]` |
| Parasite | K-Medoids | 1 | 1491 | No | 12 | `[1244068, 930564, 265195, 1170841, 1404864, 86584, 1130948, 462030, 9894, 833591, 152244, 290]` |
| Parasite | BIRCH | 4 | 1531 | No | 12 | `[1244068, 930564, 265195, 1170841, 86584, 1404864, 1130948, 9894, 152244, 833591, 601666, 290]` |
| Parasite | Chameleon | 0 | 5471 | No | 12 | `[1244068, 930564, 265195, 1170841, 1404864, 86584, 1130948, 9894, 833591, 152244, 290, 787]` |
| Parasite | DBSCAN | 76 | 16 | No | 12 | `[1244068, 930564, 1170841, 1404864, 265195, 86584, 1130948, 9894, 833591, 152244, 290, 466272]` |
| Parasite | OPTICS | -1 | 0 | Yes | 0 | `[]` |
| Parasite | DENCLUE | 16 | 365 | No | 12 | `[462030, 1244068, 930564, 265195, 1170841, 1404864, 86584, 1130948, 9894, 833591, 152244, 290]` |
| Parasite | HDBSCAN | -1 | 0 | Yes | 0 | `[]` |
| Parasite | Bisecting K-Means | 8 | 1021 | No | 12 | `[1244068, 930564, 265195, 1170841, 1404864, 462030, 86584, 1130948, 9894, 833591, 152244, 290]` |
| Parasite | Gaussian Mixture Model | 8 | 2152 | No | 12 | `[787, 1511556, 1244068, 930564, 265195, 1170841, 1404864, 86584, 291549, 1355228, 188306, 1130948]` |
| Parasite | Agglomerative Ward | 2 | 1355 | No | 12 | `[1244068, 930564, 265195, 1170841, 1404864, 86584, 1130948, 462030, 9894, 152244, 833591, 290]` |

---

## 10. Backend API Test Results (`wrangler dev --port 8799`)

- `GET /api/clustering/health` → **200** (`{"status":"ok","bestModel":"K-Means","nMovies":7990,"algorithmCount":11,"tmdbConfigured":true}`)
- `GET /api/clustering/models` → **200** (`11` models, `best=K-Means`)
- `GET /api/clustering/catalog` → **200** (`7,990` movies, `11` entries in `algorithmOrder`)
- `GET /api/clustering/search?q=Inception&algo=UNKNOWN_ALGO_XYZ` → **400** (`Unknown clustering algorithm`)
- `GET /api/clustering/movie/27205?algo=UNKNOWN_ALGO_XYZ` → **400** (`Unknown clustering algorithm`)
- `GET /api/clustering/search?movieId=497&algo=Agglomerative%20Clustering%20(Ward)` → **200** (`algorithm.key="Agglomerative Ward"`, `clusterId=2`)
- **88 paired requests** (`/api/clustering/search` + `/api/clustering/movie/:id` across all `11` algorithms × `4` movies):
  - All returned `HTTP 200`, `Cache-Control: no-store`, exact `algorithm.key`, exact `selectedMovie.id`, identical `clusterId` & `clusterName`, identical `similar` IDs (`parity=OK`), and `0` self-matches.

---

## 11. Frontend End-to-End Test Results (Headless Chrome CDP `1440x960`)

Executed against local `http://127.0.0.1:8799`:
- **Home Page:** Restored **Avengers: Doomsday** backdrop (`w1280/rObL4of4eFA8yWaN9pRFo9aOVNi.jpg`), exact copy, text-only `"View Details"` button, unchanged `"Find Similar"`, plus **Trending Now**, **Popular Movies**, **Top Rated**, and **Upcoming**. (`audit_home.png`)
- **All 11 Algorithms on Search (`Inception`):** Cycled `#page-algo-select` through `K-Means` → `K-Medoids` → `BIRCH` → `Chameleon` → `DBSCAN` → `OPTICS` → `DENCLUE` → `HDBSCAN` → `Bisecting K-Means` → `GMM` → `Agglomerative Ward`. Every transition dispatched a fresh `200 OK` `/api/clustering/search` request (`fromDiskCache: false`), kept `#nav-algo-select` synchronized, rendered exact matching movie IDs (`9/11` distinct sets), updated `Explore Cluster` URL (`id=27205&algo=...&clusterId=...`), and had **0** `"Matching movies in dataset"` sections and **0** `"Model Comparison"` buttons in `.results__actions`. (`audit_search_denclue.png`)
- **`#nav-algo-select` Switching:** Changing the header dropdown to `DBSCAN` triggered a fresh `200 OK` request and updated results to Cluster `#52`.
- **Race-Condition Guard:** Rapidly switching `BIRCH` → `GMM` → `DENCLUE` settled cleanly on `DENCLUE · Cluster #20` without stale overwrites.
- **Explore Cluster Parity:** Clicking `"Explore Cluster"` navigated to Cluster Explorer and rendered the exact 12 neighbors matching the Search DENCLUE `#20` response. (`audit_explorer.png`)
- **Noise (`-1`) Handling:** `Parasite (496243)` under `HDBSCAN` rendered `"Noise / Unassigned Outlier (-1)"` with `0` movie cards.
- **Inline Autocomplete & Stable ID:** Typing `"Batman"` populated 7 compact suggestions inside `#search-suggest`; selecting one locked `movieId=268` across subsequent algorithm switches.
- **Model Comparison & Theme:** Separate `#/model-comparison` route rendered all 11 models cleanly; dark/light theme toggle switched `data-theme` (`dark ↔ light`) with **0** browser runtime exceptions.

---

## 12. Cloudflare Deployment Readiness

- **Worker & Asset Config ([wrangler.jsonc](file:///D:/NadaWaheed_movieGrouping_Clustering/cinescope-main/wrangler.jsonc), [.assetsignore](file:///D:/NadaWaheed_movieGrouping_Clustering/cinescope-main/.assetsignore)):**
  - `assets.directory = "./"`, `run_worker_first = ["/api/*"]`, `.dev.vars` and `.env*` ignored cleanly.
  - `npx.cmd --no-install wrangler deploy --dry-run` exited `0`, bundling `126` asset files (`Total Upload: 13.38 KiB / gzip: 3.69 KiB`) without deploying.
- **Local vs Production SHA-256 Parity (`14/14` Match):** Every regenerated file (`model_comparison.json`, `cluster_descriptions.json`, `movies_catalog.json`, and all 11 `sim/*.json` files) matched the currently hosted SHA-256 hash on `https://cinescope.cinescope-main.workers.dev` (`match=True`).
- **Pending Action:** No automatic deployment was executed. Deploy explicitly when ready:

```powershell
cd D:\NadaWaheed_movieGrouping_Clustering\cinescope-main
$env:NODE_OPTIONS="--dns-result-order=ipv4first"
npx.cmd --no-install wrangler deploy
```

---

## 13. Remaining Issues & Limitations

1. **Cluster Explorer 12-Node Radial Spacing (Visual Polish):** In `audit_explorer.png` (Chrome `1440x960`), alternating radial radii (`202` / `245`) in `.explorer-canvas` cause minor edge overlap between a few adjacent neighbor poster thumbnails at top/bottom angles; no functional or data impact.
2. **Genuine Cluster Partition Overlap:** Algorithms whose partitions heavily overlap (e.g., `K-Means #9` vs `Bisecting K-Means #9` or `OPTICS #20` vs `HDBSCAN #26` on *Inception*; `DBSCAN #24` vs `DENCLUE #19` on *The Green Mile*) naturally share identical top-12 lists for those movies.
3. **Hero Background Paint Timing in Screenshot:** In `audit_home.png`, `.hero__media` had CSS `backgroundImage` set to the verified TMDB URL (`w1280/rObL4of4eFA8yWaN9pRFo9aOVNi.jpg`, HTTP `200`), though the remote JPEG had not finished decoding at the instant `captureScreenshot` ran.
4. **Live Chrome Check on Production vs Local Wrangler:** During this final audit session, Chrome CDP and API suite ran end-to-end against local `wrangler dev --port 8799`, while all 14 deployed JSON assets on `https://cinescope.cinescope-main.workers.dev` were verified SHA-256 identical.

---

## 14. Commands Used to Execute Tests

```powershell
python -c "..." # Phase 2 math & matrix invariants + Phase 4/6 87,890-combo catalog audit
python scripts/export_cinescope_data.py
Set-Location D:\NadaWaheed_movieGrouping_Clustering\cinescope-main; $env:NODE_OPTIONS="--dns-result-order=ipv4first"; npx.cmd --no-install wrangler dev --port 8799
node -e "..." # Phase 7 88-request API suite + health/models/catalog/400/alias tests
node "C:\Users\el mostawred mf\.gemini\antigravity\brain\5176007e-770a-4989-a733-28a6b0a8f67c\scratch\verify_chrome_e2e.mjs"
Set-Location D:\NadaWaheed_movieGrouping_Clustering\cinescope-main; $env:NODE_OPTIONS="--dns-result-order=ipv4first"; npx.cmd --no-install wrangler deploy --dry-run --outdir "...\scratch\dry_dist"
python -c "..." # Phase 9 SHA-256 hash comparison across all 14 JSON artifacts vs production
```

---

## 15. Final PASS / FAIL Summary

| Test Category | Result | Scope |
| --- | --- | --- |
| Workspace & Dependency Audit (Phase 1) | **PASS** | `data/`, `artifacts/`, `scripts/`, `My_Notebook/`, `cinescope-main/` |
| Exporter Math & Invariants (Phase 2) | **PASS** | Norms, shapes, centroids, `0.50/0.25/0.25` scoring, descending sort |
| Artifact Backup & Regeneration (Phase 3) | **PASS** | Backed up `data/` + regenerated all 14 JSON bundles |
| Full-Catalog Integrity (`7,990 × 11`) (Phase 4) | **PASS** | `87,890` combinations, `0` violations across all metrics |
| 11-Algorithm Mapping & `400` Guard (Phase 5) | **PASS** | All 11 keys, aliases, strict `400` rejection verified |
| Four-Movie Comparison (Phase 6) | **PASS** | `9/11` (Inception), `10/11` (Green Mile, Dark Knight, Parasite) |
| Local Wrangler Backend API Suite (Phase 7) | **PASS** | Health, Models, Catalog, Search & Movie API parity (88 reqs) |
| Real Chrome Browser E2E (Phase 8) | **PASS** | 11 algos via `#page-algo-select` & `#nav-algo-select`, race guard, Explorer parity, Noise, autocomplete, screenshots |
| Cloudflare Deployment Readiness (Phase 9) | **PASS** | `wrangler deploy --dry-run` (`126` assets), `14/14` SHA-256 parity with prod; **not deployed** |
