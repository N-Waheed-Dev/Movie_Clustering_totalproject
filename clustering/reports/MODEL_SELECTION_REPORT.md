# Model Selection Report — CineScope 15-Algorithm Study

**Experiment ID**: `cinescope-research-upgrade-v2`  
**Dataset**: `7,990` TMDB movies on `10D` UMAP manifold (scored with `120D` SVD semantic similarity)  
**Feasibility Gates**: `2 <= k <= 30` clusters, `<= 10.0%` noise, minimum non-noise cluster size `>= 79` (`1%` of dataset), bootstrap stability `ARI >= 0.70`

---

## 1. Category Winners Summary

| Evaluation Category | Winning Algorithm | Key Quantitative Evidence |
| :--- | :--- | :--- |
| **Best Overall Model (Multi-Criteria Gate + Mean Rank)** | **K-Means** (`Main`) | Mean rank `2.80` (Rank `#1` among `9` eligible models), Sil `0.5170`, DBI `0.7645`, CH `4,835.6`, ARI `0.9572`, `k=12`, `0%` noise |
| **Best Clustering Quality (Coverage `<= 10%` Noise)** | **DENCLUE** (`Main`) | Silhouette `0.6010`, DBI `0.4780`, CH `7,962.1`, `1.78%` noise (`k=26`), ARI `0.9685` *(failed strict `min_size >= 79` gate at `54`)* |
| **Best Clustering Quality (Gate-Eligible Partition)** | **HDBSCAN** (`Bonus`) | Overall Rank `#2` (`mean_rank = 3.20`): Silhouette `0.5741`, DBI `0.6246`, CH `5,746.5`, `4.63%` noise (`k=28`), ARI `0.8862` |
| **Best Stability (Bootstrap ARI)** | **DBSCAN** (`Main`) | Subsample ARI `0.9867 ± 0.0207` (`95% CI [0.965, 1.000]`, `k=25`, `0.11%` noise) |
| **Fastest Execution Time** | **Bisecting K-Means** (`Bonus`) | `0.0465s` full fit (`k=12`, Sil `0.4794`, Rank `#6`) |
| **Lowest Peak Memory Consumption** | **BIRCH** (`Main`) | `0.58 MB` traced peak memory (`k=10`, `277` CF subclusters, `0.608s`, Rank `#9`) |
| **Best Cluster Size Balance (Lowest Size CV)** | **SC-FAGC** (`Research`) | Size CV `0.4440` (`min=264`, `median=793`, `max=1,272`) across `k=11` clusters, ARI `0.8028`, `2.40s`, `9.00 MB` (Rank `#7`) |
| **Best Noise-Aware Eligible Partition** | **HDBSCAN** (`Bonus`) | `4.63%` explicit outlier filtering (`370` niche/hybrid films), Sil `0.5741` among all non-noise films |

---

## 2. Why K-Means Won Overall (#1) for Movie Grouping

Out of the `15` algorithms evaluated, `9` passed every domain feasibility gate (`K-Means`, `HDBSCAN`, `Agglomerative Ward`, `K-Medoids`, `GMM`, `Bisecting K-Means`, `SC-FAGC`, `SAGBC`, `BIRCH`). Ranking those `9` eligible algorithms equally across Silhouette `(max)`, Davies-Bouldin `(min)`, Calinski-Harabasz `(max)`, Bootstrap Stability ARI `(max)`, and Size CV `(min)` placed **K-Means** first (`mean_rank = 2.80`):

1. **Cohesion + Separation Without Outlier Rejection**: On the `10D` normalized UMAP movie manifold, `K-Means` achieves `Silhouette = 0.5170`, `Davies-Bouldin = 0.7645`, and `CH = 4,835.6` while assigning **all `7,990` films** (`0%` dropped to noise) into `12` coherent genre/theme pockets (`153` to `1,795` films per cluster, median `527.0`, genre NMI `0.4290`).
2. **High Subsample Reproducibility**: Across `6` paired `70%` bootstrap resamples, `K-Means` maintains `ARI = 0.9572 ± 0.0333` (`95% CI [0.922, 0.992]`), beating `GMM` (`0.7212`), `BIRCH` (`0.7301`), `SAGBC` (`0.7553`), `Bisecting K-Means` (`0.7738`), and `SC-FAGC` (`0.8028`) on every paired fold.
3. **Production Runtime & Inductive Generalization**: Fitting completes in `0.152s` with `1.54 MB` peak memory and supports exact nearest-centroid `.predict()` for newly ingested movies without re-clustering the full catalog.

---

## 3. Statistical & Sensitivity Analysis

### 3.1 Paired Wilcoxon Signed-Rank & Cliff's Delta (`n = 6` Paired 70% Folds)
* Comparing `K-Means` against the other `14` models across identical bootstrap draws (`statistical_comparisons.json`):
  * **Consistent Fold-Wise Advantage (`raw p = 0.03125`, `Cliff's delta = +1.000`)**: `K-Means` beat `BIRCH` (`+0.2271` mean ARI), `Chameleon` (`+0.4251`), `Bisecting K-Means` (`+0.1834`), `GMM` (`+0.2360`), `SAGBC` (`+0.2019`), `DPC-MDNN` (`+0.5861`), and `SC-FAGC` (`+0.1545`) on all `6/6` resamples.
  * **Statistically Indistinguishable Top Tier (`raw p >= 0.0625`)**: `OPTICS` (`-0.0209`, `p=0.0625`), `K-Medoids` (`-0.0219`, `p=0.156`), `DBSCAN` (`-0.0295`, `p=0.313`), `DENCLUE` (`-0.0113`, `p=0.563`), `HDBSCAN` (`+0.0710`, `p=0.688`), `GBCT` (`+0.0028`, `p=1.000`), and `Agglomerative Ward` (`+0.0188`, `p=1.000`) showed negligible or non-consistent fold-level ARI differences.
  * **Holm-Bonferroni Honesty Statement**: With `n = 6` paired folds and `m = 14` simultaneous comparisons, the smallest possible Holm-adjusted p-value is `14 × 0.03125 = 0.4375`. Therefore, **no pairwise ARI difference reaches strict Holm-adjusted statistical significance at $\alpha = 0.05$**, and rankings must be read jointly with metric effect sizes and domain trade-offs.

### 3.2 Gate & Weight Sensitivity (`81` Regimes)
Across `3 × 3 × 3 × 3 = 81` combinations of noise caps (`5%, 10%, 35%`), stability floors (`0.60, 0.70, 0.80`), minimum cluster sizes (`0.5%, 1%, 2%`), and criterion weighting (`equal`, `quality-only`, `2× stability`):
* **`DENCLUE` wins `27 / 81` regimes** (especially when relaxing `min_size` to `0.5% = 39` films, because its only gate failure at the primary threshold is one 54-film subcluster while holding `sil=0.601` and `ari=0.969`).
* **`K-Means` wins `18 / 81` regimes** (dominant under balanced quality+stability+granularity gates).
* **`K-Medoids` (`15`), `GMM` (`12`), and `HDBSCAN` (`9`)** win under stability-weighted or noise-tolerant regimes.

---

## 4. Trade-Offs & Application Recommendations

| Production Use Case | Recommended Model | Why It Fits Better Than K-Means Here |
| :--- | :--- | :--- |
| **Default CineScope Interactive Grouping** | **K-Means (`Rank #1`)** | 100% movie coverage, high stability (`0.957`), fast `0.15s` re-training, inductive `.predict()`, balanced 12 clusters |
| **Uniform Cluster Quota / Balanced Shelves** | **SC-FAGC (`Rank #7`)** | Lowest Size CV (`0.444`) among all eligible methods due to Sinkhorn bilateral cardinality constraints (`[alpha, beta]`), inductive via anchor transmission |
| **Outlier-Clean Discovery (Drop Oddities)** | **HDBSCAN (`Rank #2`)** | Highest eligible Silhouette (`0.574`) and lowest eligible DBI (`0.625`) by isolating `4.63%` (`370` hybrid/unusual films) as noise |
| **Representative Film Exemplars** | **K-Medoids (`Rank #4`)** | Every cluster center is an actual dataset film; ultra-high stability (`0.979`), at the cost of $O(n^2)$ `487 MB` memory |
| **Ultra-Low Memory / Streaming Edge** | **BIRCH (`Rank #9`)** or **Bisecting K-Means (`Rank #6`)** | `0.58 MB` (BIRCH) or `0.047s` (Bisecting K-Means) |

---

## 5. Limitations
* **Transductive vs. Inductive Scope**: `Chameleon`, `OPTICS`, `DENCLUE`, `HDBSCAN`, `Agglomerative Ward`, `GBCT`, `SAGBC`, and `DPC-MDNN` are transductive (cannot assign unseen movies cleanly without refitting or nearest-cluster proxy, documented in `model_comparison.json`). Only inductive models (`K-Means`, `K-Medoids`, `BIRCH`, `Bisecting K-Means`, `GMM`, `SC-FAGC`) provide native out-of-sample `.predict()`.
* **Metric Assumptions**: Silhouette, Davies-Bouldin, and Calinski-Harabasz are evaluated exclusively on non-noise samples and computed on Euclidean 10D UMAP coordinates, inherently favoring compact convex clusters (`K-Means`, `GMM`, `Ward`) over elongated single-linkage density/geodesic chains (`GBCT`, `DPC-MDNN`).
