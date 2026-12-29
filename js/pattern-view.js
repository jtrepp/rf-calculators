/* Angular relief: radial distance is theta, height and color are dB.
   Sample the supplied RF function directly, including off-axis array lobes. */
(function (root) {
  var FLOOR = -40, TAU = 2 * Math.PI;

  function buildMesh(opts, limit) {
    var rows = 200, cols = opts.planar ? 288 : 144;
    var positions = [], indices = [];
    for (var i = 0; i <= rows; i++) {
      var r = i / rows, theta = r * limit;
      var dishDb = opts.planar ? null : opts.sampleDb(theta, 0);
      for (var j = 0; j < cols; j++) {
        var phi = TAU * j / cols;
        var db = opts.planar ? opts.sampleDb(theta, j * 360 / cols) : dishDb;
        var level = (Math.max(FLOOR, db) - FLOOR) / -FLOOR;
        positions.push(r * Math.cos(phi), level, r * Math.sin(phi));
        if (!i) continue;
        var a = i * cols + j, b = i * cols + (j+1) % cols;
        indices.push(a-cols, b-cols, a, a, b-cols, b);
      }
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  function surface() {
    var material = new THREE.MeshBasicMaterial({side: THREE.DoubleSide, transparent: true});
    material.onBeforeCompile = function (shader) {
      shader.vertexShader = `
        varying vec3 n, pos;
        void main() {
          n = normalMatrix * normal;
          pos = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`;
      shader.fragmentShader = `
        varying vec3 n, pos;
        // Palette stops coincide with the five legend stops, 10 dB apart.
        vec3 palette(float t) {
          vec3 c = mix(vec3(.086,.22,.443),vec3(.192,.498,.95),clamp(t*4.,0.,1.));
          c = mix(c,vec3(.13,.87,.816),clamp(t*4.-1.,0.,1.));
          c = mix(c,vec3(1.,.827,.33),clamp(t*4.-2.,0.,1.));
          return mix(c,vec3(1.,.388,.251),clamp(t*4.-3.,0.,1.));
        }
        void main() {
          float level = pos.y;
          vec3 v = normalize(n);
          float diffuse = abs(dot(v,normalize(vec3(-.45,.75,.48))));
          vec3 color = palette(level) * (.66 + .45*diffuse);
          color += .13 * pow(1.-abs(v.z), 3.);
          // Subtle angular mesh and a pixel-width isoline at -3 dB.
          vec2 grid = vec2(length(pos.xz)*18., atan(pos.z,pos.x)*7.63944);
          vec2 lines = abs(fract(grid+.5)-.5) / max(fwidth(grid),vec2(.0001));
          color += .085*(1.-smoothstep(.0,.85,min(lines.x,lines.y)));
          float contour = abs(level-.925) / max(.001,fwidth(level));
          color = mix(vec3(1.),color,smoothstep(.7,1.65,contour));
          gl_FragColor = vec4(color, .72 + .24*smoothstep(.0,.25,level));
        }`;
    };
    return material;
  }

  function mount(canvas, hud, legend) {
    if (!root.THREE) return null;
    var renderer;
    try { renderer = new THREE.WebGLRenderer({canvas:canvas, antialias:true, alpha:true}); }
    catch (e) {
      hud.textContent = 'The 3D view needs WebGL. The polar cuts still update.';
      return null;
    }
    var scene = new THREE.Scene();
    var camera = new THREE.PerspectiveCamera(32, 1, 0.05, 40);
    var controls = new THREE.OrbitControls(camera, canvas);
    camera.position.set(1.55, 2.55, 3.5);
    controls.target.set(0, 0.26, 0);
    controls.enablePan = false;
    controls.minDistance = 1.2;
    controls.maxDistance = 9;
    controls.update();

    var material = surface(), mesh;
    var base = new THREE.Group();
    scene.add(base);
    for (var i=1; i<=4; i++) {
      var pts = [];
      for (var j=0; j<=160; j++) {
        var a = j * TAU / 160;
        pts.push(new THREE.Vector3(i/4*Math.cos(a), -0.012, i/4*Math.sin(a)));
      }
      base.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({color:0x88caff, transparent:true, opacity:i===4 ? 0.68 : 0.25})));
    }
    legend.innerHTML = '<div class="pat-scale"><div class="pat-scale-labels"><span>−40</span><span>−20</span><span>0 dB</span></div></div><span class="contour">−3 dB</span>';

    function render() { renderer.render(scene, camera); }
    function resize() {
      var w = canvas.clientWidth, h = canvas.clientHeight;
      renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.fov = Math.atan(Math.max(1.17,1.11/camera.aspect)/4.4)*360/Math.PI;
      camera.updateProjectionMatrix();
      render();
    }
    function draw(opts) {
      var beam = opts.hpbwDeg > 0 ? opts.hpbwDeg : 20;
      var limit = Math.min(90, opts.planar ? Math.abs(opts.scanDeg) + 3.6*beam : 3.15*beam);
      if (mesh) { scene.remove(mesh); mesh.geometry.dispose(); }
      mesh = new THREE.Mesh(buildMesh(opts, limit), material);
      scene.add(mesh);
      var beamText = opts.hpbwDeg > 0 ? opts.hpbwDeg.toFixed(3) + '°' : 'no half-power crossing';
      hud.innerHTML = '<strong>' + opts.title + '</strong><span>Rim ' + Number(limit.toPrecision(3)) + '°' +
        (opts.planar ? ' · Scan ' + opts.scanDeg + '° at φ ' + opts.scanPhiDeg + '° · Scan-plane width ' + beamText :
          ' · Half-power width ' + beamText) + '</span>';
      render();
    }
    controls.addEventListener('change', render);
    new ResizeObserver(resize).observe(canvas);
    resize();
    return {draw:draw, resize:resize};
  }
  root.RFPattern = {mount: mount};
})(window);
