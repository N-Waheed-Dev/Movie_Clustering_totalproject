/* ==========================================================================
   CineScope — configuration
   ========================================================================== */

(function (global) {
  "use strict";

  var CONFIG = {
    /**
     * Movie-data requests are proxied through the Cloudflare Worker.
     * The TMDB credential never reaches the browser.
     */
    apiBase: "/api/tmdb",

    imageBase: "https://image.tmdb.org/t/p",

    imageSizes: {
      posterCard: "w342",
      posterLarge: "w500",
      backdropHero: "w1280",
      backdropSmall: "w780",
      profile: "w185"
    },

    language: "en-US",

    cacheTtl: 5 * 60 * 1000,

    requestTimeout: 12000,

    themeKey: "cinescope:theme"
  };

  global.CineScopeConfig = CONFIG;
})(window);
