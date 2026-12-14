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
    { key: "Agglomerative Ward", label: "Agglomerative Ward", slug: "agglomerative-ward", track: "Bonus", parametric: false, supportsNoise: false, aliases: ["agglomerative clustering (ward)", "agglomerative clustering", "ward"] },
    { key: "SC-FAGC", label: "SC-FAGC", slug: "sc-fagc", track: "Research", parametric: true, supportsNoise: false, aliases: ["scfagc", "sc_fagc"] },
    { key: "GBCT", label: "GBCT", slug: "gbct", track: "Research", parametric: false, supportsNoise: false, aliases: ["gbc"] },
    { key: "SAGBC", label: "SAGBC", slug: "sagbc", track: "Research", parametric: false, supportsNoise: true, aliases: [] },
    { key: "DPC-MDNN", label: "DPC-MDNN", slug: "dpc-mdnn", track: "Research", parametric: false, supportsNoise: true, aliases: ["dpc_mdnn", "dpcmdnn"] }
  ];

  var DEFAULT_ALGO = "K-Means";
  var DATASET_VERSION = "2.0.0-m4";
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

  function normalizeSearchText(s) {
    return String(s || "")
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
    var bigrams = new Map();
    for (var i = 0; i < a.length - 1; i += 1) {
      var bg = a.slice(i, i + 2);
      bigrams.set(bg, (bigrams.get(bg) || 0) + 1);
    }
    var hits = 0;
    for (var j = 0; j < b.length - 1; j += 1) {
      var bg2 = b.slice(j, j + 2);
      var cnt = bigrams.get(bg2) || 0;
      if (cnt > 0) {
        bigrams.set(bg2, cnt - 1);
        hits += 1;
      }
    }
    return (2 * hits) / (a.length - 1 + (b.length - 1));
  }

  function findMatches(movies, query, limit) {
    var raw = String(query || "").trim();
    var qLower = normalizeSearchText(raw);
    if (!qLower) return [];

    var baseQuery = qLower;
    var yearHint = "";
    var yearMatch = /^(.+?)\s*\((\d{4})\)\s*$/.exec(qLower);
    if (yearMatch) {
      baseQuery = yearMatch[1].trim();
      yearHint = yearMatch[2];
    }

    var scored = [];
    var exactTitleHitCount = 0;
    for (var i = 0; i < movies.length; i += 1) {
      var m = movies[i];
      var t = normalizeSearchText(m.title);
      var ot = normalizeSearchText(m.originalTitle);
      var y = String(m.year || "").trim();
      var tWithYear = y ? t + " (" + y + ")" : t;
      var tier = -1;
      if (tWithYear === qLower || ((t === baseQuery || (ot && ot === baseQuery)) && yearHint && y === yearHint)) {
        tier = 4;
        exactTitleHitCount += 1;
      } else if (t === baseQuery || (ot && ot === baseQuery)) {
        tier = 3;
        exactTitleHitCount += 1;
      } else if (t.indexOf(baseQuery) === 0 || (ot && ot.indexOf(baseQuery) === 0)) {
        tier = 2;
      } else if (t.indexOf(baseQuery) !== -1 || (ot && ot.indexOf(baseQuery) !== -1)) {
        tier = 1;
      }
      if (tier > 0) scored.push({ movie: m, tier: tier });
    }

    if (scored.length === 0 && baseQuery.length >= 3 && !/^\d+$/.test(raw)) {
      var qNums = baseQuery.match(/\b\d+\b/g) || [];
      for (var f = 0; f < movies.length; f += 1) {
        var fm = movies[f];
        var ft = normalizeSearchText(fm.title);
        var ftMain = ft.split(":")[0].trim();
        var fot = normalizeSearchText(fm.originalTitle);
        var fotMain = fot ? fot.split(":")[0].trim() : "";
        var bestSim = Math.max(
          diceSimilarity(baseQuery, ft),
          diceSimilarity(baseQuery, ftMain),
          fot ? diceSimilarity(baseQuery, fot) : 0,
          fotMain ? diceSimilarity(baseQuery, fotMain) : 0
        );
        if (bestSim >= 0.56) {
          var yearBonus = yearHint && String(fm.year || "").trim() === yearHint ? 0.15 : 0;
          var numBonus = 0;
          if (qNums.length) {
            var candNums = (ft + " " + fot).match(/\b\d+\b/g) || [];
            var allMatch = qNums.every(function (n) { return candNums.indexOf(n) !== -1; });
            numBonus = allMatch ? 0.30 : (candNums.length ? -0.15 : 0);
          }
          scored.push({ movie: fm, tier: 0.4 + bestSim * 0.4 + yearBonus + numBonus });
        }
      }
    }

    if (/^\d+$/.test(raw)) {
      var idTarget = Number(raw);
      for (var k = 0; k < movies.length; k += 1) {
        if (Number(movies[k].id) === idTarget) {
          var already = scored.some(function (entry) { return Number(entry.movie.id) === idTarget; });
          if (!already) scored.push({ movie: movies[k], tier: exactTitleHitCount > 0 ? 2.5 : 3.5 });
          break;
        }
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
        var hasExplicitId = movieId !== undefined && movieId !== null && String(movieId).trim() !== "";
        var chosen = null;

        if (hasExplicitId) {
          if (Number(movieId) > 0) {
            chosen = catalog.byId.get(Number(movieId)) || null;
          }
        } else {
          if (matches.length) chosen = matches[0];
          else if (/^\d+$/.test(String(query || "").trim())) {
            chosen = catalog.byId.get(Number(String(query).trim())) || null;
          }
        }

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
    var cacheKey = DATASET_VERSION + "::" + algo.key + "::" + (movieId || "") + "::" + normalizedQuery.toLowerCase();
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

    var cacheKey = DATASET_VERSION + "::" + algo.key + "::movie::" + String(movieId);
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

  function tokenizeWords(text) {
    return normalizeSearchText(text)
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter(function (w) { return w.length >= 3; });
  }

  function assignUnseenMovieFallback(tmdbMovie, genreNames, algoKey) {
    var algo = resolveAlgorithmStrict(algoKey) || ALGORITHMS[0];
    return Promise.all([loadCatalog(), loadComparison(), loadDescriptions()]).then(function (parts) {
      var catalog = parts[0];
      var comparison = parts[1];
      var descriptions = parts[2];
      var algoMeta = (comparison.models || []).find(function (m) { return m.key === algo.key; }) || algo;
      var algoIndex = Array.isArray(catalog.algorithmOrder) ? catalog.algorithmOrder.indexOf(algo.key) : -1;
      var queryGenres = (genreNames || []).map(function (g) { return String(g).toLowerCase(); });
      var queryTokens = new Set(tokenizeWords((tmdbMovie.title || "") + " " + (tmdbMovie.overview || "")));
      var queryYear = Number(tmdbMovie.year) || 0;

      function scoreMovie(cand) {
        var cGenres = (cand.genres || []).map(function (g) { return String(g).toLowerCase(); });
        var inter = 0;
        cGenres.forEach(function (g) { if (queryGenres.indexOf(g) !== -1) inter += 1; });
        var union = Math.max(1, new Set(queryGenres.concat(cGenres)).size);
        var gScore = queryGenres.length ? inter / union : 0;

        var cTokens = tokenizeWords((cand.title || "") + " " + (cand.overview || ""));
        var tHit = 0;
        cTokens.forEach(function (tok) { if (queryTokens.has(tok)) tHit += 1; });
        var tScore = queryTokens.size ? tHit / Math.max(4, Math.sqrt(queryTokens.size * Math.max(1, cTokens.length))) : 0;

        var yScore = queryYear && cand.year ? Math.max(0, 1 - Math.abs(queryYear - Number(cand.year)) / 30) : 0.3;
        return 0.50 * gScore + 0.35 * Math.min(1, tScore) + 0.15 * yScore;
      }

      if (algo.parametric) {
        var algoDesc = descriptions[algo.key] || {};
        var bestCid = null;
        var bestClusterScore = -1;
        var bestClusterObj = null;

        Object.keys(algoDesc).forEach(function (cidKey) {
          var cl = algoDesc[cidKey];
          var dom = (cl.dominantGenres || []).map(function (g) { return String(g).toLowerCase(); });
          var kws = (cl.commonKeywords || []).concat(cl.topTfidfTerms || []).map(function (k) { return normalizeSearchText(k); });
          var gHit = 0;
          queryGenres.forEach(function (g) { if (dom.indexOf(g) !== -1) gHit += 1; });
          var kHit = 0;
          kws.forEach(function (kw) {
            if (queryTokens.has(kw) || (kw && tmdbMovie.overview && normalizeSearchText(tmdbMovie.overview).indexOf(kw) !== -1)) {
              kHit += 1;
            }
          });
          var yrDiff = queryYear && cl.medianYear ? Math.abs(queryYear - Number(cl.medianYear)) : 12;
          var score = (queryGenres.length ? (gHit / Math.max(1, queryGenres.length)) * 0.6 : 0) +
                      Math.min(1, kHit / 4) * 0.25 +
                      Math.max(0, 1 - yrDiff / 35) * 0.15;
          if (score > bestClusterScore) {
            bestClusterScore = score;
            bestCid = Number(cidKey);
            bestClusterObj = cl;
          }
        });

        var inCluster = (catalog.movies || []).filter(function (m) {
          return Number(m.id) !== Number(tmdbMovie.id) &&
                 algoIndex >= 0 &&
                 Array.isArray(m.clusters) &&
                 Number(m.clusters[algoIndex]) === bestCid;
        });
        var ranked = inCluster
          .map(function (m) { return { movie: m, sim: scoreMovie(m) }; })
          .sort(function (a, b) { return b.sim - a.sim; })
          .slice(0, 12);

        return {
          mode: "centroid-profile-fallback",
          algorithm: algoMeta,
          clusterId: bestCid,
          cluster: bestClusterObj,
          similar: ranked.map(function (item) {
            return toMovieSummary(item.movie, bestCid, Math.min(0.99, Math.max(0.15, item.sim)));
          })
        };
      }

      var eligible = (catalog.movies || []).filter(function (m) {
        return Number(m.id) !== Number(tmdbMovie.id) &&
               algoIndex >= 0 &&
               Array.isArray(m.clusters) &&
               Number(m.clusters[algoIndex]) >= 0;
      });
      var nn = eligible
        .map(function (m) { return { movie: m, sim: scoreMovie(m) }; })
        .sort(function (a, b) { return b.sim - a.sim; })
        .slice(0, 12);
      return {
        mode: "nearest-neighbor-fallback",
        algorithm: algoMeta,
        clusterId: null,
        cluster: null,
        similar: nn.map(function (item) {
          return toMovieSummary(item.movie, Number(item.movie.clusters[algoIndex]), Math.min(0.99, Math.max(0.15, item.sim)));
        })
      };
    });
  }

  global.CineScopeClustering = {
    ALGORITHMS: ALGORITHMS,
    DEFAULT_ALGO: DEFAULT_ALGO,
    DATASET_VERSION: DATASET_VERSION,
    resolveAlgorithm: resolveAlgorithm,
    resolveAlgorithmStrict: resolveAlgorithmStrict,
    getModels: getModels,
    searchByAlgorithm: searchByAlgorithm,
    getMovieClustering: getMovieClustering,
    searchSuggestions: searchSuggestions,
    assignUnseenMovieFallback: assignUnseenMovieFallback,
    loadCatalog: loadCatalog,
    loadComparison: loadComparison
  };
})(window);
