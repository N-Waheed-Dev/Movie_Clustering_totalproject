# Movie Clustering — Full Workflow & Google Colab Reproducibility Guide

## 1. Project Overview & Scope

- **Project Name:** **Movie Clustering** (Content-Based Unsupervised Movie Clustering & TMDB API Pipeline)
- **Course:** Machine Learning — Helwan National University, Faculty of Computers and Information Technology (2026/2027)
- **Primary Notebook:** `My_Notebook/Movie_Clustering.ipynb`
- **Data Source:** Official TMDB API v3 (`https://api.themoviedb.org/3`), matching the CineScope web application (`cinescope-main/`)

---

## 2. Project Folder Structure (Required vs. Current State)

The **Movie Clustering** project organizes deliverables across `My_Notebook/`, `data/`, `gui/`, and `report/`, alongside supporting repository folders. Below is the exact verified status on disk:

```text
NadaWaheed_movieGrouping_Clustering/
├── .gitignore                          # Protects secrets & excludes >100 MB raw/checkpoint files
├── My_Notebook/                        # [EXISTS]
│   └── Movie_Clustering.ipynb          # 75 cells (48 code cells executed locally in Python 3.12.6)
├── data/                               # [EXISTS]
│   ├── raw/                            # Untouched TMDB API v3 CSVs (git-ignored due to 257.81 MB credits file)
│   │   ├── tmdb_movies_raw.csv         # 8,000 rows, 24 columns (12,949,132 bytes)
│   │   ├── tmdb_credits_raw.csv        # 8,000 rows, 6 columns (270,333,521 bytes)
│   │   └── tmdb_genres_raw.csv         # 19 rows, 2 columns (259 bytes)
│   ├── checkpoints/                    # Collection checkpoints & summary (git-ignored)
│   └── processed/                      # Created by Movie_Clustering.ipynb Section 4
│       ├── movies_intermediate.csv     # 8,000 rows, 17 columns (1,597,695 bytes)
│       └── movies_cleaned.csv          # 7,990 rows, 21 columns (5,699,451 bytes)
├── artifacts/                          # [EXISTS] 18 exported model, evaluation & backend files (Sections 12–14)
├── scripts/                            # [EXISTS]
│   └── collect_tmdb_dataset.py         # TMDB API v3 raw data collector
├── docs/                               # [EXISTS]
│   ├── DATA_COLLECTION.md              # Verified raw collection report
│   └── WORKFLOW_AND_COLAB_GUIDE.md     # This Movie Clustering workflow & Colab guide
├── project material/                   # [EXISTS] Official course rubric & project ideas PDFs
├── cinescope-main/                     # [EXISTS] CineScope web app (untouched)
├── gui/                                # [PLANNED — NOT YET CREATED] Downstream UI phase (out of current scope)
└── report/                             # [PLANNED — NOT YET CREATED] Final written report phase (out of current scope)
```

---

## 3. Notebook Structure & Section-by-Section Workflow (`Movie_Clustering.ipynb`)

`My_Notebook/Movie_Clustering.ipynb` preserves its original section numbering (**Sections 0–11**, followed by **Sections 12, 13, 13b, and 14** for artifact export, academic discussion, poster verification, and export validation):

- **Section 0 — Cover, Team Members, Official Grading Rubric & GitHub Teamwork Guide:**
  Maps project deliverables to the course rubric (`project material/ML_Project_Requirements_CoverSheet 2.pdf`) and defines the team branching/PR workflow.
- **Section 1 — Environment Setup & Helpers:**
  Detects Google Colab (`IN_COLAB`), mounts Google Drive when running in Colab, configures a writable `NUMBA_CACHE_DIR`, installs missing packages in Colab only (`umap-learn`, `kmedoids`, `plotly`, `seaborn`, `requests`, `joblib`, `pyarrow`), sets `RANDOM_STATE = 42`, and configures plotting helpers (`banner()`, `styled()`).
- **Section 2 — Dataset Loading, Integration & Schema Inspection:**
  Locates `PROJECT_ROOT` robustly (Colab Drive or local paths), loads `data/raw/tmdb_movies_raw.csv`, `data/raw/tmdb_credits_raw.csv`, and `data/raw/tmdb_genres_raw.csv`, verifies `1:1` primary-key alignment (`8,000` unique IDs, `0` title mismatches), and confirms `poster_path` is present (`True`).
- **Section 3 — Exploratory Data Analysis (EDA) on Raw Data:**
  Audits explicit nulls, zero-coded missing values, and empty `[]` JSON arrays; validates all 7 nested JSON columns via `json.loads()` (`0` invalid rows); checks duplicate IDs (`0`), same-title distinct films (`243` title collisions), invalid ranges (`0` negative runtimes, `0` out-of-range votes), and plots genre, release-year, runtime, language, country, and popularity distributions.
- **Section 4 — Data Cleaning, Preprocessing, Feature Engineering & Dimensionality Reduction:**
  - `parse_json_list()` uses `json.loads()` as primary parser (handling `null`, `true`, `false`) with `ast.literal_eval()` fallback.
  - Converts zero-coded `runtime` (`55`), `budget` (`3,913`), `revenue` (`3,395`), and unrated `vote_average` (`46`) to `NaN`; exports `data/processed/movies_intermediate.csv` (`8,000` rows).
  - Imputes `runtime` (`55` NaNs -> median `107.0`) and `release_year` (`8` NaNs -> median `2010.0`), preserves `26` empty-overview rows via fallback tokens, deduplicates on `id` and `(normalized_title, release_year)` (`10` duplicates removed -> `7,990` rows), clips `669` runtime outliers via IQR `[48.0, 168.0]`, and exports `data/processed/movies_cleaned.csv`.
  - Builds content-only sparse matrix `X_all` (`7990 x 9021`, `270,817` non-zeros) from TF-IDF (`plot` 5,000, `keywords` 2,000, `people` 2,000), `MultiLabelBinarizer` (`genres` 19), and `StandardScaler` (`runtime_w`, `release_year` 2), excluding `vote_average`, `vote_count`, `popularity`, `budget`, and `revenue` to avoid target/popularity leakage.
  - Reduces via `TruncatedSVD(120)` + L2 normalization (cumulative variance `0.489`, plus `PCA` 60-component comparison plot) and projects to `UMAP(10D, cosine)` (`X`: `7990 x 10`) for clustering and `UMAP(2D, cosine)` (`X_2d`: `7990 x 2`) for visualization.
- **Section 5 — Unsupervised Evaluation Toolkit:**
  Defines `evaluate()` computing Silhouette (2,500-point subsample for $O(n^2)$ tractability), Davies–Bouldin, Calinski–Harabasz, noise %, `size_cv`, min/max/median cluster sizes, runtime, and descriptive genre NMI/ARI.
- **Section 6 — Hyperparameter Tuning Framework (`GridSearchCV`) & Algorithm Wrappers:**
  Defines 75/25 holdout `GridSearchCV` with `silhouette_scorer` (penalizes `<2` clusters, `>30` clusters, or `>35%` noise to `-1.0`), 11 estimator wrappers, `show_umap()`, and `profile_clusters()` (extracting dominant genres, top TF-IDF terms, keywords, directors, top cast, and centroid-nearest representative movies).
- **Section 7 — The Seven Required Main Clustering Algorithms:**
  Executes `K-Means`, `K-Medoids`, `BIRCH`, `Chameleon`, `DBSCAN`, `OPTICS`, and `DENCLUE` on `X`.
  *(Note: On `7,990` movies, `DBSCAN` (`126` clusters), `OPTICS` (`49` clusters, `49.11%` noise), and `DENCLUE` (`59` clusters) scored `-1.0` under `GridSearchCV` constraints and did not pass the Section 9 gates.)*
- **Section 8 — Bonus B1 — Newer / Extended Model Variants:**
  Executes `HDBSCAN`, `Bisecting K-Means`, `GMM`, and `Agglomerative Ward` on `X`.
- **Section 9 — Model Evaluation, Bootstrap Stability, Comparison & Selection:**
  Runs 3-round 70% subsample Bootstrap ARI, applies 4 feasibility gates (`2 <= k <= 30`, `noise <= 10%`, `min_size >= 79`, `stability_ari >= 0.70`), ranks the `8` eligible models by mean rank (`K-Means` selected at `#1` with `mean_rank = 2.80`, `silhouette = 0.517`, `stability_ari = 0.946`), runs an 81-setting sensitivity check (`K-Means` wins `36/81`), and renders 6-metric bar, radar, and 11-model UMAP comparison charts.
- **Section 10 — Complete TMDB API Integration:**
  Implements `resolve_tmdb_credentials()` (Colab Secrets or `TMDB_READ_ACCESS_TOKEN` env var) and `TMDBClient`.
  *(Verified in this run: offline mocked unit tests passed; live `/configuration` & `/movie/550` HTTP probes failed in the sandboxed offline environment due to DNS isolation; Section 10.3 mapped all `7,990` movies using the already-collected raw TMDB `id` and `poster_path` fields, yielding `7,963` valid poster URLs and `27` missing posters.)*
- **Section 11 — Connecting TMDB API with Machine Learning (`MovieGroupingBackend`):**
  Provides cluster lookup, content similarity search, and metadata retrieval over the trained `K-Means` / 11-model artifacts; verified with offline catalogue queries (`"Batman"`, `"The Dark Knight"`, `"Toy Story"`, `"Inception"`).
- **Sections 12, 13, 13b & 14 — Artifact Export, Academic Report, Poster Verification & Export Check:**
  Exports all 18 verified files under `artifacts/`, prints the dynamic validation summary, generates `poster_verification.csv` and `poster_verification_summary.json` (`7,963` verified unique posters), and confirms every required processed CSV and artifact loads cleanly.

---

## 4. Verified Outputs Currently on Disk

All files below were directly observed after running `Movie_Clustering.ipynb` (`48/48` code cells, `399.0s` in local Python `3.12.6`):

| Location | File | Verified Size |
|---|---|---:|
| `data/processed/` | `movies_intermediate.csv` | `1,597,695` bytes |
| `data/processed/` | `movies_cleaned.csv` | `5,699,451` bytes |
| `artifacts/` | `movies_processed.csv` / `.parquet` | `6,686,383` / `4,123,505` bytes |
| `artifacts/` | `cluster_labels.csv` / `.parquet` | `261,379` / `110,318` bytes |
| `artifacts/` | `cluster_descriptions.json` | `410,825` bytes |
| `artifacts/` | `model_comparison.csv` | `3,100` bytes |
| `artifacts/` | `tuning_log.csv` | `5,905` bytes |
| `artifacts/` | `best_model_info.json` | `1,027` bytes |
| `artifacts/` | `similar_movies_precomputed.json` | `10,868,762` bytes |
| `artifacts/` | `movie_metadata.json` | `8,237,723` bytes |
| `artifacts/` | `features_svd.npy` | `3,835,328` bytes |
| `artifacts/` | `features_cluster_10d.npy` | `319,728` bytes |
| `artifacts/` | `umap_2d.npy` | `64,048` bytes |
| `artifacts/` | `feature_pipeline.joblib` | `8,433,968` bytes |
| `artifacts/` | `poster_verification.csv` | `1,251,733` bytes |
| `artifacts/` | `poster_verification_summary.json` | `282` bytes |
| `artifacts/` | `tmdb_mapping.csv` | `2,369,093` bytes |
| `artifacts/` | `tmdb_cache.json` | `6,140,173` bytes |

*(Note: No `gui/` application or `report/` document has been created in this phase; those remain planned deliverables.)*

---

## 5. Reproducible Google Colab Instructions

> **Verification Note:** The Colab Drive mount and package installer in Sections 1–2 are implemented and inspected, while full top-to-bottom execution was run locally in Python `3.12.6` (not yet inside a live Google Colab VM).

1. **Upload the Movie Clustering folder to Google Drive** (including `data/raw/tmdb_movies_raw.csv`, `data/raw/tmdb_credits_raw.csv`, `data/raw/tmdb_genres_raw.csv`, and `My_Notebook/Movie_Clustering.ipynb`), e.g.:
   `MyDrive/NadaWaheed_movieGrouping_Clustering/`
2. **Open `My_Notebook/Movie_Clustering.ipynb` in Google Colab** (standard CPU runtime is sufficient).
3. **(Optional for live API probes in Section 10.1–10.2)** Open **Secrets** (key icon in Colab's left sidebar), add `TMDB_READ_ACCESS_TOKEN`, and toggle **Notebook access** ON.
4. **Run all cells (`Runtime -> Run all`):**
   - Section 1 mounts `/content/drive` and installs any missing packages.
   - Section 2 locates `PROJECT_ROOT` on Drive and writes `data/processed/` and `artifacts/` inside the project folder.

---

## 6. `.gitignore` Review & GitHub Push Safety

- **Ignored intentionally:** `data/raw/` (`257.81 MB` `tmdb_credits_raw.csv` exceeds GitHub's `100 MB` limit), `data/checkpoints/` (`movie_details.jsonl`), `artifacts/_test_tmdb_cache.json`, `.env`, `.env.*`, `.dev.vars`, `*.key`, `*.pem`, `*secrets*.json`, `__pycache__/`, `.ipynb_checkpoints/`, `.cache/`.
- **Tracked (never excluded):** `My_Notebook/Movie_Clustering.ipynb`, `scripts/collect_tmdb_dataset.py`, `docs/*.md`, `project material/`, `cinescope-main/`, `data/processed/`, `artifacts/` (including `artifacts/tmdb_cache.json` at `6.14 MB`, required by Section 14), and future `gui/` and `report/` folders.
