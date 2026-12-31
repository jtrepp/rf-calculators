/* Page adapters: drive the shared Earth view from pass-planner and Doppler state. */
(function (root) {
  var passView = null, dopplerView = null;
  var dopplerClock = { t: 0, playing: false, last: null, raf: 0 };

  function $(id) { return document.getElementById(id); }

  function passPlannerState() {
    if (!root.PS || !root.O || !root.RF) return null;
    var S = {
      h: parseFloat($("h").value),
      inc: parseFloat($("inc").value),
      raan: parseFloat($("raan").value),
      u0: parseFloat($("u0").value),
      lat: parseFloat($("lat").value),
      lon: parseFloat($("lon").value),
      mask: parseFloat($("mask").value)
    };
    if (root.RFUnits) {
      S.h = RFUnits.canonical("h");
    }
    if (![S.h, S.inc, S.raan, S.u0, S.lat, S.lon, S.mask].every(isFinite)) return null;
    var t = 0, el = null, az = null, range = null;
    if (root.PS.length) {
      var p = root.PS[root.SEL] || root.PS[0];
      t = p.aos + (root.passClock ? root.passClock.t : 0);
      var look = root.look(root.O, root.sat(root.O, t), t);
      el = look.el * 180 / Math.PI;
      az = look.az * 180 / Math.PI;
      range = look.d;
    } else {
      var look0 = root.look(root.O, root.sat(root.O, 0), 0);
      el = look0.el * 180 / Math.PI;
      az = look0.az * 180 / Math.PI;
      range = look0.d;
    }
    var gmst = RF.gmstRad(t);
    var satEcef = RF.circularOrbitEcef(RF.RE + S.h, S.inc * Math.PI / 180, S.raan * Math.PI / 180,
      S.u0 * Math.PI / 180 + Math.sqrt(RF.MU / Math.pow(RF.RE + S.h, 3)) * t, gmst);
    return {
      lat: S.lat, lon: S.lon, h: S.h, maskDeg: S.mask, inc: S.inc, raan: S.raan,
      satEcef: satEcef,
      orbitEcef: RF.sampleOrbitTrackEcef({ hKm: S.h, incDeg: S.inc, raanDeg: S.raan, tSec: t, samples: 180 }),
      el: el, az: az, range: range, satName: "Satellite", t: t
    };
  }

  function dopplerState() {
    var pack = root.RFDopplerState;
    if (!pack || !pack.pass || !pack.S) return null;
    var S = pack.S, pass = pack.pass;
    var tRel = dopplerClock.t;
    var tAbs = pass.tPeak + tRel;
    var a = RF.RE + S.h;
    var n = Math.sqrt(RF.MU / (a * a * a));
    var u = pass.u0Deg * Math.PI / 180 + n * tAbs;
    var gmst = pass.earthRotation === false ? 0 : RF.gmstRad(tAbs);
    var satEcef = RF.circularOrbitEcef(a, S.inc * Math.PI / 180, pass.raanDeg * Math.PI / 180, u, gmst);
    var look = RF.lookFromSite(S.lat, 0, satEcef);
    return {
      lat: S.lat, lon: 0, h: S.h, maskDeg: S.mask, inc: S.inc, raan: pass.raanDeg,
      satEcef: satEcef,
      orbitEcef: RF.sampleOrbitTrackEcef({
        hKm: S.h, incDeg: S.inc, raanDeg: pass.raanDeg, gmstRad: gmst, samples: 180
      }),
      el: look.el, az: look.az, range: look.range, satName: "Satellite", t: tRel
    };
  }

  function writeDopplerRead(state) {
    var read = $("dopplerScrubRead");
    if (!read || !state) return;
    read.textContent = "t = " + Math.round(dopplerClock.t) + " s    el " + state.el.toFixed(1) +
      "°    az " + (state.az == null ? "—" : state.az.toFixed(1) + "°") +
      "    range " + state.range.toFixed(0) + " km";
  }

  function syncPassControls() {
    if (!root.PS || !root.PS.length) return;
    var span = Math.max(1, root.PS[root.SEL] ? root.PS[root.SEL].dur : 1);
    var t = root.passClock ? root.passClock.t : 0;
    var playing = !!(root.passClock && root.passClock.playing);
    if ($("passGlobeScrub")) {
      $("passGlobeScrub").max = String(Math.round(span));
      $("passGlobeScrub").value = String(Math.round(t));
    }
    if ($("passGlobeScrubRead") && $("passScrubRead")) {
      $("passGlobeScrubRead").textContent = $("passScrubRead").textContent;
    }
    if ($("passGlobePlay")) $("passGlobePlay").textContent = playing ? "Pause" : "Play";
    if ($("passGlobeSpeed") && $("passSpeed")) $("passGlobeSpeed").value = $("passSpeed").value;
  }

  function syncPass() {
    syncPassControls();
    if (!passView) return;
    var state = passPlannerState();
    if (state) passView.updateScenario(state);
  }

  function syncDoppler(fromSlider) {
    if (!dopplerView) return;
    var pack = root.RFDopplerState;
    if (!pack || !pack.pass) return;
    var scrub = $("dopplerScrub");
    if (scrub) {
      scrub.min = String(Math.round(pack.pass.aos));
      scrub.max = String(Math.round(pack.pass.los));
      if (fromSlider !== false) {
        if (+scrub.value < pack.pass.aos || +scrub.value > pack.pass.los) scrub.value = "0";
        dopplerClock.t = Math.max(pack.pass.aos, Math.min(pack.pass.los, +scrub.value));
      } else scrub.value = String(Math.round(dopplerClock.t));
    }
    var state = dopplerState();
    if (state) {
      dopplerView.updateScenario(state);
      writeDopplerRead(state);
    }
  }

  function dopplerTick(ts) {
    var pack = root.RFDopplerState;
    if (dopplerClock.playing && pack && pack.pass) {
      if (dopplerClock.last == null) dopplerClock.last = ts;
      var dt = Math.min(0.1, (ts - dopplerClock.last) / 1000);
      dopplerClock.last = ts;
      var speed = $("dopplerSpeed") ? +$("dopplerSpeed").value : 8;
      dopplerClock.t += dt * speed;
      if (dopplerClock.t > pack.pass.los) dopplerClock.t = pack.pass.aos;
      syncDoppler(false);
    } else dopplerClock.last = ts;
    dopplerClock.raf = requestAnimationFrame(dopplerTick);
  }

  function mountPanel(canvasId, hudId, resetId, fallbackId) {
    var canvas = $(canvasId), hud = $(hudId);
    if (!canvas || !hud || !root.RFEarth) return null;
    var view = null;
    try { view = RFEarth.mount(canvas, hud); }
    catch (err) { view = null; }
    var fallback = $(fallbackId);
    if (!view) {
      hud.textContent = "The Earth view could not start. The calculator numbers still update.";
      if (fallback) fallback.hidden = false;
      return null;
    }
    if (view.fallback && fallback) {
      fallback.hidden = false;
      fallback.textContent = "WebGL is unavailable. A 2D Earth view is shown. Drag to rotate and use the slider to move through the pass.";
    }
    if ($(resetId)) $(resetId).addEventListener("click", view.reset);
    return view;
  }

  function attachPassPlanner() {
    var panel = $("passGlobePanel");
    if (!panel || !root.RFGlobeLoader) return;
    RFGlobeLoader.whenVisible(panel, function () {
      RFGlobeLoader.load().then(function () {
        passView = mountPanel("passGlobe", "passGlobeHud", "passGlobeReset", "passGlobeFallback");
        var reduced = matchMedia("(prefers-reduced-motion: reduce)");
        if ($("passGlobePlay")) {
          $("passGlobePlay").hidden = reduced.matches;
          $("passGlobePlay").addEventListener("click", function () {
            if ($("passPlay")) $("passPlay").click();
            syncPassControls();
          });
        }
        if ($("passGlobeScrub")) $("passGlobeScrub").addEventListener("input", function () {
          if ($("passScrub")) $("passScrub").value = this.value;
          if (root.passClock) root.passClock.playing = false;
          if ($("passPlay")) $("passPlay").textContent = "Play";
          if (typeof root.scrubPass === "function") root.scrubPass();
          else syncPass();
        });
        if ($("passGlobeSpeed")) $("passGlobeSpeed").addEventListener("input", function () {
          if ($("passSpeed")) $("passSpeed").value = this.value;
        });
        if ($("passPlay")) $("passPlay").addEventListener("click", function () { syncPassControls(); });
        if ($("passScrub")) $("passScrub").addEventListener("input", syncPassControls);
        if ($("passSpeed")) $("passSpeed").addEventListener("input", syncPassControls);
        if ($("sel")) $("sel").addEventListener("change", function () { syncPassControls(); });
        reduced.addEventListener("change", function () {
          if ($("passGlobePlay")) $("passGlobePlay").hidden = reduced.matches;
          if (reduced.matches && root.passClock) {
            root.passClock.playing = false;
            if ($("passPlay")) $("passPlay").textContent = "Play";
            syncPassControls();
          }
        });
        syncPass();
      }).catch(function () {
        var hud = $("passGlobeHud");
        if (hud) hud.textContent = "The Earth view could not load. The pass list and charts still calculate.";
      });
    });
  }

  function attachDoppler() {
    var panel = $("dopplerGlobePanel");
    if (!panel || !root.RFGlobeLoader) return;
    RFGlobeLoader.whenVisible(panel, function () {
      RFGlobeLoader.load().then(function () {
        dopplerView = mountPanel("dopplerGlobe", "dopplerGlobeHud", "dopplerGlobeReset", "dopplerGlobeFallback");
        var reduced = matchMedia("(prefers-reduced-motion: reduce)");
        if ($("dopplerPlay")) {
          $("dopplerPlay").hidden = reduced.matches;
          $("dopplerPlay").addEventListener("click", function () {
            dopplerClock.playing = !dopplerClock.playing;
            dopplerClock.last = null;
            this.textContent = dopplerClock.playing ? "Pause" : "Play";
          });
        }
        if ($("dopplerScrub")) $("dopplerScrub").addEventListener("input", function () {
          dopplerClock.t = +this.value;
          dopplerClock.playing = false;
          if ($("dopplerPlay")) $("dopplerPlay").textContent = "Play";
          syncDoppler();
        });
        reduced.addEventListener("change", function () {
          if ($("dopplerPlay")) $("dopplerPlay").hidden = reduced.matches;
          if (reduced.matches) {
            dopplerClock.playing = false;
            if ($("dopplerPlay")) $("dopplerPlay").textContent = "Play";
          }
        });
        syncDoppler();
        if (!dopplerClock.raf) dopplerClock.raf = requestAnimationFrame(dopplerTick);
      }).catch(function () {
        var hud = $("dopplerGlobeHud");
        if (hud) hud.textContent = "The Earth view could not load. The Doppler numbers still calculate.";
      });
    });
  }

  root.RFOrbitGlobe = {
    attachPassPlanner: attachPassPlanner,
    attachDoppler: attachDoppler,
    syncPass: syncPass,
    syncDoppler: syncDoppler
  };

  if ($("passGlobePanel")) attachPassPlanner();
  if ($("dopplerGlobePanel")) attachDoppler();
})(window);
