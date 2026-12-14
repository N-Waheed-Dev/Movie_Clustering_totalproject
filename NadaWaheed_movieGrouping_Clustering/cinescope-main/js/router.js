/* ==========================================================================
   Movie Clustering — hash router
   --------------------------------------------------------------------------
   Hash routing keeps every URL reload-safe on static & Worker hosting:

     #/                                        home
     #/model-comparison                        11-algorithm evaluation comparison
     #/search?q=inception&algo=...             clustering search & similar movies
     #/cluster-explorer?id=27205&algo=...      interactive cluster network explorer
     #/movie/27205                              movie detail
   ========================================================================== */

(function (global) {
  "use strict";

  var views = global.CineScopeViews;

  var container = null;
  var announcer = null;
  var currentKey = "";

  /* ------------------------------------------------------------- parsing */

  function parseHash(hash) {
    var raw = String(hash || "").replace(/^#/, "");
    if (raw.charAt(0) === "/") raw = raw.slice(1);

    var queryStart = raw.indexOf("?");
    var pathPart = queryStart === -1 ? raw : raw.slice(0, queryStart);
    var queryPart = queryStart === -1 ? "" : raw.slice(queryStart + 1);

    var segments = pathPart
      .split("/")
      .map(function (segment) {
        try {
          return decodeURIComponent(segment);
        } catch (err) {
          return segment;
        }
      })
      .filter(function (segment) {
        return segment.length > 0;
      });

    var query = {};
    new URLSearchParams(queryPart).forEach(function (value, key) {
      query[key] = value;
    });

    return { segments: segments, query: query };
  }

  function buildHash(path, query) {
    var base = String(path || "#/");
    if (base.charAt(0) !== "#") base = "#" + base;

    var params = new URLSearchParams();
    Object.keys(query || {}).forEach(function (key) {
      var value = query[key];
      if (value === undefined || value === null || value === "") return;
      if (key === "page" && String(value) === "1") return;
      params.set(key, String(value));
    });

    var qs = params.toString();
    return qs ? base + "?" + qs : base;
  }

  function navigate(path, query) {
    var target = buildHash(path, query);
    if (target === global.location.hash) {
      resolve();
      return;
    }
    global.location.hash = target;
  }

  /* ------------------------------------------------------ chrome updates */

  function syncNavHighlight(activePath) {
    var links = document.querySelectorAll(".navlink, .bottomnav__item");

    Array.prototype.forEach.call(links, function (link) {
      var href = link.getAttribute("href") || "";
      var linkPath = href.replace(/^#/, "").split("?")[0] || "/";
      var isActive = linkPath === activePath;

      if (isActive) {
        link.setAttribute("aria-current", "page");
      } else {
        link.removeAttribute("aria-current");
      }
    });
  }

  function announce(label) {
    if (!announcer) announcer = document.getElementById("route-announcer");
    if (announcer) announcer.textContent = label + " page loaded";
  }

  /* ------------------------------------------------------------ resolve */

  function resolve() {
    var route = parseHash(global.location.hash);
    var segments = route.segments;
    var query = route.query;
    var head = segments[0] || "";

    var title = "Movie Clustering — Content-Based Movie Discovery";
    var navPath = "/";
    var label = "Home";

    if (head === "") {
      views.home(container);
    } else if (head === "model-comparison") {
      navPath = "/model-comparison";
      label = "Model Comparison";
      title = "Model Comparison — Movie Clustering";
      views.modelComparison(container);
    } else if (head === "search") {
      navPath = "";
      label = "Search results";
      var searchTerm = (query.q || "").trim();
      title = searchTerm ? 'Search: "' + searchTerm + '" — Movie Clustering' : "Search — Movie Clustering";
      views.search(container, query, navigate);
    } else if (head === "cluster-explorer") {
      navPath = "";
      label = "Cluster Explorer";
      title = "Cluster Explorer — Movie Clustering";
      views.clusterExplorer(container, query, navigate);
    } else if (head === "movie" && segments[1]) {
      navPath = "";
      label = "Movie details";
      title = "Loading… — Movie Clustering";
      views.movieDetail(container, segments[1]);
    } else {
      navPath = "";
      label = "Page not found";
      title = "Not found — Movie Clustering";
      views.notFound(container);
    }

    document.title = title;
    syncNavHighlight(navPath);
    announce(label);

    var key = head + "/" + (segments[1] || "");
    if (key !== currentKey) {
      global.scrollTo({ top: 0, behavior: "auto" });
    } else {
      global.scrollTo({ top: 0, behavior: "smooth" });
    }
    currentKey = key;

    if (container) container.focus({ preventScroll: true });
  }

  function start(mainElement) {
    container = mainElement;

    global.addEventListener("hashchange", resolve);

    if (!global.location.hash) {
      global.location.replace("#/");
    }

    resolve();
  }

  global.CineScopeRouter = {
    start: start,
    navigate: navigate,
    buildHash: buildHash,
    parseHash: parseHash
  };
})(window);
