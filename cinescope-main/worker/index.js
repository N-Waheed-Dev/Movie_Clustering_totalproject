const ALLOWED_TMDB_PATHS = [
  /^trending\/movie\/week$/,
  /^movie\/popular$/,
  /^movie\/top_rated$/,
  /^movie\/upcoming$/,
  /^search\/movie$/,
  /^discover\/movie$/,
  /^genre\/movie\/list$/,
  /^movie\/\d+$/
];

const ALGORITHMS = [
  { key: "K-Means", label: "K-Means", slug: "k-means", aliases: ["kmeans"] },
  { key: "K-Medoids", label: "K-Medoids", slug: "k-medoids", aliases: ["kmedoids"] },
  { key: "BIRCH", label: "BIRCH", slug: "birch", aliases: [] },
  { key: "Chameleon", label: "Chameleon", slug: "chameleon", aliases: [] },
  { key: "DBSCAN", label: "DBSCAN", slug: "dbscan", aliases: [] },
  { key: "OPTICS", label: "OPTICS", slug: "optics", aliases: [] },
  { key: "DENCLUE", label: "DENCLUE", slug: "denclue", aliases: [] },
  { key: "HDBSCAN", label: "HDBSCAN", slug: "hdbscan", aliases: [] },
  { key: "Bisecting K-Means", label: "Bisecting K-Means", slug: "bisecting-k-means", aliases: ["bisecting kmeans"] },
  { key: "GMM", label: "Gaussian Mixture Model", slug: "gmm", aliases: ["gaussian mixture"] },
  {
    key: "Agglomerative Ward",
    label: "Agglomerative Ward",
    slug: "agglomerative-ward",
    aliases: ["agglomerative clustering (ward)", "agglomerative clustering", "ward"]
  },
  { key: "SC-FAGC", label: "SC-FAGC", slug: "sc-fagc", aliases: ["scfagc", "sc_fagc"] },
  { key: "GBCT", label: "GBCT", slug: "gbct", aliases: ["gbc"] },
  { key: "SAGBC", label: "SAGBC", slug: "sagbc", aliases: [] },
  { key: "DPC-MDNN", label: "DPC-MDNN", slug: "dpc-mdnn", aliases: ["dpc_mdnn", "dpcmdnn"] }
];

const ASSET_CACHE = new Map();
let LAST_SIM_ENTRY = null;

function isAllowedTmdbPath(path) {
  return ALLOWED_TMDB_PATHS.some(function (pattern) {
    return pattern.test(path);
  });
}

function resolveAlgorithm(rawAlgo) {
  const trimmed = String(rawAlgo === undefined || rawAlgo === null ? "" : rawAlgo).trim();
  if (!trimmed) return ALGORITHMS[0];
  const input = trimmed.toLowerCase();
  return (
    ALGORITHMS.find(function (a) {
      return (
        a.key.toLowerCase() === input ||
        a.label.toLowerCase() === input ||
        a.slug === input ||
        (Array.isArray(a.aliases) && a.aliases.indexOf(input) !== -1)
      );
    }) || null
  );
}

async function fetchAssetJsonRaw(env, origin, assetPath) {
  const res = await env.ASSETS.fetch(new Request(new URL(assetPath, origin)));
  if (!res.ok) {
    throw new Error(`Missing clustering asset: ${assetPath} (${res.status})`);
  }
  return res.json();
}

async function loadAssetJson(env, origin, assetPath) {
  if (ASSET_CACHE.has(assetPath)) {
    return ASSET_CACHE.get(assetPath);
  }
  const data = await fetchAssetJsonRaw(env, origin, assetPath);
  ASSET_CACHE.set(assetPath, data);
  return data;
}

async function loadSimShardForMovie(env, origin, slug, movieId) {
  const bucket = ((Number(movieId) % 32) + 32) % 32;
  const shardPath = `/data/sim_shards/${slug}/${bucket}.json`;
  if (LAST_SIM_ENTRY && LAST_SIM_ENTRY.path === shardPath) {
    return LAST_SIM_ENTRY.data;
  }
  LAST_SIM_ENTRY = null;
  try {
    const data = await fetchAssetJsonRaw(env, origin, shardPath);
    LAST_SIM_ENTRY = { path: shardPath, data: data };
    return data;
  } catch {
    const fullPath = `/data/sim/${slug}.json`;
    const data = await fetchAssetJsonRaw(env, origin, fullPath);
    LAST_SIM_ENTRY = { path: fullPath, data: data };
    return data;
  }
}

async function getCatalogIndex(env, origin) {
  const cacheKey = "__catalog_index__";
  if (ASSET_CACHE.has(cacheKey)) {
    return ASSET_CACHE.get(cacheKey);
  }
  let catalog;
  try {
    catalog = await fetchAssetJsonRaw(env, origin, "/data/slim_catalog.json");
  } catch {
    catalog = await fetchAssetJsonRaw(env, origin, "/data/movies_catalog.json");
  }
  const byId = new Map();
  catalog.movies.forEach(function (movie, idx) {
    movie._nt = normalizeSearchText(movie.title);
    movie._not = movie.originalTitle ? normalizeSearchText(movie.originalTitle) : "";
    byId.set(Number(movie.id), { movie: movie, idx: idx });
  });
  const indexed = {
    schemaVersion: catalog.schemaVersion || "2.0.0",
    algorithmOrder: catalog.algorithmOrder,
    movies: catalog.movies,
    byId: byId
  };
  ASSET_CACHE.set(cacheKey, indexed);
  return indexed;
}

function formatMovieSummary(movie, clusterId, similarity) {
  const out = {
    id: movie.id,
    title: movie.title,
    originalTitle: movie.originalTitle || "",
    year: movie.year || "",
    runtime: movie.runtime || 0,
    rating: movie.rating || 0,
    popularity: movie.popularity || 0,
    posterPath: movie.posterPath || "",
    backdropPath: movie.backdropPath || "",
    genres: Array.isArray(movie.genres) ? movie.genres : [],
    director: movie.director || "",
    overview: movie.overview || ""
  };
  if (clusterId !== undefined && clusterId !== null) {
    out.clusterId = clusterId;
  }
  if (similarity !== undefined && similarity !== null) {
    out.similarity = similarity;
  }
  return out;
}

function normalizeSearchText(s) {
  const str = String(s || "");
  if (!/[^\x20-\x7e]/.test(str)) {
    return str.trim().toLowerCase();
  }
  return str
    .replace(/\u0130/g, "i")
    .replace(/\u0131/g, "i")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function diceSimilarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const bigrams = new Map();
  for (let i = 0; i < a.length - 1; i += 1) {
    const bg = a.slice(i, i + 2);
    bigrams.set(bg, (bigrams.get(bg) || 0) + 1);
  }
  let hits = 0;
  for (let j = 0; j < b.length - 1; j += 1) {
    const bg = b.slice(j, j + 2);
    const cnt = bigrams.get(bg) || 0;
    if (cnt > 0) {
      bigrams.set(bg, cnt - 1);
      hits += 1;
    }
  }
  return (2 * hits) / (a.length - 1 + (b.length - 1));
}

function findMatches(movies, query, limit) {
  const raw = String(query || "").trim();
  const qLower = normalizeSearchText(raw);
  if (!qLower) return [];

  // Strip optional trailing "(YYYY)" year hint so "Spider-Man (2002)" matches movie ID 557
  let baseQuery = qLower;
  let yearHint = "";
  const yearMatch = /^(.+?)\s*\((\d{4})\)\s*$/.exec(qLower);
  if (yearMatch) {
    baseQuery = yearMatch[1].trim();
    yearHint = yearMatch[2];
  }

  const scored = [];
  let exactTitleHitCount = 0;
  for (let i = 0; i < movies.length; i += 1) {
    const m = movies[i];
    const t = m._nt !== undefined ? m._nt : normalizeSearchText(m.title);
    const ot = m._not !== undefined ? m._not : normalizeSearchText(m.originalTitle);
    const y = String(m.year || "").trim();
    const tWithYear = y ? `${t} (${y})` : t;
    let tier = -1;
    if (tWithYear === qLower || ((t === baseQuery || (ot && ot === baseQuery)) && yearHint && y === yearHint)) {
      tier = 4;
      exactTitleHitCount += 1;
    } else if (t === baseQuery || (ot && ot === baseQuery)) {
      tier = 3;
      exactTitleHitCount += 1;
    } else if (t.startsWith(baseQuery) || (ot && ot.startsWith(baseQuery))) {
      tier = 2;
    } else if (t.includes(baseQuery) || (ot && ot.includes(baseQuery))) {
      tier = 1;
    }
    if (tier > 0) {
      scored.push({ movie: m, tier: tier });
    }
  }

  if (scored.length === 0 && baseQuery.length >= 3 && !/^\d+$/.test(raw)) {
    const qNums = baseQuery.match(/\b\d+\b/g) || [];
    for (let i = 0; i < movies.length; i += 1) {
      const m = movies[i];
      const t = m._nt !== undefined ? m._nt : normalizeSearchText(m.title);
      const tMain = t.split(":")[0].trim();
      const ot = m._not !== undefined ? m._not : normalizeSearchText(m.originalTitle);
      const otMain = ot ? ot.split(":")[0].trim() : "";
      const bestSim = Math.max(
        diceSimilarity(baseQuery, t),
        diceSimilarity(baseQuery, tMain),
        ot ? diceSimilarity(baseQuery, ot) : 0,
        otMain ? diceSimilarity(baseQuery, otMain) : 0
      );
      if (bestSim >= 0.56) {
        const yearBonus = yearHint && String(m.year || "").trim() === yearHint ? 0.15 : 0;
        let numBonus = 0;
        if (qNums.length) {
          const candNums = `${t} ${ot}`.match(/\b\d+\b/g) || [];
          const allMatch = qNums.every((n) => candNums.includes(n));
          numBonus = allMatch ? 0.30 : (candNums.length ? -0.15 : 0);
        }
        scored.push({ movie: m, tier: 0.4 + bestSim * 0.4 + yearBonus + numBonus });
      }
    }
  }

  if (/^\d+$/.test(raw)) {
    const idTarget = Number(raw);
    const idHit = movies.find(function (m) {
      return Number(m.id) === idTarget;
    });
    if (idHit && !scored.some(function (entry) { return Number(entry.movie.id) === idTarget; })) {
      // Exact numeric ID resolves ahead of non-exact substrings; if an exact title match also exists (e.g. "65"), exact title stays competitive
      scored.push({ movie: idHit, tier: exactTitleHitCount > 0 ? 2.5 : 3.5 });
    }
  }

  scored.sort(function (a, b) {
    if (b.tier !== a.tier) return b.tier - a.tier;
    return (b.movie.popularity || 0) - (a.movie.popularity || 0);
  });
  return scored.slice(0, limit || 12).map(function (entry) {
    return entry.movie;
  });
}

async function buildMovieClusteringResult(env, origin, movie, algo, matches, preloadedCatalogIndex) {
  const catalogIndex = preloadedCatalogIndex || (await getCatalogIndex(env, origin));
  const algoIndex = Array.isArray(catalogIndex.algorithmOrder)
    ? catalogIndex.algorithmOrder.indexOf(algo.key)
    : -1;
  if (algoIndex < 0) {
    throw new Error(`Missing cluster index for algorithm: ${algo.key}`);
  }
  if (!Array.isArray(movie.clusters) || movie.clusters.length <= algoIndex) {
    throw new Error(`Missing cluster vector for movie ${movie.id} under ${algo.key}`);
  }
  const rawCid = Number(movie.clusters[algoIndex]);
  if (!Number.isInteger(rawCid)) {
    throw new Error(`Invalid cluster assignment for movie ${movie.id} under ${algo.key}`);
  }

  const clusterId = rawCid;
  const isNoise = clusterId < 0;
  const [comparison, descriptions, simMap] = await Promise.all([
    loadAssetJson(env, origin, "/data/model_comparison.json"),
    loadAssetJson(env, origin, "/data/cluster_descriptions.json"),
    isNoise ? Promise.resolve({}) : loadSimShardForMovie(env, origin, algo.slug, movie.id)
  ]);
  const algoDescriptions = descriptions[algo.key] || {};
  const cluster = isNoise ? null : algoDescriptions[String(clusterId)] || null;
  const algoMeta =
    (comparison.models || []).find(function (m) {
      return m.key === algo.key;
    }) || null;

  const rawNeighbors = isNoise ? [] : simMap[String(movie.id)] || [];
  const similar = [];
  const targetMovieId = Number(movie.id);
  for (let i = 0; i < rawNeighbors.length; i += 1) {
    const pair = rawNeighbors[i];
    const neighborId = Number(pair[0]);
    if (neighborId === targetMovieId) continue;
    const hit = catalogIndex.byId.get(neighborId);
    if (!hit) continue;
    const neighborCid = Array.isArray(hit.movie.clusters) ? Number(hit.movie.clusters[algoIndex]) : -1;
    if (neighborCid !== clusterId) continue;
    similar.push(formatMovieSummary(hit.movie, clusterId, Number(pair[1])));
  }

  const datasetVersion = `${catalogIndex.schemaVersion || "2.0.0"}-m4`;
  return {
    inDataset: true,
    datasetVersion: datasetVersion,
    cacheKey: `${datasetVersion}::${algo.key}::${movie.id}`,
    algorithm: algoMeta || algo,
    selectedMovie: formatMovieSummary(movie, clusterId, null),
    matches: (matches || []).map(function (m) {
      const mCid = algoIndex >= 0 ? Number(m.clusters[algoIndex]) : -1;
      return formatMovieSummary(m, mCid, null);
    }),
    clusterId: clusterId,
    clusterName: cluster ? cluster.clusterName : (isNoise ? "Noise / Unassigned Outlier" : `Cluster #${clusterId}`),
    isNoise: isNoise,
    cluster: cluster,
    similar: similar
  };
}

async function handleClusteringApi(request, env, url) {
  if (request.method !== "GET") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { Allow: "GET" }
    });
  }

  const subPath = url.pathname.slice("/api/clustering/".length).replace(/^\/+|\/+$/g, "");
  const origin = url.origin;

  try {
    if (subPath === "health") {
      const [comparison, catalogIndex] = await Promise.all([
        loadAssetJson(env, origin, "/data/model_comparison.json"),
        getCatalogIndex(env, origin)
      ]);
      return Response.json(
        {
          status: "ok",
          bestModel: comparison.bestModel,
          nMovies: catalogIndex.movies.length,
          algorithmCount: Array.isArray(comparison.models) ? comparison.models.length : 0,
          tmdbConfigured: Boolean(env.TMDB_READ_TOKEN)
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    if (subPath === "catalog") {
      const assetRes = await env.ASSETS.fetch(new Request(new URL("/data/movies_catalog.json", origin)));
      if (!assetRes.ok) {
        return Response.json({ error: "Catalog not found." }, { status: 404 });
      }
      return new Response(assetRes.body, {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "public, max-age=300"
        }
      });
    }

    if (subPath === "models") {
      const comparison = await loadAssetJson(env, origin, "/data/model_comparison.json");
      return Response.json(comparison, {
        headers: { "Cache-Control": "public, max-age=300" }
      });
    }

    if (subPath === "search") {
      const q = (url.searchParams.get("q") || "").trim();
      const rawAlgo = url.searchParams.get("algo");
      const algo = resolveAlgorithm(rawAlgo);
      if (!algo) {
        return Response.json(
          { error: `Unknown clustering algorithm: ${rawAlgo}` },
          { status: 400 }
        );
      }
      const requestedId = Number(url.searchParams.get("movieId"));
      const catalogIndex = await getCatalogIndex(env, origin);

      if (!q && (!Number.isFinite(requestedId) || requestedId <= 0)) {
        return Response.json(
          { error: "Query parameter 'q' or 'movieId' is required." },
          { status: 400 }
        );
      }

      const hasExplicitId = url.searchParams.has("movieId") && String(url.searchParams.get("movieId") || "").trim() !== "";
      let chosen = null;
      let matches = [];
      if (hasExplicitId) {
        if (Number.isFinite(requestedId) && requestedId > 0) {
          const byIdHit = catalogIndex.byId.get(requestedId);
          if (byIdHit) {
            chosen = byIdHit.movie;
            matches = [chosen];
          }
        }
      } else {
        matches = q ? findMatches(catalogIndex.movies, q, 12) : [];
        if (matches.length) {
          chosen = matches[0];
        } else if (/^\d+$/.test(q)) {
          const byQIdHit = catalogIndex.byId.get(Number(q));
          if (byQIdHit) chosen = byQIdHit.movie;
        }
      }

      if (!chosen) {
        const comparison = await loadAssetJson(env, origin, "/data/model_comparison.json");
        const algoMeta =
          (comparison.models || []).find(function (m) {
            return m.key === algo.key;
          }) || algo;
        return Response.json({
          inDataset: false,
          algorithm: algoMeta,
          query: q,
          matches: [],
          selectedMovie: null,
          clusterId: null,
          clusterName: null,
          isNoise: false,
          cluster: null,
          similar: []
        }, { headers: { "Cache-Control": "no-store" } });
      }

      const result = await buildMovieClusteringResult(env, origin, chosen, algo, matches);
      result.query = q;
      return Response.json(result, {
        headers: { "Cache-Control": "no-store" }
      });
    }

    const movieMatch = /^movie\/(\d+)$/.exec(subPath);
    if (movieMatch) {
      const movieId = Number(movieMatch[1]);
      const rawAlgo = url.searchParams.get("algo");
      const algo = resolveAlgorithm(rawAlgo);
      if (!algo) {
        return Response.json(
          { error: `Unknown clustering algorithm: ${rawAlgo}` },
          { status: 400 }
        );
      }
      const catalogIndex = await getCatalogIndex(env, origin);
      const hit = catalogIndex.byId.get(movieId);
      if (!hit) {
        return Response.json({ inDataset: false, error: "Movie not in clustering catalog." }, { status: 404 });
      }
      const result = await buildMovieClusteringResult(env, origin, hit.movie, algo, [hit.movie]);
      return Response.json(result, {
        headers: { "Cache-Control": "no-store" }
      });
    }

    return Response.json({ error: "Clustering endpoint not found." }, { status: 404 });
  } catch {
    return Response.json(
      { error: "Unable to load clustering results." },
      { status: 500 }
    );
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith("/api/clustering/")) {
      return handleClusteringApi(request, env, url);
    }

    if (!url.pathname.startsWith("/api/tmdb/")) {
      return env.ASSETS.fetch(request);
    }

    if (request.method !== "GET") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: {
          Allow: "GET"
        }
      });
    }

    if (!env.TMDB_READ_TOKEN) {
      return Response.json(
        {
          error: "Movie service is not configured."
        },
        {
          status: 500
        }
      );
    }

    const tmdbPath = url.pathname
      .slice("/api/tmdb/".length)
      .replace(/^\/+|\/+$/g, "");

    if (!isAllowedTmdbPath(tmdbPath)) {
      return Response.json(
        {
          error: "Endpoint not allowed."
        },
        {
          status: 404
        }
      );
    }

    const tmdbUrl = new URL(
      `https://api.themoviedb.org/3/${tmdbPath}`
    );

    url.searchParams.forEach(function (value, key) {
      if (key !== "api_key") {
        tmdbUrl.searchParams.append(key, value);
      }
    });

    try {
      const response = await fetch(tmdbUrl, {
        headers: {
          Authorization: `Bearer ${env.TMDB_READ_TOKEN}`,
          Accept: "application/json"
        }
      });

      const headers = new Headers();

      headers.set(
        "Content-Type",
        response.headers.get("Content-Type") ||
          "application/json"
      );

      headers.set(
        "X-Content-Type-Options",
        "nosniff"
      );

      if (response.ok) {
        headers.set(
          "Cache-Control",
          "public, max-age=60"
        );
      } else {
        headers.set(
          "Cache-Control",
          "no-store"
        );
      }

      return new Response(response.body, {
        status: response.status,
        headers: headers
      });
    } catch (error) {
      return Response.json(
        {
          error: "Unable to reach the movie service."
        },
        {
          status: 502
        }
      );
    }
  }
};
