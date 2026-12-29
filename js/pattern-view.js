/* 3D antenna pattern. Dedicated theta/phi mesh so a narrow beam is sampled. */
(function (root) {
  var D2R = Math.PI / 180;
  var FLOOR = -40;

  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }

  function levelColor(db) {
    var t = clamp((db - FLOOR) / (0 - FLOOR), 0, 1);
    var r, g, b;
    if (t < 0.5) {
      var u = t / 0.5;
      r = 0.12 + 0.88 * u;
      g = 0.28 + 0.62 * u;
      b = 0.85 - 0.55 * u;
    } else {
      var v = (t - 0.5) / 0.5;
      r = 1;
      g = 0.90 - 0.72 * v;
      b = 0.30 - 0.22 * v;
    }
    return [r, g, b];
  }

  function radiusOf(db) {
    return Math.max(0.035, (Math.max(FLOOR, db) - FLOOR) / (0 - FLOOR));
  }

  function thetaList(hpbwDeg) {
    var hp = Math.max(0.04, hpbwDeg || 1);
    var fine = Math.max(0.02, Math.min(0.28, hp / 12));
    var near = Math.min(90, Math.max(10, 12 * hp));
    var out = [0];
    var t = 0;
    while (t < near - 1e-9) {
      t = Math.min(near, t + fine);
      out.push(t);
    }
    while (t < 90 - 1e-9) {
      t = Math.min(90, t + 1.15);
      out.push(t);
    }
    if (out.length > 520) {
      var slim = [0];
      var stride = Math.ceil(out.length / 500);
      for (var i = stride; i < out.length - 1; i += stride) slim.push(out[i]);
      slim.push(90);
      return slim;
    }
    return out;
  }

  function dir(thDeg, phDeg) {
    var th = thDeg * D2R, ph = phDeg * D2R;
    return {
      x: Math.sin(th) * Math.cos(ph),
      y: Math.cos(th),
      z: Math.sin(th) * Math.sin(ph)
    };
  }

  function buildMesh(sampleDb, hpbwDeg) {
    var thetas = thetaList(hpbwDeg);
    var phiStep = 3;
    var nPhi = Math.round(360 / phiStep);
    var positions = [];
    var colors = [];
    var indices = [];
    var rows = [];

    function pushVertex(th, ph) {
      var db = sampleDb(th, ph);
      var r = radiusOf(db);
      var d = dir(th, ph);
      positions.push(d.x * r, d.y * r, d.z * r);
      var c = levelColor(db);
      colors.push(c[0], c[1], c[2]);
      return positions.length / 3 - 1;
    }

    var pole = pushVertex(0, 0);
    for (var i = 1; i < thetas.length; i++) {
      var row = [];
      for (var j = 0; j < nPhi; j++) row.push(pushVertex(thetas[i], j * phiStep));
      rows.push(row);
    }

    for (var j0 = 0; j0 < nPhi; j0++) {
      var a = rows[0][j0], b = rows[0][(j0 + 1) % nPhi];
      indices.push(pole, a, b);
    }
    for (var ri = 0; ri < rows.length - 1; ri++) {
      for (var k = 0; k < nPhi; k++) {
        var i00 = rows[ri][k];
        var i01 = rows[ri][(k + 1) % nPhi];
        var i10 = rows[ri + 1][k];
        var i11 = rows[ri + 1][(k + 1) % nPhi];
        indices.push(i00, i10, i01);
        indices.push(i01, i10, i11);
      }
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  function line(points, color, opacity) {
    var geo = new THREE.BufferGeometry().setFromPoints(points);
    var mat = new THREE.LineBasicMaterial({
      color: color,
      transparent: opacity != null && opacity < 1,
      opacity: opacity == null ? 1 : opacity
    });
    return new THREE.Line(geo, mat);
  }

  function mount(canvas, hud, legend) {
    if (!root.THREE || !canvas) return null;
    var probeCanvas = document.createElement("canvas");
    var probe = probeCanvas.getContext("webgl") || probeCanvas.getContext("experimental-webgl");
    if (!probe) {
      canvas.insertAdjacentHTML("afterend", "<p class='cap'>The 3D pattern needs WebGL. The polar plot and tables still update.</p>");
      return null;
    }
    var renderer;
    try { renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true }); }
    catch (e) { return null; }
    renderer.setClearColor(0x071018, 1);
    var scene = new THREE.Scene();
    var camera = new THREE.PerspectiveCamera(38, 1, 0.05, 40);
    var controls = new THREE.OrbitControls(camera, canvas);
    camera.position.set(1.55, 1.05, 1.78);
    controls.target.set(0, 0.38, 0);
    controls.minDistance = 1.2;
    controls.maxDistance = 6;
    controls.update();
    camera.lookAt(controls.target);
    controls.addEventListener("change", function () { renderer.render(scene, camera); });

    var group = new THREE.Group();
    scene.add(group);
    var last = null;

    function clearGroup() {
      while (group.children.length) {
        var c = group.children[0];
        group.remove(c);
        if (c.geometry) c.geometry.dispose();
        if (c.material) c.material.dispose();
      }
    }

    function addAxes() {
      group.add(line([new THREE.Vector3(-1.15, 0, 0), new THREE.Vector3(1.15, 0, 0)], 0xf0a0a0, 0.85));
      group.add(line([new THREE.Vector3(0, -0.15, 0), new THREE.Vector3(0, 1.22, 0)], 0x86efac, 0.95));
      group.add(line([new THREE.Vector3(0, 0, -1.15), new THREE.Vector3(0, 0, 1.15)], 0x93c5fd, 0.85));
      var mark = new THREE.Mesh(
        new THREE.SphereGeometry(0.035, 12, 10),
        new THREE.MeshBasicMaterial({ color: 0xf8fafc })
      );
      mark.position.set(0, 1.08, 0);
      group.add(mark);
    }

    function resize() {
      var w = canvas.clientWidth || 480;
      var h = canvas.clientHeight || 420;
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
      renderer.setSize(w, h, false);
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
    }

    function drawLegend() {
      if (!legend) return;
      legend.innerHTML =
        "<div class='pat-scale' aria-hidden='true'></div>" +
        "<div class='pat-scale-labels'><span>0 dB</span><span>−20 dB</span><span>−40 dB floor</span></div>";
    }

    function draw(opts) {
      last = opts;
      clearGroup();
      addAxes();
      var ref = new THREE.Mesh(
        new THREE.SphereGeometry(1, 24, 16),
        new THREE.MeshBasicMaterial({ color: 0x1e3a5f, wireframe: true, transparent: true, opacity: 0.12 })
      );
      group.add(ref);
      var geo = buildMesh(opts.sampleDb, opts.hpbwDeg);
      var mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
        vertexColors: true,
        side: THREE.DoubleSide
      }));
      group.add(mesh);
      var wire = new THREE.Mesh(geo.clone(), new THREE.MeshBasicMaterial({
        color: 0xdbeafe,
        wireframe: true,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide
      }));
      group.add(wire);

      if (opts.scanDeg) {
        var d = dir(opts.scanDeg, opts.scanPhiDeg || 0);
        var tip = new THREE.Vector3(d.x * 1.12, d.y * 1.12, d.z * 1.12);
        group.add(line([new THREE.Vector3(0, 0, 0), tip], 0xfbbf24, 1));
        var scanMark = new THREE.Mesh(
          new THREE.SphereGeometry(0.032, 10, 8),
          new THREE.MeshBasicMaterial({ color: 0xfbbf24 })
        );
        scanMark.position.copy(tip);
        group.add(scanMark);
      }

      if (hud) {
        hud.textContent = (opts.title || "Pattern") +
          "   radius = (dB + 40) / 40   floor −40 dB";
      }
      drawLegend();
      resize();
    }

    window.addEventListener("resize", resize);
    resize();
    drawLegend();
    requestAnimationFrame(function () {
      resize();
      if (last) draw(last);
    });

    return { draw: draw, resize: resize };
  }

  root.RFPattern = { mount: mount, levelColor: levelColor, radiusOf: radiusOf };
})(typeof window !== "undefined" ? window : this);
