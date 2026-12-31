/* Reusable polar and Cartesian antenna-pattern plot.
   SVG only. Samples a circular-aperture model from js/rf-math.js.
   Plain script: window.RFPatternPlot in the browser. */
(function (root) {
  "use strict";

  var NS = "http://www.w3.org/2000/svg";
  var SAMPLE_COUNT = 361;

  function el(name, attrs, text) {
    var node = document.createElementNS(NS, name);
    var k;
    if (attrs) for (k in attrs) if (attrs[k] != null) node.setAttribute(k, attrs[k]);
    if (text != null) node.textContent = text;
    return node;
  }

  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function finite(x) { return typeof x === "number" && isFinite(x); }
  function fmt(x, n) {
    if (!finite(x)) return "—";
    return x.toFixed(n == null ? 2 : n);
  }

  function niceTickStep(span, maxTicks) {
    var raw = span / Math.max(2, maxTicks || 8);
    if (!(raw > 0) || !finite(raw)) return 1;
    var exp = Math.floor(Math.log10(raw));
    var f = raw / Math.pow(10, exp);
    var n = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10;
    return n * Math.pow(10, exp);
  }

  function tickDecimals(step) {
    var d = 0, s = Math.abs(step);
    if (!(s > 0) || !finite(s)) return 0;
    while (d < 6 && Math.abs(s * Math.pow(10, d) - Math.round(s * Math.pow(10, d))) > 1e-8) d++;
    return d;
  }

  function formatTick(a, step) {
    var v = +Number(a).toFixed(tickDecimals(step));
    if (v === 0) v = 0;
    return String(v);
  }

  function angleReadDecimals(limitDeg) {
    if (!(limitDeg > 0)) return 2;
    if (limitDeg >= 5) return 2;
    if (limitDeg >= 0.5) return 3;
    if (limitDeg >= 0.05) return 4;
    return 5;
  }

  function cursorStepDeg(limitDeg, hpbwDeg, coarse) {
    var step = limitDeg / (coarse ? 40 : 200);
    if (hpbwDeg > 0) step = Math.min(step, hpbwDeg / (coarse ? 4 : 20));
    if (!(step > 0) || !finite(step)) step = 0.01;
    var exp = Math.floor(Math.log10(step));
    var base = Math.pow(10, exp);
    var n = step / base;
    var nice = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
    return nice * base;
  }

  function cssVar(name, fallback) {
    var v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  }

  function mount(host, options) {
    if (!host) return null;
    options = options || {};
    var state = {
      view: options.view || "cartesian",
      fullCut: false,
      cursorDeg: 0,
      model: null,
      pending: null,
      dirty: true,
      raf: 0
    };

    host.classList.add("pat-plot");
    host.innerHTML =
      '<div class="pat-toolbar">' +
        '<div class="seg" role="group" aria-label="Pattern view">' +
          '<button type="button" data-view="cartesian" class="on" aria-pressed="true">Cartesian</button>' +
          '<button type="button" data-view="polar" aria-pressed="false">Polar</button>' +
        "</div>" +
        '<div class="seg" role="group" aria-label="Angular span">' +
          '<button type="button" data-span="beam" class="on" aria-pressed="true">Main beam</button>' +
          '<button type="button" data-span="full" aria-pressed="false">Full cut</button>' +
        "</div>" +
        (options.sources && options.sources.length
          ? '<label class="pat-source">Antenna <select data-source></select></label>'
          : "") +
      "</div>" +
      '<p class="pat-assume" data-assume></p>' +
      '<div class="pat-metrics" data-metrics></div>' +
      '<p class="pat-msg" data-msg hidden></p>' +
      '<figure class="pat-fig">' +
        '<svg class="pat-svg" viewBox="0 0 640 360" role="img" tabindex="0" aria-label="Antenna pattern"></svg>' +
        '<p class="pat-legend"><span class="pat-key main">Main lobe</span><span class="pat-key hp">−3 dB beamwidth</span><span class="pat-key sl">First sidelobe</span><span class="pat-key nl">First null</span></p>' +
        '<label class="pat-cursor">Inspect angle <input data-slider type="range" min="-90" max="90" step="any" value="0"></label>' +
        '<div class="read" data-read>Move the pointer, drag the slider, or focus the plot and use the arrow keys.</div>' +
      "</figure>";

    var svg = host.querySelector(".pat-svg");
    var slider = host.querySelector("[data-slider]");
    var read = host.querySelector("[data-read]");
    var msg = host.querySelector("[data-msg]");
    var assume = host.querySelector("[data-assume]");
    var metrics = host.querySelector("[data-metrics]");
    var sourceSel = host.querySelector("[data-source]");

    if (sourceSel && options.sources) {
      sourceSel.innerHTML = options.sources.map(function (s) {
        return '<option value="' + s.id + '">' + s.label + "</option>";
      }).join("");
      if (options.source) sourceSel.value = options.source;
    }

    function collapsed() {
      var details = host.closest("details");
      return !!(details && !details.open);
    }

    function requestDraw() {
      state.dirty = true;
      if (collapsed() || document.hidden) return;
      if (state.raf) return;
      state.raf = requestAnimationFrame(function () {
        state.raf = 0;
        draw();
      });
    }

    function setView(view) {
      state.view = view === "polar" ? "polar" : "cartesian";
      host.querySelectorAll("[data-view]").forEach(function (btn) {
        var on = btn.getAttribute("data-view") === state.view;
        btn.classList.toggle("on", on);
        btn.setAttribute("aria-pressed", on ? "true" : "false");
      });
      requestDraw();
    }

    function setSpan(full) {
      state.fullCut = !!full;
      host.querySelectorAll("[data-span]").forEach(function (btn) {
        var on = (btn.getAttribute("data-span") === "full") === state.fullCut;
        btn.classList.toggle("on", on);
        btn.setAttribute("aria-pressed", on ? "true" : "false");
      });
      if (state.pending) update(state.pending);
      else requestDraw();
    }

    function currentSource() {
      if (!sourceSel) return options.source || null;
      return sourceSel.value;
    }

    function showMessage(text) {
      msg.hidden = !text;
      msg.textContent = text || "";
      svg.innerHTML = "";
      metrics.innerHTML = "";
      read.textContent = text || "Move the pointer, drag the slider, or focus the plot and use the arrow keys.";
    }

    function fillMetrics(feat) {
      var rows = [
        ["Peak gain", fmt(feat.peakGainDbi, 2) + " dBi"],
        ["−3 dB beamwidth", feat.hpbwDeg == null ? "no half-power crossing" : fmt(feat.hpbwDeg, 3) + "°"],
        ["First-null angles", feat.firstNullDeg == null ? "outside forward hemisphere" : "±" + fmt(feat.firstNullDeg, 3) + "°"],
        ["First sidelobe", feat.firstSidelobeDb == null ? "—" : fmt(feat.firstSidelobeDb, 1) + " dB" +
          (feat.firstSidelobeDeg == null ? ", peak outside forward hemisphere" : " at ±" + fmt(feat.firstSidelobeDeg, 3) + "°")]
      ];
      metrics.innerHTML = rows.map(function (r) {
        return '<div class="pat-metric"><span>' + r[0] + "</span><b>" + r[1] + "</b></div>";
      }).join("");
    }

    function levelAt(theta) {
      var RF = root.RF;
      var m = state.model;
      if (!RF || !m || !m.ok) return NaN;
      return RF.apertureFieldDb(m.p, m.D, m.fGHz, theta);
    }

    function absGainAt(theta) {
      var m = state.model;
      var rel = levelAt(theta);
      if (!m || !finite(rel)) return NaN;
      return m.features.peakGainDbi + rel;
    }

    function setCursor(theta, fromSlider) {
      var m = state.model;
      if (!m || !m.ok) return;
      var lim = m.limitDeg;
      state.cursorDeg = clamp(theta, -lim, lim);
      if (!fromSlider) slider.value = String(state.cursorDeg);
      var rel = levelAt(state.cursorDeg);
      var abs = absGainAt(state.cursorDeg);
      var dec = angleReadDecimals(lim);
      read.textContent = "θ = " + fmt(state.cursorDeg, dec) + "°    pattern = " + fmt(rel, 2) +
        " dB    gain = " + fmt(abs, 2) + " dBi";
      requestDraw();
    }

    function plotSize() {
      var W = Math.max(280, Math.round(svg.clientWidth || host.clientWidth || 640));
      var H;
      if (state.view === "polar") {
        H = W < 420
          ? Math.round(clamp(W * 1.05, 340, 430))
          : Math.round(clamp(W * 0.72, 300, 460));
      } else {
        H = Math.round(clamp(W * 0.56, 280, 420));
      }
      svg.style.height = H + "px";
      svg.setAttribute("viewBox", "0 0 " + W + " " + H);
      return { W: W, H: H };
    }

    function addText(svgNode, attrs, text, color) {
      var node = el("text", attrs, text);
      node.style.fill = color;
      svgNode.appendChild(node);
      return node;
    }

    function drawCartesian(m) {
      var size = plotSize();
      var W = size.W, H = size.H;
      var L = W < 420 ? 46 : 54;
      var R = 12, T = 28, B = 46;
      var PW = W - L - R, PH = H - T - B;
      var x0 = -m.limitDeg, x1 = m.limitDeg, y0 = m.floorDb, y1 = 3;
      var ink = cssVar("--ink", "#1c1b19");
      var mut = cssVar("--mut", "#5c5a55");
      var rule = cssVar("--rule", "#d5d0c6");
      var acc = cssVar("--acc", "#1a4f8b");
      var acc2 = cssVar("--acc2", "#0e7490");
      var bad = cssVar("--bad", "#a4261c");
      var plot = cssVar("--plot", "#fffefb");
      function X(x) { return L + (x - x0) / (x1 - x0) * PW; }
      function Y(y) { return T + (y1 - y) / (y1 - y0) * PH; }
      svg.innerHTML = "";
      svg.appendChild(el("rect", { x: 0, y: 0, width: W, height: H, fill: plot }));
      [0, -10, -20, -30, -40].forEach(function (v) {
        svg.appendChild(el("line", { x1: L, x2: W - R, y1: Y(v), y2: Y(v), stroke: rule, "stroke-width": 1 }));
        addText(svg, { x: L - 6, y: Y(v) + 4, "text-anchor": "end", "font-size": 12, "font-family": "var(--mono)" }, String(v), mut);
      });
      var step = niceTickStep(x1 - x0, W < 420 ? 6 : 10);
      for (var a = Math.ceil((x0 - 1e-12) / step) * step; a <= x1 + 1e-9; a += step) {
        var tick = +a.toFixed(tickDecimals(step) + 2);
        var anchor = Math.abs(tick - x0) < 1e-9 ? "start" : Math.abs(tick - x1) < 1e-9 ? "end" : "middle";
        svg.appendChild(el("line", { x1: X(tick), x2: X(tick), y1: T, y2: H - B, stroke: rule, "stroke-width": 1 }));
        addText(svg, { x: X(tick), y: H - B + 16, "text-anchor": anchor, "font-size": 12, "font-family": "var(--mono)" }, formatTick(tick, step), mut);
      }
      svg.appendChild(el("rect", { x: L, y: T, width: PW, height: PH, fill: "none", stroke: ink, "stroke-width": 1.2 }));
      addText(svg, { x: L + PW / 2, y: H - 10, "text-anchor": "middle", "font-size": 12, "font-family": "var(--sans)" }, "Angle from boresight (deg)", ink);
      addText(svg, { x: 14, y: T + PH / 2, "text-anchor": "middle", "font-size": 12, "font-family": "var(--sans)", transform: "rotate(-90 14 " + (T + PH / 2) + ")" }, "Pattern (dB)", ink);

      var feat = m.features;
      if (feat.hpbwDeg != null && feat.hpbwDeg / 2 <= m.limitDeg) {
        svg.appendChild(el("rect", {
          x: X(-feat.hpbwDeg / 2), y: T, width: Math.max(1, X(feat.hpbwDeg / 2) - X(-feat.hpbwDeg / 2)), height: PH,
          fill: acc, "fill-opacity": 0.10
        }));
        addText(svg, { x: L + 6, y: 18, "text-anchor": "start", "font-size": 12, "font-family": "var(--sans)" }, "Main lobe", acc);
      }
      svg.appendChild(el("line", { x1: L, x2: W - R, y1: Y(-3.0103), y2: Y(-3.0103), stroke: bad, "stroke-dasharray": "6 4", "stroke-width": 1.3 }));
      addText(svg, { x: W - R - 4, y: Math.max(16, Y(-3.0103) - 6), "text-anchor": "end", "font-size": 12, "font-family": "var(--sans)" }, "−3 dB", bad);

      var d = "", i, xs = m.samples.thetaDeg, ys = m.samples.db;
      for (i = 0; i < xs.length; i++) {
        var yy = Math.max(y0, ys[i]);
        d += (i ? "L" : "M") + X(xs[i]).toFixed(1) + " " + Y(yy).toFixed(1);
      }
      svg.appendChild(el("path", { d: d, fill: "none", stroke: acc, "stroke-width": 2.2, "stroke-linejoin": "round" }));

      function mark(theta, color) {
        if (theta == null || Math.abs(theta) > m.limitDeg) return null;
        var lv = Math.max(y0, levelAt(theta));
        svg.appendChild(el("circle", { cx: X(theta), cy: Y(lv), r: 4.5, fill: color, stroke: plot, "stroke-width": 1.5 }));
        return { x: X(theta), y: Y(lv) };
      }
      if (feat.hpbwDeg != null) {
        var hpL = mark(-feat.hpbwDeg / 2, bad);
        var hpR = mark(feat.hpbwDeg / 2, bad);
        if (hpL && hpR) {
          addText(svg, { x: L + PW / 2, y: 18, "text-anchor": "middle", "font-size": 12, "font-family": "var(--sans)" }, "HPBW", bad);
        }
      }
      if (feat.firstSidelobeDeg != null) {
        var slL = mark(-feat.firstSidelobeDeg, acc2);
        var slR = mark(feat.firstSidelobeDeg, acc2);
        var slClear = Math.abs(X(feat.firstSidelobeDeg) - X(0)) >= 36 &&
          (feat.hpbwDeg == null || Math.abs(X(feat.firstSidelobeDeg) - X(feat.hpbwDeg / 2)) >= 28);
        if (slClear && slL) addText(svg, { x: slL.x, y: Math.max(T + 14, slL.y - 10), "text-anchor": "middle", "font-size": 12, "font-family": "var(--sans)" }, "SLL", acc2);
        if (slClear && slR) addText(svg, { x: slR.x, y: Math.max(T + 14, slR.y - 10), "text-anchor": "middle", "font-size": 12, "font-family": "var(--sans)" }, "SLL", acc2);
      }
      if (feat.firstNullDeg != null && feat.firstNullDeg <= m.limitDeg) {
        [-feat.firstNullDeg, feat.firstNullDeg].forEach(function (th) {
          svg.appendChild(el("line", { x1: X(th), x2: X(th), y1: T, y2: H - B, stroke: mut, "stroke-dasharray": "3 4" }));
        });
      }

      var cx = X(state.cursorDeg);
      svg.appendChild(el("line", { x1: cx, x2: cx, y1: T, y2: H - B, stroke: ink, "stroke-dasharray": "3 3" }));
      var cy = Y(Math.max(y0, levelAt(state.cursorDeg)));
      svg.appendChild(el("circle", { cx: cx, cy: cy, r: 5, fill: ink, stroke: plot, "stroke-width": 1.5 }));
      svg._map = { kind: "cart", x0: x0, x1: x1, L: L, PW: PW, W: W, H: H };
    }

    function drawPolar(m) {
      var size = plotSize();
      var W = size.W, H = size.H;
      var ink = cssVar("--ink", "#1c1b19");
      var mut = cssVar("--mut", "#5c5a55");
      var rule = cssVar("--rule", "#d5d0c6");
      var acc = cssVar("--acc", "#1a4f8b");
      var acc2 = cssVar("--acc2", "#0e7490");
      var bad = cssVar("--bad", "#a4261c");
      var plot = cssVar("--plot", "#fffefb");
      var floor = m.floorDb;
      var pad = W < 420 ? 22 : 42;
      var cx = W / 2;
      var cy = H - (W < 420 ? 46 : 52);
      var R = Math.max(80, Math.min(cx - pad, cy - (W < 420 ? 40 : 52)));
      function rad(db) { return (clamp(db, floor, 0) - floor) / -floor * R; }
      function point(theta, r) {
        var t = theta / m.limitDeg * Math.PI / 2;
        return [cx + r * Math.sin(t), cy - r * Math.cos(t)];
      }
      svg.innerHTML = "";
      svg.appendChild(el("rect", { x: 0, y: 0, width: W, height: H, fill: plot }));
      addText(svg, { x: cx, y: 18, "text-anchor": "middle", "font-size": 12, "font-family": "var(--sans)" },
        "Polar cut, " + floor + " dB at the origin to 0 dB at the rim", ink);
      [-40, -30, -20, -10, 0].forEach(function (db) {
        var r = rad(db);
        svg.appendChild(el("path", {
          d: "M" + (cx - r) + " " + cy + " A" + r + " " + r + " 0 0 1 " + (cx + r) + " " + cy,
          fill: "none", stroke: db === 0 ? mut : rule, "stroke-width": db === 0 ? 1.4 : 1
        }));
        addText(svg, {
          x: clamp(cx + r, 16, W - 16), y: cy + 14, "text-anchor": "middle", "font-size": 11, "font-family": "var(--mono)"
        }, db === 0 ? "0" : String(db), mut);
      });
      svg.appendChild(el("path", {
        d: "M" + (cx - rad(-3.0103)) + " " + cy + " A" + rad(-3.0103) + " " + rad(-3.0103) + " 0 0 1 " + (cx + rad(-3.0103)) + " " + cy,
        fill: "none", stroke: bad, "stroke-dasharray": "6 5", "stroke-width": 1.4
      }));
      var i, a, q, lab;
      var polarStep = niceTickStep(2 * m.limitDeg, W < 420 ? 6 : 8);
      var polarTicks = [];
      for (a = 0; a <= m.limitDeg + 1e-12; a += polarStep) {
        polarTicks.push(+a.toFixed(tickDecimals(polarStep) + 2));
        if (a > 0) polarTicks.push(-+a.toFixed(tickDecimals(polarStep) + 2));
      }
      polarTicks.sort(function (x, y) { return x - y; });
      polarTicks.forEach(function (ang) {
        if (Math.abs(ang) > m.limitDeg + 1e-9) return;
        q = point(ang, R);
        lab = point(ang, R + 16);
        var rim = Math.abs(Math.abs(ang) - m.limitDeg) < 1e-9;
        svg.appendChild(el("line", { x1: cx, y1: cy, x2: q[0], y2: q[1], stroke: rule, "stroke-width": 1.2 }));
        addText(svg, {
          x: rim ? (ang > 0 ? clamp(cx + R - 2, 16, W - 8) : clamp(cx - R + 2, 8, W - 16)) : clamp(lab[0], 16, W - 16),
          y: rim ? cy - 10 : clamp(lab[1] + 4, 32, H - 8),
          "text-anchor": rim ? (ang > 0 ? "end" : "start") : "middle",
          "font-size": 12, "font-family": "var(--mono)"
        }, (ang > 0 ? "+" : "") + formatTick(ang, polarStep) + "°", mut);
      });

      var feat = m.features;
      if (feat.hpbwDeg != null && feat.hpbwDeg / 2 <= m.limitDeg) {
        var left = point(-feat.hpbwDeg / 2, R);
        var right = point(feat.hpbwDeg / 2, R);
        svg.appendChild(el("path", {
          d: "M" + cx + " " + cy + " L" + left[0] + " " + left[1] + " A" + R + " " + R + " 0 0 1 " + right[0] + " " + right[1] + " Z",
          fill: acc, "fill-opacity": 0.10, stroke: "none"
        }));
      }
      if (feat.firstNullDeg != null && feat.firstNullDeg <= m.limitDeg) {
        [-feat.firstNullDeg, feat.firstNullDeg].forEach(function (th) {
          var end = point(th, R);
          svg.appendChild(el("line", { x1: cx, y1: cy, x2: end[0], y2: end[1], stroke: mut, "stroke-dasharray": "3 4" }));
        });
      }

      var path = "", xs = m.samples.thetaDeg, ys = m.samples.db;
      for (i = 0; i < xs.length; i++) {
        q = point(xs[i], rad(ys[i]));
        path += (i ? "L" : "M") + q[0].toFixed(1) + " " + q[1].toFixed(1);
      }
      svg.appendChild(el("path", { d: path, fill: acc, "fill-opacity": 0.08, stroke: acc, "stroke-width": 2.3, "stroke-linejoin": "round" }));

      function mark(theta, color) {
        if (theta == null || Math.abs(theta) > m.limitDeg) return null;
        q = point(theta, rad(levelAt(theta)));
        svg.appendChild(el("circle", { cx: q[0], cy: q[1], r: 5, fill: color, stroke: plot, "stroke-width": 1.6 }));
        return q;
      }
      if (feat.hpbwDeg != null) {
        mark(-feat.hpbwDeg / 2, bad);
        mark(feat.hpbwDeg / 2, bad);
      }
      if (feat.firstSidelobeDeg != null) {
        var sL = mark(-feat.firstSidelobeDeg, acc2);
        var sR = mark(feat.firstSidelobeDeg, acc2);
        var slClear = sR && Math.abs(sR[0] - cx) >= 36;
        if (slClear && sL) addText(svg, { x: sL[0] - 8, y: sL[1] - 8, "text-anchor": "end", "font-size": 12, "font-family": "var(--sans)" }, "SLL", acc2);
        if (slClear && sR) addText(svg, { x: sR[0] + 8, y: sR[1] - 8, "text-anchor": "start", "font-size": 12, "font-family": "var(--sans)" }, "SLL", acc2);
      }
      addText(svg, { x: 10, y: 36, "font-size": 12, "font-family": "var(--sans)" }, "−3 dB ring", bad);

      q = point(state.cursorDeg, rad(levelAt(state.cursorDeg)));
      svg.appendChild(el("line", { x1: cx, y1: cy, x2: point(state.cursorDeg, R)[0], y2: point(state.cursorDeg, R)[1], stroke: ink, "stroke-dasharray": "3 3" }));
      svg.appendChild(el("circle", { cx: q[0], cy: q[1], r: 5, fill: ink, stroke: plot, "stroke-width": 1.5 }));
      svg._map = { kind: "polar", cx: cx, cy: cy, R: R, limit: m.limitDeg, W: W, H: H };
    }

    function draw() {
      if (!state.dirty) return;
      if (collapsed() || document.hidden) return;
      state.dirty = false;
      var m = state.model;
      if (!m || !m.ok) return;
      slider.min = String(-m.limitDeg);
      slider.max = String(m.limitDeg);
      slider.step = String(cursorStepDeg(m.limitDeg, m.features.hpbwDeg, false));
      if (Math.abs(state.cursorDeg) > m.limitDeg) state.cursorDeg = 0;
      slider.value = String(state.cursorDeg);
      if (state.view === "polar") drawPolar(m);
      else drawCartesian(m);
      svg.setAttribute("aria-label", (state.view === "polar" ? "Polar" : "Cartesian") +
        " antenna pattern, peak " + fmt(m.features.peakGainDbi, 2) + " dBi");
    }

    function pointerTheta(ev) {
      var map = svg._map;
      if (!map) return null;
      var rc = svg.getBoundingClientRect();
      var x = (ev.clientX - rc.left) * map.W / rc.width;
      var y = (ev.clientY - rc.top) * map.H / rc.height;
      if (map.kind === "cart") {
        if (x < map.L || x > map.L + map.PW) return null;
        return map.x0 + (x - map.L) / map.PW * (map.x1 - map.x0);
      }
      var dx = x - map.cx, dy = map.cy - y;
      if (dy < -8) return null;
      var ang = Math.atan2(dx, dy) * 180 / Math.PI;
      return clamp(ang * map.limit / 90, -map.limit, map.limit);
    }

    function update(spec) {
      state.pending = spec || {};
      var RF = root.RF;
      if (!RF || !RF.equivalentAperturePattern) {
        showMessage("Pattern math is not loaded.");
        return;
      }
      if (collapsed()) {
        state.dirty = true;
        return;
      }
      var src = currentSource();
      var opts = {
        eta: spec.eta,
        p: spec.p,
        samples: state.fullCut ? 1801 : SAMPLE_COUNT,
        fullCut: state.fullCut
      };
      if (spec.invalid) {
        state.model = { ok: false };
        showMessage(spec.invalid);
        assume.textContent = spec.assume || "";
        return;
      }
      if (src && spec.bySource && spec.bySource[src]) {
        var chosen = spec.bySource[src];
        if (chosen.invalid) {
          state.model = { ok: false };
          showMessage(chosen.invalid);
          assume.textContent = spec.assume || "";
          return;
        }
        opts.gainDbi = chosen.gainDbi;
        opts.fGHz = chosen.fGHz;
        opts.D = chosen.D;
        opts.hpbwDeg = chosen.hpbwDeg;
      } else {
        opts.gainDbi = spec.gainDbi;
        opts.fGHz = spec.fGHz;
        opts.D = spec.D;
        opts.hpbwDeg = spec.hpbwDeg;
      }
      var model = RF.equivalentAperturePattern(opts);
      state.model = model;
      if (!model.ok) {
        showMessage(model.error);
        assume.textContent = spec.assume || "";
        return;
      }
      msg.hidden = true;
      fillMetrics(model.features);
      var lines = (spec.assume ? [spec.assume] : []).concat(model.assumptions);
      assume.textContent = lines.join(" ");
      setCursor(clamp(state.cursorDeg, -model.limitDeg, model.limitDeg), false);
    }

    host.querySelectorAll("[data-view]").forEach(function (btn) {
      btn.addEventListener("click", function () { setView(btn.getAttribute("data-view")); });
    });
    host.querySelectorAll("[data-span]").forEach(function (btn) {
      btn.addEventListener("click", function () { setSpan(btn.getAttribute("data-span") === "full"); });
    });
    if (sourceSel) sourceSel.addEventListener("change", function () {
      if (state.pending) update(state.pending);
    });
    slider.addEventListener("input", function () { setCursor(+slider.value, true); });

    function onPointer(ev) {
      var th = pointerTheta(ev);
      if (th == null) return;
      setCursor(th, false);
    }
    svg.addEventListener("pointerdown", function (ev) {
      svg.setPointerCapture(ev.pointerId);
      onPointer(ev);
    });
    svg.addEventListener("pointermove", function (ev) {
      if (ev.buttons || ev.pointerType === "mouse") onPointer(ev);
    });
    svg.addEventListener("keydown", function (ev) {
      if (!state.model || !state.model.ok) return;
      var step = cursorStepDeg(state.model.limitDeg, state.model.features.hpbwDeg, ev.shiftKey);
      if (ev.key === "ArrowLeft" || ev.key === "ArrowDown") {
        setCursor(state.cursorDeg - step, false);
        ev.preventDefault();
      } else if (ev.key === "ArrowRight" || ev.key === "ArrowUp") {
        setCursor(state.cursorDeg + step, false);
        ev.preventDefault();
      } else if (ev.key === "Home") {
        setCursor(0, false);
        ev.preventDefault();
      }
    });

    var details = host.closest("details");
    if (details) {
      details.addEventListener("toggle", function () {
        if (details.open && state.pending) update(state.pending);
      });
    }
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) requestDraw();
    });
    window.addEventListener("resize", requestDraw);
    if (window.MutationObserver) {
      new MutationObserver(requestDraw).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    }

    if (options.view) setView(options.view);
    return { update: update, redraw: requestDraw, host: host };
  }

  root.RFPatternPlot = { mount: mount };
})(window);
