/* Landing-page globe: LEO planes, ground stations, and one steerable link.
   Pauses when offscreen or when the tab is hidden. Reduced motion draws one frame. */
(function () {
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
    try { renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: false }); }
    catch (e) { return; }
    renderer.setClearColor(0x071018, 1);
    var scene = new THREE.Scene();
    var camera = new THREE.PerspectiveCamera(36, 1, 0.1, 2000);
    camera.position.set(0, 40, 210);
    camera.lookAt(0, 0, 0);

    var RE = RF.RE;
    function v3(p) { return new THREE.Vector3(p[0] / 100, p[2] / 100, -p[1] / 100); }
    var earth = new THREE.Group();
    scene.add(earth);
    earth.add(new THREE.Mesh(new THREE.SphereGeometry(RE / 100, 48, 32), new THREE.MeshBasicMaterial({ color: 0x1a4d78 })));
    var la, lo, pts, f, l;
    for (la = -60; la <= 60; la += 30) {
      pts = [];
      for (lo = 0; lo <= 360; lo += 6) {
        f = la * Math.PI / 180; l = lo * Math.PI / 180;
        pts.push(v3([RE * Math.cos(f) * Math.cos(l), RE * Math.cos(f) * Math.sin(l), RE * Math.sin(f)]));
      }
      earth.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x8fb4d4, transparent: true, opacity: 0.35 })));
    }
    if (window.RF_LAND) {
      RF_LAND.forEach(function (poly) {
        var lp = poly.map(function (q) {
          var lat = q[1] * Math.PI / 180, lon = q[0] * Math.PI / 180, rr = RE * 1.006;
          return v3([rr * Math.cos(lat) * Math.cos(lon), rr * Math.cos(lat) * Math.sin(lon), rr * Math.sin(lat)]);
        });
        earth.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(lp), new THREE.LineBasicMaterial({ color: 0xd7c7a1 })));
      });
    }

    var sats = [];
    var planes = 4, per = 6, inc = 53 * Math.PI / 180, h = 550;
    var a = RE + h;
    for (var p = 0; p < planes; p++) {
      var raan = p * Math.PI / 2;
      var track = [];
      for (var k = 0; k <= 120; k++) track.push(v3(RF.circularOrbitEcef(a, inc, raan, 2 * Math.PI * k / 120, 0)));
      scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(track), new THREE.LineBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.35 })));
      for (var s = 0; s < per; s++) {
        var mesh = new THREE.Mesh(new THREE.SphereGeometry(0.7, 8, 8), new THREE.MeshBasicMaterial({ color: 0xe0f2fe }));
        scene.add(mesh);
        sats.push({ mesh: mesh, raan: raan, u0: 2 * Math.PI * s / per + p * 0.2 });
      }
    }
    var stations = [[47.6, -122.2], [51.5, -0.1], [35.7, 139.7], [-33.9, 151.2]];
    var stationMeshes = stations.map(function (st) {
      var m = new THREE.Mesh(new THREE.SphereGeometry(0.8, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffd166 }));
      m.position.copy(v3(RF.ecef(st[0], st[1], RE * 1.01)));
      scene.add(m);
      return { lat: st[0], lon: st[1], mesh: m };
    });
    var linkGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    var link = new THREE.Line(linkGeo, new THREE.LineBasicMaterial({ color: 0xf8fafc }));
    scene.add(link);
    var beam = new THREE.Mesh(new THREE.ConeGeometry(4, 18, 16, 1, true), new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.28, side: THREE.DoubleSide }));
    scene.add(beam);

    var n = Math.sqrt(RF.MU / (a * a * a));
    var t0 = performance.now();
    var visible = true;
    var running = true;

    function resize() {
      var w = canvas.clientWidth || 480, hgt = canvas.clientHeight || 420;
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
      renderer.setSize(w, hgt, false);
      camera.aspect = w / hgt;
      camera.updateProjectionMatrix();
    }
    function place(t) {
      var best = null, bestEl = -90, bestSat = null;
      sats.forEach(function (sat) {
        var ecef = RF.circularOrbitEcef(a, inc, sat.raan, sat.u0 + n * t, 0);
        sat.mesh.position.copy(v3(ecef));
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
        var mid = a1.clone().add(b1).multiplyScalar(0.5);
        beam.position.copy(a1.clone().lerp(b1, 0.18));
        beam.lookAt(b1);
        beam.rotateX(Math.PI / 2);
        beam.visible = true;
      } else {
        link.visible = false;
        beam.visible = false;
      }
      if (!reduce) {
        camera.position.x = Math.sin(t * 0.05) * 40;
        camera.position.z = 210 * Math.cos(t * 0.015);
        camera.lookAt(0, 0, 0);
      }
      renderer.render(scene, camera);
    }
    function frame(now) {
      if (!running) return;
      if (visible && !document.hidden && !reduce) place((now - t0) / 1000);
      requestAnimationFrame(frame);
    }
    resize();
    place(0);
    window.addEventListener("resize", function () { resize(); place(0); });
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
