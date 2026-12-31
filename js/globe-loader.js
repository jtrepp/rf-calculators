/* Lazy-load the vendored Three.js bundle and the shared Earth view. */
(function (root) {
  var pending = null;

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var existing = document.querySelector('script[src="' + src + '"]');
      if (existing) {
        if (existing.dataset.loaded === "1") { resolve(); return; }
        existing.addEventListener("load", function () { resolve(); });
        existing.addEventListener("error", reject);
        return;
      }
      var script = document.createElement("script");
      script.src = src;
      script.async = false;
      script.onload = function () { script.dataset.loaded = "1"; resolve(); };
      script.onerror = reject;
      document.head.appendChild(script);
    });
  }

  function load() {
    if (root.RFEarth && root.RFGlobe && root.THREE) return Promise.resolve();
    if (pending) return pending;
    pending = Promise.resolve()
      .then(function () { return root.RF_LAND ? null : loadScript("js/land.js"); })
      .then(function () { return root.THREE ? null : loadScript("vendor/three-bundle.min.js"); })
      .then(function () { return root.RFGlobe ? null : loadScript("js/globe.js"); })
      .then(function () { return root.RFEarth ? null : loadScript("js/earth-view.js"); });
    return pending;
  }

  function whenVisible(el, fn) {
    if (!el) return;
    if (!("IntersectionObserver" in window)) { fn(); return; }
    var io = new IntersectionObserver(function (entries) {
      if (!entries[0].isIntersecting) return;
      io.disconnect();
      fn();
    }, { rootMargin: "240px" });
    io.observe(el);
  }

  root.RFGlobeLoader = { load: load, whenVisible: whenVisible };
})(window);
