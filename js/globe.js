/* Shared cartography and screen-space annotations for the two globes. */
(function (root) {
  function canvasSize(canvas) {
    var w = canvas && canvas.clientWidth || 0;
    var h = canvas && canvas.clientHeight || 0;
    return { w: w, h: h, ok: w > 2 && h > 2 };
  }

  function world(p) {
    return new THREE.Vector3(p[0], p[2], -p[1]).divideScalar(RF.RE);
  }

  function worldDir(p) {
    return new THREE.Vector3(p[0], p[2], -p[1]).normalize();
  }

  function atlas() {
    var c = document.createElement("canvas");
    c.width = 2048; c.height = 1024;
    var g = c.getContext("2d");
    g.fillStyle = "#123b74";
    g.fillRect(0, 0, c.width, c.height);
    g.scale(c.width / 360, c.height / 180);
    g.translate(180, 90);
    g.lineJoin = "round";
    (root.RF_LAND || []).forEach(function (poly) {
      g.beginPath();
      poly.forEach(function (p) { g.lineTo(p[0], -p[1]); });
      g.closePath();
      g.fillStyle = "#267995";
      g.fill();
      g.strokeStyle = "#7dd7e5";
      g.lineWidth = 0.32;
      g.stroke();
      g.save();
      g.clip();
      g.fillStyle = "rgba(195,246,255,.38)";
      for (var y = -90; y < 90; y += 1.5) {
        for (var x = -180; x < 180; x += 1.5) g.fillRect(x, y, 0.54, 0.54);
      }
      g.restore();
    });
    g.beginPath();
    for (var i = -180; i <= 180; i += 15) {
      g.moveTo(i, -90); g.lineTo(i, 90);
      if (Math.abs(i) < 90) { g.moveTo(-180, i); g.lineTo(180, i); }
    }
    g.strokeStyle = "rgba(165,224,255,.32)";
    g.lineWidth = 0.19;
    g.stroke();
    return new THREE.CanvasTexture(c);
  }

  function earth(scene) {
    var vertex = `
      varying vec3 n;
      varying vec3 worldN;
      varying vec2 coords;
      void main() {
        n = normalMatrix * normal;
        worldN = normalize(position);
        coords = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`;
    // The local Three bundle exposes MeshBasicMaterial and its shader hook.
    var surface = new THREE.MeshBasicMaterial({map: atlas()});
    surface.userData.sun = {value: new THREE.Vector3(-0.35, 0.42, 0.84)};
    surface.onBeforeCompile = function (shader) {
      shader.uniforms.atlas = {value: surface.map};
      shader.uniforms.sun = surface.userData.sun;
      shader.vertexShader = vertex;
      shader.fragmentShader = `
        varying vec3 n;
        varying vec3 worldN;
        varying vec2 coords;
        uniform sampler2D atlas;
        uniform vec3 sun;
        void main() {
          vec3 v = normalize(n);
          float sunDot = dot(normalize(worldN), normalize(sun));
          float day = smoothstep(-.08, .16, sunDot);
          vec3 color = texture2D(atlas, coords).rgb * (.16 + .92 * day);
          color += vec3(.04,.18,.34) * pow(1.-v.z, 2.);
          color += vec3(.46,.85,1.) * pow(1.-v.z, 9.) * (.42 + .58 * day);
          gl_FragColor = vec4(color, 1.);
        }`;
    };
    scene.userData.earthSurface = surface;
    scene.add(new THREE.Mesh(new THREE.SphereGeometry(1, 128, 96), surface));
    // Back faces lie behind the opaque globe; fade outwards from its limb.
    var air = new THREE.MeshBasicMaterial({transparent: true, depthWrite: false});
    air.onBeforeCompile = function (shader) {
      shader.vertexShader = vertex;
      shader.fragmentShader = `
        varying vec3 n;
        void main() {
          vec3 v = normalize(n);
          float r = max(0., length(v.xy)*1.16 - 1.);
          float glow = .64*exp(-r*95.) + .31*exp(-r*24.);
          gl_FragColor = vec4(.2,.63,1., glow * (.84 + .32*v.y));
        }`;
    };
    scene.add(new THREE.Mesh(new THREE.SphereGeometry(1.16, 128, 96).scale(-1, 1, 1), air));
  }

  function webglAvailable() {
    try {
      var probe = document.createElement("canvas");
      return !!(probe.getContext("webgl") || probe.getContext("experimental-webgl") || probe.getContext("webgl2"));
    } catch (e) { return false; }
  }

  function mount(canvas) {
    if (!root.THREE || !webglAvailable()) return null;
    var renderer;
    try { renderer = new THREE.WebGLRenderer({canvas: canvas, antialias: true, alpha: true}); }
    catch (e) { return null; }
    if (!renderer.getContext()) return null;
    var camera = new THREE.PerspectiveCamera(4, 1, 0.5, 200);
    var scene = new THREE.Scene();
    earth(scene);
    var overlay = document.createElement("canvas");
    overlay.setAttribute("aria-hidden", "true");
    overlay.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
    canvas.after(overlay);
    var ctx = overlay.getContext("2d");
    var w, h, sky;

    function resize() {
      var size = canvasSize(canvas);
      if (!size.ok) return;
      w = size.w; h = size.h;
      var ratio = Math.min(2, devicePixelRatio || 1);
      renderer.setPixelRatio(ratio);
      renderer.setSize(w, h, false);
      overlay.width = canvas.width; overlay.height = canvas.height;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      sky = document.createElement("canvas");
      sky.width = w; sky.height = h;
      var g = sky.getContext("2d"), seed = 97;
      function rand() { seed = seed * 16807 % 2147483647; return seed / 2147483647; }
      for (var i = 0; i < w * h / 1450; i++) {
        var size = 0.5 + rand() * 1.1;
        g.fillStyle = "rgba(192,220,255," + (0.12 + rand() * 0.58) + ")";
        g.fillRect(rand() * w, rand() * h, size, size);
      }
      canvas.style.backgroundImage = "url(" + sky.toDataURL() + ")";
    }

    function project(v) {
      var p = v.clone().project(camera);
      return {x: (1 + p.x) * w / 2, y: (1 - p.y) * h / 2};
    }

    function visible(v) {
      var depth = v.dot(camera.position.clone().sub(v).normalize());
      return depth >= 0 || v.lengthSq() - depth * depth > 1;
    }

    function setSunEcef(sun) {
      var surface = scene.userData.earthSurface;
      if (!surface || !sun) return;
      surface.userData.sun.value.copy(worldDir(sun));
    }

    function drawTerminator(sun, color) {
      var ring, i, p, pen = false;
      if (!sun || !root.RF || !RF.terminatorEcef) return;
      ring = RF.terminatorEcef({ sunEcef: sun, samples: 96 });
      ctx.beginPath();
      for (i = 0; i < ring.length; i++) {
        p = world(ring[i]);
        if (!visible(p)) { pen = false; continue; }
        p = project(p);
        if (pen) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y);
        pen = true;
      }
      ctx.strokeStyle = color || "#f3e2a0";
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    function render() {
      var sun = root.RF && root.RF.sunEcef ? root.RF.sunEcef().ecef : null;
      if (sun) setSunEcef(sun);
      renderer.render(scene, camera);
      ctx.clearRect(0, 0, w, h);
      if (sun) drawTerminator(sun);
    }
    function marker(p, color, r, ring) {
      ctx.save();
      ctx.translate(p.x, p.y);
      var glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 5*r);
      glow.addColorStop(0, color);
      glow.addColorStop(1, color + "00");
      ctx.globalAlpha = 0.52;
      ctx.fillStyle = glow;
      ctx.fillRect(-5*r, -5*r, 10*r, 10*r);
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#fff";
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      if (ring) {
        ctx.beginPath(); ctx.arc(0, 0, r + 5, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.restore();
    }
    resize();
    return {camera: camera, scene: scene, ctx: ctx, project: project, visible: visible,
      render: render, resize: resize, marker: marker, setSunEcef: setSunEcef,
      drawTerminator: drawTerminator};
  }
  var api = {mount: mount, world: world, worldDir: worldDir, canvasSize: canvasSize};
  root.RFGlobe = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
