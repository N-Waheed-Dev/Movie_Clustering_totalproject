# Clustering Validation Report (All 15 Algorithms — Notebook 2 Upgrade)

**Experiment ID**: `cinescope-research-upgrade-v2`  
**Generated Timestamp (UTC)**: `2026-12-13T13:53:08Z`  
**Dataset**: `7,990` processed movies (`SHA-256: 706dd5c6ac...`)  
**Feature Representation**: `7,990 × 120` L2-normalized Truncated SVD semantic matrix (similarity scoring) and `7,990 × 10` UMAP 10D manifold (clustering fit & internal evaluation; 2D UMAP reserved strictly for visualization)  
**Notebook Executed**: `My_Notebook/Movie_Clustering (2).ipynb` (Notebook 1 untouched)

---

## 1. Executive Validation Summary

| Category | Result | Scope & Evidence |
| :--- | :--- | :--- |
| **Clean Algorithm Implementation** | **PASS (15 / 15)** | 7 Main + 4 Bonus + 4 Verified Research algorithms executed in Notebook 2 (`#6.2` – `#8b.4`) |
| **Tuning & Model Selection Search** | **PASS (135 configs)** | Inductive holdout GridSearchCV (75/25) + Transductive multi-criteria/subsample search (`tuning_results.csv`) |
| **Repeated-Seed & Bootstrap Stability** | **PASS (15 / 15)** | 5 random seeds (42, 101, 202, 303, 404) + 6 paired 70% bootstrap resamples (`stability_results.csv`) |
| **Paired Statistical Comparisons** | **PASS (14 pairs vs #1)** | Paired Wilcoxon signed-rank + Cliff's delta + Holm-Bonferroni correction (`statistical_comparisons.json`) |
| **Visualizations & Architecture Diagrams** | **PASS (22 PNGs)** | 15 individual diagnostic suites + 4 comparison panels + 2 architecture diagrams + 1 statistical figure |
| **Exhaustive 7,990 × 15 Data & JSON Integrity** | **PASS (119,850 pairs)** | `verify_all_exports.py`: `0` bad clusters, `0` cross-cluster recs, `0` self-recs, `0` duplicates, `0` noise recs, `0` NaN/Inf |
| **Local Wrangler Backend APIs & Static Assets** | **PASS** | `test_wrangler_api_http.py`: `/api/clustering/{health,models,catalog,search,movie/:id}`, HTTP 400 on invalid algo, 22 PNGs, TMDB HTTP 200 (19 genres) |
| **CineScope Frontend DOM E2E Integration** | **PASS** | `test_frontend_dom_e2e.mjs` against live Wrangler (`http://127.0.0.1:8789/`): Model Comparison (all 4 tabs, filters, sort, 15/15 PNGs, modal), Search switching, Cluster Explorer SVG, Movie Detail (`Inception`), Home (`Avengers: Doomsday`) |
| **Chrome DevTools Live Browser UI Inspection** | **BLOCKED** | `chrome_devtools` MCP failed (`DevToolsActivePort` missing — Chrome remote debugging not enabled on host) |
| **Live Cloudflare Production Check** | **NOT DEPLOYED / AWAITING APPROVAL** | Cloudflare deployment intentionally withheld per instructions |

---

## 2. Mathematical & Algorithmic Review Across All 15 Methods

### 2.1 Existing Seven Required Algorithms (Fixed & Audited)
1. **K-Means (`Inductive`, `n_clusters=12`, `init=k-means++`, `n_init=10`)**: Lloyd squared Euclidean centroid minimization. Clean holdout GridSearchCV (`16` configs, all valid).
2. **K-Medoids (`Inductive`, `n_clusters=10`, `metric=euclidean`)**: True FasterPAM medoid selection via `kmedoids` package (`dissimilarity=20,511.83`), choosing actual movies as centroids (`487.37 MB` peak pairwise matrix).
3. **BIRCH (`Inductive`, `n_clusters=10`, `threshold=0.3`, `branching_factor=50`)**: CF-tree incremental summarization into `277` subclusters followed by global hierarchical agglomerative clustering (`0.58 MB` peak memory).
4. **Chameleon (`Transductive`, `n_clusters=8`, `n_sub=48`, `knn=15`, `alpha=2.0`)**: Replaced prior K-Means approximation bug with genuine **sparse symmetric 15-NN similarity graph** (`75,668` edges) -> recursive **Fiedler normalized spectral cut** (`eigsh`) bisection -> dynamic agglomerative merging maximizing $RI(C_i, C_j) \cdot RC(C_i, C_j)^\alpha$. Marked explicitly as **Transductive** (no fake `.predict()`).
5. **DBSCAN (`Semi-inductive`, `eps=1.55`, `min_samples=12`)**: Calibrated 15-NN distance knee search (`18` configs, `3` valid). Identifies `7,981` core samples and `9` isolated points (`0.11%` noise), forming `25` clusters (`min_size=18 < 79` fails strict granularity gate).
6. **OPTICS (`Transductive`, `min_samples=15`, `xi=0.015`, `min_cluster_size=120`)**: Reachability-ordering extraction (`32` clusters, `37.70%` noise). High silhouette (`0.6876`) reflects heavy rejection of boundary films as noise (`3,012` noise films) and exceeds the `<=10%` noise and `<=30` cluster gates.
7. **DENCLUE (`Transductive`, `sigma=1.05`, `xi=0.03`, `merge_tol=1.0`)**: Full Gaussian KDE gradient-ascent attractor convergence + density threshold filtering + attractor component graph merging (`26` clusters, `1.78%` noise, `sil=0.6010`). Exceeds strict per-cluster minimum (`min_size=54 < 79`).

### 2.2 Existing Four Bonus Algorithms
8. **HDBSCAN (`Transductive`, `min_cluster_size=100`, `min_samples=8`)**: Mutual-reachability condensed tree + excess-of-mass stability selection; `28` clusters, `4.63%` noise (`370` movies), mean membership probability `0.8339`, eligible **Rank #2**.
9. **Bisecting K-Means (`Inductive`, `n_clusters=12`, `init=random`)**: Divisive 2-means SSE reduction (`67,188.97`), fastest full fit (`0.0465s`), eligible **Rank #6**.
10. **Gaussian Mixture Model (`Inductive`, `n_components=12`, `covariance_type=full`)**: EM fitting with Bayesian posteriors (`AIC=-9788.7`, `BIC=-4262.8`, mean posterior entropy `0.0020`), eligible **Rank #5**.
11. **Agglomerative Ward (`Transductive`, `n_clusters=12`, `linkage=ward`)**: Variance-minimizing bottom-up hierarchical merging, eligible **Rank #3** (`sil=0.5156`, `ari=0.9384`, `273.94 MB`).

### 2.3 Four Verified Research-Based Algorithms (See `RESEARCH_ALGORITHM_REFERENCES.md`)
12. **SC-FAGC (`Inductive / Semi-inductive ALT`, `n_clusters=12` -> `11` populated, `n_anchors=128`, `knn=15`)**: BKHK anchor tree + Eq. (3) bipartite affinity graph $B$ + IRW linearization + Double-Bounded Sinkhorn Optimal Transport ($\mathrm{Obj}=6134.18$, converged in `5` outer iters). Achieves **Best Cluster Balance across all eligible algorithms** (`Size CV = 0.4440`, `min=264`, `max=1272`), eligible **Rank #7**. *(Note: `k=12` target with 1 empty cluster after label transmission -> `11` effective clusters).*
13. **GBCT (`Transductive`, `n_clusters=12`, `percent_avg=0.15`)**: MinMax scaling + central-consistency granular-ball division (`1,003` kept balls) + inter-ball boundary similarity + vectorized exact Lance-Williams max-linkage merging (`ari=0.9544`). Chaining under single-linkage merging yields uneven sizes (`size_cv=2.284`, `min=9`, `max=5,462`), failing the `min_size >= 79` gate.
14. **SAGBC (`Transductive`, `leaf_max=96`, `K_nn=3`, `min_cluster_size=25`)**: Farthest-pair granular particle anchors + Gaussian kernel `Gsdx` + weighted particle radii + `112` dual-constraint overlap edges + MSF connected components (`8` clusters, `3.90%` noise, `sil=0.5003`, `DBI=0.6495`), eligible **Rank #8**.
15. **DPC-MDNN (`Transductive`, `k_iso=10`, `n_clusters=12` -> `11` after noise filter, `noise_frac=0.005`)**: Sparse connected 10-NN geodesic shortest paths + Natural Nearest Neighbor search (`r=25`) + SNN harmonic local density + `157` density cores + inter-core `GD` single-linkage merging (`sil=0.2335`, `ari=0.3711`, `776.83 MB`, `40.04s`). Preserves exact paper formulation while optimizing $O(n^2 \log n)$ dense sort to $O(n^2)$ `argpartition(..., 85)` + `float32` geodesics; poor separation reflects topological chaining on dense continuous 10D UMAP features.

---

## 3. Full Verified Benchmark Metrics Table (All 15 Algorithms)

*(Metrics calculated on non-noise points with count `n_evaluated = 7,990 - noise_n` recorded explicitly.)*

| Rank | Algorithm | Track | Learning Mode | k | Noise % | Sil (↑) | DBI (↓) | CH (↑) | Boot ARI ± SD (↑) | Size CV (↓) | Time (s) | Peak Mem (MB) | Eligible |
| ---: | :--- | :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- |
| **1** | **K-Means** | Main | Inductive | 12 | 0.00% | 0.5170 | 0.7645 | 4,835.6 | 0.957 ± 0.033 | 0.7624 | 0.152 | 1.54 | **Yes** |
| **2** | **HDBSCAN** | Bonus | Transductive | 28 | 4.63% | 0.5741 | 0.6246 | 5,746.5 | 0.886 ± 0.148 | 1.1843 | 1.473 | 51.25 | **Yes** |
| **3** | **Agglomerative Ward** | Bonus | Transductive | 12 | 0.00% | 0.5156 | 0.7771 | 4,539.1 | 0.938 ± 0.095 | 0.8296 | 2.238 | 273.94 | **Yes** |
| **4** | **K-Medoids** | Main | Inductive | 10 | 0.00% | 0.4736 | 0.8031 | 4,109.6 | 0.979 ± 0.037 | 0.7098 | 1.996 | 487.37 | **Yes** |
| **5** | **GMM** | Bonus | Inductive | 12 | 0.00% | 0.5043 | 0.7959 | 4,669.9 | 0.721 ± 0.110 | 0.7049 | 0.173 | 4.70 | **Yes** |
| **6** | **Bisecting K-Means** | Bonus | Inductive | 12 | 0.00% | 0.4794 | 0.7846 | 4,048.3 | 0.774 ± 0.063 | 0.7702 | **0.047** | 1.72 | **Yes** |
| **7** | **SC-FAGC** | Research | Inductive | 11 | 0.00% | 0.4501 | 0.8487 | 3,843.3 | 0.803 ± 0.030 | **0.4440** | 2.401 | 9.00 | **Yes** |
| **8** | **SAGBC** | Research | Transductive | 8 | 3.90% | 0.5003 | 0.6495 | 3,381.5 | 0.755 ± 0.140 | 1.1292 | 1.358 | 286.50 | **Yes** |
| **9** | **BIRCH** | Main | Inductive | 10 | 0.00% | 0.4495 | 1.0013 | 3,441.3 | 0.730 ± 0.042 | 0.6597 | 0.608 | **0.58** | **Yes** |
| — | **OPTICS** | Main | Transductive | 32 | 37.70% | **0.6876** | 0.5345 | **13,699.3** | 0.978 ± 0.017 | 0.1415 | 27.002 | 4.01 | No (k>30, noise>10%) |
| — | **DENCLUE** | Main | Transductive | 26 | 1.78% | 0.6010 | 0.4780 | 7,962.1 | 0.969 ± 0.031 | 0.9869 | 22.796 | 190.23 | No (min_size 54<79) |
| — | **GBCT** | Research | Transductive | 12 | 0.00% | 0.4390 | 0.5227 | 1,462.9 | 0.954 ± 0.043 | 2.2840 | 38.390 | 170.33 | No (min_size 9<79) |
| — | **DBSCAN** | Main | Semi-ind. | 25 | 0.11% | 0.4287 | **0.4718** | 2,633.5 | **0.987 ± 0.021** | 1.8700 | 0.457 | 3.04 | No (min_size 18<79) |
| — | **Chameleon** | Main | Transductive | 8 | 0.00% | 0.3694 | 0.7756 | 2,206.0 | 0.532 ± 0.139 | 1.3430 | 0.977 | 11.57 | No (ARI<0.70) |
| — | **DPC-MDNN** | Research | Transductive | 11 | 0.33% | 0.2335 | 0.6577 | 867.9 | 0.371 ± 0.215 | 2.4093 | 40.043 | 776.83 | No (ARI<0.70, min<79) |

---

## 4. Exhaustive Catalog, Similarity & Website Integration Checks

* **Canonical Alignment**: `7,990` rows and identical sorted movie IDs across `artifacts/movies_processed.csv`, `artifacts/cluster_labels.csv`, `clustering/results/labels/cluster_labels.csv`, `cinescope-main/data/movies_catalog.json`, `artifacts/features_svd.npy` (`7990×120`), and `artifacts/features_cluster_10d.npy` (`7990×10`).
* **Exhaustive Pairwise Similarity Verification (`verify_all_exports.py`)**: Tested `119,850` `(movie, algorithm)` combinations: `bad_cluster=0`, `cross_cluster=0`, `self_rec=0`, `dup_rec=0`, `missing_rec_id=0`, `bad_score=0`, `noise_rec=0`.
* **4-Movie Multi-Algorithm Distinctiveness Check**:
  * *Inception (27205)*: `15` distinct `(clusterId, top12)` states (`13` distinct non-noise recommendation sets; noise in OPTICS).
  * *The Green Mile (497)*: `14` distinct states (`12` non-noise; noise in SAGBC).
  * *The Dark Knight (155)*: `15` distinct states (`14` non-noise; zero noise).
  * *Parasite (496243)*: `14` distinct states (`11` non-noise; noise in OPTICS & HDBSCAN).
* **Asset & Schema Integrity**: All JSON files parse strictly without `NaN`/`Infinity`; all `22` PNG visualizations exist under `cinescope-main/data/viz/` and load via HTTP 200; all static files are under Cloudflare's 25 MiB per-file limit.

---

## 5. Known Problems Fixed & Remaining Limitations

1. **Fixed Bugs During Audit & Upgrade**:
   * *8,000 vs 7,990 mismatch*: Reconciled cleanly on canonical `7,990` rows (`Movie_Clustering (2).ipynb` Cell 20 & Cell 21).
   * *Chameleon K-Means substitution*: Replaced with sparse 15-NN Fiedler spectral min-cut + RI·RC² graph merging.
   * *DENCLUE JSON NaN bug*: Added `median_year`/`median_runtime` null defaults for `-1` noise profile rows + recursive `_sanitize_json` guard in `dump_json_safe`.
   * *DPC-MDNN O(n² log n) bottleneck*: Replaced dense full-row `argsort` and float64 redundant geodesic matrices with `argpartition(..., 85)` + `float32` + pre-linkage `k_iso` cache during grid search while retaining cold uncached benchmarking.
   * *Frontend `ReferenceError: clear is not defined`*: Caught by live-Wrangler Node DOM E2E suite in `views.js` (`modelComparison`) and corrected to `ui.clear(...)`.
2. **Remaining Limitations**:
   * Live Chrome DevTools interactive check was blocked (`DevToolsActivePort` absent because Chrome remote debugging was not active). Full Node DOM E2E execution against the real Wrangler Worker verified rendering, event handlers, API requests, SVGs, and HTTP 200 image URLs instead.
   * Statistical comparison power with `n = 6` bootstrap folds restricts two-sided Wilcoxon minimum attainable raw p-value to `0.03125`, preventing Holm-corrected rejection at $\alpha = 0.05$ (`p_Holm >= 0.4375`).
   * Local assets and code are ready for deployment (`wrangler.jsonc` unaltered), while live Cloudflare Worker deployment awaits explicit user approval.
