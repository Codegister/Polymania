/* Browser-side pause/resume wrapper for the repeatable performance benchmark.
 * Loaded with page.addInitScript before the game scripts. It lets the benchmark
 * stop the render loop, run one frame at a frozen clock, take a screenshot, and
 * resume, so weather particles and clouds line up between before and after. */
(function () {
  var origRaf = window.requestAnimationFrame.bind(window);
  window.__rafPause = false;
  window.__rafQ = [];
  window.__rafCount = 0;
  window.requestAnimationFrame = function (cb) {
    if (window.__rafPause) { window.__rafQ.push(cb); return 1; }
    return origRaf(function (ts) { window.__rafCount++; cb(ts); });
  };
  window.__resumeOne = function () {
    var q = window.__rafQ.splice(0);
    window.__rafPause = true;
    for (var i = 0; i < q.length; i++) {
      (function (cb) {
        origRaf(function (ts) { window.__rafCount++; cb(ts); });
      })(q[i]);
    }
    return q.length;
  };
  window.__resumeAll = function () {
    var q = window.__rafQ.splice(0);
    window.__rafPause = false;
    for (var i = 0; i < q.length; i++) {
      (function (cb) {
        origRaf(function (ts) { window.__rafCount++; cb(ts); });
      })(q[i]);
    }
    return q.length;
  };
})();
