/* ==========================================================================
   CineScope — ML clustering service
   --------------------------------------------------------------------------
   Talks to /api/clustering/* when hosted via the Cloudflare Worker, and falls
   back cleanly to static ./data/*.json assets during plain static previews.
   Zero fake results: all clusters, similarities, noise flags, and metrics
   come directly from the exported Movie_Clustering.ipynb artifacts.
   ========================================================================== */

(function (global) {
  "use strict";

  var ALGORITHMS = [
    { key: "K-Means", label: "K-Means", slug: "k-means", track: "Main", parametric: true, supportsNoise: false, aliases: ["kmeans"] },
    { key: "K-Medoids", label: "K-Medoids", slug: "k-medoids", track: "Main", parametric: true, supportsNoise: false, aliases: ["kmedoids"] },
    { key: "BIRCH", label: "BIRCH", slug: "birch", track: "Main", parametric: true, supportsNoise: false, aliases: [] },
    { key: "Chameleon", label: "Chameleon", slug: "chameleon", track: "Main", parametric: false, supportsNoise: false, aliases: [] },
    { key: "DBSCAN", label: "DBSCAN", slug: "dbscan", track: "Main", parametric: false, supportsNoise: true, aliases: [] },
    { key: "OPTICS", label: "OPTICS", slug: "optics", track: "Main", parametric: false, supportsNoise: true, aliases: [] },
    { key: "DENCLUE", label: "DENCLUE", slug: "denclue", track: "Main", parametric: false, supportsNoise: true, aliases: [] },
    { key: "HDBSCAN", label: "HDBSCAN", slug: "hdbscan", track: "Bonus", parametric: false, supportsNoise: true, aliases: [] },
    { key: "Bisecting K-Means", label: "Bisecting K-Means", slug: "bisecting-k-means", track: "Bonus", parametric: true, supportsNoise: false, aliases: ["bisecting kmeans"] },
    { key: "GMM", label: "Gaussian Mixture Model", slug: "gmm", track: "Bonus", parametric: true, supportsNoise: false, aliases: ["gaussian mixture"] },
    { key: "Agglomerative Ward", label: "Agglomerative Ward", slug: "agglomerative-ward", track: "Bonus", parametric: false, supportsNoise: false, aliases: ["agglomerative clustering (ward)", "agglomerative clustering", "ward"] }
  ];

  var DEFAULT_ALGO = "K-Means";
  var staticCache = {};
  var simCache = {};
  var queryResultCache = new Map();

  function resolveAlgorithmStrict(raw) {
    var trimmed = String(raw === undefined || raw === null ? "" : raw).trim();
    if (!trimmed) return ALGORITHMS[0];
    var input = trimmed.toLowerCase();
    for (var i = 0; i < ALGORITHMS.length; i += 1) {
      var a = ALGORITHMS[i];
      if (
        a.key.toLowerCase() === input ||
        a.label.toLowerCase() === input ||
        a.slug === input ||
        (Array.isArray(a.aliases) && a.aliases.indexOf(input) !== -1)
      ) {
        return a;
      }
    }
    return null;
  }

  function resolveAlgorithm(raw) {
    return resolveAlgorithmStrict(raw) || ALGORITHMS[0];
  }

  function fetchJson(url, opts) {
    var options = opts || {};
    var fetchOpts = { headers: { Accept: "application/json" } };
    if (options.noStore) fetchOpts.cache = "no-store";
    if (options.signal) fetchOpts.signal = options.signal;

    return fetch(url, fetchOpts).then(function (res) {
      if (!res.ok) {
        return res.json().catch(function () { return null; }).then(function (body) {
          var msg = (body && body.error) || ("HTTP " + res.status);
          var err = new Error(msg);
          err.status = res.status;
          throw err;
        });
      }
      return res.json();
    });
  }

  function loadStatic(name, url) {
    if (staticCache[name]) return staticCache[name];
    staticCache[name] = fetchJson(url).catch(function (err) {
      delete staticCache[name];
      throw err;
    });
    return staticCache[name];
  }

  function loadCatalog() {
    return loadStatic("catalog", "data/movies_catalog.json").then(function (data) {
      if (!data.byId) {
        var map = new Map();
        (data.movies || []).forEach(function (m) {
          map.set(Number(m.id), m);
        });
        data.byId = map;
      }
      return data;
    });
  }

  function loadComparison() {
    return loadStatic("comparison", "data/model_comparison.json");
  }

  function loadDescriptions() {
    return loadStatic("descriptions", "data/cluster_descriptions.json");
  }

  function loadSim(slug) {
    if (simCache[slug]) return simCache[slug];
    simCache[slug] = fetchJson("data/sim/" + slug + ".json").catch(function (err) {
      delete simCache[slug];
      throw err;
    });
    return simCache[slug];
  }

  function findMatches(movies, query, limit) {
    var q = String(query || "").trim().toLowerCase();
    if (!q) return [];
    var scored = [];
    for (var i = 0; i < movies.length; i += 1) {
      var m = movies[i];
      var t = String(m.title || "").toLowerCase();
      var ot = String(m.originalTitle || "").toLowerCase();
      var tier = -1;
      if (t === q || (ot && ot === q)) tier = 3;
      else if (t.indexOf(q) === 0 || (ot && ot.indexOf(q) === 0)) tier = 2;
      else if (t.indexOf(q) !== -1 || (ot && ot.indexOf(q) !== -1)) tier = 1;
      if (tier > 0) scored.push({ movie: m, tier: tier });
    }
    scored.sort(function (a, b) {
      if (b.tier !== a.tier) return b.tier - a.tier;
      return (b.movie.popularity || 0) - (a.movie.popularity || 0);
    });
    return scored.slice(0, limit || 12).map(function (entry) {
      return entry.movie;
    });
  }

  function toMovieSummary(movie, clusterId, similarity) {
    var out = {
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
    if (clusterId !== undefined && clusterId !== null) out.clusterId = clusterId;
    if (similarity !== undefined && similarity !== null) out.similarity = similarity;
    return out;
  }

  function searchStatic(query, algoKey, movieId) {
    var algo = resolveAlgorithmStrict(algoKey);
    if (!algo) {
      return Promise.reject(new Error("Unknown clustering algorithm: " + algoKey));
    }
    return Promise.all([loadCatalog(), loadComparison(), loadDescriptions(), loadSim(algo.slug)]).then(
      function (parts) {
        var catalog = parts[0];
        var comparison = parts[1];
        var descriptions = parts[2];
        var simMap = parts[3];

        var algoMeta =
          (comparison.models || []).find(function (m) {
            return m.key === algo.key;
          }) || algo;
        var algoIndex = Array.isArray(catalog.algorithmOrder) ? catalog.algorithmOrder.indexOf(algo.key) : -1;
        if (algoIndex < 0) {
          throw new Error("Missing cluster index for algorithm: " + algo.key);
        }

        var matches = query ? findMatches(catalog.movies, query, 12) : [];
        var chosen = null;

        if (movieId && Number(movieId) > 0) {
          chosen = catalog.byId.get(Number(movieId)) || null;
        }
        if (!chosen && matches.length) chosen = matches[0];

        if (!chosen) {
          return {
            inDataset: false,
            algorithm: algoMeta,
            query: query,
            matches: [],
            selectedMovie: null,
            clusterId: null,
            clusterName: null,
            isNoise: false,
            cluster: null,
            similar: []
          };
        }

        if (!Array.isArray(chosen.clusters) || chosen.clusters.length <= algoIndex) {
          throw new Error("Missing cluster vector for movie " + chosen.id + " under " + algo.key);
        }
        var cid = Number(chosen.clusters[algoIndex]);
        if (!Number.isInteger(cid)) {
          throw new Error("Invalid cluster assignment for movie " + chosen.id + " under " + algo.key);
        }

        var isNoise = cid < 0;
        var cluster = isNoise ? null : (descriptions[algo.key] || {})[String(cid)] || null;
        var pairs = isNoise ? [] : simMap[String(chosen.id)] || [];
        var similar = [];
        var targetId = Number(chosen.id);

        for (var i = 0; i < pairs.length; i += 1) {
          var neighborId = Number(pairs[i][0]);
          if (neighborId === targetId) continue;
          var hit = catalog.byId.get(neighborId);
          if (!hit) continue;
          var hitCid = Array.isArray(hit.clusters) ? Number(hit.clusters[algoIndex]) : -1;
          if (hitCid !== cid) continue;
          similar.push(toMovieSummary(hit, cid, Number(pairs[i][1])));
        }

        return {
          inDataset: true,
          algorithm: algoMeta,
          query: query,
          matches: matches.map(function (m) {
            var mCid = algoIndex >= 0 ? Number(m.clusters[algoIndex]) : -1;
            return toMovieSummary(m, mCid, null);
          }),
          selectedMovie: toMovieSummary(chosen, cid, null),
          clusterId: cid,
          clusterName: cluster ? cluster.clusterName : (isNoise ? "Noise / Unassigned Outlier" : "Cluster #" + cid),
          isNoise: isNoise,
          cluster: cluster,
          similar: similar
        };
      }
    );
  }

  function getModels() {
    return fetchJson("/api/clustering/models").catch(function () {
      return loadComparison();
    });
  }

  function searchByAlgorithm(query, algoKey, movieId, opts) {
    var options = opts || {};
    var algo = resolveAlgorithmStrict(algoKey);
    if (!algo) {
      return Promise.reject(new Error("Unknown clustering algorithm: " + algoKey));
    }

    var normalizedQuery = String(query || "").trim();
    var cacheKey = algo.key + "::" + (movieId || "") + "::" + normalizedQuery.toLowerCase();
    if (!options.fresh && queryResultCache.has(cacheKey)) {
      return Promise.resolve(queryResultCache.get(cacheKey));
    }

    var url =
      "/api/clustering/search?q=" +
      encodeURIComponent(normalizedQuery) +
      "&algo=" +
      encodeURIComponent(algo.key);
    if (movieId) url += "&movieId=" + encodeURIComponent(String(movieId));

    return fetchJson(url, { noStore: true, signal: options.signal })
      .then(function (data) {
        if (data && data.algorithm && data.algorithm.key && data.algorithm.key !== algo.key) {
          throw new Error("Algorithm mismatch in response: expected " + algo.key + ", got " + data.algorithm.key);
        }
        queryResultCache.set(cacheKey, data);
        return data;
      })
      .catch(function (err) {
        if (err && err.name === "AbortError") throw err;
        if (err && err.status && err.status >= 400 && err.status < 500) throw err;
        return searchStatic(normalizedQuery, algo.key, movieId).then(function (data) {
          queryResultCache.set(cacheKey, data);
          return data;
        });
      });
  }

  function getMovieClustering(movieId, algoKey, opts) {
    var options = opts || {};
    var algo = resolveAlgorithmStrict(algoKey);
    if (!algo) {
      return Promise.reject(new Error("Unknown clustering algorithm: " + algoKey));
    }

    var cacheKey = algo.key + "::movie::" + String(movieId);
    if (!options.fresh && queryResultCache.has(cacheKey)) {
      return Promise.resolve(queryResultCache.get(cacheKey));
    }

    var url =
      "/api/clustering/movie/" +
      encodeURIComponent(String(movieId)) +
      "?algo=" +
      encodeURIComponent(algo.key);

    return fetchJson(url, { noStore: true, signal: options.signal })
      .then(function (data) {
        if (data && data.algorithm && data.algorithm.key && data.algorithm.key !== algo.key) {
          throw new Error("Algorithm mismatch in response: expected " + algo.key + ", got " + data.algorithm.key);
        }
        queryResultCache.set(cacheKey, data);
        return data;
      })
      .catch(function (err) {
        if (err && err.name === "AbortError") throw err;
        if (err && err.status && err.status >= 400 && err.status < 500) throw err;
        return searchStatic("", algo.key, movieId).then(function (data) {
          queryResultCache.set(cacheKey, data);
          return data;
        });
      });
  }

  function searchSuggestions(query, limit) {
    var q = String(query || "").trim();
    if (q.length < 2) return Promise.resolve([]);
    return loadCatalog().then(function (catalog) {
      return findMatches(catalog.movies || [], q, limit || 7).map(function (m) {
        return {
          id: m.id,
          title: m.title,
          year: m.year || "",
          rating: m.rating || 0
        };
      });
    });
  }

  global.CineScopeClustering = {
    ALGORITHMS: ALGORITHMS,
    DEFAULT_ALGO: DEFAULT_ALGO,
    resolveAlgorithm: resolveAlgorithm,
    resolveAlgorithmStrict: resolveAlgorithmStrict,
    getModels: getModels,
    searchByAlgorithm: searchByAlgorithm,
    getMovieClustering: getMovieClustering,
    searchSuggestions: searchSuggestions,
    loadCatalog: loadCatalog
  };
})(window);
