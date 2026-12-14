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
  }
];

const ASSET_CACHE = new Map();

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

async function loadAssetJson(env, origin, assetPath) {
  if (ASSET_CACHE.has(assetPath)) {
    return ASSET_CACHE.get(assetPath);
  }
  const res = await env.ASSETS.fetch(new Request(new URL(assetPath, origin)));
  if (!res.ok) {
    throw new Error(`Missing clustering asset: ${assetPath} (${res.status})`);
  }
  const data = await res.json();
  ASSET_CACHE.set(assetPath, data);
  return data;
}

async function getCatalogIndex(env, origin) {
  const cacheKey = "__catalog_index__";
  if (ASSET_CACHE.has(cacheKey)) {
    return ASSET_CACHE.get(cacheKey);
  }
  const catalog = await loadAssetJson(env, origin, "/data/movies_catalog.json");
  const byId = new Map();
  catalog.movies.forEach(function (movie, idx) {
    byId.set(Number(movie.id), { movie: movie, idx: idx });
  });
  const indexed = {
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

function findMatches(movies, query, limit) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return [];
  const scored = [];
  for (let i = 0; i < movies.length; i += 1) {
    const m = movies[i];
    const t = String(m.title || "").toLowerCase();
    const ot = String(m.originalTitle || "").toLowerCase();
    let tier = -1;
    if (t === q || (ot && ot === q)) {
      tier = 3;
    } else if (t.startsWith(q) || (ot && ot.startsWith(q))) {
      tier = 2;
    } else if (t.includes(q) || (ot && ot.includes(q))) {
      tier = 1;
    }
    if (tier > 0) {
      scored.push({ movie: m, tier: tier });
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

async function buildMovieClusteringResult(env, origin, movie, algo, matches) {
  const [comparison, descriptions, simMap, catalogIndex] = await Promise.all([
    loadAssetJson(env, origin, "/data/model_comparison.json"),
    loadAssetJson(env, origin, "/data/cluster_descriptions.json"),
    loadAssetJson(env, origin, `/data/sim/${algo.slug}.json`),
    getCatalogIndex(env, origin)
  ]);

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

  return {
    inDataset: true,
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
      const [comparison, catalog] = await Promise.all([
        loadAssetJson(env, origin, "/data/model_comparison.json"),
        loadAssetJson(env, origin, "/data/movies_catalog.json")
      ]);
      return Response.json(
        {
          status: "ok",
          bestModel: comparison.bestModel,
          nMovies: catalog.count,
          algorithmCount: Array.isArray(comparison.models) ? comparison.models.length : 0,
          tmdbConfigured: Boolean(env.TMDB_READ_TOKEN)
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    if (subPath === "catalog") {
      const catalog = await loadAssetJson(env, origin, "/data/movies_catalog.json");
      return Response.json(catalog, {
        headers: { "Cache-Control": "public, max-age=300" }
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

      const matches = q ? findMatches(catalogIndex.movies, q, 12) : [];
      let chosen = null;
      if (Number.isFinite(requestedId) && requestedId > 0) {
        const byIdHit = catalogIndex.byId.get(requestedId);
        if (byIdHit) chosen = byIdHit.movie;
      }
      if (!chosen && matches.length) {
        chosen = matches[0];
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
