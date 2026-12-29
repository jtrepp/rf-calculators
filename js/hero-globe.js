/* Landing-page globe: LEO planes, ground stations, and one steerable link.
   Pauses when offscreen or when the tab is hidden. Reduced motion draws one frame. */
(function () {
  function inPoly(lon, lat, poly) {
    var inside = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
      var hit = ((yi > lat) !== (yj > lat)) && (lon < (xj - xi) * (lat - yi) / ((yj - yi) || 1e-12) + xi);
      if (hit) inside = !inside;
    }
    return inside;
  }
  function isLand(lon, lat) {
    if (!window.RF_LAND) return false;
    if (lon > 180) lon -= 360;
    if (lon < -180) lon += 360;
    for (var p = 0; p < RF_LAND.length; p++) if (inPoly(lon, lat, RF_LAND[p])) return true;
    return false;
  }
  function paintEarth(geo, sun) {
    var pos = geo.attributes.position;
    var colors = new Float32Array(pos.count * 3);
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      var r = Math.hypot(x, y, z) || 1;
      var lat = Math.asin(Math.max(-1, Math.min(1, y / r))) * 180 / Math.PI;
      var lon = Math.atan2(-z, x) * 180 / Math.PI;
      var land = isLand(lon, lat);
      var nd = (x * sun.x + y * sun.y + z * sun.z) / r;
      var day = Math.max(0, Math.min(1, (nd + 0.08) / 0.52));
      var cr, cg, cb;
      if (land) {
        cr = 0.16 + 0.34 * day; cg = 0.30 + 0.32 * day; cb = 0.14 + 0.12 * day;
      } else {
        cr = 0.03 + 0.08 * day; cg = 0.14 + 0.30 * day; cb = 0.28 + 0.46 * day;
      }
      colors[i * 3] = cr; colors[i * 3 + 1] = cg; colors[i * 3 + 2] = cb;
    }
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  }
  function glowTexture(inner, outer) {
    var c = document.createElement("canvas");
    c.width = c.height = 128;
    var g = c.getContext("2d");
    var grd = g.createRadialGradient(64, 64, 4, 64, 64, 62);
    grd.addColorStop(0, inner);
    grd.addColorStop(0.35, outer);
    grd.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  }
  function haloTexture() {
    var c = document.createElement("canvas");
    c.width = c.height = 256;
    var g = c.getContext("2d");
    var grd = g.createRadialGradient(128, 128, 70, 128, 128, 126);
    grd.addColorStop(0, "rgba(0,0,0,0)");
    grd.addColorStop(0.62, "rgba(90,170,255,0)");
    grd.addColorStop(0.78, "rgba(125,211,252,0.55)");
    grd.addColorStop(0.90, "rgba(56,140,230,0.16)");
    grd.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, 256, 256);
    return new THREE.CanvasTexture(c);
  }
  function sprite(map, scale) {
    var sp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: map, transparent: true, depthWrite: false, depthTest: false
    }));
    sp.scale.set(scale, scale, 1);
    return sp;
  }

  function start() {
    var canvas = document.getElementById("heroGlobe");
    if (!canvas || !window.THREE || !window.RF) return;
    var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var renderer;
    var probeCanvas = document.createElement("canvas");
    var probe = probeCanvas.getContext("webgl") || probeCanvas.getContext("experimental-webgl");
    if (!probe) {
      canvas.insertAdjacentHTML("afterend", "<p class='hero-note'>The globe needs WebGL. The calculators below still work.</p>");
      return;
    }
    try { renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true }); }
    catch (e) { return; }
    renderer.setClearColor(0x071018, 0);
    var scene = new THREE.Scene();
    var camera = new THREE.PerspectiveCamera(34, 1, 0.1, 2000);
    camera.position.set(18, 36, 205);
    camera.lookAt(0, 0, 0);

    var RE = RF.RE;
    function v3(p) { return new THREE.Vector3(p[0] / 100, p[2] / 100, -p[1] / 100); }
    var earth = new THREE.Group();
    scene.add(earth);
    var sun = new THREE.Vector3(0.62, 0.28, 0.73).normalize();
    var globeGeo = new THREE.SphereGeometry(RE / 100, 64, 48);
    paintEarth(globeGeo, sun);
    earth.add(new THREE.Mesh(globeGeo, new THREE.MeshBasicMaterial({ vertexColors: true })));
    earth.add(new THREE.Mesh(
      new THREE.SphereGeometry(RE / 100 * 1.03, 32, 24),
      new THREE.MeshBasicMaterial({ color: 0x8fd4ff, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false })
    ));
    var halo = sprite(haloTexture(), 168);
    scene.add(halo);

    var la, lo, pts, f, l;
    for (la = -60; la <= 60; la += 30) {
      pts = [];
      for (lo = 0; lo <= 360; lo += 5) {
        f = la * Math.PI / 180; l = lo * Math.PI / 180;
        pts.push(v3([RE * Math.cos(f) * Math.cos(l), RE * Math.cos(f) * Math.sin(l), RE * Math.sin(f)]));
      }
      earth.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x9ec4e4, transparent: true, opacity: 0.28 })));
    }
    if (window.RF_LAND) {
      RF_LAND.forEach(function (poly) {
        var lp = poly.map(function (q) {
          var lat = q[1] * Math.PI / 180, lon = q[0] * Math.PI / 180, rr = RE * 1.008;
          return v3([rr * Math.cos(lat) * Math.cos(lon), rr * Math.cos(lat) * Math.sin(lon), rr * Math.sin(lat)]);
        });
        earth.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(lp), new THREE.LineBasicMaterial({ color: 0xf6e7b8 })));
      });
    }

    var satGlow = glowTexture("rgba(224,242,254,0.95)", "rgba(125,211,252,0.45)");
    var stGlow = glowTexture("rgba(255,236,170,0.95)", "rgba(251,191,36,0.4)");
    var sats = [];
    var planes = 4, per = 6, inc = 53 * Math.PI / 180, h = 550;
    var a = RE + h;
    for (var p = 0; p < planes; p++) {
      var raan = p * Math.PI / 2;
      var track = [];
      for (var k = 0; k <= 140; k++) track.push(v3(RF.circularOrbitEcef(a, inc, raan, 2 * Math.PI * k / 140, 0)));
      scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(track), new THREE.LineBasicMaterial({ color: 0xb8ecff, transparent: true, opacity: 0.88 })));
      for (var s = 0; s < per; s++) {
        var mesh = new THREE.Mesh(new THREE.SphereGeometry(1.15, 10, 8), new THREE.MeshBasicMaterial({ color: 0xf0f9ff }));
        var glow = sprite(satGlow, 7.5);
        scene.add(mesh);
        scene.add(glow);
        sats.push({ mesh: mesh, glow: glow, raan: raan, u0: 2 * Math.PI * s / per + p * 0.2 });
      }
    }
    var stations = [[47.6, -122.2], [51.5, -0.1], [35.7, 139.7], [-33.9, 151.2]];
    var stationMeshes = stations.map(function (st, idx) {
      var m = new THREE.Mesh(new THREE.SphereGeometry(idx === 0 ? 1.45 : 1.15, 10, 8), new THREE.MeshBasicMaterial({ color: idx === 0 ? 0xffe08a : 0xffd166 }));
      m.position.copy(v3(RF.ecef(st[0], st[1], RE * 1.012)));
      var glow = sprite(stGlow, idx === 0 ? 9 : 6.5);
      glow.position.copy(m.position);
      scene.add(m);
      scene.add(glow);
      return { lat: st[0], lon: st[1], mesh: m, glow: glow };
    });
    var linkGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    var link = new THREE.Line(linkGeo, new THREE.LineBasicMaterial({ color: 0xf8fafc }));
    scene.add(link);
    var beam = new THREE.Mesh(new THREE.ConeGeometry(5.2, 22, 18, 1, true), new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthWrite: false }));
    scene.add(beam);
    var pulse = sprite(glowTexture("rgba(255,255,255,0.95)", "rgba(125,211,252,0.55)"), 6);
    scene.add(pulse);

    var n = Math.sqrt(RF.MU / (a * a * a));
    var t0 = performance.now();
    var visible = true;

    function resize() {
      var w = canvas.clientWidth || 480, hgt = canvas.clientHeight || 420;
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
      renderer.setSize(w, hgt, false);
      camera.aspect = w / hgt;
      camera.updateProjectionMatrix();
    }
    function place(t) {
      var best = null, bestEl = -90;
      sats.forEach(function (sat) {
        var ecef = RF.circularOrbitEcef(a, inc, sat.raan, sat.u0 + n * t, 0);
        sat.mesh.position.copy(v3(ecef));
        sat.glow.position.copy(sat.mesh.position);
        sat.ecef = ecef;
      });
      var st = stationMeshes[0];
      sats.forEach(function (sat) {
        var look = RF.lookFromSite(st.lat, st.lon, sat.ecef);
        if (look.el > bestEl) { bestEl = look.el; best = sat; }
      });
      if (best && bestEl > 5) {
        var a1 = st.mesh.position, b1 = best.mesh.position;
        link.geometry.setFromPoints([a1, b1]);
        link.visible = true;
        beam.position.copy(a1.clone().lerp(b1, 0.18));
        beam.lookAt(b1);
        beam.rotateX(Math.PI / 2);
        beam.visible = true;
        var u = reduce ? 0.35 : (0.18 + 0.64 * (0.5 + 0.5 * Math.sin(t * 1.7)));
        pulse.position.copy(a1.clone().lerp(b1, u));
        pulse.visible = true;
      } else {
        link.visible = false;
        beam.visible = false;
        pulse.visible = false;
      }
      if (!reduce) {
        camera.position.x = 18 + Math.sin(t * 0.05) * 28;
        camera.position.z = 205 * Math.cos(t * 0.012);
        camera.lookAt(0, 0, 0);
      }
      renderer.render(scene, camera);
    }
    function frame(now) {
      if (visible && !document.hidden && !reduce) place((now - t0) / 1000);
      requestAnimationFrame(frame);
    }
    resize();
    place(0);
    window.addEventListener("resize", function () { resize(); place(reduce ? 0 : (performance.now() - t0) / 1000); });
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (entries) {
        visible = entries[0].isIntersecting;
        if (visible) place(reduce ? 0 : (performance.now() - t0) / 1000);
      }, { threshold: 0.05 }).observe(canvas);
    }
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden && visible) place(reduce ? 0 : (performance.now() - t0) / 1000);
    });
    if (!reduce) requestAnimationFrame(frame);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
