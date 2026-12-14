# TMDB Raw Dataset Collection Documentation

## 1. Overview & Data Source

- **Dataset Source:** Official TMDB API v3 (https://api.themoviedb.org/3) — the same official TMDB API v3 data source used by the CineScope web application (`cinescope-main/js/api.js` and `cinescope-main/worker/index.js`).
- **Collection Date (UTC):** `2026-12-06T12:43:38Z`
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
| `GET /movie/{movie_id}?append_to_response=credits,keywords` | Per-movie full metadata, `credits` (`cast`, `crew`), and `keywords` in a single request |

---

## 3. Collection Methodology & Integrity Controls

1. **Stratified Round-Robin ID Discovery:** Because TMDB caps every paginated list/discover query at 500 pages (10,000 items), IDs were gathered page-by-page across CineScope feeds, 7 release-decade buckets, all official genres, 12 original languages, and lower-popularity rated slices, deduplicating continuously by integer TMDB `id`.
2. **Per-Movie Detail Enrichment:** Each unique ID was fetched via `/movie/{movie_id}?append_to_response=credits,keywords` using controlled worker concurrency, thread-safe rate pacing, HTTP `429` `Retry-After` handling, exponential backoff on `5xx`/network errors, and JSONL checkpointing (`data/checkpoints/`).
3. **Failed Request Logging & Retry:** Any non-200 detail requests were logged to `data/checkpoints/failed_requests.jsonl` and transient errors were retried automatically before final CSV export.
4. **Raw JSON Preservation:** Nested attributes (`genres`, `keywords`, `production_companies`, `production_countries`, `spoken_languages`, `cast`, `crew`) are stored verbatim as valid JSON strings (`json.dumps(..., ensure_ascii=False)`).

---

## 4. Dataset Size, Request & Duplicate Audit

| Metric | Verified Value |
|---|---|
| **Unique Movies (`tmdb_movies_raw.csv`)** | 8,000 |
| **Credits Records (`tmdb_credits_raw.csv`)** | 8,000 |
| **Genre Reference Records (`tmdb_genres_raw.csv`)** | 19 |
| **Exact 1-to-1 Movie/Credits ID Match** | `True` |
| **Duplicate TMDB Movie IDs (`tmdb_movies_raw.csv`)** | 0 |
| **Duplicate TMDB Movie IDs (`tmdb_credits_raw.csv`)** | 0 |
| **Distinct Movies Sharing Identical Titles** | 243 |
| **Total HTTP Requests Issued** | 8,932 |
| **Successful Detail Records Saved** | 8,000 |
| **Failed Detail Requests (after retry)** | 0 |
| **Discovery Request Failures** | 2 |
| **Invalid Nested JSON Cells** | 0 |

### Generated Raw Files & Sizes

| File | Size |
|---|---|
| `data/raw/tmdb_movies_raw.csv` | 12.35 MB (12,949,132 bytes) |
| `data/raw/tmdb_credits_raw.csv` | 257.81 MB (270,333,521 bytes) |
| `data/raw/tmdb_genres_raw.csv` | 0.00 MB (259 bytes) |

---

## 5. Diversity Summary

- **Release Year Span:** 1894 – 2027
- **Distinct Original Languages Observed:** 48
- **Distinct Genres Observed:** 19
- **Distinct Production Countries Observed:** 113

<details>
<summary>Breakdown by Decade, Top Languages, and Top Genres</summary>

### Movies by Release Decade
| Decade | Count |
|---|---|
| 1890s | 33 |
| 1900s | 48 |
| 1910s | 3 |
| 1920s | 43 |
| 1930s | 42 |
| 1940s | 89 |
| 1950s | 196 |
| 1960s | 324 |
| 1970s | 616 |
| 1980s | 648 |
| 1990s | 709 |
| 2000s | 1,155 |
| 2010s | 1,912 |
| 2020s | 2,174 |

### Top Original Languages
| Language | Count |
|---|---|
| `en` | 4,417 |
| `fr` | 438 |
| `ja` | 389 |
| `es` | 356 |
| `it` | 312 |
| `ru` | 243 |
| `de` | 236 |
| `ko` | 230 |
| `tr` | 219 |
| `zh` | 219 |
| `hi` | 214 |
| `pt` | 211 |

### Top Genres (Multi-Label Mentions)
| Genre | Count |
|---|---|
| Drama | 3,618 |
| Comedy | 2,282 |
| Action | 1,697 |
| Thriller | 1,493 |
| Adventure | 1,302 |
| Romance | 1,203 |
| Crime | 1,011 |
| Fantasy | 950 |
| Animation | 906 |
| Family | 836 |
| Science Fiction | 799 |
| Horror | 755 |

</details>

---

## 6. Missing-Value Statistics (Raw Untouched Data)

| File | Column | Explicit Null | Empty String | Empty `[]` JSON | Zero Value | Null % |
|---|---|---:|---:|---:|---:|---:|
| `tmdb_movies_raw.csv` | `id` | 0 | 0 | 0 | 0 | 0.0% |
| `tmdb_movies_raw.csv` | `title` | 0 | 0 | 0 | 0 | 0.0% |
| `tmdb_movies_raw.csv` | `original_title` | 0 | 0 | 0 | 0 | 0.0% |
| `tmdb_movies_raw.csv` | `overview` | 26 | 0 | 0 | 0 | 0.33% |
| `tmdb_movies_raw.csv` | `tagline` | 2,538 | 0 | 0 | 0 | 31.73% |
| `tmdb_movies_raw.csv` | `genres` | 0 | 0 | 47 | 0 | 0.0% |
| `tmdb_movies_raw.csv` | `keywords` | 0 | 0 | 798 | 0 | 0.0% |
| `tmdb_movies_raw.csv` | `release_date` | 8 | 0 | 0 | 0 | 0.1% |
| `tmdb_movies_raw.csv` | `runtime` | 0 | 0 | 0 | 55 | 0.0% |
| `tmdb_movies_raw.csv` | `vote_average` | 0 | 0 | 0 | 46 | 0.0% |
| `tmdb_movies_raw.csv` | `vote_count` | 0 | 0 | 0 | 46 | 0.0% |
| `tmdb_movies_raw.csv` | `popularity` | 0 | 0 | 0 | 0 | 0.0% |
| `tmdb_movies_raw.csv` | `poster_path` | 29 | 0 | 0 | 0 | 0.36% |
| `tmdb_movies_raw.csv` | `backdrop_path` | 163 | 0 | 0 | 0 | 2.04% |
| `tmdb_movies_raw.csv` | `budget` | 0 | 0 | 0 | 3,913 | 0.0% |
| `tmdb_movies_raw.csv` | `revenue` | 0 | 0 | 0 | 3,395 | 0.0% |
| `tmdb_movies_raw.csv` | `original_language` | 0 | 0 | 0 | 0 | 0.0% |
| `tmdb_movies_raw.csv` | `production_companies` | 0 | 0 | 299 | 0 | 0.0% |
| `tmdb_movies_raw.csv` | `production_countries` | 0 | 0 | 76 | 0 | 0.0% |
| `tmdb_movies_raw.csv` | `spoken_languages` | 0 | 0 | 72 | 0 | 0.0% |
| `tmdb_movies_raw.csv` | `homepage` | 4,580 | 1 | 0 | 0 | 57.25% |
| `tmdb_movies_raw.csv` | `status` | 0 | 0 | 0 | 0 | 0.0% |
| `tmdb_movies_raw.csv` | `adult` | 0 | 0 | 0 | 0 | 0.0% |
| `tmdb_movies_raw.csv` | `imdb_id` | 61 | 0 | 0 | 0 | 0.76% |
| `tmdb_credits_raw.csv` | `movie_id` | 0 | 0 | 0 | 0 | 0.0% |
| `tmdb_credits_raw.csv` | `title` | 0 | 0 | 0 | 0 | 0.0% |
| `tmdb_credits_raw.csv` | `cast` | 0 | 0 | 226 | 0 | 0.0% |
| `tmdb_credits_raw.csv` | `crew` | 0 | 0 | 33 | 0 | 0.0% |
| `tmdb_credits_raw.csv` | `director` | 43 | 0 | 0 | 0 | 0.54% |
| `tmdb_credits_raw.csv` | `screenplay_writer` | 592 | 0 | 0 | 0 | 7.4% |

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
- **Same-Title Distinct Films:** 243 rows share a title with another film released in a different year or under a different TMDB ID; deduplication must remain keyed on TMDB `id` (or `(normalized_title, release_year)`), never title alone.
