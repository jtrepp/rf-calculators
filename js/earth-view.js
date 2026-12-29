/* 3D Earth view for the link budget. Uses the vendored three.js bundle. */
(function (root) {
  var RE = 6371;
  function v3(p) { return new THREE.Vector3(p[0] / 100, p[2] / 100, -p[1] / 100); }

  function labelSprite(text, color) {
    var c = document.createElement("canvas");
    c.width = 512; c.height = 128;
    var g = c.getContext("2d");
    g.clearRect(0, 0, 512, 128);
    g.font = "600 42px Helvetica, Arial, sans-serif";
    g.fillStyle = color || "#f4f7fb";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, 256, 64);
    var tex = new THREE.CanvasTexture(c);
    var mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    var sp = new THREE.Sprite(mat);
    sp.scale.set(18, 4.5, 1);
    return sp;
  }

  function line(points, color, opacity) {
    var geo = new THREE.BufferGeometry().setFromPoints(points);
    var mat = new THREE.LineBasicMaterial({ color: color, transparent: opacity != null, opacity: opacity == null ? 1 : opacity });
    return new THREE.Line(geo, mat);
  }

  function mount(canvas, hud) {
    if (!root.THREE || !canvas) return null;
    var probeCanvas = document.createElement("canvas");
    var probe = probeCanvas.getContext("webgl") || probeCanvas.getContext("experimental-webgl");
    if (!probe) {
      if (hud) hud.textContent = "The Earth view needs WebGL. The budget numbers still calculate.";
      return null;
    }
    var renderer;
    try { renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: false }); }
    catch (e) { return null; }
    renderer.setClearColor(0x071018, 1);
    var scene = new THREE.Scene();
    var camera = new THREE.PerspectiveCamera(38, 1, 0.1, 4000);
    var controls = new THREE.OrbitControls(camera, canvas);
    controls.enableDamping = false;
    controls.minDistance = 80;
    controls.maxDistance = 900;
    var earth = new THREE.Group();
    scene.add(earth);

    var R = RE / 100;
    earth.add(new THREE.Mesh(new THREE.SphereGeometry(R, 48, 32), new THREE.MeshBasicMaterial({ color: 0x1b4f78 })));
    var grat = 0x8fb4d4;
    var la, lo, pts, f, l;
    for (la = -60; la <= 60; la += 30) {
      pts = [];
      for (lo = 0; lo <= 360; lo += 4) {
        f = la * Math.PI / 180; l = lo * Math.PI / 180;
        pts.push(v3([RE * Math.cos(f) * Math.cos(l), RE * Math.cos(f) * Math.sin(l), RE * Math.sin(f)]));
      }
      earth.add(line(pts, la === 0 ? 0xd6e6f5 : grat, 0.55));
    }
    for (lo = 0; lo < 360; lo += 30) {
      pts = [];
      for (la = -90; la <= 90; la += 4) {
        f = la * Math.PI / 180; l = lo * Math.PI / 180;
        pts.push(v3([RE * Math.cos(f) * Math.cos(l), RE * Math.cos(f) * Math.sin(l), RE * Math.sin(f)]));
      }
      earth.add(line(pts, grat, 0.4));
    }
    if (root.RF_LAND) {
      root.RF_LAND.forEach(function (poly) {
        var lp = poly.map(function (q) {
          var lat = q[1] * Math.PI / 180, lon = q[0] * Math.PI / 180;
          var rr = RE * 1.004;
          return v3([rr * Math.cos(lat) * Math.cos(lon), rr * Math.cos(lat) * Math.sin(lon), rr * Math.sin(lat)]);
        });
        earth.add(line(lp, 0xd7c7a1, 0.95));
      });
    }

    var dyn = new THREE.Group();
    scene.add(dyn);
    var state = { playing: false, t: 0, speed: 20, last: null, mode: "geo", framed: null, lastState: null };

    function destination(lat, lon, bearingDeg, centralDeg) {
      var lat1 = lat * Math.PI / 180, lon1 = lon * Math.PI / 180;
      var br = bearingDeg * Math.PI / 180, d = centralDeg * Math.PI / 180;
      var lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(br));
      var lon2 = lon1 + Math.atan2(Math.sin(br) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
      return { lat: lat2 * 180 / Math.PI, lon: lon2 * 180 / Math.PI };
    }

    function frameFor(mode) {
      if (state.framed === mode) return;
      state.framed = mode;
      if (mode === "leo") camera.position.set(110, 80, 190);
      else camera.position.set(150, 95, 250);
      controls.target.set(0, 0, 0);
      controls.update();
    }

    function clearDyn() {
      while (dyn.children.length) {
        var c = dyn.children[0];
        dyn.remove(c);
        if (c.geometry) c.geometry.dispose();
        if (c.material) {
          if (c.material.map) c.material.map.dispose();
          c.material.dispose();
        }
      }
    }

    function stationPoint(lat, lon) {
      var p = root.RF.ecef(lat, lon, RE * 1.01);
      return v3(p);
    }

    function footprintRing(lat, lon, centralRad) {
      var pts = [];
      var lat0 = lat * Math.PI / 180, lon0 = lon * Math.PI / 180;
      for (var b = 0; b <= 360; b += 4) {
        var br = b * Math.PI / 180;
        var la2 = Math.asin(Math.sin(lat0) * Math.cos(centralRad) + Math.cos(lat0) * Math.sin(centralRad) * Math.cos(br));
        var lon2 = lon0 + Math.atan2(Math.sin(br) * Math.sin(centralRad) * Math.cos(lat0), Math.cos(centralRad) - Math.sin(lat0) * Math.sin(la2));
        var rr = RE * 1.006;
        pts.push(v3([rr * Math.cos(la2) * Math.cos(lon2), rr * Math.cos(la2) * Math.sin(lon2), rr * Math.sin(la2)]));
      }
      return pts;
    }

    function elevationArc(site, sat, elDeg) {
      var up = site.clone().normalize();
      var toSat = sat.clone().sub(site).normalize();
      var horiz = toSat.clone().sub(up.clone().multiplyScalar(toSat.dot(up))).normalize();
      var pts = [];
      var n = 24;
      var el = Math.max(0, elDeg) * Math.PI / 180;
      for (var i = 0; i <= n; i++) {
        var a = el * i / n;
        var dir = horiz.clone().multiplyScalar(Math.cos(a)).add(up.clone().multiplyScalar(Math.sin(a)));
        pts.push(site.clone().add(dir.multiplyScalar(8)));
      }
      return pts;
    }

    function resize() {
      var w = canvas.clientWidth || 640;
      var h = canvas.clientHeight || 420;
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }

    function frame() {
      renderer.render(scene, camera);
    }

    function update(s) {
      if (!s) return;
      state.lastState = s;
      state.mode = s.mode === "leo" ? "leo" : "geo";
      frameFor(state.mode);
      clearDyn();
      var site = stationPoint(s.lat, s.lon);
      var marker = new THREE.Mesh(new THREE.SphereGeometry(0.7, 12, 10), new THREE.MeshBasicMaterial({ color: 0xffd166 }));
      marker.position.copy(site);
      dyn.add(marker);
      var sl = labelSprite("Station", "#ffe8a3");
      sl.position.copy(site.clone().multiplyScalar(1.08));
      dyn.add(sl);

      var satEcef;
      if (s.mode === "leo") {
        var a = RE + s.h;
        var inc = (s.inc == null ? 53 : s.inc) * Math.PI / 180;
        var raan = (s.raan == null ? 0 : s.raan) * Math.PI / 180;
        var n = Math.sqrt(root.RF.MU / (a * a * a));
        var track = [];
        for (var k = 0; k <= 180; k++) {
          track.push(v3(root.RF.circularOrbitEcef(a, inc, raan, 2 * Math.PI * k / 180, 0)));
        }
        dyn.add(line(track, 0x7dd3fc, 0.85));
        if (s.followOrbit) {
          var u = (s.u0 == null ? 0 : s.u0) * Math.PI / 180 + n * state.t;
          satEcef = root.RF.circularOrbitEcef(a, inc, raan, u, 0);
        } else {
          var sub = destination(s.lat, s.lon, 0, s.psi == null ? 8 : s.psi);
          satEcef = root.RF.ecef(sub.lat, sub.lon, a);
        }
      } else {
        var rs = RE + (s.h || root.RF.GEO_H);
        var lon = (s.satLon || 0) * Math.PI / 180;
        satEcef = [rs * Math.cos(lon), rs * Math.sin(lon), 0];
      }
      var look = root.RF.lookFromSite(s.lat, s.lon, satEcef);
      var drawEcef = satEcef;
      if (s.mode !== "leo") {
        /* Draw GEO closer than true scale so the Earth stays readable. Range labels stay true. */
        var vis = (RE * 2.35) / Math.hypot(satEcef[0], satEcef[1], satEcef[2]);
        drawEcef = [satEcef[0] * vis, satEcef[1] * vis, satEcef[2] * vis];
      }
      var sat = v3(drawEcef);
      var satMesh = new THREE.Mesh(new THREE.SphereGeometry(s.mode === "leo" ? 0.9 : 1.1, 12, 10), new THREE.MeshBasicMaterial({ color: 0x7dd3fc }));
      satMesh.position.copy(sat);
      dyn.add(satMesh);
      var satLab = labelSprite(s.mode === "leo" ? "LEO" : "GEO", "#d7f3ff");
      satLab.position.copy(sat.clone().add(new THREE.Vector3(0, 3.2, 0)));
      dyn.add(satLab);

      dyn.add(line([site, sat], 0xf4f7fb, 0.9));
      if (look.el > -5) dyn.add(line(elevationArc(site, sat, look.el), 0xffd166, 1));
      var elLab = labelSprite("El " + look.el.toFixed(1) + " deg", "#ffe8a3");
      elLab.position.copy(site.clone().add(new THREE.Vector3(0, 6, 0)));
      dyn.add(elLab);
      var rgLab = labelSprite(look.range.toFixed(0) + " km", "#f4f7fb");
      rgLab.position.copy(site.clone().lerp(sat, 0.45));
      dyn.add(rgLab);

      var elMin = s.elMin == null ? 10 : s.elMin;
      var fpCenterLat = s.lat, fpCenterLon = s.lon, central;
      if (s.mode === "leo") {
        var subR = Math.hypot(satEcef[0], satEcef[1], satEcef[2]);
        fpCenterLat = Math.asin(satEcef[2] / subR) * 180 / Math.PI;
        fpCenterLon = Math.atan2(satEcef[1], satEcef[0]) * 180 / Math.PI;
        central = root.RF.footprintCentralAngle(s.h, elMin);
      } else {
        central = root.RF.footprintCentralAngle(s.h || root.RF.GEO_H, elMin);
        fpCenterLat = 0;
        fpCenterLon = s.satLon || 0;
      }
      dyn.add(line(footprintRing(fpCenterLat, fpCenterLon, central), 0x86efac, 0.95));

      if (hud) {
        hud.textContent = "Elevation " + look.el.toFixed(1) + "°   Azimuth " + look.az.toFixed(1) +
          "°   Range " + look.range.toFixed(0) + " km   Footprint at " + elMin + "° min elevation";
      }
      frame();
      return look;
    }

    camera.position.set(320, 210, 640);
    controls.target.set(0, 0, 0);
    controls.addEventListener("change", frame);
    window.addEventListener("resize", function () { resize(); frame(); });
    resize();
    frame();

    var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    function tick(ts) {
      if (state.playing && state.mode === "leo" && !reduce && !document.hidden) {
        if (state.last == null) state.last = ts;
        var dt = Math.min(0.1, (ts - state.last) / 1000);
        state.last = ts;
        state.t += dt * state.speed;
        if (state.lastState) {
          state.lastState.followOrbit = true;
          update(state.lastState);
        }
        if (state.onTick) state.onTick(state.t);
      } else state.last = ts;
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);

    return {
      update: update,
      setTime: function (t) { state.t = t; },
      getTime: function () { return state.t; },
      play: function (on) { state.playing = !!on; state.last = null; },
      setSpeed: function (v) { state.speed = v; },
      setMode: function (m) { state.mode = m; frameFor(m === "leo" ? "leo" : "geo"); },
      resize: resize
    };
  }

  root.RFEarth = { mount: mount };
})(typeof window !== "undefined" ? window : this);
