/* ==========================================================================
   CineScope — application state
   --------------------------------------------------------------------------
   Shared client state:
     • the theme preference, backed by localStorage
     • the genre lookup table, fetched once per session for Discover filters
   ========================================================================== */

(function (global) {
  "use strict";

  var CONFIG = global.CineScopeConfig;

  /* ------------------------------------------------------ tiny event bus */

  var listeners = {};

  function on(event, handler) {
    (listeners[event] = listeners[event] || []).push(handler);
  }

  function off(event, handler) {
    var bucket = listeners[event];
    if (!bucket) return;
    var index = bucket.indexOf(handler);
    if (index !== -1) bucket.splice(index, 1);
  }

  function emit(event, payload) {
    (listeners[event] || []).forEach(function (handler) {
      try {
        handler(payload);
      } catch (err) {
        console.error("[cinescope] listener failed for " + event, err);
      }
    });
  }

  /* ------------------------------------------------------ safe storage */

  function readRaw(key) {
    try {
      return global.localStorage.getItem(key);
    } catch (err) {
      return null;
    }
  }

  function writeRaw(key, value) {
    try {
      global.localStorage.setItem(key, value);
      return true;
    } catch (err) {
      console.warn("[cinescope] could not persist " + key, err);
      return false;
    }
  }

  /* -------------------------------------------------------------- theme */

  function getTheme() {
    var stored = readRaw(CONFIG.themeKey);
    if (stored === "light" || stored === "dark") return stored;
    return document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
  }

  function setTheme(theme) {
    var next = theme === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    writeRaw(CONFIG.themeKey, next);
    emit("theme:change", next);
    return next;
  }

  function toggleTheme() {
    return setTheme(getTheme() === "dark" ? "light" : "dark");
  }

  /* ------------------------------------------------------------- genres */

  var genreList = null;
  var genreMap = new Map();
  var genrePromise = null;

  /** Fetched at most once per session; every caller shares the same promise. */
  function loadGenres() {
    if (genreList) return Promise.resolve(genreList);
    if (genrePromise) return genrePromise;

    genrePromise = global.CineScopeApi.genres()
      .then(function (list) {
        genreList = list;
        genreMap = new Map(
          list.map(function (genre) {
            return [genre.id, genre.name];
          })
        );
        return genreList;
      })
      .catch(function (err) {
        genrePromise = null;
        throw err;
      });

    return genrePromise;
  }

  function genreName(id) {
    return genreMap.get(Number(id)) || "";
  }

  function genreNames(ids, limit) {
    if (!Array.isArray(ids)) return [];
    return ids
      .map(genreName)
      .filter(Boolean)
      .slice(0, limit || 2);
  }

  function getGenres() {
    return genreList || [];
  }

  /* ------------------------------------------------------------- export */

  global.CineScopeStore = {
    on: on,
    off: off,
    emit: emit,

    getTheme: getTheme,
    setTheme: setTheme,
    toggleTheme: toggleTheme,

    loadGenres: loadGenres,
    getGenres: getGenres,
    genreName: genreName,
    genreNames: genreNames
  };
})(window);
