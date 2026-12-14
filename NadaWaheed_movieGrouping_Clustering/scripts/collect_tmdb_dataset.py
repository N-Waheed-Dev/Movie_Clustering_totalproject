"""
TMDB API v3 Raw Dataset Collector for Movie Grouping / Content-Based Clustering.

Collects real, diverse movie metadata, credits, and keywords using the official
TMDB API v3 (the same data source used by CineScope), writes untouched raw CSVs
to data/raw/, and generates factual collection documentation in docs/DATA_COLLECTION.md.

Security:
    Reads credentials strictly from the TMDB_READ_ACCESS_TOKEN environment variable.
    Never hardcodes, prints, logs, or stores the token in output files.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import threading
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pandas as pd
import requests


BASE_URL = "https://api.themoviedb.org/3"
MAX_TMDB_PAGES = 500

MOVIE_COLUMNS = [
    "id",
    "title",
    "original_title",
    "overview",
    "tagline",
    "genres",
    "keywords",
    "release_date",
    "runtime",
    "vote_average",
    "vote_count",
    "popularity",
    "poster_path",
    "backdrop_path",
    "budget",
    "revenue",
    "original_language",
    "production_companies",
    "production_countries",
    "spoken_languages",
    "homepage",
    "status",
    "adult",
    "imdb_id",
]

CREDITS_COLUMNS = [
    "movie_id",
    "title",
    "cast",
    "crew",
    "director",
    "screenplay_writer",
]

GENRE_COLUMNS = ["id", "name"]

JSON_MOVIE_COLUMNS = [
    "genres",
    "keywords",
    "production_companies",
    "production_countries",
    "spoken_languages",
]

JSON_CREDITS_COLUMNS = ["cast", "crew"]


class RateLimiter:
    """Thread-safe pacing limiter with adaptive cooldown on HTTP 429 responses."""

    def __init__(self, requests_per_second: float = 25.0) -> None:
        self._min_interval = 1.0 / max(requests_per_second, 1.0)
        self._lock = threading.Lock()
        self._next_allowed = 0.0

    def wait(self) -> None:
        with self._lock:
            now = time.monotonic()
            if now < self._next_allowed:
                sleep_for = self._next_allowed - now
                self._next_allowed += self._min_interval
            else:
                sleep_for = 0.0
                self._next_allowed = now + self._min_interval
        if sleep_for > 0:
            time.sleep(sleep_for)

    def penalize(self, seconds: float) -> None:
        with self._lock:
            target = time.monotonic() + max(seconds, 0.5)
            if target > self._next_allowed:
                self._next_allowed = target


class TMDBCollector:
    """Official TMDB API v3 client with retries, rate limiting, and checkpointing."""

    def __init__(
        self,
        read_access_token: str,
        rate_limit_rps: float = 25.0,
        timeout: int = 15,
    ) -> None:
        if not read_access_token or not read_access_token.strip():
            raise ValueError("TMDB_READ_ACCESS_TOKEN is missing or empty.")
        self._token = read_access_token.strip()
        self.timeout = int(timeout)
        self.limiter = RateLimiter(requests_per_second=rate_limit_rps)
        self._local = threading.local()
        self.stats_lock = threading.Lock()
        self.total_http_calls = 0
        self.failed_log: list[dict[str, Any]] = []

    def _get_session(self) -> requests.Session:
        sess = getattr(self._local, "session", None)
        if sess is None:
            sess = requests.Session()
            sess.headers.update(
                {
                    "Authorization": f"Bearer {self._token}",
                    "Accept": "application/json",
                }
            )
            self._local.session = sess
        return sess

    def get(
        self,
        endpoint: str,
        params: dict[str, Any] | None = None,
        max_retries: int = 5,
    ) -> tuple[dict[str, Any] | None, dict[str, Any] | None]:
        """
        Perform a GET request against TMDB API v3.

        Returns (payload, error_info). Never logs or returns Authorization headers.
        """
        url = f"{BASE_URL}{endpoint}"
        req_params = dict(params or {})
        last_error: dict[str, Any] | None = None

        for attempt in range(1, max_retries + 1):
            self.limiter.wait()
            try:
                with self.stats_lock:
                    self.total_http_calls += 1
                resp = self._get_session().get(
                    url,
                    params=req_params,
                    timeout=self.timeout,
                )

                if resp.status_code == 429:
                    retry_after_raw = resp.headers.get("Retry-After", "2")
                    try:
                        retry_after = min(max(float(retry_after_raw), 1.0), 30.0)
                    except ValueError:
                        retry_after = 2.0
                    self.limiter.penalize(retry_after)
                    last_error = {
                        "endpoint": endpoint,
                        "params": req_params,
                        "status_code": 429,
                        "error": f"Rate limited (Retry-After={retry_after}s)",
                        "attempt": attempt,
                        "timestamp_utc": utc_now_iso(),
                    }
                    time.sleep(retry_after)
                    continue

                if resp.status_code in (401, 403):
                    return None, {
                        "endpoint": endpoint,
                        "params": req_params,
                        "status_code": resp.status_code,
                        "error": "Authentication failed (HTTP 401/403). Check TMDB_READ_ACCESS_TOKEN.",
                        "attempt": attempt,
                        "timestamp_utc": utc_now_iso(),
                    }

                if resp.status_code == 404:
                    return None, {
                        "endpoint": endpoint,
                        "params": req_params,
                        "status_code": 404,
                        "error": "Resource not found (HTTP 404)",
                        "attempt": attempt,
                        "timestamp_utc": utc_now_iso(),
                    }

                if resp.status_code >= 500:
                    backoff = min(0.75 * (2 ** (attempt - 1)), 12.0)
                    last_error = {
                        "endpoint": endpoint,
                        "params": req_params,
                        "status_code": resp.status_code,
                        "error": f"TMDB server error HTTP {resp.status_code}",
                        "attempt": attempt,
                        "timestamp_utc": utc_now_iso(),
                    }
                    time.sleep(backoff)
                    continue

                resp.raise_for_status()
                payload = resp.json()
                if not isinstance(payload, dict):
                    return None, {
                        "endpoint": endpoint,
                        "params": req_params,
                        "status_code": resp.status_code,
                        "error": "Unexpected non-object JSON payload",
                        "attempt": attempt,
                        "timestamp_utc": utc_now_iso(),
                    }
                return payload, None

            except (requests.RequestException, ValueError) as exc:
                backoff = min(0.75 * (2 ** (attempt - 1)), 12.0)
                last_error = {
                    "endpoint": endpoint,
                    "params": req_params,
                    "status_code": None,
                    "error": f"{type(exc).__name__}: {exc}",
                    "attempt": attempt,
                    "timestamp_utc": utc_now_iso(),
                }
                time.sleep(backoff)

        return None, last_error


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def resolve_token() -> str:
    """Read TMDB_READ_ACCESS_TOKEN strictly from process environment variables."""
    return (os.environ.get("TMDB_READ_ACCESS_TOKEN") or "").strip()


def print_token_setup_help() -> None:
    print(
        "\n[BLOCKED] TMDB_READ_ACCESS_TOKEN environment variable is not set.\n"
        "Set it in your environment before running this script (never hardcode it):\n\n"
        "  Windows PowerShell (current session):\n"
        '    $env:TMDB_READ_ACCESS_TOKEN = "your_tmdb_v4_read_access_token"\n\n'
        "  Windows PowerShell (persist for user):\n"
        '    [Environment]::SetEnvironmentVariable("TMDB_READ_ACCESS_TOKEN", "your_tmdb_v4_read_access_token", "User")\n\n'
        "  Linux / macOS:\n"
        '    export TMDB_READ_ACCESS_TOKEN="your_tmdb_v4_read_access_token"\n',
        file=sys.stderr,
    )


def build_discovery_strata(genres: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """
    Build diverse TMDB discovery queries spanning CineScope list feeds,
    release decades, genres, original languages, and popularity strata.
    """
    strata: list[dict[str, Any]] = []

    # 1. Standard CineScope list endpoints
    strata.append({"name": "trending_week", "endpoint": "/trending/movie/week", "params": {}, "max_pages": 12})
    strata.append({"name": "movie_popular", "endpoint": "/movie/popular", "params": {}, "max_pages": 25})
    strata.append({"name": "movie_top_rated", "endpoint": "/movie/top_rated", "params": {}, "max_pages": 25})
    strata.append({"name": "movie_upcoming", "endpoint": "/movie/upcoming", "params": {}, "max_pages": 8})

    # 2. Decade strata (broad era coverage from classic cinema to 2020s)
    decades = [
        ("pre_1970", {"primary_release_date.lte": "1969-12-31", "vote_count.gte": 10}),
        ("1970s", {"primary_release_date.gte": "1970-01-01", "primary_release_date.lte": "1979-12-31", "vote_count.gte": 10}),
        ("1980s", {"primary_release_date.gte": "1980-01-01", "primary_release_date.lte": "1989-12-31", "vote_count.gte": 10}),
        ("1990s", {"primary_release_date.gte": "1990-01-01", "primary_release_date.lte": "1999-12-31", "vote_count.gte": 10}),
        ("2000s", {"primary_release_date.gte": "2000-01-01", "primary_release_date.lte": "2009-12-31", "vote_count.gte": 10}),
        ("2010s", {"primary_release_date.gte": "2010-01-01", "primary_release_date.lte": "2019-12-31", "vote_count.gte": 10}),
        ("2020s", {"primary_release_date.gte": "2020-01-01", "primary_release_date.lte": "2026-12-31", "vote_count.gte": 10}),
    ]
    for label, date_params in decades:
        for sort_by in ("popularity.desc", "vote_count.desc", "vote_average.desc"):
            extra = dict(date_params)
            if sort_by == "vote_average.desc":
                extra["vote_count.gte"] = 100
            strata.append(
                {
                    "name": f"discover_decade_{label}_{sort_by}",
                    "endpoint": "/discover/movie",
                    "params": {"include_adult": "false", "sort_by": sort_by, **extra},
                    "max_pages": 15,
                }
            )

    # 3. Genre strata across all official TMDB movie genres
    for g in genres:
        gid = g.get("id")
        gname = str(g.get("name", gid)).lower().replace(" ", "_")
        if gid is None:
            continue
        strata.append(
            {
                "name": f"discover_genre_{gname}_pop",
                "endpoint": "/discover/movie",
                "params": {"include_adult": "false", "with_genres": str(gid), "sort_by": "popularity.desc", "vote_count.gte": 10},
                "max_pages": 12,
            }
        )
        strata.append(
            {
                "name": f"discover_genre_{gname}_votes",
                "endpoint": "/discover/movie",
                "params": {"include_adult": "false", "with_genres": str(gid), "sort_by": "vote_count.desc"},
                "max_pages": 8,
            }
        )

    # 4. International & non-English cinema strata
    languages = ["ja", "fr", "ko", "es", "hi", "de", "it", "zh", "ar", "pt", "ru", "tr"]
    for lang in languages:
        strata.append(
            {
                "name": f"discover_lang_{lang}",
                "endpoint": "/discover/movie",
                "params": {
                    "include_adult": "false",
                    "with_original_language": lang,
                    "sort_by": "popularity.desc",
                    "vote_count.gte": 10,
                },
                "max_pages": 10,
            }
        )

    # 5. Lower-popularity / hidden-gem strata for popularity diversity
    strata.append(
        {
            "name": "discover_low_popularity_rated",
            "endpoint": "/discover/movie",
            "params": {
                "include_adult": "false",
                "sort_by": "popularity.asc",
                "vote_count.gte": 25,
                "vote_average.gte": 5.0,
            },
            "max_pages": 25,
        }
    )
    strata.append(
        {
            "name": "discover_mid_popularity_recent",
            "endpoint": "/discover/movie",
            "params": {
                "include_adult": "false",
                "sort_by": "release_date.desc",
                "vote_count.gte": 20,
                "primary_release_date.lte": "2026-12-31",
            },
            "max_pages": 25,
        }
    )

    return strata


def append_jsonl(path: Path, record: dict[str, Any], lock: threading.Lock) -> None:
    line = json.dumps(record, ensure_ascii=False)
    with lock:
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("a", encoding="utf-8") as fh:
            fh.write(line + "\n")


def load_jsonl(path: Path) -> list[dict[str, Any]]:
    if not path.exists():
        return []
    records: list[dict[str, Any]] = []
    with path.open("r", encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            try:
                obj = json.loads(line)
                if isinstance(obj, dict):
                    records.append(obj)
            except json.JSONDecodeError:
                continue
    return records


def discover_movie_ids(
    client: TMDBCollector,
    genres: list[dict[str, Any]],
    target_ids: int,
    checkpoint_dir: Path,
) -> tuple[list[int], dict[str, Any]]:
    """
    Collect diverse unique TMDB movie IDs in round-robin order across all strata.
    Resumes from checkpoint_dir/discovered_ids.json if already present.
    """
    ckpt_path = checkpoint_dir / "discovered_ids.json"
    strata = build_discovery_strata(genres)

    discovered_ids: dict[int, list[str]] = {}
    stratum_state: dict[str, dict[str, Any]] = {}
    discovery_failures: list[dict[str, Any]] = []

    if ckpt_path.exists():
        saved = json.loads(ckpt_path.read_text(encoding="utf-8"))
        for k, v in saved.get("ids", {}).items():
            discovered_ids[int(k)] = list(v)
        stratum_state = saved.get("strata", {})
        discovery_failures = saved.get("failures", [])
        print(
            f"[Resume] Loaded {len(discovered_ids):,} previously discovered movie IDs "
            f"from {ckpt_path}."
        )

    for s in strata:
        stratum_state.setdefault(s["name"], {"next_page": 1, "total_pages": None, "done": False})

    def save_discovery_ckpt() -> None:
        ckpt_path.parent.mkdir(parents=True, exist_ok=True)
        payload = {
            "updated_utc": utc_now_iso(),
            "unique_ids": len(discovered_ids),
            "ids": {str(mid): srcs for mid, srcs in discovered_ids.items()},
            "strata": stratum_state,
            "failures": discovery_failures,
        }
        ckpt_path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")

    # Round-robin across strata page by page so diversity is preserved at any target count
    round_num = 0
    while len(discovered_ids) < target_ids:
        active_strata = [s for s in strata if not stratum_state[s["name"]]["done"]]
        if not active_strata:
            break
        round_num += 1
        progress_in_round = 0

        for s in active_strata:
            if len(discovered_ids) >= target_ids:
                break
            st = stratum_state[s["name"]]
            page = int(st["next_page"])
            max_allowed = int(s["max_pages"])
            known_total = st["total_pages"]
            if page > max_allowed or page > MAX_TMDB_PAGES or (known_total is not None and page > known_total):
                st["done"] = True
                continue

            params = dict(s["params"])
            params["page"] = page
            payload, err = client.get(s["endpoint"], params=params)
            if err is not None:
                discovery_failures.append({"stratum": s["name"], **err})
                # Advance past failed page after retries so one bad page does not stall discovery
                st["next_page"] = page + 1
                if err.get("status_code") in (401, 403):
                    save_discovery_ckpt()
                    raise RuntimeError(err["error"])
                continue

            total_pages = min(int(payload.get("total_pages") or 1), MAX_TMDB_PAGES)
            st["total_pages"] = total_pages
            results = payload.get("results") or []

            for item in results:
                if not isinstance(item, dict) or item.get("id") is None:
                    continue
                mid = int(item["id"])
                srcs = discovered_ids.setdefault(mid, [])
                if s["name"] not in srcs:
                    srcs.append(s["name"])

            progress_in_round += 1
            st["next_page"] = page + 1
            if st["next_page"] > min(max_allowed, total_pages):
                st["done"] = True

            if len(discovered_ids) % 1000 < 20:
                save_discovery_ckpt()

        print(
            f"  [Discovery round {round_num}] unique movie IDs collected: "
            f"{len(discovered_ids):,} / {target_ids:,}"
        )
        save_discovery_ckpt()
        if progress_in_round == 0:
            break

    save_discovery_ckpt()
    ordered_ids = list(discovered_ids.keys())[:target_ids]
    meta = {
        "total_discovered_before_cap": len(discovered_ids),
        "selected_ids_count": len(ordered_ids),
        "discovery_failures_count": len(discovery_failures),
        "discovery_failures": discovery_failures,
        "endpoints_used": sorted({s["endpoint"] for s in strata}),
        "strata_count": len(strata),
    }
    return ordered_ids, meta


def extract_movie_row(detail: dict[str, Any]) -> dict[str, Any]:
    """Convert raw TMDB /movie/{id}?append_to_response=credits,keywords response into raw CSV row."""
    kw_block = detail.get("keywords")
    if isinstance(kw_block, dict):
        kw_list = kw_block.get("keywords") or []
    elif isinstance(kw_block, list):
        kw_list = kw_block
    else:
        kw_list = []

    return {
        "id": detail.get("id"),
        "title": detail.get("title"),
        "original_title": detail.get("original_title"),
        "overview": detail.get("overview"),
        "tagline": detail.get("tagline"),
        "genres": json.dumps(detail.get("genres") or [], ensure_ascii=False),
        "keywords": json.dumps(kw_list, ensure_ascii=False),
        "release_date": detail.get("release_date"),
        "runtime": detail.get("runtime"),
        "vote_average": detail.get("vote_average"),
        "vote_count": detail.get("vote_count"),
        "popularity": detail.get("popularity"),
        "poster_path": detail.get("poster_path"),
        "backdrop_path": detail.get("backdrop_path"),
        "budget": detail.get("budget"),
        "revenue": detail.get("revenue"),
        "original_language": detail.get("original_language"),
        "production_companies": json.dumps(detail.get("production_companies") or [], ensure_ascii=False),
        "production_countries": json.dumps(detail.get("production_countries") or [], ensure_ascii=False),
        "spoken_languages": json.dumps(detail.get("spoken_languages") or [], ensure_ascii=False),
        "homepage": detail.get("homepage"),
        "status": detail.get("status"),
        "adult": detail.get("adult"),
        "imdb_id": detail.get("imdb_id"),
    }


def extract_credits_row(detail: dict[str, Any]) -> dict[str, Any]:
    """Convert raw credits block into raw credits CSV row while preserving full cast & crew JSON."""
    credits_block = detail.get("credits") or {}
    cast_raw = credits_block.get("cast") or []
    crew_raw = credits_block.get("crew") or []

    directors = [
        str(c.get("name")).strip()
        for c in crew_raw
        if isinstance(c, dict) and c.get("job") == "Director" and c.get("name")
    ]
    writers = [
        str(c.get("name")).strip()
        for c in crew_raw
        if isinstance(c, dict) and c.get("job") in {"Screenplay", "Writer", "Author"} and c.get("name")
    ]
    # Deduplicate preserving order
    seen_w: set[str] = set()
    writers_uniq = [w for w in writers if not (w in seen_w or seen_w.add(w))]

    return {
        "movie_id": detail.get("id"),
        "title": detail.get("title"),
        "cast": json.dumps(cast_raw, ensure_ascii=False),
        "crew": json.dumps(crew_raw, ensure_ascii=False),
        "director": ", ".join(directors) if directors else None,
        "screenplay_writer": ", ".join(writers_uniq) if writers_uniq else None,
    }


def fetch_all_movie_details(
    client: TMDBCollector,
    movie_ids: list[int],
    checkpoint_dir: Path,
    max_workers: int = 6,
) -> tuple[dict[int, dict[str, Any]], list[dict[str, Any]]]:
    """
    Fetch /movie/{id}?append_to_response=credits,keywords with checkpointing and safe retry.
    """
    details_ckpt = checkpoint_dir / "movie_details.jsonl"
    failed_ckpt = checkpoint_dir / "failed_requests.jsonl"
    file_lock = threading.Lock()

    records_by_id: dict[int, dict[str, Any]] = {}
    for rec in load_jsonl(details_ckpt):
        if rec.get("id") is not None:
            records_by_id[int(rec["id"])] = rec

    pending_ids = [mid for mid in movie_ids if mid not in records_by_id]
    print(
        f"[Details] Cached: {len(records_by_id):,} | Remaining to fetch: {len(pending_ids):,}"
    )

    failures: list[dict[str, Any]] = []

    def fetch_one(mid: int) -> tuple[int, dict[str, Any] | None, dict[str, Any] | None]:
        payload, err = client.get(
            f"/movie/{mid}",
            params={"append_to_response": "credits,keywords"},
        )
        return mid, payload, err

    def run_batch(batch_ids: list[int], phase_label: str) -> list[dict[str, Any]]:
        batch_failures: list[dict[str, Any]] = []
        if not batch_ids:
            return batch_failures
        t0 = time.monotonic()
        done = 0
        with ThreadPoolExecutor(max_workers=max_workers) as pool:
            futs = [pool.submit(fetch_one, mid) for mid in batch_ids]
            for fut in as_completed(futs):
                mid, payload, err = fut.result()
                done += 1
                if payload is not None and payload.get("id") is not None:
                    pid = int(payload["id"])
                    records_by_id[pid] = payload
                    append_jsonl(details_ckpt, payload, file_lock)
                else:
                    fail_rec = err or {
                        "endpoint": f"/movie/{mid}",
                        "status_code": None,
                        "error": "Unknown empty response",
                        "timestamp_utc": utc_now_iso(),
                    }
                    fail_rec["movie_id"] = mid
                    fail_rec["phase"] = phase_label
                    batch_failures.append(fail_rec)
                    append_jsonl(failed_ckpt, fail_rec, file_lock)

                if done % 250 == 0 or done == len(batch_ids):
                    elapsed = max(time.monotonic() - t0, 0.001)
                    rate = done / elapsed
                    print(
                        f"  [{phase_label}] {done:,}/{len(batch_ids):,} processed | "
                        f"total saved={len(records_by_id):,} | failures={len(batch_failures)} | "
                        f"{rate:.1f} req/s",
                        flush=True,
                    )
        return batch_failures

    failures = run_batch(pending_ids, "detail_pass_1")

    # Retry transient non-404 failures once
    retry_ids = [
        int(f["movie_id"])
        for f in failures
        if f.get("movie_id") is not None and f.get("status_code") not in (401, 403, 404)
    ]
    if retry_ids:
        print(f"[Details Retry] Retrying {len(retry_ids)} transient failed movie IDs...")
        retry_failures = run_batch(retry_ids, "detail_retry")
        still_failed_ids = {f["movie_id"] for f in retry_failures}
        failures = [
            f
            for f in failures
            if f.get("movie_id") not in set(retry_ids) or f.get("movie_id") in still_failed_ids
        ]
        # Replace with latest retry error records for those IDs
        by_mid = {f["movie_id"]: f for f in failures if "movie_id" in f}
        for rf in retry_failures:
            by_mid[rf["movie_id"]] = rf
        failures = list(by_mid.values())

    return records_by_id, failures


def validate_and_summarize(
    movies_df: pd.DataFrame,
    credits_df: pd.DataFrame,
    genres_df: pd.DataFrame,
    movies_csv: Path,
    credits_csv: Path,
    genres_csv: Path,
    discovery_meta: dict[str, Any],
    detail_failures: list[dict[str, Any]],
    total_http_calls: int,
    collection_date_utc: str,
) -> dict[str, Any]:
    """Run strict post-write verification on the raw CSV files and compute factual metrics."""
    m_check = pd.read_csv(movies_csv, encoding="utf-8", low_memory=False)
    c_check = pd.read_csv(credits_csv, encoding="utf-8", low_memory=False)
    g_check = pd.read_csv(genres_csv, encoding="utf-8", low_memory=False)

    dup_movie_ids = int(m_check["id"].duplicated().sum())
    dup_credit_ids = int(c_check["movie_id"].duplicated().sum())
    id_set_m = set(m_check["id"].astype(int))
    id_set_c = set(c_check["movie_id"].astype(int))
    exact_id_match = id_set_m == id_set_c

    # Verify JSON validity across nested fields
    invalid_json_counts: dict[str, int] = {}
    for col in JSON_MOVIE_COLUMNS:
        bad = 0
        for val in m_check[col].fillna("[]"):
            try:
                parsed = json.loads(str(val))
                if not isinstance(parsed, list):
                    bad += 1
            except Exception:
                bad += 1
        invalid_json_counts[f"movies.{col}"] = bad

    for col in JSON_CREDITS_COLUMNS:
        bad = 0
        for val in c_check[col].fillna("[]"):
            try:
                parsed = json.loads(str(val))
                if not isinstance(parsed, list):
                    bad += 1
            except Exception:
                bad += 1
        invalid_json_counts[f"credits.{col}"] = bad

    # Missing-value statistics (explicit NaN + hidden zero-coded + empty JSON lists)
    missing_stats: list[dict[str, Any]] = []
    n_rows = len(m_check)
    for col in m_check.columns:
        na_cnt = int(m_check[col].isna().sum())
        empty_str = int((m_check[col].fillna("").astype(str).str.strip() == "").sum()) - na_cnt
        empty_json = int((m_check[col].fillna("").astype(str).str.strip() == "[]").sum()) if col in JSON_MOVIE_COLUMNS else 0
        zero_cnt = (
            int((pd.to_numeric(m_check[col], errors="coerce") == 0).sum())
            if col in {"runtime", "budget", "revenue", "vote_average", "vote_count"}
            else 0
        )
        missing_stats.append(
            {
                "table": "tmdb_movies_raw.csv",
                "column": col,
                "explicit_null": na_cnt,
                "empty_string": max(0, empty_str),
                "empty_json_list": empty_json,
                "zero_value": zero_cnt,
                "null_pct": round(100.0 * na_cnt / max(1, n_rows), 2),
            }
        )

    for col in c_check.columns:
        na_cnt = int(c_check[col].isna().sum())
        empty_json = int((c_check[col].fillna("").astype(str).str.strip() == "[]").sum()) if col in JSON_CREDITS_COLUMNS else 0
        missing_stats.append(
            {
                "table": "tmdb_credits_raw.csv",
                "column": col,
                "explicit_null": na_cnt,
                "empty_string": 0,
                "empty_json_list": empty_json,
                "zero_value": 0,
                "null_pct": round(100.0 * na_cnt / max(1, len(c_check)), 2),
            }
        )

    # Diversity breakdown
    years = pd.to_datetime(m_check["release_date"], errors="coerce").dt.year.dropna().astype(int)
    decades_dist = Counter(((years // 10) * 10).tolist())
    lang_dist = m_check["original_language"].fillna("unknown").value_counts().head(12).to_dict()

    genre_counter: Counter[str] = Counter()
    for val in m_check["genres"].fillna("[]"):
        try:
            for item in json.loads(str(val)):
                if isinstance(item, dict) and item.get("name"):
                    genre_counter[str(item["name"])] += 1
        except Exception:
            pass

    country_counter: Counter[str] = Counter()
    for val in m_check["production_countries"].fillna("[]"):
        try:
            for item in json.loads(str(val)):
                if isinstance(item, dict) and item.get("name"):
                    country_counter[str(item["name"])] += 1
        except Exception:
            pass

    summary = {
        "collection_date_utc": collection_date_utc,
        "source": "Official TMDB API v3 (https://api.themoviedb.org/3)",
        "unique_movies": int(len(m_check)),
        "credits_records": int(len(c_check)),
        "genres_records": int(len(g_check)),
        "duplicate_movie_ids": dup_movie_ids,
        "duplicate_credit_movie_ids": dup_credit_ids,
        "exact_movie_credits_id_match": exact_id_match,
        "title_duplicates_across_distinct_ids": int(m_check["title"].duplicated().sum()),
        "total_http_calls": int(total_http_calls),
        "successful_detail_requests": int(len(m_check)),
        "failed_detail_requests": int(len(detail_failures)),
        "discovery_failures": int(discovery_meta.get("discovery_failures_count", 0)),
        "invalid_json_counts": invalid_json_counts,
        "file_sizes_bytes": {
            "tmdb_movies_raw.csv": movies_csv.stat().st_size,
            "tmdb_credits_raw.csv": credits_csv.stat().st_size,
            "tmdb_genres_raw.csv": genres_csv.stat().st_size,
        },
        "diversity": {
            "release_year_min": int(years.min()) if len(years) else None,
            "release_year_max": int(years.max()) if len(years) else None,
            "unique_languages": int(m_check["original_language"].nunique(dropna=True)),
            "top_languages": lang_dist,
            "unique_genres_observed": len(genre_counter),
            "top_genres": dict(genre_counter.most_common(12)),
            "unique_countries_observed": len(country_counter),
            "top_countries": dict(country_counter.most_common(10)),
            "decades": {f"{k}s": v for k, v in sorted(decades_dist.items())},
        },
        "missing_stats": missing_stats,
        "failed_detail_samples": detail_failures[:25],
    }
    return summary


def write_documentation(summary: dict[str, Any], docs_path: Path) -> None:
    """Write docs/DATA_COLLECTION.md strictly from verified post-collection metrics."""
    sizes = summary["file_sizes_bytes"]
    div = summary["diversity"]

    def fmt_mb(n_bytes: int) -> str:
        return f"{n_bytes / (1024 * 1024):.2f} MB ({n_bytes:,} bytes)"

    missing_rows = "\n".join(
        f"| `{row['table']}` | `{row['column']}` | {row['explicit_null']:,} | {row['empty_string']:,} | "
        f"{row['empty_json_list']:,} | {row['zero_value']:,} | {row['null_pct']}% |"
        for row in summary["missing_stats"]
    )

    decade_rows = "\n".join(
        f"| {dec} | {cnt:,} |" for dec, cnt in div["decades"].items()
    )
    lang_rows = "\n".join(
        f"| `{lang}` | {cnt:,} |" for lang, cnt in div["top_languages"].items()
    )
    genre_rows = "\n".join(
        f"| {g} | {cnt:,} |" for g, cnt in div["top_genres"].items()
    )

    md = f"""# TMDB Raw Dataset Collection Documentation

## 1. Overview & Data Source

- **Dataset Source:** {summary['source']} — the same official TMDB API v3 data source used by the CineScope web application (`cinescope-main/js/api.js` and `cinescope-main/worker/index.js`).
- **Collection Date (UTC):** `{summary['collection_date_utc']}`
- **Collection Script:** `scripts/collect_tmdb_dataset.py`
- **Authentication:** `TMDB_READ_ACCESS_TOKEN` read exclusively from environment variables (never hardcoded, printed, or stored).
- **Raw Data Policy:** All files inside `data/raw/` store unmodified API responses without cleaning, imputation, outlier clipping, or synthetic records.

---

## 2. API Endpoints Used

| Endpoint | Purpose |
|---|---|
| `GET /configuration` | Verify live API connectivity and retrieve official image base URLs/sizes |
| `GET /genre/movie/list` | Retrieve official TMDB movie genre ID-to-name catalog |
| `GET /trending/movie/week` | CineScope trending movies feed |
| `GET /movie/popular` | CineScope popular movies feed |
| `GET /movie/top_rated` | CineScope top-rated movies feed |
| `GET /movie/upcoming` | CineScope upcoming movies feed |
| `GET /discover/movie` | Stratified round-robin discovery across decades (`<1970`–`2020s`), all official genres, 12 original languages, and popularity/vote-count tiers (`include_adult=false`) |
| `GET /movie/{{movie_id}}?append_to_response=credits,keywords` | Per-movie full metadata, `credits` (`cast`, `crew`), and `keywords` in a single request |

---

## 3. Collection Methodology & Integrity Controls

1. **Stratified Round-Robin ID Discovery:** Because TMDB caps every paginated list/discover query at 500 pages (10,000 items), IDs were gathered page-by-page across CineScope feeds, 7 release-decade buckets, all official genres, 12 original languages, and lower-popularity rated slices, deduplicating continuously by integer TMDB `id`.
2. **Per-Movie Detail Enrichment:** Each unique ID was fetched via `/movie/{{movie_id}}?append_to_response=credits,keywords` using controlled worker concurrency, thread-safe rate pacing, HTTP `429` `Retry-After` handling, exponential backoff on `5xx`/network errors, and JSONL checkpointing (`data/checkpoints/`).
3. **Failed Request Logging & Retry:** Any non-200 detail requests were logged to `data/checkpoints/failed_requests.jsonl` and transient errors were retried automatically before final CSV export.
4. **Raw JSON Preservation:** Nested attributes (`genres`, `keywords`, `production_companies`, `production_countries`, `spoken_languages`, `cast`, `crew`) are stored verbatim as valid JSON strings (`json.dumps(..., ensure_ascii=False)`).

---

## 4. Dataset Size, Request & Duplicate Audit

| Metric | Verified Value |
|---|---|
| **Unique Movies (`tmdb_movies_raw.csv`)** | {summary['unique_movies']:,} |
| **Credits Records (`tmdb_credits_raw.csv`)** | {summary['credits_records']:,} |
| **Genre Reference Records (`tmdb_genres_raw.csv`)** | {summary['genres_records']:,} |
| **Exact 1-to-1 Movie/Credits ID Match** | `{summary['exact_movie_credits_id_match']}` |
| **Duplicate TMDB Movie IDs (`tmdb_movies_raw.csv`)** | {summary['duplicate_movie_ids']} |
| **Duplicate TMDB Movie IDs (`tmdb_credits_raw.csv`)** | {summary['duplicate_credit_movie_ids']} |
| **Distinct Movies Sharing Identical Titles** | {summary['title_duplicates_across_distinct_ids']:,} |
| **Total HTTP Requests Issued** | {summary['total_http_calls']:,} |
| **Successful Detail Records Saved** | {summary['successful_detail_requests']:,} |
| **Failed Detail Requests (after retry)** | {summary['failed_detail_requests']:,} |
| **Discovery Request Failures** | {summary['discovery_failures']:,} |
| **Invalid Nested JSON Cells** | {sum(summary['invalid_json_counts'].values())} |

### Generated Raw Files & Sizes

| File | Size |
|---|---|
| `data/raw/tmdb_movies_raw.csv` | {fmt_mb(sizes['tmdb_movies_raw.csv'])} |
| `data/raw/tmdb_credits_raw.csv` | {fmt_mb(sizes['tmdb_credits_raw.csv'])} |
| `data/raw/tmdb_genres_raw.csv` | {fmt_mb(sizes['tmdb_genres_raw.csv'])} |

---

## 5. Diversity Summary

- **Release Year Span:** {div['release_year_min']} – {div['release_year_max']}
- **Distinct Original Languages Observed:** {div['unique_languages']}
- **Distinct Genres Observed:** {div['unique_genres_observed']}
- **Distinct Production Countries Observed:** {div['unique_countries_observed']}

<details>
<summary>Breakdown by Decade, Top Languages, and Top Genres</summary>

### Movies by Release Decade
| Decade | Count |
|---|---|
{decade_rows}

### Top Original Languages
| Language | Count |
|---|---|
{lang_rows}

### Top Genres (Multi-Label Mentions)
| Genre | Count |
|---|---|
{genre_rows}

</details>

---

## 6. Missing-Value Statistics (Raw Untouched Data)

| File | Column | Explicit Null | Empty String | Empty `[]` JSON | Zero Value | Null % |
|---|---|---:|---:|---:|---:|---:|
{missing_rows}

---

## 7. Notebook Compatibility Notes (`My_Notebook/Movie_Clustering.ipynb`)

The collected raw CSV schema is aligned with `My_Notebook/Movie_Clustering.ipynb` (and improves on the legacy TMDB 5000 CSV by including `poster_path` and `backdrop_path` directly in `tmdb_movies_raw.csv`). Before running the notebook on `data/raw/`, two small adjustments will be needed in Phase 2 (the original notebook has **not** been modified yet):

1. **Input File Paths & Names (Section 2, Cell 9 `find_dataset_dir()`):**
   Update the loader to read `data/raw/tmdb_movies_raw.csv` and `data/raw/tmdb_credits_raw.csv` instead of `tmdb_5000_movies.csv` and `tmdb_5000_credits.csv`.
2. **JSON List Parser (Section 4, Cell 18 `parse_json_list()`):**
   The notebook currently calls `ast.literal_eval(s)` on nested list columns (`genres`, `keywords`, `cast`, `crew`, `production_companies`, `production_countries`, `spoken_languages`). Because raw TMDB API v3 responses contain valid JSON tokens (`null`, `true`, `false` such as `"profile_path": null` and `"adult": false`), `parse_json_list()` should try `json.loads(s)` first and fall back to `ast.literal_eval(s)`.

---

## 8. Limitations & Collection Notes

- **TMDB 500-Page Limit:** Individual `/discover/movie` and list queries are capped at 500 pages (10,000 items) by TMDB; stratified slicing mitigates this ceiling and ensures multi-decade, multi-genre, and multi-language coverage.
- **Messy Real-World Fields:** As expected for real TMDB records, fields such as `budget`, `revenue`, `runtime`, `tagline`, `homepage`, and `keywords` contain zeros, nulls, or empty lists, which are intentionally preserved raw for cleaning in `Movie_Clustering.ipynb`.
- **Same-Title Distinct Films:** {summary['title_duplicates_across_distinct_ids']:,} rows share a title with another film released in a different year or under a different TMDB ID; deduplication must remain keyed on TMDB `id` (or `(normalized_title, release_year)`), never title alone.
"""
    docs_path.parent.mkdir(parents=True, exist_ok=True)
    docs_path.write_text(md, encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Collect raw TMDB movie & credits CSVs into data/raw/."
    )
    parser.add_argument(
        "--target",
        type=int,
        default=8000,
        help="Target number of unique movies to collect (default: 8000, max recommended: 10000).",
    )
    parser.add_argument(
        "--workers",
        type=int,
        default=6,
        help="Number of concurrent detail fetch threads (default: 6).",
    )
    parser.add_argument(
        "--rps",
        type=float,
        default=25.0,
        help="Max requests per second pacing limit (default: 25.0).",
    )
    parser.add_argument(
        "--test-connection",
        action="store_true",
        help="Only verify TMDB_READ_ACCESS_TOKEN and /configuration + /movie/550 connectivity.",
    )
    args = parser.parse_args()

    token = resolve_token()
    if not token:
        print_token_setup_help()
        return 2

    root = Path(__file__).resolve().parent.parent
    raw_dir = root / "data" / "raw"
    checkpoint_dir = root / "data" / "checkpoints"
    docs_path = root / "docs" / "DATA_COLLECTION.md"

    client = TMDBCollector(read_access_token=token, rate_limit_rps=args.rps)

    # 1. Verify API connectivity
    print("[1/5] Verifying TMDB API v3 connection (/configuration & /movie/550)...")
    cfg, cfg_err = client.get("/configuration")
    if cfg_err or not cfg:
        print(f"[ERROR] /configuration failed: {cfg_err}", file=sys.stderr)
        return 1
    probe, probe_err = client.get("/movie/550")
    if probe_err or not probe or not probe.get("id"):
        print(f"[ERROR] /movie/550 probe failed: {probe_err}", file=sys.stderr)
        return 1
    print(
        f"  Connected OK | probe: '{probe.get('title')}' (id={probe.get('id')}) | "
        f"image_base={cfg.get('images', {}).get('secure_base_url')}"
    )

    if args.test_connection:
        return 0

    raw_dir.mkdir(parents=True, exist_ok=True)
    checkpoint_dir.mkdir(parents=True, exist_ok=True)

    # 2. Fetch official genre list
    print("[2/5] Fetching official genre list (/genre/movie/list)...")
    genre_payload, genre_err = client.get("/genre/movie/list", params={"language": "en-US"})
    if genre_err or not genre_payload:
        print(f"[ERROR] /genre/movie/list failed: {genre_err}", file=sys.stderr)
        return 1
    genres = [g for g in (genre_payload.get("genres") or []) if isinstance(g, dict) and g.get("id") is not None]
    genres_df = pd.DataFrame(genres, columns=GENRE_COLUMNS).drop_duplicates("id").sort_values("id").reset_index(drop=True)
    genres_csv = raw_dir / "tmdb_genres_raw.csv"
    genres_df.to_csv(genres_csv, index=False, encoding="utf-8")
    print(f"  Saved {len(genres_df)} official genres -> {genres_csv}")

    # 3. Discover diverse movie IDs
    target_n = max(1, int(args.target))
    print(f"[3/5] Discovering diverse movie IDs (target={target_n:,})...")
    movie_ids, discovery_meta = discover_movie_ids(
        client=client,
        genres=genres,
        target_ids=target_n,
        checkpoint_dir=checkpoint_dir,
    )
    print(f"  Selected {len(movie_ids):,} unique movie IDs across {discovery_meta['strata_count']} strata.")

    # 4. Fetch full details + credits + keywords
    print(f"[4/5] Fetching /movie/{{id}}?append_to_response=credits,keywords for {len(movie_ids):,} movies...")
    records_by_id, detail_failures = fetch_all_movie_details(
        client=client,
        movie_ids=movie_ids,
        checkpoint_dir=checkpoint_dir,
        max_workers=max(1, int(args.workers)),
    )

    # Build raw DataFrames preserving discovery order and deduplicating strictly by TMDB id
    movie_rows: list[dict[str, Any]] = []
    credits_rows: list[dict[str, Any]] = []
    seen_ids: set[int] = set()
    for mid in movie_ids:
        rec = records_by_id.get(mid)
        if not rec or rec.get("id") is None:
            continue
        rid = int(rec["id"])
        if rid in seen_ids:
            continue
        seen_ids.add(rid)
        movie_rows.append(extract_movie_row(rec))
        credits_rows.append(extract_credits_row(rec))

    movies_df = pd.DataFrame(movie_rows, columns=MOVIE_COLUMNS)
    credits_df = pd.DataFrame(credits_rows, columns=CREDITS_COLUMNS)

    movies_csv = raw_dir / "tmdb_movies_raw.csv"
    credits_csv = raw_dir / "tmdb_credits_raw.csv"
    movies_df.to_csv(movies_csv, index=False, encoding="utf-8")
    credits_df.to_csv(credits_csv, index=False, encoding="utf-8")

    # 5. Validate outputs and write docs/DATA_COLLECTION.md
    print("[5/5] Verifying generated raw CSVs and writing docs/DATA_COLLECTION.md...")
    collection_date_utc = utc_now_iso()
    summary = validate_and_summarize(
        movies_df=movies_df,
        credits_df=credits_df,
        genres_df=genres_df,
        movies_csv=movies_csv,
        credits_csv=credits_csv,
        genres_csv=genres_csv,
        discovery_meta=discovery_meta,
        detail_failures=detail_failures,
        total_http_calls=client.total_http_calls,
        collection_date_utc=collection_date_utc,
    )
    summary_path = checkpoint_dir / "collection_summary.json"
    summary_path.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    write_documentation(summary, docs_path)

    print("\n=== COLLECTION COMPLETE ===")
    print(f"Unique movies : {summary['unique_movies']:,}")
    print(f"Credits rows  : {summary['credits_records']:,}")
    print(f"Duplicate IDs : movies={summary['duplicate_movie_ids']}, credits={summary['duplicate_credit_movie_ids']}")
    print(f"Detail errors : {summary['failed_detail_requests']}")
    print(f"Docs written  : {docs_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
