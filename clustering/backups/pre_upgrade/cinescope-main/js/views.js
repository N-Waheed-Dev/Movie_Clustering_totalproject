/* ==========================================================================
   Movie Clustering — views
   --------------------------------------------------------------------------
   One function per route. Each renders a skeleton immediately, fetches, then
   swaps in real content. A render token guards against a slow response from
   an abandoned route painting over a newer page.
   ========================================================================== */

(function (global) {
  "use strict";

  var api = global.CineScopeApi;
  var store = global.CineScopeStore;
  var ui = global.CineScopeUI;
  var clustering = global.CineScopeClustering;
  var el = ui.el;
  var icon = ui.icon;

  /* --------------------------------------------------------- render token */

  var renderToken = 0;
  var activeSearchController = null;
  var activeExplorerController = null;

  function nextToken() {
    renderToken += 1;
    if (activeSearchController) {
      activeSearchController.abort();
      activeSearchController = null;
    }
    if (activeExplorerController) {
      activeExplorerController.abort();
      activeExplorerController = null;
    }
    return renderToken;
  }

  function isStale(token) {
    return token !== renderToken;
  }

  /* -------------------------------------------------------------- helpers */

  function mount(container, node) {
    ui.clear(container);
    container.appendChild(node);
  }

  /* ---------------------------------------------------------- home view */

  function heroBlock(movie) {
    var backdrop = api.backdropUrl(movie);

    var media = el("div", { class: "hero__media" });
    if (backdrop) {
      media.style.backgroundImage = "url('" + backdrop + "')";
    } else {
      media.style.background = "linear-gradient(140deg, var(--surface-high), var(--surface))";
    }

    var meta = el("div", { class: "hero__meta t-label" });
    if (movie.year) meta.appendChild(el("span", { text: movie.year }));

    var genreLabel =
      (Array.isArray(movie.genres) && movie.genres[0]) ||
      store.genreNames(movie.genreIds, 1)[0];
    if (genreLabel) {
      if (meta.childNodes.length) meta.appendChild(el("span", { class: "hero__dot" }));
      meta.appendChild(el("span", { class: "metachip", text: genreLabel }));
    }

    var rating = ui.formatRating(movie.rating);
    if (rating) {
      if (meta.childNodes.length) meta.appendChild(el("span", { class: "hero__dot" }));
      meta.appendChild(
        el("span", { class: "hero__rating" }, [icon("star", "icon--fill icon--xs"), rating + "/10"])
      );
    }

    var body = el("div", { class: "hero__body" }, [
      el("span", { class: "t-label hero__eyebrow", text: "Featured" }),
      el("h1", { class: "t-display", text: movie.title }),
      meta,
      movie.overview
        ? el("p", { class: "t-body hero__overview clamp-3", text: movie.overview })
        : null,
      el("div", { class: "hero__actions" }, [
        el("a", { class: "btn btn--primary", href: "#/movie/" + movie.id }, [
          "View Details"
        ]),
        el("a", { class: "btn btn--ghost", href: "#/search?q=" + encodeURIComponent(movie.title) + "&algo=K-Means" }, [
          icon("search"),
          "Find Similar"
        ])
      ])
    ]);

    return el("section", { class: "hero", "aria-label": "Featured movie" }, [media, body]);
  }

  function home(container) {
    var token = nextToken();

    mount(
      container,
      el("div", {}, [
        ui.skeletonHero(),
        el("div", { class: "wrap stack", style: "padding-top:32px" }, [
          ui.skeletonSection(ui.skeletonRail(6)),
          ui.skeletonSection(ui.skeletonGrid(12))
        ])
      ])
    );

    Promise.allSettled([
      store.loadGenres(),
      api.trending(),
      api.popular(),
      api.topRated(),
      api.upcoming(),
      clustering.loadCatalog()
    ])
      .then(function (settled) {
        if (isStale(token)) return;

        function itemsOf(result) {
          return result.status === "fulfilled" && result.value ? result.value.items || [] : [];
        }

        var trending = itemsOf(settled[1]);
        var popular = itemsOf(settled[2]);
        var topRated = itemsOf(settled[3]);
        var upcoming = itemsOf(settled[4]);
        var catalog = settled[5].status === "fulfilled" ? settled[5].value : null;

        if (!trending.length && !popular.length && !topRated.length && !upcoming.length) {
          var firstRejection = settled.slice(1, 5).find(function (r) { return r.status === "rejected"; });
          throw (firstRejection && firstRejection.reason) ||
            new api.ApiError(api.ERROR_KINDS.INVALID, "No sections returned data");
        }

        var heroCatalogMovie = catalog && catalog.byId ? catalog.byId.get(1003596) : null;
        var featured =
          heroCatalogMovie ||
          trending.find(function (movie) { return movie.backdropPath && movie.overview; }) ||
          trending[0] ||
          popular[0];

        var sections = el("div", { class: "wrap stack", style: "padding-top:32px" });

        if (trending.length) {
          sections.appendChild(
            ui.section("Trending Now", ui.rail(trending), { iconName: "local_fire_department" })
          );
        }

        if (popular.length) {
          sections.appendChild(
            ui.section("Popular Movies", ui.posterGrid(popular.slice(0, 12)))
          );
        }

        if (topRated.length) {
          sections.appendChild(
            ui.section("Top Rated", ui.rail(topRated, { ranked: true }), {
              iconName: "military_tech"
            })
          );
        }

        if (upcoming.length) {
          sections.appendChild(
            ui.section("Upcoming", ui.rail(upcoming), {
              iconName: "event_upcoming"
            })
          );
        }

        var page = el("div", {}, [featured ? heroBlock(featured) : null, sections]);
        mount(container, page);
      })
      .catch(function (err) {
        if (isStale(token)) return;
        mount(
          container,
          el("div", { class: "wrap" }, [
            ui.errorBlock(err, function () { home(container); }, { headingTag: "h1" })
          ])
        );
      });
  }

  /* ---------------------------------------------- clustering search view */

  function buildAlgorithmSelect(selectedKey) {
    var select = el("select", {
      class: "select",
      id: "page-algo-select",
      name: "algo",
      "aria-label": "Clustering algorithm"
    });

    var mainGroup = el("optgroup", { label: "Main Algorithms" });
    var bonusGroup = el("optgroup", { label: "Bonus Algorithms" });

    clustering.ALGORITHMS.forEach(function (algo) {
      var opt = el("option", { value: algo.key, text: algo.label });
      if (algo.key === selectedKey) opt.selected = true;
      if (algo.track === "Main") mainGroup.appendChild(opt);
      else bonusGroup.appendChild(opt);
    });

    select.appendChild(mainGroup);
    select.appendChild(bonusGroup);
    return select;
  }

  function syncNavAlgoSelect(algoKey) {
    var navSelect = document.getElementById("nav-algo-select");
    if (navSelect && algoKey) {
      navSelect.value = algoKey;
    }
  }

  function searchForm(term, algoKey, navigate, activeMovieId) {
    var selectedMovieId = activeMovieId ? Number(activeMovieId) : null;
    var suggestSeq = 0;

    var input = el("input", {
      class: "input",
      id: "page-search-input",
      type: "search",
      name: "q",
      value: term || "",
      placeholder: "Type a movie title (e.g. Inception, Avatar, Toy Story)…",
      autocomplete: "off",
      "aria-autocomplete": "list",
      "aria-controls": "search-suggest"
    });

    var suggestBox = el("div", {
      class: "searchbar__suggest",
      id: "search-suggest",
      role: "listbox",
      hidden: true
    });

    var algoSelect = buildAlgorithmSelect(algoKey);

    var submitBtn = el("button", { class: "btn btn--primary searchbar__btn", type: "submit" }, [
      icon("search", "icon--sm"),
      "Search"
    ]);

    var form = el("form", { class: "searchbar", id: "page-search-form", role: "search" }, [
      el("div", { class: "field field--search searchbar__query" }, [
        el("label", { class: "field__label t-body-sm", for: "page-search-input", text: "Movie title" }),
        input,
        icon("search", "field__icon"),
        suggestBox
      ]),
      el("div", { class: "field searchbar__algo" }, [
        el("label", { class: "field__label t-body-sm", for: "page-algo-select", text: "Clustering algorithm" }),
        algoSelect,
        icon("tune", "field__icon")
      ]),
      submitBtn
    ]);

    function closeSuggestions() {
      suggestBox.hidden = true;
      ui.clear(suggestBox);
    }

    input.addEventListener("input", function () {
      selectedMovieId = null;
      var qVal = input.value.trim();
      suggestSeq += 1;
      var mySeq = suggestSeq;
      if (qVal.length < 2) {
        closeSuggestions();
        return;
      }
      clustering
        .searchSuggestions(qVal, 7)
        .then(function (items) {
          if (mySeq !== suggestSeq) return;
          ui.clear(suggestBox);
          if (!items || !items.length) {
            suggestBox.hidden = true;
            return;
          }
          items.forEach(function (item) {
            var optBtn = el(
              "button",
              {
                class: "searchbar__suggest-item",
                type: "button",
                role: "option"
              },
              [
                el("span", { text: item.title }),
                item.year ? el("span", { class: "t-label muted", text: item.year }) : null
              ]
            );
            optBtn.addEventListener("click", function () {
              input.value = item.title;
              selectedMovieId = Number(item.id);
              closeSuggestions();
              syncNavAlgoSelect(algoSelect.value);
              navigate("#/search", {
                q: item.title,
                algo: algoSelect.value,
                movieId: selectedMovieId
              });
            });
            suggestBox.appendChild(optBtn);
          });
          suggestBox.hidden = false;
        })
        .catch(function () {
          closeSuggestions();
        });
    });

    input.addEventListener("keydown", function (event) {
      if (event.key === "Escape") closeSuggestions();
    });

    document.addEventListener("click", function (event) {
      if (event.target && form.contains && form.contains(event.target)) return;
      closeSuggestions();
    });

    algoSelect.addEventListener("change", function () {
      closeSuggestions();
      syncNavAlgoSelect(algoSelect.value);
      var value = input.value.trim();
      if (!value && !selectedMovieId) return;
      navigate("#/search", {
        q: value || undefined,
        algo: algoSelect.value,
        movieId: selectedMovieId || undefined
      });
    });

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      closeSuggestions();
      var value = input.value.trim();
      if (!value && !selectedMovieId) {
        input.focus();
        return;
      }
      syncNavAlgoSelect(algoSelect.value);
      navigate("#/search", {
        q: value || undefined,
        algo: algoSelect.value,
        movieId: selectedMovieId || undefined
      });
    });

    return form;
  }

  function unseenMovieFallback(term, algoMeta, resultsHost, status) {
    api
      .search(term, 1)
      .then(function (tmdbRes) {
        ui.clear(resultsHost);
        if (!tmdbRes.items || !tmdbRes.items.length) {
          status.textContent = "No matches found.";
          resultsHost.appendChild(
            ui.stateBlock({
              iconName: "search",
              title: "No matches for “" + term + "”",
              body: "Check the spelling, try a shorter title, or return to the Home page.",
              actionText: "Back to Home",
              actionHref: "#/"
            })
          );
          return;
        }

        var top = tmdbRes.items[0];
        status.textContent = "Found on TMDB outside the trained clustering dataset.";

        var card = el("section", { class: "panel search-showcase" }, [
          el("div", { class: "search-showcase__poster" }, [
            ui.posterMedia(top, { large: true, staticPos: true, eager: true })
          ]),
          el("div", { class: "search-showcase__info" }, [
            el("div", { class: "search-showcase__eyebrow" }, [
              el("span", { class: "t-label hero__eyebrow", text: "TMDB Search Match" }),
              el("span", { class: "badge", text: "Outside 7,990-Movie Dataset" })
            ]),
            el("h2", { class: "t-headline", text: top.title }),
            el("div", { class: "detail__meta t-body-sm" }, [
              top.year ? el("span", { class: "detail__metaitem" }, [icon("calendar_month", "icon--xs"), top.year]) : null,
              ui.formatRating(top.rating)
                ? el("span", { class: "detail__score" }, [icon("star", "icon--fill icon--xs"), el("b", { text: ui.formatRating(top.rating) })])
                : null
            ]),
            top.overview ? el("p", { class: "t-body-sm muted clamp-3", text: top.overview }) : null,
            el("div", { class: "cluster-box cluster-box--noise" }, [
              el("div", { class: "cluster-box__head" }, [
                el("span", { class: "badge badge--accent", text: algoMeta.label }),
                el("span", {
                  class: "badge",
                  text: algoMeta.parametric ? "Parametric (Python backend)" : "Transductive / No unseen predict"
                })
              ]),
              el("p", {
                class: "t-body-sm muted",
                text:
                  "“" +
                  top.title +
                  "” is not in the precomputed 7,990-movie clustering dataset, so no cluster assignment is invented here. " +
                  (algoMeta.parametric
                    ? algoMeta.label + " supports parametric nearest-cluster assignment in Python (SVD + UMAP), whereas browser static mode uses precomputed dataset assignments."
                    : algoMeta.label + " is a transductive/density/graph algorithm without native unseen-point prediction.")
              })
            ]),
            el("div", { class: "detail__actions" }, [
              el("a", { class: "btn btn--primary btn--sm", href: "#/movie/" + top.id }, [
                icon("play_arrow", "icon--fill icon--sm"),
                "View TMDB Details"
              ])
            ])
          ])
        ]);

        resultsHost.appendChild(card);

        if (tmdbRes.items.length > 1) {
          resultsHost.appendChild(
            ui.section("Other TMDB Matches", ui.posterGrid(tmdbRes.items.slice(1, 7), { variant: "tile" }))
          );
        }
      })
      .catch(function () {
        ui.clear(resultsHost);
        status.textContent = "Movie not found in clustering dataset.";
        resultsHost.appendChild(
          ui.stateBlock({
            iconName: "search",
            title: "“" + term + "” is not in the 7,990-movie dataset",
            body: "Try another title from the dataset (for example: Inception, Avatar, Toy Story, The Dark Knight, or Parasite).",
            actionText: "Back to Home",
            actionHref: "#/"
          })
        );
      });
  }

  function search(container, query, navigate) {
    var token = nextToken();
    var term = (query.q || "").trim();
    var requestedId = query.movieId ? Number(query.movieId) : null;
    var algo = clustering.resolveAlgorithmStrict(query.algo);

    if (!algo) {
      mount(
        container,
        el("div", { class: "wrap stack", style: "padding-top:32px" }, [
          searchForm(term, clustering.DEFAULT_ALGO, navigate, requestedId),
          ui.stateBlock({
            variant: "error",
            iconName: "error",
            headingTag: "h1",
            title: "Invalid clustering algorithm",
            body: "“" + String(query.algo) + "” is not one of the 11 trained clustering algorithms.",
            actionText: "Use K-Means",
            actionHref: "#/search?q=" + encodeURIComponent(term) + "&algo=K-Means"
          })
        ])
      );
      return;
    }

    syncNavAlgoSelect(algo.key);

    if (!term && (!requestedId || requestedId <= 0)) {
      var quickSamples = ["Inception", "The Dark Knight", "Toy Story", "Avatar", "Parasite", "Home Alone"];
      var sampleRow = el("div", { class: "chiprow" }, quickSamples.map(function (title) {
        return el("a", {
          class: "chip",
          href: "#/search?q=" + encodeURIComponent(title) + "&algo=" + encodeURIComponent(algo.key),
          text: title
        });
      }));

      mount(
        container,
        el("div", { class: "wrap stack", style: "padding-top:32px" }, [
          el("header", { class: "pagehead" }, [
            el("h1", { class: "t-display", text: "Clustering Search" }),
            el("p", {
              class: "t-body",
              text: "Type a movie name, choose any of the 11 clustering algorithms, and press Enter to inspect its assigned cluster and similar movies."
            })
          ]),
          searchForm("", algo.key, navigate, null),
          el("div", { class: "stack", style: "gap:12px" }, [
            el("span", { class: "t-label muted", text: "Try a sample movie" }),
            sampleRow
          ]),
          ui.stateBlock({
            iconName: "search",
            title: "Search by Clustering Algorithm",
            body: "Compare how K-Means, K-Medoids, BIRCH, Chameleon, DBSCAN, OPTICS, DENCLUE, HDBSCAN, Bisecting K-Means, Gaussian Mixture Model, and Agglomerative Ward group the same film.",
            actionText: "View Model Comparison",
            actionHref: "#/model-comparison"
          })
        ])
      );
      return;
    }

    var status = el("p", { class: "visually-hidden", role: "status", "aria-live": "polite" });
    var resultsHost = el("div", { class: "stack" }, [ui.skeletonGrid(12)]);
    var headingEl = el("h1", {
      class: "t-headline",
      id: "search-heading",
      text: (term ? "“" + term + "”" : "Movie #" + requestedId) + " · " + algo.label
    });
    var exploreBtn = el("a", {
      class: "btn btn--primary btn--sm",
      id: "search-explore-btn",
      href: "#/",
      hidden: true
    }, [
      icon("hub", "icon--sm"),
      "Explore Cluster"
    ]);

    var header = el("div", { class: "results__head" }, [
      el("div", {}, [
        el("p", { class: "t-body-sm muted", text: "Clustering search for" }),
        headingEl,
        el("p", { class: "t-body-sm muted", id: "result-count", text: "Loading cluster assignments for " + algo.label + "…" })
      ]),
      el("div", { class: "results__actions" }, [exploreBtn])
    ]);

    mount(
      container,
      el("div", { class: "wrap stack", style: "padding-top:32px" }, [
        searchForm(term, algo.key, navigate, requestedId),
        header,
        status,
        resultsHost
      ])
    );

    if (typeof AbortController !== "undefined") {
      activeSearchController = new AbortController();
    }

    clustering
      .searchByAlgorithm(term, algo.key, requestedId, {
        fresh: true,
        signal: activeSearchController ? activeSearchController.signal : undefined
      })
      .then(function (res) {
        if (isStale(token)) return;
        var countNode = document.getElementById("result-count");

        if (!res.inDataset || !res.selectedMovie) {
          exploreBtn.hidden = true;
          if (countNode) countNode.textContent = "Not found in 7,990-movie dataset; checking TMDB…";
          unseenMovieFallback(term || ("#" + requestedId), res.algorithm || algo, resultsHost, status);
          return;
        }

        ui.clear(resultsHost);

        var activeAlgo = res.algorithm || algo;
        var selected = res.selectedMovie;
        var clusterLabel = res.clusterName || (res.cluster && res.cluster.clusterName) || ("Cluster #" + res.clusterId);
        var clusterSizeText = res.cluster && res.cluster.nMovies
          ? " (" + Number(res.cluster.nMovies).toLocaleString("en-US") + " movies in cluster)"
          : "";

        headingEl.textContent =
          "“" + selected.title + (selected.year ? " (" + selected.year + ")" : "") + "” · " + activeAlgo.label;

        if (countNode) {
          countNode.textContent = res.isNoise
            ? activeAlgo.label + " assigned Noise (-1) · 0 same-cluster matches"
            : activeAlgo.label +
              " · Cluster #" +
              res.clusterId +
              " · " +
              clusterLabel +
              clusterSizeText +
              " · " +
              res.similar.length +
              " similar movies shown";
        }
        status.textContent = countNode ? countNode.textContent : "";

        var explorerHref =
          "#/cluster-explorer?id=" +
          encodeURIComponent(String(selected.id)) +
          "&algo=" +
          encodeURIComponent(activeAlgo.key) +
          "&clusterId=" +
          encodeURIComponent(String(res.clusterId));

        exploreBtn.hidden = false;
        exploreBtn.setAttribute("href", explorerHref);

        if (res.isNoise) {
          resultsHost.appendChild(
            ui.stateBlock({
              iconName: "hub",
              title: "Noise / Unassigned Outlier (-1)",
              body:
                selected.title +
                " was assigned Cluster -1 (Noise) by " +
                activeAlgo.label +
                ". Density and reachability algorithms isolate sparse outliers instead of forcing every movie into a cluster, so no same-cluster matches are invented.",
              actionText: "Explore Cluster",
              actionHref: explorerHref
            })
          );
        } else if (res.similar && res.similar.length) {
          resultsHost.appendChild(
            ui.section(
              "Similar Movies via " + activeAlgo.label + " (Cluster #" + res.clusterId + " · " + clusterLabel + ")",
              ui.posterGrid(res.similar, { variant: "tile", showSimilarity: true })
            )
          );
        } else {
          resultsHost.appendChild(
            ui.stateBlock({
              iconName: "movie",
              title: "No other movies in Cluster #" + res.clusterId,
              body: activeAlgo.label + " placed only this movie in Cluster #" + res.clusterId + ".",
              actionText: "Explore Cluster",
              actionHref: explorerHref
            })
          );
        }
      })
      .catch(function (err) {
        if (err && err.name === "AbortError") return;
        if (isStale(token)) return;
        exploreBtn.hidden = true;
        ui.clear(resultsHost);
        resultsHost.appendChild(
          ui.errorBlock(err, function () { search(container, query, navigate); })
        );
      });
  }

  /* ---------------------------------------------- model comparison view */

  function fmtMetric(val, digits) {
    if (val === null || val === undefined || Number.isNaN(Number(val))) return "—";
    return Number(val).toFixed(digits);
  }

  function metricChartCard(title, subtitle, models, getter, maxValue, formatter) {
    var rows = models.map(function (m) {
      var raw = getter(m);
      var num = raw === null || raw === undefined ? 0 : Math.max(0, Number(raw));
      var pct = maxValue > 0 ? Math.min(100, (num / maxValue) * 100) : 0;
      var fillClass = "metricbar__fill";
      if (m.selectionRank === 1) fillClass += " metricbar__fill--winner";
      else if (!m.feasible) fillClass += " metricbar__fill--muted";

      return el("div", { class: "metricbar" }, [
        el("div", { class: "metricbar__row" }, [
          el("span", { class: "t-body-sm metricbar__name", text: m.label }),
          el("span", {
            class: "t-body-sm metricbar__val",
            text: raw === null || raw === undefined ? "—" : formatter(raw)
          })
        ]),
        el("div", { class: "metricbar__track" }, [
          el("div", { class: fillClass, style: "width:" + pct.toFixed(1) + "%" })
        ])
      ]);
    });

    return el("article", { class: "panel" }, [
      el("div", { class: "panel__head" }, [
        el("div", {}, [
          el("h2", { class: "t-title", text: title }),
          el("p", { class: "t-body-sm muted", text: subtitle })
        ])
      ]),
      el("div", { class: "metricbars" }, rows)
    ]);
  }

  function modelComparison(container) {
    var token = nextToken();

    mount(
      container,
      el("div", { class: "wrap stack", style: "padding-top:32px" }, [
        el("div", { class: "sk sk--title" }),
        ui.skeletonGrid(4)
      ])
    );

    clustering
      .getModels()
      .then(function (data) {
        if (isStale(token)) return;

        var models = data.models || [];
        var eligibleCount = models.filter(function (m) { return m.feasible; }).length;
        var winner = models.find(function (m) { return m.selectionRank === 1; }) || models[0];

        var header = el("header", { class: "pagehead" }, [
          el("h1", { class: "t-display", text: "Model Comparison" }),
          el("p", {
            class: "t-body",
            text:
              "Real evaluation results across all 11 clustering algorithms (7 Main + 4 Bonus) exported from Movie_Clustering.ipynb on " +
              data.nMovies.toLocaleString("en-US") +
              " movies (" +
              data.featureDimCluster +
              "D UMAP manifold, " +
              data.totalTuningRuns +
              " GridSearchCV trials)."
          })
        ]);

        var kpis = el("section", { class: "kpi-grid", "aria-label": "Evaluation highlights" }, [
          el("article", { class: "panel kpi-card kpi-card--accent" }, [
            el("span", { class: "fact__label", text: "Selected Best Model" }),
            el("strong", { class: "t-headline", text: winner ? winner.label : data.bestModel }),
            el("span", {
              class: "t-body-sm muted",
              text: winner
                ? "Mean rank " + fmtMetric(winner.meanRank, 2) + " · Silhouette " + fmtMetric(winner.silhouette, 3) + " · ARI " + fmtMetric(winner.stabilityAri, 3)
                : ""
            })
          ]),
          el("article", { class: "panel kpi-card" }, [
            el("span", { class: "fact__label", text: "Clustered Dataset" }),
            el("strong", { class: "t-headline", text: data.nMovies.toLocaleString("en-US") + " Movies" }),
            el("span", {
              class: "t-body-sm muted",
              text: data.featureDimSparse.toLocaleString("en-US") + " sparse -> " + data.featureDimSvd + "D SVD -> " + data.featureDimCluster + "D UMAP"
            })
          ]),
          el("article", { class: "panel kpi-card" }, [
            el("span", { class: "fact__label", text: "Feasibility Gates" }),
            el("strong", { class: "t-headline", text: eligibleCount + " / " + models.length + " Eligible" }),
            el("span", {
              class: "t-body-sm muted",
              text: "2–30 clusters, <=10% noise, min size >=" + data.gates.minClusterSize + ", ARI >= 0.70"
            })
          ]),
          el("article", { class: "panel kpi-card" }, [
            el("span", { class: "fact__label", text: "GridSearchCV Runs" }),
            el("strong", { class: "t-headline", text: String(data.totalTuningRuns) + " Configs" }),
            el("span", {
              class: "t-body-sm muted",
              text: "75% train / 25% holdout unsupervised silhouette scoring"
            })
          ])
        ]);

        var maxSil = Math.max.apply(null, models.map(function (m) { return m.silhouette || 0; }).concat([1]));
        var maxCh = Math.max.apply(null, models.map(function (m) { return m.calinskiHarabasz || 0; }).concat([1]));
        var maxTime = Math.max.apply(null, models.map(function (m) { return m.runtimeS || 0; }).concat([0.1]));

        var charts = el("section", { class: "compare-charts", "aria-label": "Metric comparison charts" }, [
          metricChartCard(
            "Silhouette Score",
            "Cluster cohesion vs. separation (higher is better)",
            models,
            function (m) { return m.silhouette; },
            maxSil,
            function (v) { return Number(v).toFixed(3); }
          ),
          metricChartCard(
            "Bootstrap Stability (ARI)",
            "3-round 70% subsample reproducibility (gate >= 0.70)",
            models,
            function (m) { return m.stabilityAri; },
            1.0,
            function (v) { return Number(v).toFixed(3); }
          ),
          metricChartCard(
            "Calinski–Harabasz Index",
            "Between-cluster vs. within-cluster dispersion (higher is better)",
            models,
            function (m) { return m.calinskiHarabasz; },
            maxCh,
            function (v) { return Number(v).toLocaleString("en-US", { maximumFractionDigits: 1 }); }
          ),
          metricChartCard(
            "Execution Time (seconds)",
            "Final full-dataset fit time after GridSearchCV",
            models,
            function (m) { return m.runtimeS; },
            maxTime,
            function (v) { return Number(v).toFixed(3) + "s"; }
          )
        ]);

        var tableHeaders = [
          "Algorithm", "Track", "Clusters", "Noise %", "Silhouette",
          "Davies–Bouldin", "Calinski–Harabasz", "Bootstrap ARI",
          "Size CV", "Time (s)", "Status", "Mean Rank"
        ];

        var thead = el("thead", {}, [
          el("tr", {}, tableHeaders.map(function (h) {
            return el("th", { scope: "col", text: h });
          }))
        ]);

        var sortedModels = models.slice().sort(function (a, b) {
          var ra = a.selectionRank || 999;
          var rb = b.selectionRank || 999;
          if (ra !== rb) return ra - rb;
          return (b.silhouette || 0) - (a.silhouette || 0);
        });

        var tbody = el("tbody", {}, sortedModels.map(function (m) {
          var statusText = m.selectionRank === 1
            ? "Winner (#1)"
            : m.feasible
              ? "Eligible (#" + m.selectionRank + ")"
              : "Failed gate";
          var statusClass = "badge" + (m.selectionRank === 1 ? " badge--accent" : "");

          var trClass = m.selectionRank === 1 ? "row--winner" : (!m.feasible ? "row--ineligible" : "");

          return el("tr", { class: trClass }, [
            el("td", {}, [
              el("div", { class: "table-model" }, [
                el("a", {
                  class: "table-model__link",
                  href: "#/search?q=Inception&algo=" + encodeURIComponent(m.key),
                  text: m.label
                }),
                el("span", { class: "t-body-sm muted table-params", text: m.bestParams })
              ])
            ]),
            el("td", {}, [el("span", { class: "badge", text: m.track })]),
            el("td", { text: String(m.nClusters) }),
            el("td", { text: fmtMetric(m.noisePct, 2) + "%" }),
            el("td", { text: fmtMetric(m.silhouette, 3) }),
            el("td", { text: fmtMetric(m.daviesBouldin, 3) }),
            el("td", { text: m.calinskiHarabasz !== null ? Number(m.calinskiHarabasz).toLocaleString("en-US", { maximumFractionDigits: 1 }) : "—" }),
            el("td", { text: fmtMetric(m.stabilityAri, 3) }),
            el("td", { text: fmtMetric(m.sizeCv, 3) }),
            el("td", { text: fmtMetric(m.runtimeS, 3) }),
            el("td", {}, [el("span", { class: statusClass, text: statusText })]),
            el("td", { text: m.meanRank !== null ? fmtMetric(m.meanRank, 2) : "—" })
          ]);
        }));

        var tablePanel = el("section", { class: "panel" }, [
          el("div", { class: "panel__head" }, [
            el("div", {}, [
              el("h2", { class: "t-headline", text: "All 11 Algorithms — Full Evaluation Table" }),
              el("p", {
                class: "t-body-sm muted",
                text: "Click any algorithm name to test it in Clustering Search. Density models that exceeded the 30-cluster partition limit or 10% noise cap show “—” for Mean Rank."
              })
            ])
          ]),
          el("div", { class: "table-wrap" }, [
            el("table", { class: "compare-table" }, [thead, tbody])
          ])
        ]);

        mount(
          container,
          el("div", { class: "wrap stack", style: "padding-top:32px" }, [
            header,
            kpis,
            charts,
            tablePanel
          ])
        );
      })
      .catch(function (err) {
        if (isStale(token)) return;
        mount(
          container,
          el("div", { class: "wrap" }, [
            ui.errorBlock(err, function () { modelComparison(container); }, { headingTag: "h1" })
          ])
        );
      });
  }

  /* -------------------------------------------------------- detail view */

  function detailPanels(movie) {
    var panels = [];

    if (movie.cast && movie.cast.length) {
      var castRail = el("div", { class: "castrail no-scrollbar" });

      movie.cast.forEach(function (person) {
        var photoUrl = api.profileUrl(person);
        var photo = el("div", { class: "castcard__photo" }, [
          photoUrl
            ? el("img", {
                src: photoUrl,
                alt: "Photo of " + person.name,
                loading: "lazy",
                decoding: "async"
              })
            : icon("person")
        ]);

        castRail.appendChild(
          el("div", { class: "castcard" }, [
            photo,
            el("div", {}, [
              el("p", { class: "castcard__name", text: person.name }),
              person.character
                ? el("p", { class: "castcard__role", text: person.character })
                : null
            ])
          ])
        );
      });

      panels.push(
        el("div", { class: "panel bento__wide" }, [
          el("div", { class: "panel__head" }, [el("h2", { class: "t-headline", text: "Top Cast" })]),
          castRail
        ])
      );
    }

    var facts = [];
    function fact(label, value) {
      if (!value) return;
      facts.push(
        el("div", {}, [
          el("span", { class: "fact__label", text: label }),
          el("span", { class: "fact__value", text: value })
        ])
      );
    }

    fact("Status", movie.status);
    fact("Director", movie.director);
    fact("Release date", ui.formatDate(movie.releaseDate));
    fact("Budget", ui.formatMoney(movie.budget));
    fact("Revenue", ui.formatMoney(movie.revenue));

    if (facts.length || (movie.companies && movie.companies.length)) {
      var factPanel = el("div", { class: "panel" }, [
        el("h2", { class: "t-title", text: "Details" }),
        facts.length ? el("div", { class: "factlist" }, facts) : null
      ]);

      if (movie.companies && movie.companies.length) {
        factPanel.appendChild(
          el("div", { class: "panel__foot" }, [
            el("span", { class: "fact__label", text: "Production" }),
            el(
              "div",
              { class: "companies" },
              movie.companies.slice(0, 6).map(function (name) {
                return el("span", { class: "company", text: name });
              })
            )
          ])
        );
      }

      panels.push(factPanel);
    }

    return panels;
  }

  function movieDetail(container, id) {
    var token = nextToken();

    mount(container, ui.skeletonDetail());

    Promise.all([store.loadGenres().catch(function () { return []; }), api.movie(id)])
      .then(function (results) {
        if (isStale(token)) return;
        var movie = results[1];

        document.title = movie.title + " — Movie Clustering";

        var backdrop = api.backdropUrl(movie);
        var media = el("div", { class: "detail__backdrop" });
        if (backdrop) {
          media.style.backgroundImage = "url('" + backdrop + "')";
        } else {
          media.style.background = "linear-gradient(140deg, var(--surface-high), var(--surface))";
        }

        var hero = el("section", { class: "detail__hero", "aria-hidden": "true" }, [media]);

        var poster = el("div", { class: "detail__poster" }, [
          ui.posterMedia(movie, { large: true, staticPos: true, eager: true })
        ]);

        var meta = el("div", { class: "detail__meta t-body-sm" });

        var rating = ui.formatRating(movie.rating);
        if (rating) {
          meta.appendChild(
            el("span", { class: "detail__score" }, [
              icon("star", "icon--fill icon--xs"),
              el("b", { text: rating })
            ])
          );
        }

        var runtime = ui.formatRuntime(movie.runtime);
        if (runtime) {
          meta.appendChild(
            el("span", { class: "detail__metaitem" }, [icon("schedule", "icon--xs"), runtime])
          );
        }

        if (movie.year) {
          meta.appendChild(
            el("span", { class: "detail__metaitem" }, [icon("calendar_month", "icon--xs"), movie.year])
          );
        }

        var exploreClusterBtn = el(
          "a",
          {
            class: "btn btn--primary",
            href: "#/cluster-explorer?id=" + encodeURIComponent(String(movie.id)) + "&algo=K-Means"
          },
          [icon("hub"), "Explore Cluster"]
        );

        var clusterSearchBtn = el(
          "a",
          {
            class: "btn btn--ghost",
            href: "#/search?q=" + encodeURIComponent(movie.title) + "&algo=K-Means&movieId=" + encodeURIComponent(String(movie.id))
          },
          [icon("search"), "Find Similar"]
        );

        var info = el("div", { class: "detail__info" }, [
          el("h1", { class: "t-display", text: movie.title }),
          movie.tagline ? el("p", { class: "t-title detail__tagline", text: "“" + movie.tagline + "”" }) : null,
          meta,
          movie.genres && movie.genres.length
            ? el(
                "div",
                { class: "detail__genres" },
                movie.genres.map(function (genreItem) {
                  return el("span", {
                    class: "tag",
                    text: genreItem.name
                  });
                })
              )
            : null,
          el("p", {
            class: "t-body detail__overview",
            text: movie.overview || "No synopsis has been published for this title yet."
          }),
          el("div", { class: "detail__actions" }, [exploreClusterBtn, clusterSearchBtn])
        ]);

        var lead = el("div", { class: "wrap wrap--narrow" }, [
          el("div", { class: "detail__lead" }, [poster, info])
        ]);

        var body = el("div", { class: "wrap wrap--narrow stack", style: "padding-top:48px" });

        var panels = detailPanels(movie);
        if (panels.length) body.appendChild(el("section", { class: "bento" }, panels));

        if (movie.similar && movie.similar.length) {
          body.appendChild(ui.section("Similar Movies", ui.rail(movie.similar)));
        }

        mount(container, el("div", {}, [hero, lead, body]));
      })
      .catch(function (err) {
        if (isStale(token)) return;

        var notFoundFlag = err && err.kind === api.ERROR_KINDS.NOT_FOUND;

        document.title = notFoundFlag ? "Movie not found — Movie Clustering" : "Couldn't load — Movie Clustering";

        mount(
          container,
          el("div", { class: "wrap", style: "padding-top:32px" }, [
            notFoundFlag
              ? ui.stateBlock({
                  variant: "error",
                  iconName: "error",
                  headingTag: "h1",
                  title: "We couldn't find that movie",
                  body: "This title isn't in the catalogue. It may have been removed, or the link may be wrong.",
                  actionText: "Back to Home",
                  actionHref: "#/"
                })
              : ui.errorBlock(err, function () { movieDetail(container, id); }, { headingTag: "h1" })
          ])
        );
      });
  }

  /* ------------------------------------------------------- not found */

  function notFound(container) {
    nextToken();
    mount(
      container,
      el("div", { class: "wrap", style: "padding-top:32px" }, [
        ui.stateBlock({
          variant: "error",
          iconName: "error",
          headingTag: "h1",
          title: "Page not found",
          body: "That link doesn't lead anywhere in Movie Clustering.",
          actionText: "Back to Home",
          actionHref: "#/"
        })
      ])
    );
  }

  /* ---------------------------------------------- cluster explorer view */

  function buildExplorerAlgoSelect(selectedKey) {
    var select = el("select", {
      class: "select",
      id: "explorer-algo-select",
      name: "algo",
      "aria-label": "Clustering algorithm"
    });

    var mainGroup = el("optgroup", { label: "Main Algorithms" });
    var bonusGroup = el("optgroup", { label: "Bonus Algorithms" });

    clustering.ALGORITHMS.forEach(function (algo) {
      var opt = el("option", { value: algo.key, text: algo.label });
      if (algo.key === selectedKey) opt.selected = true;
      if (algo.track === "Main") mainGroup.appendChild(opt);
      else bonusGroup.appendChild(opt);
    });

    select.appendChild(mainGroup);
    select.appendChild(bonusGroup);
    return select;
  }

  function createSvgElement(tag, attrs) {
    var node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        node.setAttribute(k, String(attrs[k]));
      });
    }
    return node;
  }

  function clusterExplorer(container, query, navigate) {
    var token = nextToken();
    var movieId = Number(query.id || query.movieId || 0);
    var algo = clustering.resolveAlgorithmStrict(query.algo);

    if (!algo) {
      mount(
        container,
        el("div", { class: "wrap stack", style: "padding-top:32px" }, [
          ui.stateBlock({
            variant: "error",
            iconName: "error",
            headingTag: "h1",
            title: "Invalid clustering algorithm",
            body: "“" + String(query.algo) + "” is not a recognized clustering algorithm.",
            actionText: "Explore with K-Means",
            actionHref: "#/cluster-explorer?id=" + encodeURIComponent(String(movieId || 27205)) + "&algo=K-Means"
          })
        ])
      );
      return;
    }

    syncNavAlgoSelect(algo.key);

    if (!movieId) {
      var starterIds = [
        { id: 27205, title: "Inception (2010)" },
        { id: 155, title: "The Dark Knight (2008)" },
        { id: 862, title: "Toy Story (1995)" },
        { id: 19995, title: "Avatar (2009)" },
        { id: 496243, title: "Parasite (2019)" }
      ];
      mount(
        container,
        el("div", { class: "wrap stack", style: "padding-top:32px" }, [
          el("header", { class: "pagehead" }, [
            el("h1", { class: "t-display", text: "Cluster Explorer" }),
            el("p", {
              class: "t-body",
              text: "Select a movie from Search or Movie Details, or pick a sample dataset movie below to explore its cluster network."
            })
          ]),
          el("div", { class: "chiprow" }, starterIds.map(function (sample) {
            return el("a", {
              class: "chip",
              href: "#/cluster-explorer?id=" + sample.id + "&algo=" + encodeURIComponent(algo.key),
              text: sample.title
            });
          })),
          ui.stateBlock({
            iconName: "hub",
            title: "Choose a movie to inspect its cluster",
            body: "Open Cluster Explorer from any Search result or Movie Details page, or pick one of the sample titles above.",
            actionText: "Search Movies",
            actionHref: "#/search"
          })
        ])
      );
      return;
    }

    var state = {
      algoKey: algo.key,
      zoom: 1,
      panX: 0,
      panY: 0,
      loadSeq: 0,
      dragging: false,
      dragStartX: 0,
      dragStartY: 0,
      dragMoved: false
    };

    var algoSelect = buildExplorerAlgoSelect(state.algoKey);
    var loadingBanner = el("div", { class: "explorer-loading", id: "explorer-loading", hidden: true }, [
      el("span", { class: "badge badge--accent", text: "Updating cluster…" })
    ]);
    var titleEl = el("h1", { class: "t-headline", text: "Cluster Explorer" });
    var subtitleEl = el("p", { class: "t-body-sm muted", id: "explorer-subtitle", text: "Loading cluster network…" });
    var backLink = el("a", { class: "pillbtn", href: "#/movie/" + movieId }, [
      icon("arrow_back", "icon--sm"),
      "Movie Details"
    ]);
    var searchLink = el("a", {
      class: "pillbtn",
      id: "explorer-search-link",
      href: "#/search?algo=" + encodeURIComponent(state.algoKey) + "&movieId=" + encodeURIComponent(String(movieId))
    }, [
      icon("search", "icon--sm"),
      "View in Search"
    ]);

    var header = el("section", { class: "explorer-head panel" }, [
      el("div", { class: "explorer-head__left" }, [
        el("div", { class: "explorer-head__nav" }, [backLink, searchLink]),
        titleEl,
        subtitleEl
      ]),
      el("div", { class: "explorer-head__controls" }, [
        el("div", { class: "field" }, [
          el("label", { class: "field__label t-body-sm", for: "explorer-algo-select", text: "Clustering algorithm" }),
          algoSelect,
          icon("tune", "field__icon")
        ]),
        loadingBanner
      ])
    ]);

    var zoomReadout = el("span", { class: "badge", id: "explorer-zoom-label", text: "100%" });
    var zoomOutBtn = el("button", {
      class: "pillbtn",
      type: "button",
      id: "explorer-zoom-out",
      "aria-label": "Zoom out"
    }, [icon("zoom_out", "icon--sm")]);
    var zoomInBtn = el("button", {
      class: "pillbtn",
      type: "button",
      id: "explorer-zoom-in",
      "aria-label": "Zoom in"
    }, [icon("zoom_in", "icon--sm")]);
    var resetBtn = el("button", {
      class: "pillbtn",
      type: "button",
      id: "explorer-zoom-reset"
    }, [icon("restart_alt", "icon--sm"), "Reset View"]);

    var viewport = el("div", { class: "explorer-viewport", id: "explorer-viewport" });
    var canvas = el("div", { class: "explorer-canvas", id: "explorer-canvas" });
    viewport.appendChild(canvas);

    var tooltipBar = el("div", { class: "explorer-tooltip", id: "explorer-tooltip" }, [
      el("span", { class: "t-body-sm muted", text: "Hover a movie node to inspect its details, or click any node to open its full movie page." })
    ]);

    var stagePanel = el("section", { class: "explorer-stage panel", "aria-label": "Interactive cluster graph" }, [
      el("div", { class: "explorer-toolbar" }, [
        el("div", { class: "explorer-legend" }, [
          el("span", { class: "badge badge--accent", text: "Center: Selected Movie" }),
          el("span", { class: "badge", text: "Orbit: Similar Cluster Movies" })
        ]),
        el("div", { class: "explorer-controls" }, [zoomOutBtn, zoomReadout, zoomInBtn, resetBtn])
      ]),
      viewport,
      tooltipBar
    ]);

    var infoPanel = el("aside", { class: "explorer-panel panel", id: "explorer-info-panel", "aria-label": "Cluster information" }, [
      ui.skeletonDetail()
    ]);

    var layout = el("div", { class: "explorer-layout" }, [stagePanel, infoPanel]);

    mount(
      container,
      el("div", { class: "wrap stack", style: "padding-top:32px" }, [header, layout])
    );

    function applyTransform() {
      var pct = Math.round(state.zoom * 100);
      zoomReadout.textContent = pct + "%";
      canvas.style.transform =
        "translate(" + state.panX.toFixed(1) + "px, " + state.panY.toFixed(1) + "px) scale(" + state.zoom.toFixed(2) + ")";
    }

    function setZoom(nextZoom) {
      state.zoom = Math.max(0.6, Math.min(1.8, Math.round(nextZoom * 10) / 10));
      applyTransform();
    }

    zoomOutBtn.addEventListener("click", function () { setZoom(state.zoom - 0.2); });
    zoomInBtn.addEventListener("click", function () { setZoom(state.zoom + 0.2); });
    resetBtn.addEventListener("click", function () {
      state.zoom = 1;
      state.panX = 0;
      state.panY = 0;
      applyTransform();
    });

    viewport.addEventListener("pointerdown", function (event) {
      if (event.target && event.target.closest && event.target.closest("a, button")) return;
      state.dragging = true;
      state.dragMoved = false;
      state.dragStartX = event.clientX - state.panX;
      state.dragStartY = event.clientY - state.panY;
    });
    viewport.addEventListener("pointermove", function (event) {
      if (!state.dragging) return;
      state.dragMoved = true;
      state.panX = event.clientX - state.dragStartX;
      state.panY = event.clientY - state.dragStartY;
      applyTransform();
    });
    viewport.addEventListener("pointerup", function () { state.dragging = false; });
    viewport.addEventListener("pointercancel", function () { state.dragging = false; });

    function showTooltip(nodeMovie, isCenter, simScore) {
      ui.clear(tooltipBar);
      var parts = [
        el("span", {
          class: isCenter ? "badge badge--accent" : "badge",
          text: isCenter ? "Selected Movie" : "Neighbor"
        }),
        el("strong", { class: "t-body-sm", text: nodeMovie.title + (nodeMovie.year ? " (" + nodeMovie.year + ")" : "") })
      ];
      var r = ui.formatRating(nodeMovie.rating);
      if (r) parts.push(el("span", { class: "t-body-sm muted", text: "★ " + r }));
      if (!isCenter && typeof simScore === "number" && !Number.isNaN(simScore)) {
        parts.push(el("span", { class: "badge", text: "Similarity " + simScore.toFixed(2) }));
      }
      if (Array.isArray(nodeMovie.genres) && nodeMovie.genres.length) {
        parts.push(el("span", { class: "t-body-sm muted", text: nodeMovie.genres.slice(0, 3).join(", ") }));
      }
      parts.forEach(function (p) { tooltipBar.appendChild(p); });
    }

    function renderInfoPanel(movie, algoMeta, res) {
      ui.clear(infoPanel);

      infoPanel.appendChild(el("span", { class: "t-label hero__eyebrow", text: "Cluster Information" }));
      infoPanel.appendChild(
        el("h2", { class: "t-title" }, [
          el("a", { href: "#/movie/" + movie.id, text: movie.title + (movie.year ? " (" + movie.year + ")" : "") })
        ])
      );

      var badges = el("div", { class: "cluster-box__head" }, [
        el("span", { class: "badge", text: algoMeta.label + " (" + algoMeta.track + ")" }),
        el("span", {
          class: "badge badge--accent",
          text: res.isNoise ? "Noise (-1)" : "Cluster #" + res.clusterId
        })
      ]);
      infoPanel.appendChild(badges);

      if (res.isNoise) {
        infoPanel.appendChild(
          el("div", { class: "cluster-box cluster-box--noise" }, [
            el("h3", { class: "t-body", style: "font-weight:700", text: "Noise / Unassigned Outlier" }),
            el("p", {
              class: "t-body-sm muted",
              text:
                algoMeta.label +
                " marked this film as outlier noise (-1). Zero neighbor connections are invented."
            })
          ])
        );
        return;
      }

      var c = res.cluster || {};
      var facts = el("div", { class: "factlist" }, [
        el("div", {}, [
          el("span", { class: "fact__label", text: "Cluster Name" }),
          el("span", { class: "fact__value", text: c.clusterName || ("Cluster #" + res.clusterId) })
        ]),
        el("div", {}, [
          el("span", { class: "fact__label", text: "Movies in Cluster" }),
          el("span", {
            class: "fact__value",
            text: c.nMovies ? Number(c.nMovies).toLocaleString("en-US") + " movies" : String(res.similar.length) + " similar shown"
          })
        ])
      ]);
      infoPanel.appendChild(facts);

      if (Array.isArray(c.dominantGenres) && c.dominantGenres.length) {
        infoPanel.appendChild(
          el("div", { class: "cluster-box__tags" }, [
            el("span", { class: "fact__label", text: "Dominant Genres" }),
            el(
              "div",
              { class: "detail__genres" },
              c.dominantGenres.map(function (g) {
                return el("span", { class: "tag", text: g });
              })
            )
          ])
        );
      }

      if (Array.isArray(c.commonKeywords) && c.commonKeywords.length) {
        infoPanel.appendChild(
          el("div", { class: "cluster-box__tags" }, [
            el("span", { class: "fact__label", text: "Top Keywords" }),
            el(
              "div",
              { class: "companies" },
              c.commonKeywords.slice(0, 6).map(function (kw) {
                return el("span", { class: "company", text: kw });
              })
            )
          ])
        );
      }

      if (c.characteristics) {
        infoPanel.appendChild(el("p", { class: "t-body-sm muted", text: c.characteristics }));
      }
    }

    function buildNodeCard(movie, opts) {
      var o = opts || {};
      var poster = api.posterUrl(movie);
      var thumb = el("div", { class: "explorer-node__poster" }, [
        poster
          ? el("img", { src: poster, alt: movie.title + " poster", loading: "lazy", decoding: "async" })
          : el("div", { class: "poster__empty" }, [icon("movie"), el("span", { class: "t-label", text: movie.title })])
      ]);

      var nodeClass = "explorer-node" + (o.center ? " explorer-node--center" : "");
      var node = el("a", {
        class: nodeClass,
        href: "#/movie/" + movie.id,
        style: "left:" + o.xPct.toFixed(2) + "%;top:" + o.yPct.toFixed(2) + "%",
        "aria-label": movie.title + (o.center ? " (Selected movie)" : " (Similar movie)")
      }, [
        thumb,
        el("div", { class: "explorer-node__label" }, [
          el("span", { class: "explorer-node__title clamp-2", text: movie.title }),
          el("span", {
            class: "explorer-node__meta",
            text: o.center
              ? (o.isNoise ? "Noise (-1)" : "Cluster #" + o.clusterId)
              : (typeof o.simScore === "number" ? "Sim " + o.simScore.toFixed(2) : (movie.year || ""))
          })
        ])
      ]);

      node.addEventListener("mouseenter", function () {
        if (o.edgeLine) o.edgeLine.setAttribute("data-active", "true");
        showTooltip(movie, Boolean(o.center), o.simScore);
      });
      node.addEventListener("focus", function () {
        if (o.edgeLine) o.edgeLine.setAttribute("data-active", "true");
        showTooltip(movie, Boolean(o.center), o.simScore);
      });
      node.addEventListener("mouseleave", function () {
        if (o.edgeLine) o.edgeLine.removeAttribute("data-active");
      });
      node.addEventListener("blur", function () {
        if (o.edgeLine) o.edgeLine.removeAttribute("data-active");
      });

      return node;
    }

    function renderGraph(res) {
      ui.clear(canvas);
      var movie = res.selectedMovie;
      var algoMeta = res.algorithm || clustering.resolveAlgorithm(state.algoKey);

      document.title = movie.title + " · Cluster Explorer — Movie Clustering";
      titleEl.textContent = movie.title + " — Cluster Explorer";
      subtitleEl.textContent = res.isNoise
        ? algoMeta.label + " · Noise / Unassigned Outlier (-1)"
        : algoMeta.label + " · Cluster #" + res.clusterId + " · " + res.similar.length + " similar neighbors";
      searchLink.setAttribute(
        "href",
        "#/search?q=" + encodeURIComponent(movie.title) + "&algo=" + encodeURIComponent(algoMeta.key) + "&movieId=" + encodeURIComponent(String(movie.id))
      );

      var W = 840;
      var H = 640;
      var cx = W / 2;
      var cy = H / 2;
      var svg = createSvgElement("svg", {
        class: "explorer-edges",
        viewBox: "0 0 " + W + " " + H,
        "aria-hidden": "true"
      });
      canvas.appendChild(svg);

      var neighbors = res.isNoise ? [] : (res.similar || []).slice(0, 12);

      if (res.isNoise) {
        canvas.appendChild(
          buildNodeCard(movie, { center: true, xPct: 50, yPct: 50, isNoise: true, clusterId: -1 })
        );
        canvas.appendChild(
          el("div", { class: "explorer-noise-banner" }, [
            el("span", { class: "badge badge--accent", text: "Noise / Unassigned Outlier (-1)" }),
            el("p", {
              class: "t-body-sm muted",
              text: "No surrounding neighbors exist because " + algoMeta.label + " marked this movie as noise."
            })
          ])
        );
      } else {
        neighbors.forEach(function (neighbor, idx) {
          var angle = (idx / Math.max(1, neighbors.length)) * Math.PI * 2 - Math.PI / 2;
          var radius = neighbors.length > 8 && idx % 2 === 1 ? 245 : 202;
          var nx = cx + Math.cos(angle) * radius;
          var ny = cy + Math.sin(angle) * radius;

          var line = createSvgElement("line", {
            class: "explorer-edge",
            x1: cx,
            y1: cy,
            x2: nx.toFixed(1),
            y2: ny.toFixed(1)
          });
          svg.appendChild(line);

          canvas.appendChild(
            buildNodeCard(neighbor, {
              center: false,
              xPct: (nx / W) * 100,
              yPct: (ny / H) * 100,
              simScore: neighbor.similarity,
              edgeLine: line
            })
          );
        });

        canvas.appendChild(
          buildNodeCard(movie, {
            center: true,
            xPct: 50,
            yPct: 50,
            isNoise: false,
            clusterId: res.clusterId
          })
        );
      }

      showTooltip(movie, true, null);
      renderInfoPanel(movie, algoMeta, res);
      applyTransform();
    }

    function loadAlgorithm(nextAlgoKey) {
      var algoMeta = clustering.resolveAlgorithmStrict(nextAlgoKey);
      if (!algoMeta) return;
      state.algoKey = algoMeta.key;
      state.loadSeq += 1;
      var seq = state.loadSeq;

      if (activeExplorerController) {
        activeExplorerController.abort();
        activeExplorerController = null;
      }
      if (typeof AbortController !== "undefined") {
        activeExplorerController = new AbortController();
      }

      syncNavAlgoSelect(algoMeta.key);
      loadingBanner.hidden = false;
      canvas.setAttribute("data-loading", "true");

      if (global.history && typeof global.history.replaceState === "function") {
        global.history.replaceState(
          null,
          "",
          "#/cluster-explorer?id=" + encodeURIComponent(String(movieId)) + "&algo=" + encodeURIComponent(algoMeta.key)
        );
      }

      clustering
        .getMovieClustering(movieId, algoMeta.key, {
          fresh: true,
          signal: activeExplorerController ? activeExplorerController.signal : undefined
        })
        .then(function (res) {
          if (isStale(token) || seq !== state.loadSeq) return;
          loadingBanner.hidden = true;
          canvas.removeAttribute("data-loading");

          if (!res || !res.inDataset || !res.selectedMovie) {
            ui.clear(canvas);
            ui.clear(infoPanel);
            subtitleEl.textContent = "Movie ID " + movieId + " is not in the 7,990-movie clustering dataset.";
            infoPanel.appendChild(
              ui.stateBlock({
                iconName: "search",
                title: "Outside 7,990-Movie Dataset",
                body: "Cluster Explorer requires a movie present in the trained clustering dataset.",
                actionText: "Back to Movie Details",
                actionHref: "#/movie/" + movieId
              })
            );
            return;
          }

          if (global.history && typeof global.history.replaceState === "function") {
            global.history.replaceState(
              null,
              "",
              "#/cluster-explorer?id=" +
                encodeURIComponent(String(res.selectedMovie.id)) +
                "&algo=" +
                encodeURIComponent((res.algorithm || algoMeta).key) +
                "&clusterId=" +
                encodeURIComponent(String(res.clusterId))
            );
          }

          renderGraph(res);
        })
        .catch(function (err) {
          if (err && err.name === "AbortError") return;
          if (isStale(token) || seq !== state.loadSeq) return;
          loadingBanner.hidden = true;
          canvas.removeAttribute("data-loading");
          ui.clear(infoPanel);
          infoPanel.appendChild(
            ui.errorBlock(err, function () { loadAlgorithm(state.algoKey); })
          );
        });
    }

    algoSelect.addEventListener("change", function () {
      loadAlgorithm(algoSelect.value);
    });

    loadAlgorithm(state.algoKey);
  }

  global.CineScopeViews = {
    home: home,
    clusterExplorer: clusterExplorer,
    modelComparison: modelComparison,
    search: search,
    movieDetail: movieDetail,
    notFound: notFound
  };
})(window);
