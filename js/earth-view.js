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
    var w, h, scene = null, visible = true, raf, playing = false, time = 0, speed = 20, last;
    var motion = matchMedia("(prefers-reduced-motion: reduce)");
    if (hud) hud.textContent = "WebGL is unavailable. Showing a 2D Earth view. The calculator numbers still update.";

    function resize() {
      w = view.clientWidth; h = view.clientHeight;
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
    function label(p, text, color, dx, dy) {
      var q = project(p);
      if (q.x < 0 || q.x > w || q.y < 0 || q.y > h) return;
      g.font = "600 " + (w < 600 ? 13 : 15) + "px Helvetica, Arial, sans-serif";
      var width = g.measureText(text).width + 16;
      var x = Math.max(6, Math.min(w - width - 6, q.x + (dx == null ? 10 : dx)));
      var y = Math.max(8, Math.min(h - 28, q.y + (dy == null ? -22 : dy)));
      var tries = 0;
      while (placed.some(function (b) {
        return x < b.x + b.w + 4 && x + width + 4 > b.x && y < b.y + 28 && y + 28 > b.y;
      }) && tries < 6) {
        y = Math.max(8, Math.min(h - 28, y + (tries % 2 ? -30 : 30)));
        tries++;
      }
      placed.push({ x: x, y: y, w: width });
      g.fillStyle = "#071327ec";
      g.fillRect(x, y, width, 24);
      g.fillStyle = color; g.textBaseline = "middle"; g.fillText(text, x + 8, y + 12);
    }

    function orientToScene() {
      if (!scene || !scene.site || userOriented) return;
      var p = scene.site;
      yaw = Math.atan2(-p.x, p.z);
      pitch = 0.38;
    }

    function draw() {
      if (!visible || document.hidden) return;
      resize();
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
      path(scene.orbit, "#7dd8ff", 1.5);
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
        label(scene.site, "Station", "#ffcf60", -78, 16);
      }
      if (scene.sat && visiblePoint(scene.satDraw || scene.sat)) {
        var satP = scene.satDraw || scene.sat;
        var t = project(satP);
        g.fillStyle = "#edfaff"; g.fillRect(t.x - 5, t.y - 5, 10, 10);
        label(satP, scene.satName || "Satellite", "#92e2ff", 12, -28);
      }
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
      var orbit = null;
      if (s.followOrbit) {
        orbit = RF.sampleOrbitTrackEcef({ hKm: s.h, incDeg: s.inc, raanDeg: s.raan, tSec: time, samples: 180 }).map(worldOf);
      }
      var satDraw = sat;
      var maskRim = cone.rim.map(worldOf);
      if (s.h > 8000) {
        satDraw = shortenToward(site, sat, 1.8);
        maskRim = maskRim.map(function (v) { return shortenToward(site, v, 0.55); });
      }
      return {
        site: site, sat: sat, satDraw: satDraw, orbit: orbit,
        maskRim: maskRim,
        satName: s.mode === "geo" ? "GEO" : s.mode === "leo" ? "LEO" : "Satellite",
        el: s.followOrbit ? look.el : s.hudEl,
        az: s.followOrbit ? look.az : (s.hudAz == null ? look.az : s.hudAz),
        azAssumed: !s.followOrbit && !!s.azAssumed,
        range: s.followOrbit ? look.range : s.hudRange
      };
    }

    function sceneFromScenario(s) {
      var cone = RF.elevationMaskCone({ latDeg: s.lat, lonDeg: s.lon, maskDeg: s.maskDeg, hKm: s.h, samples: 64 });
      return {
        site: worldOf(RF.ecef(s.lat, s.lon, RF.RE)),
        sat: worldOf(s.satEcef),
        satDraw: worldOf(s.satEcef),
        orbit: (s.orbitEcef || []).map(worldOf),
        maskRim: cone.rim.map(worldOf),
        satName: s.satName || "Satellite",
        el: s.el, az: s.az, range: s.range
      };
    }

    function writeHud() {
      if (!hud || !scene) return;
      hud.innerHTML = "<span>Elevation <b>" + (isFinite(scene.el) ? scene.el.toFixed(2) + "°" : "—") +
        "</b></span> <span>Azimuth <b>" + (scene.az == null || !isFinite(scene.az) ? "—" : (scene.azAssumed ? "assumed " : "") + scene.az.toFixed(1) + "°") +
        "</b></span> <span>Slant range <b>" + (isFinite(scene.range) ? scene.range.toFixed(2) + " km" : "—") +
        "</b></span> <span>Mask cone and slant range</span>";
    }

    view.style.touchAction = "none";
    view.style.cursor = "grab";
    view.addEventListener("pointerdown", function (e) {
      drag = { x: e.clientX, y: e.clientY, yaw: yaw, pitch: pitch };
      view.setPointerCapture(e.pointerId);
    });
    view.addEventListener("pointermove", function (e) {
      if (!drag) return;
      userOriented = true;
      yaw = drag.yaw + (e.clientX - drag.x) * 0.008;
      pitch = Math.max(-1.2, Math.min(1.2, drag.pitch + (e.clientY - drag.y) * 0.008));
      draw();
    });
    view.addEventListener("pointerup", function () { drag = null; });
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
      visible = entries[0].isIntersecting; sync();
    }).observe(view);
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("resize", function () { draw(); });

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
    canvas.style.touchAction = "none";
    var w, h, site, sat, satTrue, horizon, elevation, range, footprint, orbit, satName, maskRim;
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
        radius = Math.min(h * 1.72, (w / 2 - 42) / Math.max(0.1, extent), h * 0.3 * RE / state.h);
        controls.target.copy(site).addScaledVector(camera.up, 0.08 * h / radius);
      } else {
        var x = sat.dot(right), y = sat.dot(camera.up);
        var left = Math.min(-1, x), bottom = Math.min(-1, y);
        var width = Math.max(1, x) - left, height = Math.max(1, y) - bottom;
        radius = Math.min((w - 100) / width, (h - (phone ? 90 : 52)) / height);
        controls.target.copy(right).multiplyScalar(left + width / 2).addScaledVector(camera.up, bottom + height / 2);
      }
      camera.aspect = w / h;
      camera.fov = 2 * Math.atan(h / (64 * radius)) / rad;
      camera.position.copy(controls.target).addScaledVector(eye, 32);
      camera.updateProjectionMatrix();
      controls.update();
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
    function overlaps(x, y, width) {
      return placed.some(function (b) {
        return x < b.x + b.w + 4 && x + width + 4 > b.x && y < b.y + 32 && y + 32 > b.y;
      });
    }
    function label(p, text, color, dx, dy) {
      if (p.x < 0 || p.x > w || p.y < 0 || p.y > h) return;
      g.font = "600 " + (w < 600 ? 13 : 15) + "px Helvetica, Arial, sans-serif";
      var width = g.measureText(text).width + 18;
      var x = Math.max(6, Math.min(w - width - 6, p.x + dx - width / 2));
      var y = Math.max(6, Math.min(h - 34, p.y + dy - 14));
      var tries = 0;
      while (overlaps(x, y, width) && tries < 8) {
        y = Math.max(6, Math.min(h - 34, y + (tries % 2 ? -34 : 34)));
        tries++;
      }
      placed.push({ x: x, y: y, w: width });
      g.fillStyle = "#071327ec";
      g.beginPath(); g.roundRect(x, y, width, 28, 6); g.fill();
      g.fillStyle = color; g.textBaseline = "middle"; g.fillText(text, x + 9, y + 15);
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
        label(best, (state.maskDeg != null ? state.maskDeg : state.elMin).toFixed(0) + "° mask", gold, 0, -18);
      }
    }

    function annotate() {
      placed = [];
      var a = view.project(site), b = view.project(sat);
      var gold = "#ffcf60", blue = "#92e2ff";
      var dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
      var low = state.h <= 5000, phone = w < 600;
      var sign = dx >= 0 ? 1 : -1;
      drawMaskCone();
      if (view.visible(site) && view.visible(sat)) {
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
            label(mid, elevation.toFixed(1) + "°", gold, low ? sign * 16 : phone ? 25 : 12, low ? 21 : 0);
          }
        }
        if (elevation <= 0) g.setLineDash([5, 5]);
        line(a, b, "#06264499", 5); line(a, b, "#e5f9ff", 2);
        g.setLineDash([]);
        if (length > 205) {
          var end = Math.atan2(dy, dx);
          function at(t, r) { return { x: a.x + r * Math.cos(t), y: a.y + r * Math.sin(t) }; }
          var offset = sign * (23 + 36 * Math.abs(dy / length));
          label(at(end, length * 0.65), range.toFixed(0) + " km", "#ecf8ff", dy / length * offset, -dx / length * offset);
        } else if (scenario && length > 110) {
          label({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, range.toFixed(0) + " km", "#ecf8ff", 0, -16);
        }
      }
      if (view.visible(site)) {
        view.marker(a, gold, 5, true);
        label(a, "Station", gold, scenario ? -48 : (low || phone ? 0 : -56), scenario ? 36 : (low || phone ? 34 : -24));
      }
      if (view.visible(sat)) {
        spacecraft(b);
        label(b, satName, blue, scenario ? 52 : (low || !phone ? 0 : 66), scenario ? -38 : (low || !phone ? -34 : 0));
      }
    }

    function render() {
      if (!state || !visible || document.hidden) return;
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
      w = canvas.clientWidth; h = canvas.clientHeight;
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
      var key = [s.mode, s.h, s.lat, s.lon, s.followOrbit, s.raan, s.inc, s.followOrbit ? "" : s.el, s.satLon].join("/");
      if (frameKey !== key) {
        frameKey = key;
        fit();
      }
      orbit = null;
      if (s.followOrbit) {
        orbit = [];
        for (var k = 0; k <= 360; k++) orbit.push(world(orbitPoint(s, k * rad)));
      }
      values[0].textContent = elevation.toFixed(2) + "°";
      if (az == null || !isFinite(az)) values[1].textContent = assumed ? "assumed bearing" : "undefined";
      else values[1].textContent = (assumed ? "assumed " : "") + az.toFixed(1) + "°";
      values[2].textContent = range.toFixed(2) + " km";
      hud.lastElementChild.textContent = "Mask " + s.elMin + "° · footprint at min elevation";
      render();
      return look;
    }

    function updateScenario(s) {
      scenario = true;
      state = {
        h: s.h, lat: s.lat, lon: s.lon, elMin: s.maskDeg, maskDeg: s.maskDeg,
        followOrbit: true, mode: "leo", inc: s.inc, raan: s.raan
      };
      w = canvas.clientWidth; h = canvas.clientHeight;
      site = world(RF.ecef(s.lat, s.lon, RE));
      satTrue = world(s.satEcef);
      sat = satTrue.clone();
      horizon = tangent(satTrue, site);
      satName = s.satName || "Satellite";
      elevation = s.el;
      range = s.range;
      footprint = null;
      orbit = (s.orbitEcef || []).map(world);
      applyMask(s.lat, s.lon, s.maskDeg, s.h, 0);
      var key = ["scenario", s.h, s.lat, s.lon, s.inc, s.raan, s.maskDeg].join("/");
      if (frameKey !== key) {
        frameKey = key;
        fitOrbit();
      }
      values[0].textContent = isFinite(elevation) ? elevation.toFixed(2) + "°" : "—";
      values[1].textContent = s.az == null || !isFinite(s.az) ? "—" : s.az.toFixed(1) + "°";
      values[2].textContent = isFinite(range) ? range.toFixed(2) + " km" : "—";
      hud.lastElementChild.textContent = "Orbit, " + s.maskDeg + "° mask cone, slant range";
      render();
    }

    function reset() {
      if (!state) return;
      if (scenario) fitOrbit(); else fit();
      render();
    }
    function resize() { view.resize(); frameKey = null; if (state) { if (scenario) updateScenario(api._scenario); else update(state); } }
    controls.addEventListener("change", render);
    window.addEventListener("resize", resize);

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
      visible = entries[0].isIntersecting; sync();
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
