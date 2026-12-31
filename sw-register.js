if (typeof window !== "undefined" && window.PolyTrackLoadTiming) window.PolyTrackLoadTiming.scriptStart("sw-register.js");
/* Register the static-file cache worker. The first visit installs it without
   reloading the page (a reload would double the cold boot); the next visit
   gets the cache-first static files. Page navigations stay network-first. */
(function () {
  if (!("serviceWorker" in navigator)) return;

  window.addEventListener("load", function () {
    navigator.serviceWorker.register("./sw.js").catch(function () {
      /* No worker: the site still works with the normal browser cache. */
    });
  });
})();

if (typeof window !== "undefined" && window.PolyTrackLoadTiming) window.PolyTrackLoadTiming.scriptEnd("sw-register.js");
