/* Landing hero: Earth, a LEO orbit, and a Seattle link. Falls back to 2D without WebGL. */
(function () {
  var canvas = document.getElementById("heroGlobe");
  var readout = document.getElementById("heroLink");
  if (!canvas) return;

  var a = RF.RE + 550, inc = 53 * Math.PI / 180, n = Math.sqrt(RF.MU / (a * a * a));
  var seattle = [47.6, -122.2];

  function label(g, text, x, y, color) {
    var canvas = g.canvas;
    var cw = canvas.clientWidth || canvas.width;
    var ch = canvas.clientHeight || canvas.height;
    g.font = "600 13px Helvetica, Arial, sans-serif";
    var w = g.measureText(text).width + 14;
    x = Math.max(w / 2 + 6, Math.min(cw - w / 2 - 6, x));
    y = Math.max(16, Math.min(ch - 16, y));
    g.fillStyle = "#071327e6";
    g.fillRect(x - w / 2, y - 12, w, 22);
    g.fillStyle = color;
    g.textBaseline = "middle";
    g.fillText(text, x - w / 2 + 7, y);
  }

  function mount2d() {
    var g = canvas.getContext("2d");
    if (!g) {
      if (readout) readout.textContent = "Globe unavailable";
      return;
    }
    if (readout) readout.textContent = "2D Earth · Seattle link";
    var motion = matchMedia("(prefers-reduced-motion: reduce)");
    var visible = true, last, elapsed = 0, raf;
    function draw(t) {
      var w = canvas.clientWidth, h = canvas.clientHeight;
      if (!(w > 2 && h > 2)) return;
      var ratio = Math.min(2, devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.round(w * ratio));
      canvas.height = Math.max(1, Math.round(h * ratio));
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      g.fillStyle = "#071018";
      g.fillRect(0, 0, w, h);
      var cx = w / 2, cy = h / 2, R = Math.min(w, h) * 0.42;
      var grd = g.createRadialGradient(cx - R * 0.25, cy - R * 0.2, R * 0.1, cx, cy, R);
      grd.addColorStop(0, "#2a7aa0");
      grd.addColorStop(1, "#123b74");
      g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fillStyle = grd; g.fill();
      g.strokeStyle = "#7dd7e5"; g.lineWidth = 1.2; g.stroke();
      g.beginPath();
      g.ellipse(cx, cy, R * 1.18, R * 0.42, -0.5, 0, Math.PI * 2);
      g.strokeStyle = "#7dd8ff"; g.lineWidth = 1.6; g.stroke();
      var satA = t * 0.35;
      var sat = { x: cx + Math.cos(satA) * R * 1.18, y: cy + Math.sin(satA) * R * 0.42 };
      var site = { x: cx - R * 0.28, y: cy - R * 0.18 };
      g.beginPath(); g.moveTo(site.x, site.y); g.lineTo(sat.x, sat.y);
      g.strokeStyle = "#e5f9ff"; g.lineWidth = 2; g.stroke();
      g.beginPath(); g.arc(site.x, site.y, 5, 0, Math.PI * 2); g.fillStyle = "#fff"; g.fill();
      g.strokeStyle = "#ffcf60"; g.stroke();
      g.fillStyle = "#edfaff"; g.fillRect(sat.x - 5, sat.y - 5, 10, 10);
      label(g, "Earth", cx, cy + R * 0.72, "#d7f3ff");
      label(g, "Orbit", cx + R * 0.7, cy - R * 0.55, "#92e2ff");
      label(g, "Link", (site.x + sat.x) / 2, (site.y + sat.y) / 2 - 16, "#f0abfc");
      label(g, "Seattle", site.x, site.y + 22, "#ffcf60");
    }
    function frame(now) {
      if (now - last >= 32) {
        elapsed += (now - last) / 1000;
        last = now;
        draw(elapsed);
      }
      raf = requestAnimationFrame(frame);
    }
    function sync() {
      cancelAnimationFrame(raf);
      if (!visible || document.hidden) return;
      draw(elapsed);
      last = performance.now();
      if (!motion.matches) raf = requestAnimationFrame(frame);
    }
    if ("IntersectionObserver" in window) new IntersectionObserver(function (entries) {
      visible = entries[0].isIntersecting; sync();
    }).observe(canvas);
    window.addEventListener("resize", sync);
    motion.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    sync();
  }

  var view = RFGlobe.mount(canvas);
  if (!view) {
    mount2d();
    return;
  }
  var camera = view.camera, g = view.ctx, world = RFGlobe.world;
  var satellites = [], tracks = [];
  for (var p = 0; p < 4; p++) {
    var raan = p * Math.PI / 2, track = [];
    for (var k = 0; k <= 240; k++) {
      track.push(world(RF.circularOrbitEcef(a, inc, raan, 2 * Math.PI * k / 240, 0)));
    }
    var line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(track),
      new THREE.LineBasicMaterial({ color: 0xaceaff, transparent: true, opacity: 0.72 }));
    view.scene.add(line);
    tracks.push({ raan: raan, line: line });
    for (var s = 0; s < 6; s++) {
      satellites.push({ raan: raan, u: 2 * Math.PI * s / 6 + p * 0.2 });
    }
  }
  var stations = [[47.6, -122.2], [51.5, -0.1], [35.7, 139.7], [-33.9, 151.2]].map(function (loc) {
    return world(RF.ecef(loc[0], loc[1], RF.RE));
  });

  function beam(site, sat, t, scale) {
    g.save();
    g.translate(site.x, site.y);
    var dx = sat.x - site.x, dy = sat.y - site.y;
    var length = Math.hypot(dx, dy);
    g.rotate(Math.atan2(dy, dx));
    var light = g.createLinearGradient(0, 0, length, 0);
    light.addColorStop(0, "#ffb72d33"); light.addColorStop(1, "#ffe5a4eb");
    g.fillStyle = light;
    g.beginPath(); g.moveTo(0, -11 * scale); g.lineTo(length, 0); g.lineTo(0, 11 * scale); g.fill();
    g.shadowBlur = 9; g.shadowColor = "#ffae20";
    g.fillStyle = "#ffdc83"; g.fillRect(0, -1, length, 2);
    g.fillStyle = "#fff"; g.fillRect(length * ((t / 2 + 0.4) % 1), -2, 4, 4);
    g.restore();
    view.marker(sat, "#ffda84", 4 * scale, false);
  }

  function orbitTrack(raan, gmst) {
    var track = [];
    for (var k = 0; k <= 240; k++) {
      track.push(world(RF.circularOrbitEcef(a, inc, raan, 2 * Math.PI * k / 240, gmst)));
    }
    return track;
  }

  function draw(t) {
    var size = RFGlobe.canvasSize ? RFGlobe.canvasSize(canvas) : { w: canvas.clientWidth, h: canvas.clientHeight, ok: canvas.clientWidth > 2 && canvas.clientHeight > 2 };
    if (!size.ok) return;
    view.resize();
    var w = size.w, h = size.h, scale = Math.min(1, w / 450);
    var radius = Math.min(w, h) * (w < 420 ? 0.46 : 0.455);
    var simT = t * 6;
    var gmst = RF.gmstRad(simT);
    camera.aspect = w / h;
    camera.fov = 2 * Math.atan(h / (2 * radius * 32)) * 180 / Math.PI;
    camera.position.copy(world(RF.ecef(18 + 4 * Math.sin(t * 0.067), -100 + 14 * Math.sin(t * 0.051), RF.RE * 32)));
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    tracks.forEach(function (tr) {
      tr.line.geometry.dispose();
      tr.line.geometry = new THREE.BufferGeometry().setFromPoints(orbitTrack(tr.raan, gmst));
    });
    view.render();
    var best, elevation = 5, bestWorld;
    satellites.forEach(function (sat) {
      var pos = RF.circularOrbitEcef(a, inc, sat.raan, sat.u + 29 * Math.PI / 180 + n * simT, gmst);
      var v = world(pos);
      if (!view.visible(v)) return;
      var point = view.project(v);
      view.marker(point, "#88daff", 2.7 * scale, false);
      var el = RF.lookFromSite(seattle[0], seattle[1], pos).el;
      if (el > elevation) { elevation = el; best = point; bestWorld = v; }
    });
    var site = view.project(stations[0]);
    if (best) beam(site, best, t, scale);
    stations.forEach(function (v, i) {
      if (view.visible(v)) view.marker(view.project(v), "#ffc44d", (i ? 3 : 4.5) * scale, true);
    });
    var earthPt = view.project(world(RF.ecef(8, -110, RF.RE)));
    if (earthPt.x > 20 && earthPt.x < w - 20) label(g, "Earth", earthPt.x, Math.min(h - 18, earthPt.y + radius * 0.55), "#d7f3ff");
    if (view.visible(stations[0])) label(g, "Seattle", site.x + 28, site.y + 24, "#ffcf60");
    if (best) {
      label(g, "Link", site.x + (best.x - site.x) * 0.62, site.y + (best.y - site.y) * 0.62 - 18, "#f0abfc");
      if (bestWorld) {
        var orbitLabel = view.project(bestWorld.clone().multiplyScalar(1.04));
        label(g, "Orbit", orbitLabel.x + 36, orbitLabel.y + 20, "#92e2ff");
      }
    }
    var text = best ? "Seattle · " + elevation.toFixed(1) + "° elevation" : "Seattle · no link";
    if (readout && text !== readout.textContent) readout.textContent = text;
  }

  var motion = matchMedia("(prefers-reduced-motion: reduce)");
  var visible = true, last, elapsed = 0, raf;
  function frame(now) {
    if (now - last >= 32) {
      elapsed += (now - last) / 1000;
      last = now;
      draw(elapsed);
    }
    raf = requestAnimationFrame(frame);
  }
  function sync() {
    cancelAnimationFrame(raf);
    if (!visible || document.hidden) return;
    draw(elapsed);
    last = performance.now();
    if (!motion.matches) raf = requestAnimationFrame(frame);
  }
  if ("IntersectionObserver" in window) new IntersectionObserver(function (entries) {
    visible = entries[0].isIntersecting;
    if (visible) view.resize();
    sync();
  }).observe(canvas);
  window.addEventListener("resize", function () { view.resize(); sync(); });
  motion.addEventListener("change", sync);
  document.addEventListener("visibilitychange", sync);
  sync();
})();
