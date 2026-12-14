# Research Algorithm References & Verification Audit

This document records the research verification status, bibliographic metadata, mathematical formulations, official source repositories, and exact implementation correspondence for all research-based clustering methods evaluated during the **Notebook 2 (`My_Notebook/Movie_Clustering (2).ipynb`)** CineScope clustering upgrade.

---

## 1. Original Candidate Verification & Blocker Summary

Per strict research-fidelity rules, paywalled methods without accessible mathematical details or verified public implementations were **not** guessed or approximated under their names. Below is the verification outcome of the original 4 candidates (plus the listed fallback candidate `MFC`):

| Candidate Method | Publication / DOI | Access & Verification Status | Action Taken |
| :--- | :--- | :--- | :--- |
| **A. SAGC** (*Scalable Anchor Graph Clustering with Size-Constrained Assignments*) | `10.1109/TPAMI.2026.3760644` (IEEE TPAMI, Dec 2026) | **BLOCKED**: Full text and equations behind IEEE Xplore paywall; no verified public repository found. | Replaced (with explicit user approval) by **SC-FAGC** (open-access ICML 2026 PDF). |
| **B. GB-MDPC** (*Density Peaks Clustering Based on Granular Balls for Manifold Data*) | `10.1016/j.neucom.2026.133611` (Neurocomputing, Jul 2026) | **BLOCKED**: Behind Elsevier ScienceDirect paywall; no verified public repository found. | Replaced (with explicit user approval) by **GBCT** (`arXiv:2410.13917`, official repo `wylbdthxbw/GBC`). |
| **C. SAGBC** (*Structure-Aware Granular Ball Clustering*) | `10.1016/j.ins.2026.123224` (*Information Sciences*, Vol. 740, Jun 2026) | **VERIFIED**: Official author implementation publicly available at `Du-Team/SAGBC`. | **Implemented & Included** directly from official source code. |
| **D. DPC-MDMN** (*Density Peaks Clustering Integrating Manifold Distance and Mutual Nearest Neighbors*) | `10.1016/j.patcog.2025.112554` (*Pattern Recognition*, Apr 2026) | **BLOCKED**: Behind Elsevier ScienceDirect paywall; no verified public repository found. | Replaced (with explicit user approval) by **DPC-MDNN** (*Scientific Reports* 2025, `foreverwhb-ustb/DPC-MDNN`). |
| **Alternative Candidate: MFC** (*Saddle-Point-Guided Clustering*) | `10.1016/j.knosys.2025.114726` (*Knowledge-Based Systems*) | **BLOCKED**: Behind Elsevier ScienceDirect paywall; no verified public repository found. | Not used; user selected the 4 open-access / repo-verified methods below. |

---

## 2. Verified & Implemented Research Algorithms (All 4 Included in Notebook 2)

### 2.1 SC-FAGC — Size-Constrained Fast Anchor Graph Clustering
* **Full Paper Title**: *SC-FAGC: Size Constrained Fast Anchor Graph Clustering*
* **Author**: Jiachen Liu (Northwestern Polytechnical University)
* **Venue & Publication Date**: *Proceedings of the 43rd International Conference on Machine Learning (ICML 2026)*, Seoul, South Korea, **PMLR Vol. 306, pp. 51996–52014** (Open-Access 2026 PDF verified directly via local `SC-FAGC_jiachen26a.pdf`).
* **Identifier / Source**: Open-access PMLR 306 PDF (`jiachen26a.pdf`; extracted 1,838 text lines).
* **Mathematical Formulation & Algorithmic Stages**:
  1. **Balanced Anchor Generation (BKHK)**: Recursively partitions the dataset using balanced 2-means projection (`depth = log2(m)`) to generate $m$ representative anchors $Z \in \mathbb{R}^{m \times d}$.
  2. **Parameter-Free Bipartite Anchor Graph ($B$, Eq. 3)**: For each sample $x_i$, computes distance to its $k+1$ nearest anchors and assigns simplex-normalized affinity weights $b_{ij} = \max(0, d_{i,k+1}^2 - d_{ij}^2) / (k d_{i,k+1}^2 - \sum_{s=1}^k d_{is}^2)$, yielding $B \in \mathbb{R}^{n \times m}$ with $B\mathbf{1}_m = \mathbf{1}_n$ and anchor similarity $A = B^\top B$.
  3. **Bilateral Size Constraints & Entropy Regularization**: Maximizes $\operatorname{Tr}(U^\top A U) - \varepsilon \sum_{j,l} U_{jl} \log U_{jl}$ over anchor indicator matrix $U \in \mathbb{R}_{\ge 0}^{m \times c}$ subject to $U\mathbf{1}_c = \mathbf{1}_m$ and $\alpha \le U^\top \mathbf{1}_m \le \beta$.
  4. **Iteratively Re-weighted (IRW) + Double-Bounded Optimal Transport (DB-OT)**: Linearizes the quadratic objective via gradient $D = 2AU$ and solves each step with Sinkhorn-Knopp scaling ($u, q, v$ dual updates clamping column sums to $[\alpha, \beta]$).
  5. **Label Transmission**: Transfers anchor partition back to data points via $Y = B U^*$, taking $\arg\max$.
* **Implementation Verification & Differences vs. Paper**:
  * **Verified**: Faithfully implements BKHK anchor splitting, Eq. (3) bipartite affinity weights, spectral eigendecomposition initialization (`eigh(A)`), IRW linearization, DB-OT Sinkhorn scaling, convergence tracking (`tol = 1e-4`), and $Y = BU^*$ label transmission inside `SCFAGCWrap`.
  * **Adaptation / Engineering Details**: Supports inductive out-of-sample `.predict(X_in)` natively via $Y_{\text{new}} = B_{\text{new}} U^*$ using fitted `anchors_` and `U_` (with explicit `KNN` parameter tuning alongside `n_clusters`, anchor count `n_anchors`, and Sinkhorn entropy `eps`). Log-sum stabilization shifts $D$ row-wise prior to `exp(clip(D_shift / eps, -50, 0))` to avoid float overflow.

---

### 2.2 GBCT — Granular-Ball Clustering Algorithm for Complex Data
* **Full Paper Title**: *GBCT: An Efficient and Adaptive Granular-Ball Clustering Algorithm for Complex Data*
* **Authors**: Shuyin Xia, Bolun Shi, Yifan Wang, Jiang Xie, Guoyin Wang, Xinbo Gao
* **Publication Date & Status**: **arXiv:2410.13917** (Preprint, October 2024; open-access arXiv paper + public reference code).
* **Official Source Repository**: GitHub [`wylbdthxbw/GBC`](https://github.com/wylbdthxbw/GBC) (`GBC/GranularBallGeneration.py`, `ball_divide_cluster_final.py`, `main.py`).
* **Mathematical Formulation & Algorithmic Stages**:
  1. **MinMax Scaling**: Maps input representation into $[0, 1]^d$.
  2. **Central-Consistency Granular-Ball Division (`ccp_flag`)**: Initializes $k_1 = \lfloor \sqrt{n} \rfloor$ granular balls, checks interior point-count ratio against spherical volume scaling at quarter-radius and mean-radius (`ccp_thresh`) alongside sparse split quality (`dm_sparse = log(|B|) - d * log(r)`), splitting inhomogeneous balls via 2-means until convergence, followed by excess-radius variance splitting.
  3. **Sparse & Micro-Ball Outlier Separation**: Marks micro-balls (`|B| < min_ball`) and low-density balls (`|B|/r < percent_avg * mean_density_ratio`) as noise balls (subsequently reassigned or isolated).
  4. **Inter-Ball Boundary Similarity Matrix ($S$)**: Computes edge distance $d_{ij} = \|c_i - c_j\|_2 - r_i - r_j$, shifts strictly positive, and defines $S_{ij} = 1 / d_{ij}$.
  5. **Hierarchical Granular-Ball Merging**: Merges nearest/highest-similarity granular-ball clusters using max-linkage until reaching `n_clusters`, then assigns each noise ball to its nearest merged ball cluster centroid.
* **Implementation Verification & Differences vs. Official Code**:
  * **Verified**: Preserves the exact mathematical `ccp_flag`, `dm_sparse`, radius/density filtering, shifted $S_{ij} = 1/(d_c - r_i - r_j)$ formula, and the exact epoch-based rollback-and-greedy-merge logic when the first epoch over-merges past `n_clusters`.
  * **Adaptation / Engineering Details**: Replaced the Python $O(m^2 \cdot |B|^2)$ nested loop in `GB_senior.get_gb_gb_d_senior` with an exact mathematically equivalent vectorized Lance-Williams max-linkage matrix update ($G[u, :] \leftarrow \max(G[u, :], G[v, :])$), making repeated 7,990-sample fits fast on CPU without altering cluster assignments; tuned 2-means internal splits with `n_init=1, max_iter=4`. Treated as **Transductive**.

---

### 2.3 SAGBC — Structure-Aware Granular Ball Clustering
* **Full Paper Title**: *Structure-Aware Granular Ball Clustering*
* **Authors**: Qijia Wang, Mingjing Du
* **Venue & Publication Date**: *Information Sciences*, **Vol. 740, Article 123224, June 2026** (`Published`).
* **DOI**: `10.1016/j.ins.2026.123224`
* **Official Source Repository**: GitHub [`Du-Team/SAGBC`](https://github.com/Du-Team/SAGBC) (`SAGBC.py`, `edge.py`, `README.md`).
* **Mathematical Formulation & Algorithmic Stages**:
  1. **Granular Anchor Splitting**: Recursively bisects subsets exceeding `leaf_max` samples using farthest-pair pivots ($r, c = \arg\max D$) into sub-balls and takes their centroids as particles/anchors $Z$.
  2. **Soft Affiliation Graph via Gaussian Kernel**: Computes top-$K_{\text{nn}}$ nearest anchors for each sample and soft Gaussian weights $G_{i,j} = \exp(-\|x_i - z_j\|_2^2 / (2 \bar{d}^2))$.
  3. **Weighted Particle Radii**: Computes weighted effective radius $r_a = \frac{\sum_{i \in P_a} G_{i,a} \|x_i - z_a\|_2}{\sum_{i \in P_a} G_{i,a}}$ for each particle $a$.
  4. **Dual-Constraint Connectivity Edges**: Connects particles $(u, v)$ if $\|z_u - z_v\|_2 \le r_{\text{mult}} \cdot r_u$ **and** their assigned point sets overlap ($|P_u \cap P_v| > 0$), weighting edges inversely by overlap ratio $w_{uv} = 1 - |P_u \cap P_v| / \min(|P_u|, |P_v|)$.
  5. **Minimum Spanning Forest & Max-Weight Point Assignment**: Extracts connected components on edges (kruskal union-find ordering) and assigns each sample to the cluster of its highest-affinity anchor, filtering tiny components below `min_cluster_size` as noise (`-1`).
* **Implementation Verification & Differences vs. Official Code**:
  * **Verified**: Directly follows `Du-Team/SAGBC` (`SAGBC.py` & `edge.py`): farthest-pair leaf splitting, `Gsdx` Gaussian kernel formula, weighted particle radius, `KDTree` radius + non-empty intersection check, overlap edge weighting, union-find connected components, and highest-weight sample assignment.
  * **Adaptation / Engineering Details**: Added `k_init=5000` anchor-pool subsampling option (evaluated on the dataset at full/high `leaf_max` regimes), exposed `r_mult`, `K_nn`, `leaf_max`, and `min_cluster_size` for transductive grid tuning so small fragmented micro-components (`< min_cluster_size`) become explicit `-1` noise rather than dozens of 1–5 movie micro-clusters. Treated as **Transductive**.

---

### 2.4 DPC-MDNN — Improved Density Peak Clustering with Flexible Manifold Distance and Natural Nearest Neighbors
* **Full Paper Title**: *Improved density peak clustering with a flexible manifold distance and natural nearest neighbors for network intrusion detection*
* **Authors**: Researchers at University of Science and Technology Beijing (USTB) & New York University (repo author handle `foreverwhb-ustb`).
* **Venue & Publication Date**: *Scientific Reports* (Nature Portfolio), **2025** (`Published`; open-access PMC record verified via `search_web` & official GitHub repo). *(Note: an unrelated biology HTML file `PMC11910609.html` present in the local scratch download cache was identified during audit and excluded from bibliographic citation).*
* **Official Source Repository**: GitHub [`foreverwhb-ustb/DPC-MDNN`](https://github.com/foreverwhb-ustb/DPC-MDNN) (`DPC_MDNN.py`, `DPC.py`, `tools/`).
* **Mathematical Formulation & Algorithmic Stages**:
  1. **Connected Manifold Geodesic Distance ($d_M$)**: Constructs a symmetric $k$-NN distance graph over MinMax-scaled features, connects disconnected components via closest Euclidean cross-component bridges, and computes all-pairs shortest-path geodesic distances `dis`.
  2. **Natural Nearest Neighbor Search (`NN_Search`)**: Expands search radius $r$ iteratively until zero points lack reverse neighbors or stagnation count reaches 2, producing adaptive neighbor sets $\mathrm{KNN}(i)$, $\mathrm{RNN}(i)$, and mutual/natural neighbors $\mathrm{NN}(i) = \mathrm{KNN}(i) \cap \mathrm{RNN}(i)$.
  3. **SNN Harmonic Local Density ($\rho_i$)**: Aggregates $\sum_{j \in \mathrm{NN}(i)} |\mathrm{SNN}(i,j)|^2 / [(\sum_{s \in \mathrm{SNN}} d_M(i,s) + d_M(j,s))(d_M(i,j) + 0.01)]$.
  4. **Representative / Core Extraction & `NND_child` Merging**: Selects local highest-density representative nodes, resolves paths cleanly to density cores, and merges cores linked through mutually reachable natural neighborhoods whenever $\rho_{c_1} < \rho_{c_2}$.
  5. **Inter-Core Geodesic Distance ($GD$) & Single-Linkage DPC Extraction**: Defines density-weighted inter-core similarity distance $GD$ using shared-child counts and links cores via single-linkage down to `n_clusters`, optionally marking sub-threshold micro-clusters (`< noise_frac * n`) as noise (`-1`).
* **Implementation Verification & Differences vs. Official Code**:
  * **Verified**: Follows `foreverwhb-ustb/DPC-MDNN` (`DPC_MDNN.py`): `NN_Search` stopping rule, exact `Den[i]` formula (`len(SNN)**2 / denom`), representative extraction, cycle-breaking path resolution, `NND_childs` core merging, exact `GD[i, j]` formula, and single-linkage core merging.
  * **Adaptation / Engineering Details**: Replaced `sklearn.manifold.Isomap` + elementwise LIL matrix bridge loop with vectorized `kneighbors_graph` + connected-component Euclidean bridge + `scipy.sparse.csgraph.shortest_path` (producing exact symmetric geodesic distances without `SparseEfficiencyWarning` and reducing per-fit latency to ~12s). Precomputes `_GEO_CACHE` during grid search / stability folds while clearing `_GEO_CACHE` immediately prior to cold final runtime & peak memory measurement. Treated as **Transductive**.
