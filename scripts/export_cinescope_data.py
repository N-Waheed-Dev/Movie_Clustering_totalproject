"""
Export verified ML clustering artifacts into compact JSON bundles inside cinescope-main/data/.

Uses existing executed outputs in artifacts/ without retraining any models or
modifying Movie_Clustering.ipynb. Computes exact cosine similarity over
artifacts/features_svd.npy restricted to each algorithm's cluster assignments in
artifacts/cluster_labels.csv.
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from sklearn.metrics.pairwise import cosine_similarity

ALGORITHMS = [
    {
        "key": "K-Means",
        "label": "K-Means",
        "slug": "k-means",
        "track": "Main",
        "parametric": True,
        "supportsNoise": False,
        "predictionNote": "Centroid-based (supports parametric nearest-centroid assignment in Python).",
    },
    {
        "key": "K-Medoids",
        "label": "K-Medoids",
        "slug": "k-medoids",
        "track": "Main",
        "parametric": True,
        "supportsNoise": False,
        "predictionNote": "Medoid-based (supports nearest-medoid assignment in Python).",
    },
    {
        "key": "BIRCH",
        "label": "BIRCH",
        "slug": "birch",
        "track": "Main",
        "parametric": True,
        "supportsNoise": False,
        "predictionNote": "CF-Tree hierarchical (supports subcluster-centroid assignment in Python).",
    },
    {
        "key": "Chameleon",
        "label": "Chameleon",
        "slug": "chameleon",
        "track": "Main",
        "parametric": False,
        "supportsNoise": False,
        "predictionNote": "Graph-based k-NN hierarchical clustering (transductive; no native unseen-point prediction).",
    },
    {
        "key": "DBSCAN",
        "label": "DBSCAN",
        "slug": "dbscan",
        "track": "Main",
        "parametric": False,
        "supportsNoise": True,
        "predictionNote": "Density-based with noise (-1) (transductive core-point radius only).",
    },
    {
        "key": "OPTICS",
        "label": "OPTICS",
        "slug": "optics",
        "track": "Main",
        "parametric": False,
        "supportsNoise": True,
        "predictionNote": "Reachability-ordering density clustering with noise (-1) (transductive; no native predict).",
    },
    {
        "key": "DENCLUE",
        "label": "DENCLUE",
        "slug": "denclue",
        "track": "Main",
        "parametric": False,
        "supportsNoise": True,
        "predictionNote": "Kernel density attractor clustering with noise (-1) (transductive; no native predict).",
    },
    {
        "key": "HDBSCAN",
        "label": "HDBSCAN",
        "slug": "hdbscan",
        "track": "Bonus",
        "parametric": False,
        "supportsNoise": True,
        "predictionNote": "Hierarchical density clustering with noise (-1) (transductive stability tree).",
    },
    {
        "key": "Bisecting K-Means",
        "label": "Bisecting K-Means",
        "slug": "bisecting-k-means",
        "track": "Bonus",
        "parametric": True,
        "supportsNoise": False,
        "predictionNote": "Divisive hierarchical K-Means (supports centroid-based assignment in Python).",
    },
    {
        "key": "GMM",
        "label": "Gaussian Mixture Model",
        "slug": "gmm",
        "track": "Bonus",
        "parametric": True,
        "supportsNoise": False,
        "predictionNote": "Probabilistic Gaussian mixture (supports posterior component assignment in Python).",
    },
    {
        "key": "Agglomerative Ward",
        "label": "Agglomerative Ward",
        "slug": "agglomerative-ward",
        "track": "Bonus",
        "parametric": False,
        "supportsNoise": False,
        "predictionNote": "Bottom-up Ward linkage (transductive; no native unseen-point prediction).",
    },
    {
        "key": "SC-FAGC",
        "label": "SC-FAGC",
        "slug": "sc-fagc",
        "track": "Research",
        "parametric": True,
        "supportsNoise": False,
        "predictionNote": "Spectral anchor-graph clustering with size-constrained optimal transport.",
    },
    {
        "key": "GBCT",
        "label": "GBCT",
        "slug": "gbct",
        "track": "Research",
        "parametric": False,
        "supportsNoise": False,
        "predictionNote": "Granular-ball density tree clustering across multi-scale manifold regions.",
    },
    {
        "key": "SAGBC",
        "label": "SAGBC",
        "slug": "sagbc",
        "track": "Research",
        "parametric": False,
        "supportsNoise": True,
        "predictionNote": "Self-adaptive granular-ball density clustering with noise (-1).",
    },
    {
        "key": "DPC-MDNN",
        "label": "DPC-MDNN",
        "slug": "dpc-mdnn",
        "track": "Research",
        "parametric": False,
        "supportsNoise": True,
        "predictionNote": "Geodesic density peaks clustering with manifold-distance nearest neighbors and noise (-1).",
    },
]


def clean_num(val: Any, digits: int | None = None) -> float | int | None:
    if val is None:
        return None
    try:
        if pd.isna(val):
            return None
    except (TypeError, ValueError):
        pass
    if isinstance(val, (bool, np.bool_)):
        return int(val)
    if isinstance(val, (int, np.integer)) and digits is None:
        return int(val)
    try:
        fval = float(val)
    except (TypeError, ValueError):
        return None
    if math.isnan(fval) or math.isinf(fval):
        return None
    if digits is not None:
        rounded = round(fval, digits)
        return int(rounded) if digits == 0 else rounded
    return fval


def _within_cluster_percentile(values: np.ndarray) -> np.ndarray:
    """Scale-invariant [0, 1] within-cluster rank normalization so cluster-size dispersion cannot collapse variance."""
    n_vals = len(values)
    if n_vals <= 1:
        return np.ones(n_vals, dtype=np.float32)
    return (np.argsort(np.argsort(values)) / float(n_vals - 1)).astype(np.float32)


def main() -> int:
    parser = argparse.ArgumentParser(description="Export CineScope ML clustering bundles.")
    parser.add_argument(
        "--sim-only",
        action="store_true",
        help="Regenerate only sim/<slug>.json and sim_shards/<slug>/*.json, leaving catalog/comparison metadata intact.",
    )
    args = parser.parse_args()

    root = Path(__file__).resolve().parent.parent
    art_dir = root / "artifacts"
    out_dir = root / "cinescope-main" / "data"
    sim_dir = out_dir / "sim"
    shards_dir = out_dir / "sim_shards"
    out_dir.mkdir(parents=True, exist_ok=True)
    sim_dir.mkdir(parents=True, exist_ok=True)
    shards_dir.mkdir(parents=True, exist_ok=True)

    movies_df = pd.read_csv(art_dir / "movies_processed.csv", encoding="utf-8", low_memory=False)
    labels_df = pd.read_csv(art_dir / "cluster_labels.csv", encoding="utf-8")
    X_svd = np.load(art_dir / "features_svd.npy").astype(np.float32)
    X_10d = np.load(art_dir / "features_cluster_10d.npy").astype(np.float32)

    assert len(movies_df) == len(labels_df) == len(X_svd) == len(X_10d), "Artifact row counts do not match."
    assert (movies_df["id"].astype(int).values == labels_df["movie_id"].astype(int).values).all(), "Movie ID mismatch."

    algo_keys = [a["key"] for a in ALGORITHMS]
    label_matrix = labels_df[algo_keys].to_numpy(dtype=int)

    if not args.sim_only:
        comp_df = pd.read_csv(art_dir / "model_comparison.csv", encoding="utf-8")
        tuning_df = pd.read_csv(art_dir / "tuning_log.csv", encoding="utf-8")
        best_info = json.loads((art_dir / "best_model_info.json").read_text(encoding="utf-8"))
        cluster_desc = json.loads((art_dir / "cluster_descriptions.json").read_text(encoding="utf-8"))
        # 1. Model comparison JSON
        algo_by_key = {a["key"]: a for a in ALGORITHMS}
        tuning_summary = (
            tuning_df.groupby("model", sort=False)
            .agg(
                configs_tested=("holdout_silhouette", "count"),
                valid_configs=("holdout_silhouette", lambda s: int((s > -1.0).sum())),
                best_holdout_sil=("holdout_silhouette", "max"),
                total_search_time_s=("fit_time_s", "sum"),
            )
            .to_dict(orient="index")
        )

        models_out = []
        for _, row in comp_df.iterrows():
            key = str(row["model"])
            meta = algo_by_key[key]
            t_info = tuning_summary.get(key, {})
            models_out.append(
                {
                    "key": key,
                    "label": meta["label"],
                    "slug": meta["slug"],
                    "track": str(row["track"]),
                    "parametric": meta["parametric"],
                    "supportsNoise": meta["supportsNoise"],
                    "predictionNote": meta["predictionNote"],
                    "bestParams": str(row["best_params"]),
                    "nClusters": int(row["n_clusters"]),
                    "noisePct": clean_num(row["noise_pct"], 2),
                    "noiseCount": int(row["noise_n"]),
                    "silhouette": clean_num(row["silhouette"], 4),
                    "daviesBouldin": clean_num(row["davies_bouldin"], 4),
                    "calinskiHarabasz": clean_num(row["calinski_harabasz"], 1),
                    "sizeCv": clean_num(row["size_cv"], 4),
                    "minSize": int(row["min_size"]),
                    "maxSize": int(row["max_size"]),
                    "medianSize": clean_num(row["median_size"], 1),
                    "runtimeS": clean_num(row["runtime_s"], 3),
                    "stabilityAri": clean_num(row["stability_ari"], 4),
                    "nmiGenre": clean_num(row["nmi_genre"], 4),
                    "ariGenre": clean_num(row["ari_genre"], 4),
                    "validPartition": bool(row["valid_partition"]),
                    "coverage": bool(row["coverage"]),
                    "granularity": bool(row["granularity"]),
                    "stability": bool(row["stability"]),
                    "feasible": bool(row["feasible"]),
                    "meanRank": clean_num(row["mean_rank"], 2),
                    "selectionRank": clean_num(row["selection_rank"], 0),
                    "configsTested": int(t_info.get("configs_tested", 0)),
                    "validConfigs": int(t_info.get("valid_configs", 0)),
                    "bestHoldoutSil": clean_num(t_info.get("best_holdout_sil"), 4),
                }
            )

        comparison_payload = {
            "bestModel": best_info["model"],
            "nMovies": int(best_info["n_movies"]),
            "featureDimSparse": int(best_info["feature_dim_sparse"]),
            "featureDimSvd": int(best_info["feature_dim_svd"]),
            "featureDimCluster": int(best_info["feature_dim_cluster"]),
            "totalTuningRuns": int(len(tuning_df)),
            "gates": {
                "minClusters": 2,
                "maxClusters": 30,
                "maxNoisePct": 10.0,
                "minClusterSize": int(0.01 * int(best_info["n_movies"])),
                "minStabilityAri": 0.70,
            },
            "models": models_out,
        }
        (out_dir / "model_comparison.json").write_text(
            json.dumps(comparison_payload, ensure_ascii=False, allow_nan=False), encoding="utf-8"
        )

        # 2. Cluster descriptions JSON keyed by algorithm key -> cluster_id string
        desc_out: dict[str, dict[str, Any]] = {}
        for algo in ALGORITHMS:
            key = algo["key"]
            by_cid: dict[str, Any] = {}
            for item in cluster_desc.get(key, []):
                cid = str(int(item["cluster_id"]))
                by_cid[cid] = {
                    "clusterId": int(item["cluster_id"]),
                    "nMovies": int(item["n_movies"]),
                    "clusterName": item.get("cluster_name", f"Cluster {cid}"),
                    "dominantGenres": item.get("dominant_genres", [])[:4],
                    "topTfidfTerms": item.get("top_tfidf_terms", [])[:6],
                    "commonKeywords": item.get("common_keywords", [])[:6],
                    "topDirectors": item.get("top_directors", [])[:3],
                    "topCast": item.get("top_cast", [])[:4],
                    "representativeMovies": item.get("representative_movies", [])[:4],
                    "medianYear": clean_num(item.get("median_year"), 0),
                    "medianRuntime": clean_num(item.get("median_runtime"), 0),
                    "characteristics": item.get("characteristics", ""),
                }
            desc_out[key] = by_cid
        (out_dir / "cluster_descriptions.json").write_text(
            json.dumps(desc_out, ensure_ascii=False, allow_nan=False), encoding="utf-8"
        )

        # 3. Movies catalog JSON
        movies_out = []
        for i, r in movies_df.iterrows():
            genres = [g for g in str(r["genres_list"]).split("|") if g and g != "nan"] if pd.notna(r["genres_list"]) else []
            poster_path = str(r["poster_path"]) if pd.notna(r["poster_path"]) and str(r["poster_path"]).startswith("/") else ""
            backdrop_path = ""
            if pd.notna(r["backdrop_url"]) and isinstance(r["backdrop_url"], str):
                idx_slash = r["backdrop_url"].rfind("/")
                if idx_slash != -1:
                    backdrop_path = r["backdrop_url"][idx_slash:]
            director = "" if pd.isna(r["director_primary"]) or str(r["director_primary"]) == "Unknown" else str(r["director_primary"])
            overview = "" if pd.isna(r["overview_clean"]) else str(r["overview_clean"])
            orig_title = "" if pd.isna(r["original_title"]) else str(r["original_title"])
            title = str(r["title"])

            movies_out.append(
                {
                    "id": int(r["id"]),
                    "title": title,
                    "originalTitle": orig_title if orig_title != title else "",
                    "year": str(int(r["release_year"])) if pd.notna(r["release_year"]) else "",
                    "runtime": clean_num(r["runtime_w"], 0),
                    "rating": clean_num(r["vote_average"], 1) or 0,
                    "popularity": clean_num(r["popularity"], 2) or 0,
                    "posterPath": poster_path,
                    "backdropPath": backdrop_path,
                    "genres": genres[:4],
                    "director": director,
                    "overview": overview,
                    "clusters": label_matrix[i].tolist(),
                }
            )

        catalog_payload = {
            "algorithmOrder": algo_keys,
            "count": len(movies_out),
            "movies": movies_out,
        }
        (out_dir / "movies_catalog.json").write_text(
            json.dumps(catalog_payload, ensure_ascii=False, allow_nan=False), encoding="utf-8"
        )

    # 4. Per-algorithm top-12 same-cluster neighbors using cluster-coupled geometric scoring:
    #    score(i, j) = clip(cos_SVD(i, j), 0, 1)^0.60 * (0.20 + 0.40 * F_svd(j) + 0.40 * F_10d(j))^0.40
    #    where F_svd and F_10d are scale-invariant within-cluster percentile ranks around the algorithm's centroids.
    sim_mat = cosine_similarity(X_svd)
    np.fill_diagonal(sim_mat, -1.0)
    ids_arr = movies_df["id"].astype(int).to_numpy()
    n = len(ids_arr)
    n_buckets = 32

    for col_idx, algo in enumerate(ALGORITHMS):
        slug = algo["slug"]
        labs = label_matrix[:, col_idx]
        sim_out: dict[str, list[list[Any]]] = {}

        cluster_to_indices: dict[int, np.ndarray] = {}
        cent_svd_pct = np.zeros(n, dtype=np.float32)
        prox_10d_pct = np.zeros(n, dtype=np.float32)
        for cid in np.unique(labs):
            if cid >= 0:
                c_ix = np.where(labs == cid)[0]
                cluster_to_indices[int(cid)] = c_ix
                cent_svd = X_svd[c_ix].mean(axis=0, keepdims=True)
                raw_cs = cosine_similarity(cent_svd, X_svd[c_ix]).ravel()
                cent_svd_pct[c_ix] = _within_cluster_percentile(raw_cs)
                cent_10d = X_10d[c_ix].mean(axis=0)
                d_10d = np.linalg.norm(X_10d[c_ix] - cent_10d, axis=1)
                prox_10d_pct[c_ix] = _within_cluster_percentile(-d_10d)

        for i in range(n):
            cid = int(labs[i])
            if cid < 0:
                # Noise (-1): do not invent a cluster or fake same-cluster neighbors
                continue
            members = cluster_to_indices[cid]
            cand = members[members != i]
            if len(cand) == 0:
                continue
            q_sim = np.clip(sim_mat[i, cand], 0.0, 1.0)
            clust_aff = 0.20 + 0.40 * cent_svd_pct[cand] + 0.40 * prox_10d_pct[cand]
            scores = (q_sim ** 0.60) * (clust_aff ** 0.40)
            k = min(12, len(cand))
            top_local = np.lexsort((-sim_mat[i, cand], -scores))[:k]
            sim_out[str(int(ids_arr[i]))] = [
                [int(ids_arr[cand[j]]), clean_num(scores[j], 4) or 0.0] for j in top_local
            ]

        out_file = sim_dir / f"{slug}.json"
        out_file.write_text(json.dumps(sim_out, ensure_ascii=False, separators=(",", ":"), allow_nan=False), encoding="utf-8")

        buckets: list[dict[str, list[list[Any]]]] = [{} for _ in range(n_buckets)]
        for mid_str, pairs in sim_out.items():
            buckets[int(mid_str) % n_buckets][mid_str] = pairs
        shard_sub = shards_dir / slug
        shard_sub.mkdir(parents=True, exist_ok=True)
        for b_idx, b_data in enumerate(buckets):
            (shard_sub / f"{b_idx}.json").write_text(
                json.dumps(b_data, ensure_ascii=False, separators=(",", ":"), allow_nan=False),
                encoding="utf-8",
            )
        print(f"Exported {out_file.name:24s} + 32 shards | entries={len(sim_out):4d} | bytes={out_file.stat().st_size:,}")

    if not args.sim_only:
        for fn in ["model_comparison.json", "cluster_descriptions.json", "movies_catalog.json"]:
            p = out_dir / fn
            print(f"Exported {p.name:26s} | bytes={p.stat().st_size:,}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
