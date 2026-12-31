/* Shared interactive Earth view. Geometry is in Earth radii.
   Link-budget pages call update(); pass planner and Doppler call updateScenario(). */
(function (root) {
  var rad = Math.PI / 180;

  function worldOf(p) {
    return root.RFGlobe.world(p);
  }

  function shortenToward(site, point, limit) {
    var link = point.clone().sub(site);
    if (link.length() <= limit) return point.clone();
    return site.clone().add(link.clampLength(0, limit));
  }

  function distEcef(a, b) {
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  }

  function raanNearSatellite(satEcef, hKm, incDeg, tSec) {
    var best = 0, bestD = Infinity, raan, track, i, d;
    var gmst = RF.gmstRad(tSec || 0);
    for (raan = -180; raan < 180; raan += 4) {
      track = RF.sampleOrbitTrackEcef({ hKm: hKm, incDeg: incDeg, raanDeg: raan, gmstRad: gmst, samples: 72 });
      for (i = 0; i < track.length; i++) {
        d = distEcef(satEcef, track[i]);
        if (d < bestD) { bestD = d; best = raan; }
      }
    }
    return best;
  }

  function sampleGeoArcEcef(hKm, samples) {
    var n = samples == null ? 180 : samples;
    var pts = [], i;
    for (i = 0; i <= n; i++) pts.push(RF.ecef(0, 360 * i / n, RF.RE + hKm));
    return pts;
  }

  function linkOrbitEcef(s, satEcef, tSec) {
    if (s.mode === "geo" || s.h > 8000) return sampleGeoArcEcef(s.mode === "geo" ? RF.GEO_H : s.h, 180);
    var raan = s.followOrbit ? s.raan : raanNearSatellite(satEcef, s.h, s.inc, tSec);
    return RF.sampleOrbitTrackEcef({
      hKm: s.h, incDeg: s.inc, raanDeg: raan, tSec: tSec || 0, samples: 180
    });
  }

  function displayOrbit(orbitEcef, satTrue, satDraw, high) {
    var pts = (orbitEcef || []).map(worldOf);
    if (!high || !satTrue || !satDraw) return pts;
    var scale = satDraw.length() / Math.max(1e-6, satTrue.length());
    return pts.map(function (v) { return v.clone().multiplyScalar(scale); });
  }

  function beamFromGain(origin, target, gainDbi, fGHz, samples) {
    if (!origin || !target || !isFinite(gainDbi) || !(fGHz > 0) || !root.RF || !RF.antennaBeamFootprint) return null;
    var beam = RF.antennaBeamFootprint({
      originEcef: origin, targetEcef: target, gainDbi: gainDbi, fGHz: fGHz, samples: samples || 72
    });
    return beam && beam.ok ? beam : null;
  }

  function beamWorld(beam) {
    if (!beam) return null;
    return {
      kind: beam.kind,
      hpbwDeg: beam.hpbwDeg,
      halfAngleDeg: beam.halfAngleDeg,
      diameterM: beam.diameterM,
      origin: worldOf(beam.origin),
      target: worldOf(beam.target),
      boresightHit: beam.boresightHit ? worldOf(beam.boresightHit) : null,
      rim: beam.rim.map(function (p) { return { p: worldOf(p.ecef), onEarth: p.onEarth }; })
    };
  }

  /* GEO links are shortened for display. Keep Earth hits on the true
     footprint, and draw miss rays and the receive cone to the displayed antenna. */
  function displayBeam(beam, originDraw, targetDraw, shorten) {
    if (!beam || !shorten || !originDraw || !targetDraw) return beam;
    var origin = originDraw.clone();
    var target = targetDraw.clone();
    var axis = target.clone().sub(origin);
    var len = axis.length();
    var helper, u, v, half, n, rim;
    if (!(len > 1e-6)) return beam;
    axis.multiplyScalar(1 / len);
    helper = Math.abs(axis.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
    u = helper.clone().cross(axis);
    if (u.lengthSq() < 1e-12) return beam;
    u.normalize();
    v = axis.clone().cross(u);
    half = beam.halfAngleDeg * rad;
    n = Math.max(1, beam.rim.length - 1);
    rim = beam.rim.map(function (item, i) {
      var phi, dir;
      if (item.onEarth) return { p: item.p, onEarth: true };
      phi = 2 * Math.PI * i / n;
      dir = axis.clone().multiplyScalar(Math.cos(half))
        .addScaledVector(u, Math.sin(half) * Math.cos(phi))
        .addScaledVector(v, Math.sin(half) * Math.sin(phi));
      return { p: origin.clone().addScaledVector(dir, len), onEarth: false };
    });
    return {
      kind: beam.kind,
      hpbwDeg: beam.hpbwDeg,
      halfAngleDeg: beam.halfAngleDeg,
      diameterM: beam.diameterM,
      origin: origin,
      target: target,
      boresightHit: beam.boresightHit,
      rim: rim
    };
  }

  function siteSatEcef(s, time) {
    var RE = RF.RE, rad = Math.PI / 180, pos;
    if (s.followOrbit) {
      var a = RE + s.h;
      pos = RF.circularOrbitEcef(a, s.inc * rad, s.raan * rad, s.u0 * rad + time * Math.sqrt(RF.MU / (a * a * a)), RF.gmstRad(time));
    } else if (s.mode === "geo") pos = RF.ecef(0, s.satLon, RE + RF.GEO_H);
    else {
      var dest = s.mode === "leo" ? RF.destinationLatLon(s.lat, s.lon, 0, s.psi) :
        RF.destinationLatLon(s.lat, s.lon, s.lat >= 0 ? 180 : 0, RF.centralAngleFromEl(s.h, s.el));
      pos = RF.ecef(dest.lat, dest.lon, RE + s.h);
    }
    return { site: RF.ecef(s.lat, s.lon, RE), sat: pos };
  }

  function mountFallback(canvas, hud) {
    var host = canvas.parentNode;
    var view = document.createElement("canvas");
    view.className = canvas.className;
    view.id = canvas.id;
    view.setAttribute("aria-label", canvas.getAttribute("aria-label") || "2D Earth view");
    canvas.replaceWith(view);
    var g = view.getContext("2d");
    if (!g) return null;
    var yaw = 0.7, pitch = 0.35, zoom = 1, drag = null, userOriented = false;
    var homeYaw = yaw, homePitch = pitch, returning = false, returnRaf = 0, dragged = false;
    var w, h, scene = null, visible = true, raf, playing = false, time = 0, speed = 20, last;
    var motion = matchMedia("(prefers-reduced-motion: reduce)");
    var DRAG_RAD_PER_PX = 0.0035;
    if (hud) hud.textContent = "WebGL is unavailable. Showing a 2D Earth view. The calculator numbers still update.";

    function resize() {
      var size = root.RFGlobe && RFGlobe.canvasSize ? RFGlobe.canvasSize(view) : { w: view.clientWidth, h: view.clientHeight, ok: view.clientWidth > 2 && view.clientHeight > 2 };
      if (!size.ok) return;
      w = size.w; h = size.h;
      var ratio = Math.min(2, devicePixelRatio || 1);
      view.width = Math.max(1, Math.round(w * ratio));
      view.height = Math.max(1, Math.round(h * ratio));
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
    }

    function project(p) {
      var cy = Math.cos(yaw), sy = Math.sin(yaw);
      var cp = Math.cos(pitch), sp = Math.sin(pitch);
      var x1 = p.x * cy + p.z * sy;
      var z1 = -p.x * sy + p.z * cy;
      var y2 = p.y * cp - z1 * sp;
      var z2 = p.y * sp + z1 * cp;
      var scale = zoom * Math.min(w, h) * 0.36;
      return { x: w / 2 + x1 * scale, y: h / 2 - y2 * scale, z: z2, r: Math.hypot(p.x, p.y, p.z) };
    }

    function visiblePoint(p) {
      var q = project(p);
      if (q.r <= 1.001) return q.z >= -0.02;
      return q.z >= -Math.sqrt(Math.max(0, q.r * q.r - 1));
    }

    function path(points, color, width) {
      if (!points || !points.length) return;
      g.beginPath();
      var pen = false;
      points.forEach(function (p) {
        if (!visiblePoint(p)) { pen = false; return; }
        var q = project(p);
        if (pen) g.lineTo(q.x, q.y); else g.moveTo(q.x, q.y);
        pen = true;
      });
      g.strokeStyle = color; g.lineWidth = width; g.stroke();
    }

    var placed = [];
    function occupy(p, rx, ry) {
      placed.push({ x: p.x - rx, y: p.y - ry, w: rx * 2, h: (ry || rx) * 2, marker: true });
    }
    function boxOverlap(ax, ay, aw, ah, b) {
      var ox = Math.min(ax + aw, b.x + b.w) - Math.max(ax, b.x);
      var oy = Math.min(ay + ah, b.y + (b.h || 24)) - Math.max(ay, b.y);
      return ox > 0 && oy > 0 ? ox * oy : 0;
    }
    function labelNear(p, text, color, prefer) {
      var q = p.x != null && p.z == null && p.y != null && p.r == null ? p : project(p);
      if (q.x < -20 || q.x > w + 20 || q.y < -20 || q.y > h + 20) return;
      g.font = "600 " + (w < 600 ? 13 : 15) + "px Helvetica, Arial, sans-serif";
      var width = g.measureText(text).width + 16;
      var height = 24;
      var offsets = (prefer || []).concat([
        [0, -22], [0, 22], [28, -16], [-28, -16], [28, 18], [-28, 18],
        [0, -40], [0, 40], [48, -20], [-48, -20], [48, 22], [-48, 22], [56, 0], [-56, 0]
      ]);
      var chosen = null, i, x, y, score, markerHit, best = null, bestScore = Infinity;
      function scoreAt(bx, by) {
        var total = 0, markers = 0;
        placed.forEach(function (b) {
          var hit = boxOverlap(bx, by, width, height, b);
          total += hit;
          if (b.marker) markers += hit;
        });
        return { total: total, markers: markers };
      }
      for (i = 0; i < offsets.length; i++) {
        x = q.x + offsets[i][0] - width / 2;
        y = q.y + offsets[i][1] - height / 2;
        if (x < 6 || y < 6 || x + width > w - 6 || y + height > h - 6) continue;
        score = scoreAt(x, y);
        if (score.total === 0) { chosen = { x: x, y: y }; break; }
        if (score.markers === 0 && score.total < bestScore) {
          bestScore = score.total;
          best = { x: x, y: y };
        }
      }
      if (!chosen) chosen = best;
      if (!chosen) {
        for (i = 0; i < offsets.length; i++) {
          x = Math.max(6, Math.min(w - width - 6, q.x + offsets[i][0] - width / 2));
          y = Math.max(6, Math.min(h - height - 6, q.y + offsets[i][1] - height / 2));
          score = scoreAt(x, y);
          markerHit = score.markers * 8 + score.total;
          if (markerHit < bestScore) { bestScore = markerHit; best = { x: x, y: y }; }
        }
        chosen = best || {
          x: Math.max(6, Math.min(w - width - 6, q.x - width / 2)),
          y: Math.max(6, Math.min(h - height - 6, q.y - 28))
        };
      }
      placed.push({ x: chosen.x, y: chosen.y, w: width, h: height });
      g.fillStyle = "#071327ec";
      g.fillRect(chosen.x, chosen.y, width, height);
      g.fillStyle = color; g.textBaseline = "middle"; g.fillText(text, chosen.x + 8, chosen.y + 12);
    }

    function orientToScene() {
      if (!scene || !scene.site) return;
      var p = scene.site;
      homeYaw = Math.atan2(-p.x, p.z);
      homePitch = 0.38;
      if (userOriented) return;
      yaw = homeYaw;
      pitch = homePitch;
    }

    function shortestYaw(from, to) {
      var d = to - from;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      return d;
    }

    function applyHome2d() {
      yaw = homeYaw;
      pitch = homePitch;
      userOriented = false;
      returning = false;
    }

    function returnToDefault2d() {
      cancelAnimationFrame(returnRaf);
      if (motion.matches) {
        applyHome2d();
        draw();
        return;
      }
      returning = true;
      var start = performance.now();
      var fromYaw = yaw, fromPitch = pitch;
      var dyaw = shortestYaw(fromYaw, homeYaw);
      function step(now) {
        var t = Math.min(1, (now - start) / 420);
        var e = 1 - Math.pow(1 - t, 3);
        yaw = fromYaw + dyaw * e;
        pitch = fromPitch + (homePitch - fromPitch) * e;
        draw();
        if (t < 1) returnRaf = requestAnimationFrame(step);
        else applyHome2d();
      }
      returnRaf = requestAnimationFrame(step);
    }

    function draw() {
      if (!visible || document.hidden) return;
      resize();
      if (!(w > 2 && h > 2)) return;
      placed = [];
      g.clearRect(0, 0, w, h);
      g.fillStyle = "#071018";
      g.fillRect(0, 0, w, h);
      var scale = zoom * Math.min(w, h) * 0.36;
      var grd = g.createRadialGradient(w / 2 - scale * 0.25, h / 2 - scale * 0.2, scale * 0.1, w / 2, h / 2, scale);
      grd.addColorStop(0, "#2a7aa0");
      grd.addColorStop(1, "#123b74");
      g.beginPath(); g.arc(w / 2, h / 2, scale, 0, Math.PI * 2); g.fillStyle = grd; g.fill();
      g.strokeStyle = "#7dd7e5"; g.lineWidth = 1.2; g.stroke();
      if (!scene) return;
      if (scene.terminator) {
        g.setLineDash([5, 4]);
        path(scene.terminator, "#f3e2a0", 1.3);
        g.setLineDash([]);
      }
      path(scene.orbit, "#7dd8ff", 1.5);
      if (scene.txBeam) drawBeam2d(scene.txBeam, "#e879f9", "Tx −3 dB");
      if (scene.rxBeam) drawBeam2d(scene.rxBeam, "#c4b5fd", "Rx −3 dB");
      if (scene.maskRim) {
        g.beginPath();
        var started = false;
        scene.maskRim.forEach(function (p) {
          if (!visiblePoint(scene.site) || !visiblePoint(p)) return;
          var a = project(scene.site), b = project(p);
          if (!started) { g.moveTo(a.x, a.y); started = true; }
          g.lineTo(b.x, b.y);
        });
        if (started) {
          var a0 = project(scene.site);
          g.lineTo(a0.x, a0.y);
          g.fillStyle = "#ffc44633"; g.fill();
        }
        path(scene.maskRim, "#ffcf60", 1.6);
      }
      if (scene.site && scene.sat && visiblePoint(scene.site) && visiblePoint(scene.satDraw || scene.sat)) {
        var a = project(scene.site), b = project(scene.satDraw || scene.sat);
        g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y);
        g.strokeStyle = "#e5f9ff"; g.lineWidth = 2; g.stroke();
      }
      if (scene.site && visiblePoint(scene.site)) {
        var s = project(scene.site);
        g.beginPath(); g.arc(s.x, s.y, 5, 0, Math.PI * 2); g.fillStyle = "#fff"; g.fill();
        g.strokeStyle = "#ffcf60"; g.lineWidth = 1.6; g.stroke();
        occupy(s, 10, 10);
      }
      if (scene.sat && visiblePoint(scene.satDraw || scene.sat)) {
        var satP = scene.satDraw || scene.sat;
        var t = project(satP);
        g.fillStyle = "#edfaff"; g.fillRect(t.x - 5, t.y - 5, 10, 10);
        occupy(t, 12, 12);
      }
      if (scene.site && visiblePoint(scene.site)) {
        labelNear(scene.site, "Station", "#ffcf60", [[0, 18], [0, -18], [24, 14], [-24, 14], [24, -14], [-24, -14]]);
      }
      if (scene.sat && visiblePoint(scene.satDraw || scene.sat)) {
        labelNear(scene.satDraw || scene.sat, scene.satName || "Satellite", "#92e2ff", [[0, -18], [22, -14], [-22, -14], [0, 18], [26, 8], [-26, 8]]);
      }
      if (scene.txBeam && scene.site && scene.sat) {
        labelNear(scene.satDraw || scene.sat, "Boresight", "#f0abfc", [[0, 22], [24, 16], [-24, 16], [0, -28]]);
      }
    }

    function drawBeam2d(beam, color, label) {
      if (!beam || !beam.rim) return;
      var origin = beam.origin;
      g.beginPath();
      var started = false;
      beam.rim.forEach(function (item) {
        if (!visiblePoint(item.p)) return;
        var q = project(item.p);
        if (!started) { g.moveTo(q.x, q.y); started = true; }
        else g.lineTo(q.x, q.y);
      });
      g.strokeStyle = color; g.lineWidth = 1.8; g.stroke();
      if (beam.kind !== "ground" && origin && visiblePoint(origin)) {
        var o = project(origin);
        beam.rim.forEach(function (item, i) {
          if (i % 12 || !visiblePoint(item.p)) return;
          var q = project(item.p);
          g.beginPath(); g.moveTo(o.x, o.y); g.lineTo(q.x, q.y);
          g.strokeStyle = color; g.lineWidth = 1; g.stroke();
        });
      }
      var mark = beam.rim.filter(function (item) { return visiblePoint(item.p); })[0];
      if (mark) labelNear(mark.p, label, color, [[0, -20], [22, -14], [-22, -14], [0, 20]]);
    }

    function sceneFromLink(s) {
      var RE = RF.RE;
      var site = worldOf(RF.ecef(s.lat, s.lon, RE));
      var pos;
      if (s.followOrbit) {
        var a = RE + s.h;
        pos = RF.circularOrbitEcef(a, s.inc * rad, s.raan * rad, s.u0 * rad + time * Math.sqrt(RF.MU / (a * a * a)), RF.gmstRad(time));
      } else if (s.mode === "geo") pos = RF.ecef(0, s.satLon, RE + RF.GEO_H);
      else {
        var dest = s.mode === "leo" ? RF.destinationLatLon(s.lat, s.lon, 0, s.psi) :
          RF.destinationLatLon(s.lat, s.lon, s.lat >= 0 ? 180 : 0, RF.centralAngleFromEl(s.h, s.el));
        pos = RF.ecef(dest.lat, dest.lon, RE + s.h);
      }
      var sat = worldOf(pos);
      var look = RF.lookFromSite(s.lat, s.lon, pos);
      var cone = RF.elevationMaskCone({ latDeg: s.lat, lonDeg: s.lon, maskDeg: s.elMin, hKm: s.h, samples: 64 });
      var satDraw = sat;
      var maskRim = cone.rim.map(worldOf);
      if (s.h > 8000) {
        satDraw = shortenToward(site, sat, 1.8);
        maskRim = maskRim.map(function (v) { return shortenToward(site, v, 0.55); });
      }
      var orbit = displayOrbit(linkOrbitEcef(s, pos, time), sat, satDraw, s.h > 8000);
      var ends = siteSatEcef(s, time);
      var sun = RF.sunEcef ? RF.sunEcef() : null;
      return {
        site: site, sat: sat, satDraw: satDraw, orbit: orbit,
        maskRim: maskRim,
        terminator: sun ? RF.terminatorEcef({ sunEcef: sun.ecef, samples: 72 }).map(worldOf) : null,
        txBeam: displayBeam(beamWorld(beamFromGain(ends.sat, ends.site, s.txGainDbi, s.fGHz, 64)), satDraw, site, s.h > 8000),
        rxBeam: displayBeam(beamWorld(beamFromGain(ends.site, ends.sat, s.rxGainDbi, s.fGHz, 48)), site, satDraw, s.h > 8000),
        satName: s.mode === "geo" ? "GEO" : s.mode === "leo" ? "LEO" : "Satellite",
        el: s.followOrbit ? look.el : s.hudEl,
        az: s.followOrbit ? look.az : (s.hudAz == null ? look.az : s.hudAz),
        azAssumed: !s.followOrbit && !!s.azAssumed,
        range: s.followOrbit ? look.range : s.hudRange,
        txHpbw: s.txGainDbi != null ? RF.equivalentHpbwDeg(s.txGainDbi, s.fGHz) : null,
        txDiameterM: s.txGainDbi != null ? RF.equivalentDiameterFromGainM(s.txGainDbi, s.fGHz) : null
      };
    }

    function sceneFromScenario(s) {
      var cone = RF.elevationMaskCone({ latDeg: s.lat, lonDeg: s.lon, maskDeg: s.maskDeg, hKm: s.h, samples: 64 });
      var sun = RF.sunEcef ? RF.sunEcef() : null;
      return {
        site: worldOf(RF.ecef(s.lat, s.lon, RF.RE)),
        sat: worldOf(s.satEcef),
        satDraw: worldOf(s.satEcef),
        orbit: (s.orbitEcef || []).map(worldOf),
        maskRim: cone.rim.map(worldOf),
        terminator: sun ? RF.terminatorEcef({ sunEcef: sun.ecef, samples: 72 }).map(worldOf) : null,
        satName: s.satName || "Satellite",
        el: s.el, az: s.az, range: s.range
      };
    }

    function writeHud() {
      if (!hud || !scene) return;
      hud.innerHTML = "<span>Elevation <b>" + (isFinite(scene.el) ? scene.el.toFixed(2) + "°" : "—") +
        "</b></span> <span>Azimuth <b>" + (scene.az == null || !isFinite(scene.az) ? "—" : (scene.azAssumed ? "assumed " : "") + scene.az.toFixed(1) + "°") +
        "</b></span> <span>Slant range <b>" + (isFinite(scene.range) ? scene.range.toFixed(2) + " km" : "—") +
        "</b></span> <span>" + (scene.txHpbw != null
          ? "Tx −3 dB " + scene.txHpbw.toFixed(2) + "° · D " + scene.txDiameterM.toFixed(2) + " m · mask cone"
          : "Mask cone and slant range") + "</span>";
    }

    view.style.touchAction = "none";
    view.style.cursor = "grab";
    view.addEventListener("pointerdown", function (e) {
      cancelAnimationFrame(returnRaf);
      returning = false;
      dragged = false;
      drag = { x: e.clientX, y: e.clientY, yaw: yaw, pitch: pitch };
      view.setPointerCapture(e.pointerId);
    });
    view.addEventListener("pointermove", function (e) {
      if (!drag) return;
      dragged = true;
      userOriented = true;
      yaw = drag.yaw + (e.clientX - drag.x) * DRAG_RAD_PER_PX;
      pitch = Math.max(-1.2, Math.min(1.2, drag.pitch + (e.clientY - drag.y) * DRAG_RAD_PER_PX));
      draw();
    });
    view.addEventListener("pointerup", function () {
      drag = null;
      if (dragged) returnToDefault2d();
    });
    view.addEventListener("pointercancel", function () {
      drag = null;
      if (dragged) returnToDefault2d();
    });
    view.addEventListener("wheel", function (e) {
      e.preventDefault();
      zoom = Math.max(0.55, Math.min(2.8, zoom * (e.deltaY > 0 ? 0.92 : 1.08)));
      draw();
    }, { passive: false });

    function tick(ts) {
      if (last != null && ts - last < 32) { raf = requestAnimationFrame(tick); return; }
      if (last != null) time += Math.min(0.1, (ts - last) / 1000) * speed;
      last = ts;
      if (api.onTick) api.onTick(time);
      if (playing) raf = requestAnimationFrame(tick);
    }
    function sync() {
      cancelAnimationFrame(raf);
      last = null;
      if (!visible || document.hidden) return;
      draw();
      if (playing && !motion.matches) raf = requestAnimationFrame(tick);
    }
    if ("IntersectionObserver" in window) new IntersectionObserver(function (entries) {
      visible = entries[0].isIntersecting;
      if (visible) resize();
      sync();
    }).observe(view);
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("resize", function () { draw(); });
    if ("ResizeObserver" in window) new ResizeObserver(function () { draw(); }).observe(view);

    var api = {
      fallback: true,
      update: function (s) { scene = sceneFromLink(s); orientToScene(); writeHud(); draw(); return RF.lookFromSite(s.lat, s.lon, RF.ecef(s.lat, s.lon, RF.RE + s.h)); },
      updateScenario: function (s) { scene = sceneFromScenario(s); orientToScene(); writeHud(); draw(); },
      reset: function () { userOriented = false; zoom = 1; orientToScene(); draw(); },
      resize: function () { draw(); },
      setTime: function (t) { time = t; },
      getTime: function () { return time; },
      play: function (on) { playing = on; sync(); },
      setSpeed: function (v) { speed = v; },
      onTick: null
    };
    resize();
    draw();
    return api;
  }

  function mount3d(canvas, hud) {
    var view = RFGlobe.mount(canvas);
    if (!view) return null;
    var camera = view.camera, g = view.ctx, world = RFGlobe.world;
    var RE = RF.RE, V = THREE.Vector3;
    camera.position.set(0, 0, 32);
    var controls = new THREE.OrbitControls(camera, canvas);
    controls.minDistance = 8;
    controls.maxDistance = 100;
    controls.rotateSpeed = 0.45;
    var home = null, returning = false, returnRaf = 0, dragged = false, pointerDown = false;
    canvas.style.touchAction = "none";
    var w, h, site, sat, satTrue, horizon, elevation, range, footprint, orbit, satName, maskRim;
    var txBeam, rxBeam;
    var state, frameKey, time = 0, speed = 20, playing = false, visible = true, raf, last;
    var scenario = false;
    var motion = matchMedia("(prefers-reduced-motion: reduce)");
    hud.innerHTML = "<span>Elevation <b></b></span> <span>Azimuth <b></b></span> " +
      "<span>Slant range <b></b></span> <span></span>";
    var values = hud.querySelectorAll("b");

    function destination(lat, lon, bearingDeg, centralDeg) {
      return RF.destinationLatLon(lat, lon, bearingDeg, centralDeg);
    }

    function orbitPoint(s, u) {
      return RF.circularOrbitEcef(RE + s.h, s.inc * rad, s.raan * rad, u, RF.gmstRad(time));
    }

    function satellite(s) {
      if (s.followOrbit) {
        var a = RE + s.h;
        return orbitPoint(s, s.u0 * rad + time * Math.sqrt(RF.MU / (a * a * a)));
      }
      if (s.mode === "geo") return RF.ecef(0, s.satLon, RE + RF.GEO_H);
      var pos = s.mode === "leo" ? destination(s.lat, s.lon, 0, s.psi) :
        destination(s.lat, s.lon, s.lat >= 0 ? 180 : 0, RF.centralAngleFromEl(s.h, s.el));
      return RF.ecef(pos.lat, pos.lon, RE + s.h);
    }

    function tangent(v, up) {
      var t = v.clone().projectOnPlane(up);
      if (t.lengthSq() < 1e-12) t = new V(1, 0, 0).cross(up);
      if (t.lengthSq() < 1e-12) t = new V(0, 0, 1).cross(up);
      return t.normalize();
    }

    function fit() {
      if (!(w > 2 && h > 2) || !state || !site) return;
      var low = state.h <= 5000, phone = w < 600;
      var along = horizon;
      if (state.followOrbit) {
        var normal = world(orbitPoint(state, 0)).cross(world(orbitPoint(state, Math.PI / 2)));
        along = normal.cross(site).normalize();
      }
      var eye = along.clone().cross(site).addScaledVector(site, low ? 0.38 : 0.55).normalize();
      var outward = tangent(site, eye);
      var roll = (low ? 90 : phone ? 130 : 41) * rad;
      var right = outward.clone().multiplyScalar(Math.cos(roll)).addScaledVector(along, Math.sin(roll));
      camera.up.copy(eye).cross(right).normalize();
      var radius;
      if (low) {
        var extent = state.followOrbit ? Math.sqrt(Math.pow(1 + state.h / RE, 2) - 1) : sat.distanceTo(site);
        extent = Math.max(extent, sat.distanceTo(site), 0.12);
        var pad = phone ? 52 : 56;
        radius = Math.min(h * 1.48, (w / 2 - pad) / extent, (h / 2 - pad) / (extent * 0.92), h * 0.30 * RE / Math.max(state.h, 200));
        controls.target.copy(site).addScaledVector(camera.up, 0.06 * h / Math.max(radius, 1));
      } else {
        var x = sat.dot(right), y = sat.dot(camera.up);
        var left = Math.min(-1, x), bottom = Math.min(-1, y);
        var width = Math.max(1, x) - left, height = Math.max(1, y) - bottom;
        radius = Math.min((w - 100) / width, (h - (phone ? 90 : 52)) / height);
        controls.target.copy(right).multiplyScalar(left + width / 2).addScaledVector(camera.up, bottom + height / 2);
      }
      if (!(radius > 1)) radius = Math.max(40, Math.min(w, h) * 0.35);
      camera.aspect = w / h;
      camera.fov = 2 * Math.atan(h / (64 * radius)) / rad;
      if (!isFinite(camera.fov) || camera.fov < 1.2) camera.fov = 8;
      if (low && camera.fov > 36) camera.fov = 36;
      camera.position.copy(controls.target).addScaledVector(eye, 32);
      camera.updateProjectionMatrix();
      controls.update();
      if (low) keepInFrame();
      captureHome();
    }

    function captureHome() {
      home = {
        pos: camera.position.clone(),
        up: camera.up.clone(),
        target: controls.target.clone(),
        fov: camera.fov
      };
    }

    function applyHome() {
      if (!home) return;
      camera.position.copy(home.pos);
      camera.up.copy(home.up);
      controls.target.copy(home.target);
      camera.fov = home.fov;
      camera.updateProjectionMatrix();
      controls.update();
      returning = false;
    }

    function returnToDefault3d() {
      if (!home) return;
      cancelAnimationFrame(returnRaf);
      if (motion.matches) {
        applyHome();
        render();
        return;
      }
      returning = true;
      var start = performance.now();
      var fromPos = camera.position.clone();
      var fromUp = camera.up.clone();
      var fromTarget = controls.target.clone();
      var fromFov = camera.fov;
      function step(now) {
        var t = Math.min(1, (now - start) / 420);
        var e = 1 - Math.pow(1 - t, 3);
        camera.position.lerpVectors(fromPos, home.pos, e);
        camera.up.lerpVectors(fromUp, home.up, e).normalize();
        controls.target.lerpVectors(fromTarget, home.target, e);
        camera.fov = fromFov + (home.fov - fromFov) * e;
        camera.lookAt(controls.target);
        camera.updateProjectionMatrix();
        render();
        if (t < 1) returnRaf = requestAnimationFrame(step);
        else applyHome();
      }
      returnRaf = requestAnimationFrame(step);
    }

    function keepInFrame(depth) {
      depth = depth || 0;
      if (!site || !sat || !(w > 2 && h > 2) || depth > 6) return;
      var pad = w < 600 ? 56 : 58;
      var pts = [site, sat], i, p;
      var cx = w / 2, cy = h / 2, scale = 1;
      var minX = w, minY = h, maxX = 0, maxY = 0, n = 0;
      for (i = 0; i < pts.length; i++) {
        p = view.project(pts[i]);
        if (!isFinite(p.x) || !isFinite(p.y)) continue;
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
        scale = Math.max(scale,
          Math.abs(p.x - cx) / Math.max(1, w / 2 - pad),
          Math.abs(p.y - cy) / Math.max(1, h / 2 - pad));
        n++;
      }
      if (!n) return;
      if (minX >= pad && minY >= pad && maxX <= w - pad && maxY <= h - pad) return;
      if (!(scale > 1.01)) scale = 1.08;
      camera.fov = Math.min(36, Math.max(camera.fov * Math.max(scale, 1.12) * 1.04, camera.fov + 1.2));
      if (!isFinite(camera.fov) || camera.fov < 1.2) camera.fov = 8;
      camera.updateProjectionMatrix();
      controls.update();
      if (camera.fov < 35.5) keepInFrame(depth + 1);
    }

    function fitOrbit() {
      var phone = w < 600;
      var up = site.clone().normalize();
      var along = satTrue.clone().sub(site);
      if (along.lengthSq() < 1e-8) along = new V(0, 1, 0);
      along.normalize();
      var side = along.clone().cross(up);
      if (side.lengthSq() < 1e-8) side = new V(1, 0, 0).cross(up);
      side.normalize();
      var eye = up.clone().multiplyScalar(0.42).addScaledVector(side, 0.86).addScaledVector(along, 0.18).normalize();
      camera.up.copy(up).lerp(new V(0, 1, 0), 0.35).normalize();
      controls.target.set(0, 0, 0);
      var worldR = 1 + state.h / RE + 0.12;
      var radius = Math.min((w - (phone ? 36 : 72)) / (2 * worldR), (h - (phone ? 48 : 56)) / (2 * worldR));
      camera.aspect = w / h;
      camera.fov = 2 * Math.atan(h / (64 * radius)) / rad;
      camera.position.copy(eye).multiplyScalar(32);
      camera.updateProjectionMatrix();
      controls.update();
      captureHome();
    }

    function path(points, color, width) {
      if (!points) return;
      g.beginPath();
      var pen = false;
      points.forEach(function (v) {
        if (!view.visible(v)) { pen = false; return; }
        var p = view.project(v);
        if (pen) g.lineTo(p.x, p.y); else g.moveTo(p.x, p.y);
        pen = true;
      });
      g.strokeStyle = color; g.lineWidth = width; g.stroke();
    }

    function line(a, b, color, width) {
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y);
      g.strokeStyle = color; g.lineWidth = width; g.stroke();
    }

    var placed = [];
    function occupy(p, rx, ry) {
      placed.push({ x: p.x - rx, y: p.y - ry, w: rx * 2, h: (ry || rx) * 2, marker: true });
    }
    function boxOverlap(ax, ay, aw, ah, b) {
      var ox = Math.min(ax + aw, b.x + b.w) - Math.max(ax, b.x);
      var oy = Math.min(ay + ah, b.y + (b.h || 28)) - Math.max(ay, b.y);
      return ox > 0 && oy > 0 ? ox * oy : 0;
    }
    function labelNear(p, text, color, prefer) {
      if (!p || p.x < -24 || p.x > w + 24 || p.y < -24 || p.y > h + 24) return;
      g.font = "600 " + (w < 600 ? 13 : 15) + "px Helvetica, Arial, sans-serif";
      var width = g.measureText(text).width + 18;
      var height = 28;
      var offsets = (prefer || []).concat([
        [0, -28], [0, 28], [36, -18], [-36, -18], [36, 20], [-36, 20],
        [0, -48], [0, 48], [56, -22], [-56, -22], [56, 24], [-56, 24],
        [64, 0], [-64, 0], [44, -40], [-44, -40], [44, 40], [-44, 40]
      ]);
      var chosen = null, i, x, y, score, best = null, bestScore = Infinity;
      function scoreAt(bx, by) {
        var total = 0, markers = 0;
        placed.forEach(function (b) {
          var hit = boxOverlap(bx, by, width, height, b);
          total += hit;
          if (b.marker) markers += hit;
        });
        return { total: total, markers: markers };
      }
      for (i = 0; i < offsets.length; i++) {
        x = p.x + offsets[i][0] - width / 2;
        y = p.y + offsets[i][1] - height / 2;
        if (x < 6 || y < 6 || x + width > w - 6 || y + height > h - 6) continue;
        score = scoreAt(x, y);
        if (score.total === 0) { chosen = { x: x, y: y }; break; }
        if (score.markers === 0 && score.total < bestScore) {
          bestScore = score.total;
          best = { x: x, y: y };
        }
      }
      if (!chosen) chosen = best;
      if (!chosen) {
        bestScore = Infinity;
        for (i = 0; i < offsets.length; i++) {
          x = Math.max(6, Math.min(w - width - 6, p.x + offsets[i][0] - width / 2));
          y = Math.max(6, Math.min(h - height - 6, p.y + offsets[i][1] - height / 2));
          score = scoreAt(x, y);
          score = score.markers * 8 + score.total;
          if (score < bestScore) { bestScore = score; best = { x: x, y: y }; }
        }
        chosen = best || {
          x: Math.max(6, Math.min(w - width - 6, p.x - width / 2)),
          y: Math.max(6, Math.min(h - height - 6, p.y - 32))
        };
      }
      placed.push({ x: chosen.x, y: chosen.y, w: width, h: height });
      g.fillStyle = "#071327ec";
      g.beginPath(); g.roundRect(chosen.x, chosen.y, width, height, 6); g.fill();
      g.fillStyle = color; g.textBaseline = "middle"; g.fillText(text, chosen.x + 9, chosen.y + 15);
    }
    function label(p, text, color, dx, dy) {
      labelNear(p, text, color, [[dx || 0, dy || -18], [0, -20], [0, 20], [24, -14], [-24, -14]]);
    }

    function spacecraft(p) {
      g.save();
      g.translate(p.x, p.y);
      g.rotate(-0.35);
      if (w < 600) g.scale(0.84, 0.84);
      g.shadowColor = "#7cd7ff"; g.shadowBlur = 10;
      g.fillStyle = "#edfaff";
      g.fillRect(-6, -7, 12, 14);
      g.fillRect(-11, -1, 22, 2);
      g.shadowBlur = 0;
      g.lineWidth = 1;
      g.strokeStyle = "#abe5ff";
      g.fillStyle = "#2260a2";
      for (var i = 0; i < 3; i++) {
        var x = 10 + i * 5;
        g.fillRect(x, -5, 5, 10); g.strokeRect(x, -5, 5, 10);
        g.fillRect(-x - 5, -5, 5, 10); g.strokeRect(-x - 5, -5, 5, 10);
      }
      g.restore();
    }

    function elevationArc(up, horiz, radius) {
      var pts = [], i, a, n = 28;
      for (i = 0; i <= n; i++) {
        a = elevation * i / n * rad;
        pts.push(site.clone()
          .addScaledVector(horiz, radius * Math.cos(a))
          .addScaledVector(up, radius * Math.sin(a)));
      }
      return pts;
    }

    function drawBeam3d(beam, color, label) {
      if (!beam || !beam.rim || !beam.rim.length) return;
      var origin = beam.origin;
      var earthPts = [], conePts = [], i, item;
      for (i = 0; i < beam.rim.length; i++) {
        item = beam.rim[i];
        if (item.onEarth) earthPts.push(item.p);
        else conePts.push(item.p);
      }
      if (earthPts.length > 1) {
        g.shadowColor = color; g.shadowBlur = 6;
        path(earthPts, color, 2.1);
        g.shadowBlur = 0;
      }
      if (beam.kind !== "ground" && origin) {
        var step = Math.max(8, Math.round(beam.rim.length / 4));
        for (i = 0; i < beam.rim.length; i += step) {
          item = beam.rim[i];
          if (!view.visible(origin) || !view.visible(item.p)) continue;
          line(view.project(origin), view.project(item.p), color, 1.1);
        }
        if (conePts.length > 1) path(conePts, color, 1.5);
      }
      var mark = null, best = -1, siteP = site ? view.project(site) : null;
      for (i = 0; i < beam.rim.length; i++) {
        if (!view.visible(beam.rim[i].p)) continue;
        var q = view.project(beam.rim[i].p);
        var score = siteP ? Math.hypot(q.x - siteP.x, q.y - siteP.y) : 1;
        if (score > best) { best = score; mark = q; }
      }
      if (origin && site && origin.distanceTo(site) < 0.05 && view.visible(site)) {
        labelNear(view.project(site), label, color, [[42, -30], [-42, -30], [0, -46], [48, 18], [-48, 18]]);
      } else if (mark) {
        labelNear(mark, label, color, [[0, -22], [24, -16], [-24, -16], [0, 22], [28, 10], [-28, 10]]);
      }
    }

    function drawMaskCone() {
      if (!maskRim || !maskRim.length || !view.visible(site)) return;
      var a = view.project(site);
      var satP = view.project(sat);
      var projected = [];
      maskRim.forEach(function (v) {
        if (view.visible(v)) projected.push(view.project(v));
      });
      if (projected.length < 3) return;
      g.beginPath();
      g.moveTo(a.x, a.y);
      projected.forEach(function (p) { g.lineTo(p.x, p.y); });
      g.closePath();
      g.fillStyle = "#ffc4462e";
      g.fill();
        path(maskRim, "#ffcf60", 1.7);
      var best = null, bestScore = -1, i, p, score;
      for (i = 0; i < maskRim.length; i++) {
        if (!view.visible(maskRim[i])) continue;
        p = view.project(maskRim[i]);
        score = Math.hypot(p.x - satP.x, p.y - satP.y) + Math.hypot(p.x - a.x, p.y - a.y);
        if (score > bestScore) { bestScore = score; best = p; }
      }
      if (best) {
        var gold = "#ffcf60";
        labelNear(best, (state.maskDeg != null ? state.maskDeg : state.elMin).toFixed(0) + "° mask", gold,
          [[0, -22], [22, -18], [-22, -18], [0, 22], [26, 10], [-26, 10]]);
      }
    }

    function annotate() {
      placed = [];
      var a = view.project(site), b = view.project(sat);
      var gold = "#ffcf60", blue = "#92e2ff";
      var dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
      var low = state.h <= 5000, phone = w < 600;
      var sign = dx >= 0 ? 1 : -1;
      var siteVisible = view.visible(site), satVisible = view.visible(sat);
      if (siteVisible) occupy(a, 16, 16);
      if (satVisible) occupy(b, phone ? 38 : 46, phone ? 22 : 26);
      drawMaskCone();
      drawBeam3d(txBeam, "#e879f9", txBeam && txBeam.hpbwDeg != null
        ? (phone ? "Tx beam" : "Tx −3 dB " + txBeam.hpbwDeg.toFixed(2) + "°")
        : "Tx beam");
      drawBeam3d(rxBeam, "#c4b5fd", rxBeam && rxBeam.hpbwDeg != null
        ? (phone ? "Rx beam" : "Rx −3 dB " + rxBeam.hpbwDeg.toFixed(2) + "°")
        : "Rx beam");
      if (siteVisible && satVisible && (txBeam || rxBeam)) {
        labelNear({ x: a.x + dx * 0.58, y: a.y + dy * 0.58 }, "Boresight", "#f0abfc",
          [[-dy / Math.max(length, 1) * 28, dx / Math.max(length, 1) * 28],
            [dy / Math.max(length, 1) * 28, -dx / Math.max(length, 1) * 28],
            [0, -28], [0, 28]]);
      }
      if (siteVisible && satVisible) {
        var up = site.clone().normalize();
        var horiz = satTrue.clone().sub(site).projectOnPlane(up);
        if (horiz.lengthSq() < 1e-12) horiz = horizon.clone();
        else horiz.normalize();
        if (elevation > 0 && !scenario) {
          var rWorld = (low ? 0.10 : 0.28) * (phone ? 0.82 : 1);
          var arc = elevationArc(up, horiz, rWorld);
          var horizonPt = site.clone().addScaledVector(horiz, rWorld * 1.55);
          g.setLineDash([5, 4]);
          if (view.visible(horizonPt)) line(a, view.project(horizonPt), gold, 1.5);
          g.setLineDash([]);
          var projected = [];
          arc.forEach(function (v) { if (view.visible(v)) projected.push(view.project(v)); });
          if (projected.length > 1) {
            g.beginPath();
            g.moveTo(a.x, a.y);
            projected.forEach(function (p) { g.lineTo(p.x, p.y); });
            g.closePath();
            g.fillStyle = "#ffc44638"; g.fill();
            g.beginPath();
            g.moveTo(projected[0].x, projected[0].y);
            for (var i = 1; i < projected.length; i++) g.lineTo(projected[i].x, projected[i].y);
            g.strokeStyle = gold; g.lineWidth = 3; g.stroke();
            var mid = projected[Math.floor(projected.length / 2)];
            labelNear(mid, elevation.toFixed(1) + "°", gold, [
              [sign * 28, 16], [sign * 32, -18], [-sign * 30, 18], [0, 28], [0, -30], [sign * 36, 0], [-sign * 36, 8]
            ]);
          }
        }
        if (elevation <= 0) g.setLineDash([5, 5]);
        line(a, b, "#06264499", 5); line(a, b, "#e5f9ff", 2);
        g.setLineDash([]);
        if (length > 205) {
          var end = Math.atan2(dy, dx);
          function at(t, r) { return { x: a.x + r * Math.cos(t), y: a.y + r * Math.sin(t) }; }
          var offset = sign * (23 + 36 * Math.abs(dy / length));
          labelNear(at(end, length * 0.65), range.toFixed(0) + " km", "#ecf8ff",
            [[dy / length * offset, -dx / length * offset], [0, -18], [0, 18]]);
        } else if (scenario && length > 110) {
          labelNear({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, range.toFixed(0) + " km", "#ecf8ff",
            [[0, -16], [0, 16], [18, -12], [-18, -12]]);
        }
      }
      if (siteVisible) view.marker(a, gold, 5, true);
      if (satVisible) spacecraft(b);
      if (siteVisible) {
        var awaySiteX = length > 1 ? -dx / length : 0, awaySiteY = length > 1 ? -dy / length : 1;
        labelNear(a, "Station", gold, [
          [0, 36],
          [awaySiteX * 38, awaySiteY * 30 + 8],
          [-40, 22], [40, 22], [0, -38], [-42, 0], [42, 0], [-32, -26], [32, -26]
        ]);
      }
      if (satVisible) {
        var outX = length > 1 ? dx / length : 0, outY = length > 1 ? dy / length : -1;
        labelNear(b, satName, blue, [
          [outX * 54, outY * 40 - 8],
          [0, -50], [58, -22], [-58, -22], [60, 10], [-60, 10], [0, 50], [46, 30], [-46, 30]
        ]);
      }
    }

    function render() {
      if (!state || !visible || document.hidden) return;
      if (!(w > 2 && h > 2)) return;
      view.render();
      if (orbit) path(orbit, "#7dd8ff", 1.5);
      if (footprint) {
        g.shadowColor = "#29e5a6"; g.shadowBlur = 7;
        path(footprint, "#64ffc0", 2.5);
        g.shadowBlur = 0;
      }
      annotate();
    }

    function applyMask(lat, lon, maskDeg, hKm, displayLimit) {
      var cone = RF.elevationMaskCone({ latDeg: lat, lonDeg: lon, maskDeg: maskDeg, hKm: hKm, samples: 72 });
      maskRim = cone.rim.map(function (p) {
        var v = world(p);
        return displayLimit ? shortenToward(site, v, displayLimit) : v;
      });
    }

    function update(s) {
      scenario = false;
      state = s;
      var size = RFGlobe.canvasSize ? RFGlobe.canvasSize(canvas) : { w: canvas.clientWidth, h: canvas.clientHeight, ok: canvas.clientWidth > 2 && canvas.clientHeight > 2 };
      if (size.ok) { w = size.w; h = size.h; }
      else { w = w || 0; h = h || 0; }
      var pos = satellite(s), look = RF.lookFromSite(s.lat, s.lon, pos);
      site = world(RF.ecef(s.lat, s.lon, RE));
      satTrue = world(pos);
      sat = satTrue.clone();
      horizon = tangent(satTrue, site);
      var displayLimit = 0;
      if (s.h > 8000) {
        displayLimit = w < 600 ? 1.45 : 2.45;
        sat.copy(shortenToward(site, sat, displayLimit));
      }
      var maskLimit = s.h > 8000 ? (w < 600 ? 0.42 : 0.62) : 0;
      satName = s.mode === "geo" ? "GEO" : s.mode === "leo" ? "LEO" : "Satellite";
      elevation = s.followOrbit ? look.el : s.hudEl;
      range = s.followOrbit ? look.range : s.hudRange;
      var az = s.followOrbit ? look.az : (s.hudAz == null ? look.az : s.hudAz);
      var assumed = !s.followOrbit && s.mode !== "geo";
      var central = RF.footprintCentralAngle(s.h, s.elMin);
      var sub = satTrue.clone().normalize();
      var axis = tangent(new V(0, 1, 0), sub), side = axis.clone().cross(sub);
      footprint = [];
      for (var i = 0; i <= 360; i++) {
        footprint.push(sub.clone().multiplyScalar(Math.cos(central))
          .addScaledVector(axis, Math.sin(central) * Math.cos(i * rad))
          .addScaledVector(side, Math.sin(central) * Math.sin(i * rad)));
      }
      applyMask(s.lat, s.lon, s.elMin, s.h, maskLimit);
      var ends = { site: RF.ecef(s.lat, s.lon, RE), sat: pos };
      txBeam = displayBeam(beamWorld(beamFromGain(ends.sat, ends.site, s.txGainDbi, s.fGHz, 72)), sat, site, s.h > 8000);
      rxBeam = displayBeam(beamWorld(beamFromGain(ends.site, ends.sat, s.rxGainDbi, s.fGHz, 48)), site, sat, s.h > 8000);
      var key = [s.mode, s.h, s.lat, s.lon, s.followOrbit, s.raan, s.inc, s.followOrbit ? "" : s.el, s.satLon, w, h].join("/");
      if ((frameKey !== key || !(w > 2 && h > 2)) && w > 2 && h > 2) {
        frameKey = key;
        fit();
      }
      orbit = displayOrbit(linkOrbitEcef(s, pos, time), satTrue, sat, s.h > 8000);
      if (s.h <= 5000) keepInFrame();
      values[0].textContent = elevation.toFixed(2) + "°";
      if (az == null || !isFinite(az)) values[1].textContent = assumed ? "assumed bearing" : "undefined";
      else values[1].textContent = (assumed ? "assumed " : "") + az.toFixed(1) + "°";
      values[2].textContent = range.toFixed(2) + " km";
      hud.lastElementChild.textContent = txBeam && txBeam.hpbwDeg != null
        ? "Mask " + s.elMin + "° · Tx −3 dB " + txBeam.hpbwDeg.toFixed(2) + "° · D " + txBeam.diameterM.toFixed(2) + " m · day/night"
        : "Mask " + s.elMin + "° · coverage at min elevation · day/night";
      render();
      return look;
    }

    function updateScenario(s) {
      scenario = true;
      state = {
        h: s.h, lat: s.lat, lon: s.lon, elMin: s.maskDeg, maskDeg: s.maskDeg,
        followOrbit: true, mode: "leo", inc: s.inc, raan: s.raan
      };
      var size = RFGlobe.canvasSize ? RFGlobe.canvasSize(canvas) : { w: canvas.clientWidth, h: canvas.clientHeight, ok: canvas.clientWidth > 2 && canvas.clientHeight > 2 };
      if (size.ok) { w = size.w; h = size.h; }
      else { w = w || 0; h = h || 0; }
      site = world(RF.ecef(s.lat, s.lon, RE));
      satTrue = world(s.satEcef);
      sat = satTrue.clone();
      horizon = tangent(satTrue, site);
      satName = s.satName || "Satellite";
      elevation = s.el;
      range = s.range;
      footprint = null;
      txBeam = null;
      rxBeam = null;
      orbit = (s.orbitEcef || []).map(world);
      applyMask(s.lat, s.lon, s.maskDeg, s.h, 0);
      var key = ["scenario", s.h, s.lat, s.lon, s.inc, s.raan, s.maskDeg, w, h].join("/");
      if ((frameKey !== key || !(w > 2 && h > 2)) && w > 2 && h > 2) {
        frameKey = key;
        fitOrbit();
      }
      values[0].textContent = isFinite(elevation) ? elevation.toFixed(2) + "°" : "—";
      values[1].textContent = s.az == null || !isFinite(s.az) ? "—" : s.az.toFixed(1) + "°";
      values[2].textContent = isFinite(range) ? range.toFixed(2) + " km" : "—";
      hud.lastElementChild.textContent = "Orbit, " + s.maskDeg + "° mask cone, slant range, day/night";
      render();
    }

    function reset() {
      if (!state) return;
      if (scenario) fitOrbit(); else fit();
      render();
    }
    function resize() {
      var size = RFGlobe.canvasSize ? RFGlobe.canvasSize(canvas) : { w: canvas.clientWidth, h: canvas.clientHeight, ok: canvas.clientWidth > 2 && canvas.clientHeight > 2 };
      if (!size.ok) return;
      view.resize();
      frameKey = null;
      if (state) { if (scenario) updateScenario(api._scenario); else update(state); }
    }
    controls.addEventListener("change", render);
    canvas.addEventListener("pointerdown", function () {
      pointerDown = true;
      dragged = false;
      cancelAnimationFrame(returnRaf);
      returning = false;
    });
    canvas.addEventListener("pointermove", function () {
      if (pointerDown) dragged = true;
    });
    canvas.addEventListener("pointerup", function () {
      pointerDown = false;
      if (dragged) returnToDefault3d();
    });
    canvas.addEventListener("pointercancel", function () {
      pointerDown = false;
      if (dragged) returnToDefault3d();
    });
    window.addEventListener("resize", resize);
    if ("ResizeObserver" in window) new ResizeObserver(function () {
      if (canvas.clientWidth !== w || canvas.clientHeight !== h) resize();
    }).observe(canvas);

    function tick(ts) {
      if (last != null && ts - last < 32) { raf = requestAnimationFrame(tick); return; }
      if (last != null) time += Math.min(0.1, (ts - last) / 1000) * speed;
      last = ts;
      var previous = state;
      if (api.onTick) api.onTick(time);
      if (playing && state && state.followOrbit && !scenario) {
        if (previous === state) update(state);
        raf = requestAnimationFrame(tick);
      }
    }
    function sync() {
      cancelAnimationFrame(raf);
      last = null;
      if (!visible || document.hidden) return;
      render();
      if (playing && !motion.matches && !scenario) raf = requestAnimationFrame(tick);
    }
    if ("IntersectionObserver" in window) new IntersectionObserver(function (entries) {
      visible = entries[0].isIntersecting;
      if (visible) resize();
      sync();
    }).observe(canvas);
    document.addEventListener("visibilitychange", sync);
    motion.addEventListener("change", sync);
    var api = {
      fallback: false,
      update: update,
      updateScenario: function (s) { api._scenario = s; updateScenario(s); },
      reset: reset, resize: resize,
      setTime: function (t) { time = t; }, getTime: function () { return time; },
      play: function (on) { playing = on; sync(); },
      setSpeed: function (v) { speed = v; },
      onTick: null
    };
    return api;
  }

  function webglAvailable() {
    try {
      var probe = document.createElement("canvas");
      return !!(probe.getContext("webgl") || probe.getContext("experimental-webgl") || probe.getContext("webgl2"));
    } catch (e) { return false; }
  }

  function mount(canvas, hud) {
    if (!canvas) return null;
    if (root.THREE && root.RFGlobe && webglAvailable()) {
      try {
        var view = mount3d(canvas, hud);
        if (view) return view;
      } catch (err) {}
    }
    return mountFallback(canvas, hud);
  }

  root.RFEarth = { mount: mount };
})(window);
