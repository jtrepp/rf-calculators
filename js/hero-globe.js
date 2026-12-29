/* Four circular LEO planes, with the highest visible satellite serving Seattle. */
(function () {
  var canvas = document.getElementById('heroGlobe');
  var readout = document.getElementById('heroLink');
  var view = RFGlobe.mount(canvas);
  if (!view) {
    readout.textContent = 'Globe requires WebGL';
    return;
  }
  var camera = view.camera, g = view.ctx, world = RFGlobe.world;
  var a = RF.RE + 550, inc = 53 * Math.PI / 180, n = Math.sqrt(RF.MU / (a*a*a));
  var satellites = [], tracks = [];
  for (var p = 0; p < 4; p++) {
    var raan = p * Math.PI / 2, track = [];
    for (var k = 0; k <= 240; k++) {
      track.push(world(RF.circularOrbitEcef(a, inc, raan, 2*Math.PI*k/240, 0)));
    }
    var line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(track),
      new THREE.LineBasicMaterial({color: 0xaceaff, transparent: true, opacity: 0.64}));
    view.scene.add(line);
    tracks.push({raan: raan, line: line});
    for (var s = 0; s < 6; s++) {
      satellites.push({raan: raan, u: 2*Math.PI*s/6 + p*0.2});
    }
  }
  var stations = [[47.6,-122.2],[51.5,-0.1],[35.7,139.7],[-33.9,151.2]].map(function (loc) {
    return world(RF.ecef(loc[0], loc[1], RF.RE));
  });

  function beam(site, sat, t, scale) {
    g.save();
    g.translate(site.x, site.y);
    var dx = sat.x - site.x, dy = sat.y - site.y;
    var length = Math.hypot(dx, dy);
    g.rotate(Math.atan2(dy, dx));
    var light = g.createLinearGradient(0, 0, length, 0);
    light.addColorStop(0, '#ffb72d33'); light.addColorStop(1, '#ffe5a4eb');
    g.fillStyle = light;
    g.beginPath(); g.moveTo(0, -11*scale); g.lineTo(length, 0); g.lineTo(0, 11*scale); g.fill();
    g.shadowBlur = 9; g.shadowColor = '#ffae20';
    g.fillStyle = '#ffdc83'; g.fillRect(0, -1, length, 2);
    g.fillStyle = '#fff'; g.fillRect(length * ((t/2 + 0.4) % 1), -2, 4, 4);
    g.restore();
    view.marker(sat, '#ffda84', 4*scale, false);
  }

  function orbitTrack(raan, gmst) {
    var track = [];
    for (var k = 0; k <= 240; k++) {
      track.push(world(RF.circularOrbitEcef(a, inc, raan, 2*Math.PI*k/240, gmst)));
    }
    return track;
  }

  function draw(t) {
    var w = canvas.clientWidth, h = canvas.clientHeight, scale = Math.min(1, w / 450);
    var radius = Math.min(w, h) * 0.415;
    var simT = t * 6;
    var gmst = RF.gmstRad(simT);
    camera.aspect = w / h;
    camera.fov = 2 * Math.atan(h / (2*radius*32)) * 180 / Math.PI;
    camera.position.copy(world(RF.ecef(22 + 5*Math.sin(t*0.067), -90 + 16*Math.sin(t*0.051), RF.RE*32)));
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    tracks.forEach(function (tr) {
      tr.line.geometry.dispose();
      tr.line.geometry = new THREE.BufferGeometry().setFromPoints(orbitTrack(tr.raan, gmst));
    });
    view.render();
    var best, elevation = 5;
    // Start during a visible pass and advance the constellation at 6x.
    satellites.forEach(function (sat) {
      var pos = RF.circularOrbitEcef(a, inc, sat.raan, sat.u + 29*Math.PI/180 + n*simT, gmst);
      var v = world(pos);
      if (!view.visible(v)) return;
      var point = view.project(v);
      view.marker(point, '#88daff', 2.7*scale, false);
      var el = RF.lookFromSite(47.6, -122.2, pos).el;
      if (el > elevation) { elevation = el; best = point; }
    });
    var site = view.project(stations[0]);
    if (best) beam(site, best, t, scale);
    stations.forEach(function (v, i) {
      if (view.visible(v)) view.marker(view.project(v), '#ffc44d', (i ? 3 : 4.5)*scale, true);
    });
    var label = best ? 'Seattle · ' + elevation.toFixed(1) + '° elevation' : 'Seattle · no link';
    if (label !== readout.textContent) readout.textContent = label;
  }

  var motion = matchMedia('(prefers-reduced-motion: reduce)');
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
  if ('IntersectionObserver' in window) new IntersectionObserver(function (entries) {
    visible = entries[0].isIntersecting;
    sync();
  }).observe(canvas);
  window.addEventListener('resize', function () { view.resize(); sync(); });
  motion.addEventListener('change', sync);
  document.addEventListener('visibilitychange', sync);
  sync();
})();
