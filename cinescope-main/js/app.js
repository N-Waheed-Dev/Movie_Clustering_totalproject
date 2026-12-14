/* ==========================================================================
   Movie Clustering — bootstrap
   --------------------------------------------------------------------------
   Wires the persistent chrome (nav, theme, algorithm search, overlays) to the
   store and router, then starts routing.
   ========================================================================== */

(function (global) {
  "use strict";

  var store = global.CineScopeStore;
  var views = global.CineScopeViews;
  var router = global.CineScopeRouter;
  var clustering = global.CineScopeClustering;

  /* --------------------------------------------------------------- theme */

  function syncThemeButton() {
    var button = document.getElementById("theme-toggle");
    var iconNode = document.getElementById("theme-icon");
    if (!button || !iconNode) return;

    var isDark = store.getTheme() === "dark";
    iconNode.textContent = isDark ? "dark_mode" : "light_mode";
    button.setAttribute("aria-label", isDark ? "Switch to light theme" : "Switch to dark theme");
    button.setAttribute("aria-pressed", isDark ? "false" : "true");

    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", isDark ? "#0a0a0b" : "#f9fafb");
  }

  function initTheme() {
    var button = document.getElementById("theme-toggle");
    if (!button) return;

    button.addEventListener("click", function () {
      store.toggleTheme();
    });

    store.on("theme:change", syncThemeButton);
    syncThemeButton();
  }

  /* -------------------------------------------------------------- search */

  function initSearch() {
    var form = document.getElementById("nav-search-form");
    var input = document.getElementById("nav-search-input");
    var algoSelect = document.getElementById("nav-algo-select");
    var mobileButton = document.getElementById("mobile-search-btn");

    if (form && input) {
      form.addEventListener("submit", function (event) {
        event.preventDefault();
        var term = input.value.trim();
        if (!term) {
          input.focus();
          return;
        }
        var selectedAlgo = algoSelect ? algoSelect.value : clustering.DEFAULT_ALGO;
        router.navigate("#/search", { q: term, algo: selectedAlgo });
        input.blur();
      });
    }

    if (algoSelect) {
      algoSelect.addEventListener("change", function () {
        var route = router.parseHash(global.location.hash);
        var head = route.segments[0] || "";
        if (head === "search" && (route.query.q || route.query.movieId)) {
          var pageForm = document.getElementById("page-search-form");
          var activeMovieId = route.query.movieId || (pageForm && pageForm.dataset ? pageForm.dataset.activeMovieId : "") || "";
          router.navigate("#/search", {
            q: route.query.q || "",
            algo: algoSelect.value,
            movieId: activeMovieId
          });
        } else if (head === "cluster-explorer" && (route.query.id || route.query.movieId)) {
          router.navigate("#/cluster-explorer", {
            id: route.query.id || route.query.movieId,
            algo: algoSelect.value
          });
        } else if (head === "movie" && route.segments[1]) {
          var detailExp = document.getElementById("detail-explore-btn");
          var detailSim = document.getElementById("detail-similar-btn");
          if (detailExp) {
            detailExp.setAttribute("href", "#/cluster-explorer?id=" + encodeURIComponent(route.segments[1]) + "&algo=" + encodeURIComponent(algoSelect.value));
          }
          if (detailSim) {
            var titleNode = document.querySelector(".detail__info h1");
            var titleText = titleNode ? titleNode.textContent : "";
            detailSim.setAttribute("href", "#/search?q=" + encodeURIComponent(titleText) + "&algo=" + encodeURIComponent(algoSelect.value) + "&movieId=" + encodeURIComponent(route.segments[1]));
          }
        } else if (head === "") {
          var heroSim = document.getElementById("hero-similar-btn");
          if (heroSim) {
            var hTitleNode = document.querySelector(".hero__body h1");
            var hTitle = hTitleNode ? hTitleNode.textContent : "";
            if (hTitle) heroSim.setAttribute("href", "#/search?q=" + encodeURIComponent(hTitle) + "&algo=" + encodeURIComponent(algoSelect.value));
          }
        }
      });
    }

    if (mobileButton) {
      mobileButton.addEventListener("click", function () {
        if (input && input.offsetParent !== null) {
          input.focus();
          return;
        }
        var selectedAlgo = algoSelect ? algoSelect.value : clustering.DEFAULT_ALGO;
        router.navigate("#/search", { algo: selectedAlgo });
      });
    }

    function syncSearchControls() {
      var route = router.parseHash(global.location.hash);
      if (input) {
        input.value = route.segments[0] === "search" ? (route.query.q || "").trim() : "";
      }
      if (algoSelect && (route.query.algo || route.segments[0] === "search")) {
        algoSelect.value = clustering.resolveAlgorithm(route.query.algo || clustering.DEFAULT_ALGO).key;
      }
    }

    global.addEventListener("hashchange", syncSearchControls);
    syncSearchControls();
  }

  /* ---------------------------------------------------------- nav scroll */

  function initNavScroll() {
    var nav = document.getElementById("topnav");
    if (!nav) return;

    var ticking = false;

    function update() {
      nav.classList.toggle("topnav--scrolled", global.scrollY > 50);
      ticking = false;
    }

    global.addEventListener(
      "scroll",
      function () {
        if (ticking) return;
        ticking = true;
        global.requestAnimationFrame(update);
      },
      { passive: true }
    );

    update();
  }

  /* ---------------------------------------------------------------- boot */

  function boot() {
    var main = document.getElementById("main");

    initTheme();
    initSearch();
    initNavScroll();

    router.start(main);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})(window);
