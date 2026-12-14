/* ==========================================================================
   Movie Clustering — TMDB client
   --------------------------------------------------------------------------
   Handles TMDB API proxy calls (/api/tmdb/*) with caching, timeouts, error
   normalisation, and graceful fallback to the exported TMDB catalog when
   running locally without a live TMDB proxy token.
   ========================================================================== */

(function (global) {
  "use strict";

  var CONFIG = global.CineScopeConfig;

  /* ---------------------------------------------------------------- errors */

  function ApiError(kind, message) {
    this.name = "ApiError";
    this.kind = kind;
    this.message = message || kind;
  }
  ApiError.prototype = Object.create(Error.prototype);
  ApiError.prototype.constructor = ApiError;

  var ERROR_KINDS = {
    NETWORK: "network",
    TIMEOUT: "timeout",
    RATE_LIMIT: "rate-limit",
    AUTH: "auth",
    NOT_FOUND: "not-found",
    SERVER: "server",
    INVALID: "invalid-response",
  };

  var ERROR_COPY = {
    network: {
      title: "You appear to be offline",
      body: "We couldn't reach the movie service. Check your connection and try again.",
    },
    timeout: {
      title: "That took too long",
      body: "The movie service didn't respond in time. Please try again.",
    },
    "rate-limit": {
      title: "Too many requests",
      body: "We're being rate limited. Wait a few seconds and try again.",
    },
    auth: {
      title: "Movie service unavailable",
      body: "Movie Clustering couldn't authenticate with the movie service. Please try again later.",
    },
    "not-found": {
      title: "We couldn't find that",
      body: "This title isn't in the catalogue. It may have been removed.",
    },
    server: {
      title: "The movie service is having trouble",
      body: "This is on TMDB's side, not yours. Please try again shortly.",
    },
    "invalid-response": {
      title: "Something went wrong",
      body: "We received an unexpected response and couldn't display this page.",
    },
  };

  function describeError(err) {
    var kind =
      err && err.kind && ERROR_COPY[err.kind] ? err.kind : "invalid-response";
    return ERROR_COPY[kind];
  }

  /* ---------------------------------------------------------------- cache */

  var cache = new Map();
  var inflight = new Map();

  function cacheGet(key) {
    var hit = cache.get(key);
    if (!hit) return null;
    if (Date.now() - hit.at > CONFIG.cacheTtl) {
      cache.delete(key);
      return null;
    }
    return hit.value;
  }

  function cacheSet(key, value) {
    cache.set(key, { at: Date.now(), value: value });
  }

  /* -------------------------------------------------------------- request */

  function buildUrl(path, params) {
    var url = new URL(CONFIG.apiBase + path, global.location.origin);
    url.searchParams.set("language", CONFIG.language);

    Object.keys(params || {}).forEach(function (key) {
      var value = params[key];
      if (value === undefined || value === null || value === "") return;
      url.searchParams.set(key, String(value));
    });

    return url.toString();
  }

  function statusToKind(status) {
    if (status === 401 || status === 403) return ERROR_KINDS.AUTH;
    if (status === 404) return ERROR_KINDS.NOT_FOUND;
    if (status === 429) return ERROR_KINDS.RATE_LIMIT;
    if (status >= 500) return ERROR_KINDS.SERVER;
    return ERROR_KINDS.INVALID;
  }

  function request(path, params) {
    var url = buildUrl(path, params);

    var cached = cacheGet(url);
    if (cached) return Promise.resolve(cached);

    var pending = inflight.get(url);
    if (pending) return pending;

    var controller = new AbortController();
    var timer = setTimeout(function () {
      controller.abort();
    }, CONFIG.requestTimeout);

    var promise = fetch(url, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    })
      .catch(function (err) {
        if (err && err.name === "AbortError") {
          throw new ApiError(ERROR_KINDS.TIMEOUT, "Request aborted after timeout");
        }
        throw new ApiError(ERROR_KINDS.NETWORK, "Network request failed");
      })
      .then(function (response) {
        if (!response.ok) {
          throw new ApiError(statusToKind(response.status), "HTTP " + response.status);
        }
        return response.json().catch(function () {
          throw new ApiError(ERROR_KINDS.INVALID, "Response was not valid JSON");
        });
      })
      .then(function (data) {
        if (!data || typeof data !== "object") {
          throw new ApiError(ERROR_KINDS.INVALID, "Response was not an object");
        }
        cacheSet(url, data);
        return data;
      })
      .finally(function () {
        clearTimeout(timer);
        inflight.delete(url);
      });

    inflight.set(url, promise);
    return promise;
  }

  /* ------------------------------------------------------------- normalise */

  function toList(payload) {
    var results =
      payload && Array.isArray(payload.results) ? payload.results : [];
    return {
      items: results.filter(isRenderableMovie).map(normaliseMovie),
      page: Number(payload && payload.page) || 1,
      totalPages: Math.min(Number(payload && payload.total_pages) || 1, 500),
      totalResults: Number(payload && payload.total_results) || 0,
    };
  }

  function isRenderableMovie(raw) {
    return !!raw && typeof raw === "object" && raw.id != null;
  }

  function normaliseMovie(raw) {
    var date = typeof raw.release_date === "string" ? raw.release_date : "";
    return {
      id: Number(raw.id),
      title: str(raw.title || raw.name) || "Untitled",
      overview: str(raw.overview),
      posterPath: str(raw.poster_path),
      backdropPath: str(raw.backdrop_path),
      releaseDate: date,
      year: date.slice(0, 4),
      rating: Number(raw.vote_average) || 0,
      voteCount: Number(raw.vote_count) || 0,
      genreIds: Array.isArray(raw.genre_ids) ? raw.genre_ids.map(Number) : [],
    };
  }

  function normaliseDetail(raw) {
    var base = normaliseMovie(raw);

    base.tagline = str(raw.tagline);
    base.runtime = Number(raw.runtime) || 0;
    base.status = str(raw.status);
    base.budget = Number(raw.budget) || 0;
    base.revenue = Number(raw.revenue) || 0;
    base.homepage = str(raw.homepage);

    base.genres = Array.isArray(raw.genres)
      ? raw.genres
          .filter(function (g) {
            return g && g.id != null;
          })
          .map(function (g) {
            return { id: Number(g.id), name: str(g.name) || "Unknown" };
          })
      : [];

    if (!base.genreIds.length && base.genres.length) {
      base.genreIds = base.genres.map(function (g) {
        return g.id;
      });
    }

    base.companies = Array.isArray(raw.production_companies)
      ? raw.production_companies
          .map(function (c) {
            return str(c && c.name);
          })
          .filter(Boolean)
      : [];

    var credits = raw.credits || {};
    base.cast = Array.isArray(credits.cast)
      ? credits.cast.slice(0, 12).map(function (person) {
          return {
            id: Number(person.id) || 0,
            name: str(person.name) || "Unknown",
            character: str(person.character),
            profilePath: str(person.profile_path),
          };
        })
      : [];

    base.director = Array.isArray(credits.crew)
      ? (
          credits.crew.find(function (c) {
            return c && c.job === "Director";
          }) || {}
        ).name || ""
      : "";

    base.similar = toList(raw.similar).items;

    return base;
  }

  function str(value) {
    return typeof value === "string" ? value : "";
  }

  /* ---------------------------------------------- local catalog fallback */

  var LOCAL_GENRES = [
    { id: 28, name: "Action" }, { id: 12, name: "Adventure" }, { id: 16, name: "Animation" },
    { id: 35, name: "Comedy" }, { id: 80, name: "Crime" }, { id: 99, name: "Documentary" },
    { id: 18, name: "Drama" }, { id: 10751, name: "Family" }, { id: 14, name: "Fantasy" },
    { id: 36, name: "History" }, { id: 27, name: "Horror" }, { id: 10402, name: "Music" },
    { id: 9648, name: "Mystery" }, { id: 10749, name: "Romance" }, { id: 878, name: "Science Fiction" },
    { id: 10770, name: "TV Movie" }, { id: 53, name: "Thriller" }, { id: 10752, name: "War" },
    { id: 37, name: "Western" }
  ];

  function catalogMovieToCard(m) {
    return {
      id: Number(m.id),
      title: m.title || "Untitled",
      overview: m.overview || "",
      posterPath: m.posterPath || "",
      backdropPath: m.backdropPath || "",
      releaseDate: m.year ? m.year + "-01-01" : "",
      year: m.year || "",
      rating: Number(m.rating) || 0,
      voteCount: 0,
      genreIds: [],
      genres: Array.isArray(m.genres) ? m.genres : [],
      director: m.director || "",
      runtime: Number(m.runtime) || 0,
    };
  }

  function withCatalog(fn) {
    if (!global.CineScopeClustering || typeof global.CineScopeClustering.loadCatalog !== "function") {
      return Promise.reject(new ApiError(ERROR_KINDS.SERVER, "Catalog unavailable"));
    }
    return global.CineScopeClustering.loadCatalog().then(fn);
  }

  function fallbackList(sortFn, page) {
    var p = Math.max(1, Number(page) || 1);
    var perPage = 20;
    return withCatalog(function (cat) {
      var sorted = (cat.movies || []).slice().sort(sortFn);
      var slice = sorted.slice((p - 1) * perPage, p * perPage).map(catalogMovieToCard);
      return {
        items: slice,
        page: p,
        totalPages: Math.max(1, Math.min(500, Math.ceil(sorted.length / perPage))),
        totalResults: sorted.length,
      };
    });
  }

  /* ------------------------------------------------------------- images */

  var IMAGE_PATH = /^\/[A-Za-z0-9][A-Za-z0-9_-]*\.(jpg|jpeg|png|webp|svg)$/i;

  function imageUrl(path, size) {
    if (typeof path !== "string" || !IMAGE_PATH.test(path)) return "";
    return CONFIG.imageBase + "/" + encodeURIComponent(size) + path;
  }

  function posterUrl(movie, large) {
    return imageUrl(
      movie && movie.posterPath,
      large ? CONFIG.imageSizes.posterLarge : CONFIG.imageSizes.posterCard,
    );
  }

  function backdropUrl(movie, small) {
    return imageUrl(
      movie && movie.backdropPath,
      small ? CONFIG.imageSizes.backdropSmall : CONFIG.imageSizes.backdropHero,
    );
  }

  function profileUrl(person) {
    return imageUrl(person && person.profilePath, CONFIG.imageSizes.profile);
  }

  /* ---------------------------------------------------------- endpoints */

  var api = {
    ApiError: ApiError,
    ERROR_KINDS: ERROR_KINDS,
    describeError: describeError,

    imageUrl: imageUrl,
    posterUrl: posterUrl,
    backdropUrl: backdropUrl,
    profileUrl: profileUrl,

    trending: function (page) {
      return request("/trending/movie/week", { page: page || 1 })
        .then(toList)
        .catch(function () {
          return fallbackList(function (a, b) {
            return (b.popularity || 0) - (a.popularity || 0);
          }, page);
        });
    },

    popular: function (page) {
      return request("/movie/popular", { page: page || 1 })
        .then(toList)
        .catch(function () {
          return fallbackList(function (a, b) {
            return (b.popularity || 0) - (a.popularity || 0);
          }, page);
        });
    },

    topRated: function (page) {
      return request("/movie/top_rated", { page: page || 1 })
        .then(toList)
        .catch(function () {
          return fallbackList(function (a, b) {
            return (b.rating || 0) - (a.rating || 0);
          }, page);
        });
    },

    upcoming: function (page) {
      return request("/movie/upcoming", { page: page || 1 })
        .then(toList)
        .catch(function () {
          return fallbackList(function (a, b) {
            return Number(b.year || 0) - Number(a.year || 0) || (b.popularity || 0) - (a.popularity || 0);
          }, page);
        });
    },

    search: function (query, page) {
      return request("/search/movie", {
        query: query,
        page: page || 1,
        include_adult: "false",
      }).then(toList);
    },

    genres: function () {
      return request("/genre/movie/list")
        .then(function (payload) {
          var list =
            payload && Array.isArray(payload.genres) ? payload.genres : [];
          return list
            .filter(function (g) {
              return g && g.id != null;
            })
            .map(function (g) {
              return { id: Number(g.id), name: str(g.name) || "Unknown" };
            });
        })
        .catch(function () {
          return LOCAL_GENRES.slice();
        });
    },

    movie: function (id) {
      var numericId = Number(id);
      if (!Number.isFinite(numericId) || numericId <= 0) {
        return Promise.reject(
          new ApiError(ERROR_KINDS.NOT_FOUND, "Invalid movie id"),
        );
      }
      return request("/movie/" + numericId, {
        append_to_response: "credits,similar",
      })
        .then(normaliseDetail)
        .catch(function (err) {
          if (err && err.kind === ERROR_KINDS.NOT_FOUND) throw err;
          var navAlgoEl = global.document ? global.document.getElementById("nav-algo-select") : null;
          var fallbackAlgo = (navAlgoEl && navAlgoEl.value) || "K-Means";
          return global.CineScopeClustering.getMovieClustering(numericId, fallbackAlgo).then(function (res) {
            if (!res || !res.inDataset || !res.selectedMovie) {
              throw new ApiError(ERROR_KINDS.NOT_FOUND, "Movie not found");
            }
            var m = res.selectedMovie;
            return {
              id: Number(m.id),
              title: m.title || "Untitled",
              overview: m.overview || "",
              posterPath: m.posterPath || "",
              backdropPath: m.backdropPath || "",
              releaseDate: m.year ? m.year + "-01-01" : "",
              year: m.year || "",
              rating: Number(m.rating) || 0,
              voteCount: 0,
              genreIds: [],
              tagline: "",
              runtime: Number(m.runtime) || 0,
              status: "",
              budget: 0,
              revenue: 0,
              homepage: "",
              genres: (m.genres || []).map(function (gName) {
                var found = LOCAL_GENRES.find(function (lg) { return lg.name === gName; });
                return { id: found ? found.id : 0, name: gName };
              }),
              companies: [],
              cast: [],
              director: m.director || "",
              similar: (res.similar || []).map(function (s) {
                return Object.assign({}, s, { genres: s.genres || [] });
              }),
            };
          });
        });
    },
  };

  global.CineScopeApi = api;
})(window);
