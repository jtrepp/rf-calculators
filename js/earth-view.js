/* Geometry in Earth radii. Project annotations after OrbitControls moves the camera. */
(function (root) {
  var rad = Math.PI / 180;
  function mount(canvas, hud) {
    var view = RFGlobe.mount(canvas);
    if (!view) return null;
    var camera = view.camera, g = view.ctx, world = RFGlobe.world;
    var RE = RF.RE, V = THREE.Vector3;
    camera.position.set(0, 0, 32);
    var controls = new THREE.OrbitControls(camera, canvas);
    controls.minDistance = 8;
    controls.maxDistance = 100;
    var w, h, site, sat, horizon, elevation, range, footprint, orbit, satName;
    var state, frameKey, time = 0, speed = 20, playing = false, visible = true, raf, last;
    var motion = matchMedia('(prefers-reduced-motion: reduce)');
    hud.innerHTML = '<span>Elevation <b></b></span> <span>Azimuth <b></b></span> ' +
      '<span>Slant range <b></b></span> <span></span>';
    var values = hud.querySelectorAll('b');

    function destination(lat, lon, bearingDeg, centralDeg) {
      var lat1 = lat * Math.PI / 180, lon1 = lon * Math.PI / 180;
      var br = bearingDeg * Math.PI / 180, d = centralDeg * Math.PI / 180;
      var lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(br));
      var lon2 = lon1 + Math.atan2(Math.sin(br) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
      return { lat: lat2 * 180 / Math.PI, lon: lon2 * 180 / Math.PI };
    }

    function orbitPoint(s, u) {
      return RF.circularOrbitEcef(RE + s.h, s.inc * rad, s.raan * rad, u, 0);
    }

    function satellite(s) {
      if (s.followOrbit) {
        var a = RE + s.h;
        return orbitPoint(s, s.u0 * rad + time * Math.sqrt(RF.MU / (a*a*a)));
      }
      if (s.mode === 'geo') return RF.ecef(0, s.satLon, RE + RF.GEO_H);
      var pos = s.mode === 'leo' ? destination(s.lat, s.lon, 0, s.psi) :
        destination(s.lat, s.lon, s.lat >= 0 ? 180 : 0, RF.centralAngleFromEl(s.h, s.el));
      return RF.ecef(pos.lat, pos.lon, RE + s.h);
    }

    function tangent(v, up) {
      var t = v.clone().projectOnPlane(up);
      if (t.lengthSq() < 1e-12) t = new V(1, 0, 0).cross(up);
      if (t.lengthSq() < 1e-12) t = new V(0, 0, 1).cross(up);
      return t.normalize();
    }

    // Construct the camera in the local vertical / link plane. For a pass,
    // use the flight direction at closest approach, so the view never flips.
    function fit() {
      var low = state.h <= 5000, phone = w < 600;
      var along = horizon;
      if (state.followOrbit) {
        var normal = world(orbitPoint(state, 0)).cross(world(orbitPoint(state, Math.PI/2)));
        along = normal.cross(site).normalize();
      }
      var eye = along.clone().cross(site).addScaledVector(site, low ? 0.38 : 0.55).normalize();
      var outward = tangent(site, eye);
      var roll = (low ? 90 : phone ? 130 : 41) * rad;
      var right = outward.clone().multiplyScalar(Math.cos(roll)).addScaledVector(along, Math.sin(roll));
      camera.up.copy(eye).cross(right).normalize();
      var radius;
      if (low) {
        // A horizon close-up keeps even a 550 km pass legible.
        var extent = state.followOrbit ? Math.sqrt(Math.pow(1 + state.h/RE, 2) - 1) : sat.distanceTo(site);
        radius = Math.min(h * 1.72, (w/2 - 42) / Math.max(0.1, extent), h*0.3*RE/state.h);
        controls.target.copy(site).addScaledVector(camera.up, 0.08*h/radius);
      } else {
        var x = sat.dot(right), y = sat.dot(camera.up);
        var left = Math.min(-1, x), bottom = Math.min(-1, y);
        var width = Math.max(1, x) - left, height = Math.max(1, y) - bottom;
        radius = Math.min((w - 100)/width, (h - (phone ? 90 : 52))/height);
        controls.target.copy(right).multiplyScalar(left + width/2).addScaledVector(camera.up, bottom + height/2);
      }
      camera.aspect = w / h;
      camera.fov = 2 * Math.atan(h / (64 * radius)) / rad;
      camera.position.copy(controls.target).addScaledVector(eye, 32);
      camera.updateProjectionMatrix();
      controls.update();
    }

    function path(points, color, width) {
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

    function label(p, text, color, dx, dy) {
      if (p.x < 0 || p.x > w || p.y < 0 || p.y > h) return;
      g.font = '600 ' + (w < 600 ? 13 : 15) + 'px Helvetica, Arial, sans-serif';
      var width = g.measureText(text).width + 18;
      var x = Math.max(6, Math.min(w - width - 6, p.x + dx - width/2));
      var y = Math.max(6, Math.min(h - 34, p.y + dy - 14));
      g.fillStyle = '#071327ec';
      g.beginPath(); g.roundRect(x, y, width, 28, 6); g.fill();
      g.fillStyle = color; g.textBaseline = 'middle'; g.fillText(text, x + 9, y + 15);
    }

    function spacecraft(p) {
      g.save();
      g.translate(p.x,p.y);
      g.rotate(-0.35);
      if (w < 600) g.scale(0.84,0.84);
      g.shadowColor = '#7cd7ff'; g.shadowBlur = 10;
      g.fillStyle = '#edfaff';
      g.fillRect(-6,-7,12,14);
      g.fillRect(-11,-1,22,2);
      g.shadowBlur = 0;
      g.lineWidth = 1;
      g.strokeStyle = '#abe5ff';
      g.fillStyle = '#2260a2';
      for (var i=0; i<3; i++) {
        var x = 10+i*5;
        g.fillRect(x,-5,5,10); g.strokeRect(x,-5,5,10);
        g.fillRect(-x-5,-5,5,10); g.strokeRect(-x-5,-5,5,10);
      }
      g.restore();
    }

    function annotate() {
      var a = view.project(site), b = view.project(sat);
      var gold = '#ffcf60', blue = '#92e2ff';
      var dx = b.x-a.x, dy = b.y-a.y, length = Math.hypot(dx, dy);
      var low = state.h <= 5000, phone = w < 600;
      var sign = dx >= 0 ? 1 : -1;
      if (view.visible(site) && view.visible(sat)) {
        var base = view.project(site.clone().add(horizon));
        var start = Math.atan2(base.y-a.y, base.x-a.x);
        var end = Math.atan2(dy, dx);
        var angle = Math.atan2(Math.sin(end-start), Math.cos(end-start));
        function at(t, r) { return {x:a.x+r*Math.cos(t), y:a.y+r*Math.sin(t)}; }
        if (elevation > 0) {
          var r = Math.min(phone ? 41 : 68, Math.max(24, length*0.58));
          g.setLineDash([5, 4]);
          line(a, at(start, r*1.55), gold, 1.5);
          if (length < r) line(b, at(end, r), blue, 1);
          g.setLineDash([]);
          g.beginPath(); g.moveTo(a.x, a.y);
          g.arc(a.x, a.y, r, start, start+angle, angle<0);
          g.fillStyle = '#ffc44638'; g.fill();
          g.beginPath(); g.arc(a.x, a.y, r, start, start+angle, angle<0);
          g.strokeStyle = gold; g.lineWidth = 3; g.stroke();
          var pos = at(start+angle/2, r+30);
          label(pos, elevation.toFixed(1)+'°', gold, low ? sign*16 : phone ? 25 : 12, low ? 21 : 0);
        }
        if (elevation <= 0) g.setLineDash([5,5]);
        line(a,b,'#06264499',5); line(a,b,'#e5f9ff',2);
        g.setLineDash([]);
        if (length > 205) {
          var offset = sign * (23 + 36*Math.abs(dy/length));
          label(at(end,length*0.65), range.toFixed(0)+' km', '#ecf8ff', dy/length*offset, -dx/length*offset);
        }
      }
      if (view.visible(site)) {
        view.marker(a, gold, 5, true);
        label(a,'Station',gold,low || phone ? 0 : -56,low || phone ? 34 : -24);
      }
      if (view.visible(sat)) {
        spacecraft(b);
        label(b,satName,blue,low || !phone ? 0 : 66,low || !phone ? -34 : 0);
      }
    }

    function render() {
      if (!state || !visible || document.hidden) return;
      view.render();
      if (orbit) path(orbit, '#7dd8ff', 1.5);
      g.shadowColor = '#29e5a6'; g.shadowBlur = 7;
      path(footprint, '#64ffc0', 2.5);
      g.shadowBlur = 0;
      annotate();
    }

    function update(s) {
      state = s;
      w = canvas.clientWidth; h = canvas.clientHeight;
      var pos = satellite(s), look = RF.lookFromSite(s.lat, s.lon, pos);
      site = world(RF.ecef(s.lat, s.lon, RE));
      sat = world(pos);
      var sub = sat.clone().normalize();
      horizon = tangent(sat, site);
      // Shorten only the drawn segment, not its direction or the coverage cap.
      if (s.h > 8000) {
        var link = sat.clone().sub(site).clampLength(0, w < 600 ? 1.45 : 2.45);
        sat.copy(site).add(link);
      }
      satName = s.mode === 'geo' ? 'GEO' : s.mode === 'leo' ? 'LEO' : 'Satellite';
      elevation = s.followOrbit ? look.el : s.hudEl;
      range = s.followOrbit ? look.range : s.hudRange;
      var az = s.hudAz == null || s.followOrbit ? look.az : s.hudAz;
      var central = RF.footprintCentralAngle(s.h, s.elMin);
      var axis = tangent(new V(0,1,0), sub), side = axis.clone().cross(sub);
      footprint = [];
      for (var i = 0; i <= 360; i++) {
        footprint.push(sub.clone().multiplyScalar(Math.cos(central))
          .addScaledVector(axis, Math.sin(central)*Math.cos(i*rad))
          .addScaledVector(side, Math.sin(central)*Math.sin(i*rad)));
      }
      var key = [s.mode,s.h,s.lat,s.lon,s.followOrbit,s.raan,s.inc,s.followOrbit ? '' : s.el,s.satLon].join('/');
      if (frameKey !== key) {
        frameKey = key;
        orbit = null;
        if (s.followOrbit) {
          orbit = [];
          for (var k=0; k<=360; k++) orbit.push(world(orbitPoint(s,k*rad)));
        }
        fit();
      }
      values[0].textContent = elevation.toFixed(2)+'°';
      values[1].textContent = az.toFixed(1)+'°';
      values[2].textContent = range.toFixed(2)+' km';
      hud.lastElementChild.textContent = '◯  Footprint at '+s.elMin+'° min elevation';
      render();
      return look;
    }

    function reset() { if (state) { fit(); render(); } }
    function resize() { view.resize(); frameKey = null; if (state) update(state); }
    controls.addEventListener('change', render);
    window.addEventListener('resize', resize);

    function tick(ts) {
      if (last != null && ts-last < 32) { raf = requestAnimationFrame(tick); return; }
      if (last != null) time += Math.min(0.1, (ts-last)/1000)*speed;
      last = ts;
      var previous = state;
      if (api.onTick) api.onTick(time);
      if (playing && state.followOrbit) {
        // The budget callback already refreshed the view on calculation ticks.
        if (previous === state) update(state);
        raf = requestAnimationFrame(tick);
      }
    }
    function sync() {
      cancelAnimationFrame(raf);
      last = null;
      if (!visible || document.hidden) return;
      render();
      if (playing && !motion.matches) raf = requestAnimationFrame(tick);
    }
    if ('IntersectionObserver' in window) new IntersectionObserver(function (entries) {
      visible = entries[0].isIntersecting; sync();
    }).observe(canvas);
    document.addEventListener('visibilitychange', sync);
    motion.addEventListener('change', sync);
    var api = {
      update: update, reset: reset, resize: resize,
      setTime: function (t) { time = t; }, getTime: function () { return time; },
      play: function (on) { playing = on; sync(); },
      setSpeed: function (v) { speed = v; },
      onTick: null
    };
    return api;
  }
  root.RFEarth = {mount: mount};
})(window);
