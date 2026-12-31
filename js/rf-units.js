/* Shared unit conversion and accessible unit selectors.
   Internal calculator math stays in each field's existing canonical unit.
   Display units convert to and from that canonical value.
   Plain script: window.RFUnits in the browser, module.exports under Node. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.RFUnits = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var FREQ = { Hz: 1, kHz: 1e3, MHz: 1e6, GHz: 1e9 };
  var LENGTH = { m: 1, km: 1e3 };
  var RATE = { "bit/s": 1, "kbit/s": 1e3, "Mbit/s": 1e6, "Gbit/s": 1e9 };
  var POWER_UNITS = ["W", "dBW", "dBm"];
  var RATIO_UNITS = ["dB", "linear"];
  var AMP_UNITS = ["linear", "dB"];

  function finite(x) { return typeof x === "number" && isFinite(x); }

  function scaleMap(kind) {
    if (kind === "frequency") return FREQ;
    if (kind === "length") return LENGTH;
    if (kind === "bitrate") return RATE;
    return null;
  }

  function unitsFor(kind, canonicalUnit) {
    if (kind === "frequency") return ["Hz", "kHz", "MHz", "GHz"];
    if (kind === "length") return ["m", "km"];
    if (kind === "bitrate") return ["bit/s", "kbit/s", "Mbit/s", "Gbit/s"];
    if (kind === "power") return POWER_UNITS.slice();
    if (kind === "ratio") return canonicalUnit === "dBi" ? ["dBi", "linear"] : RATIO_UNITS.slice();
    if (kind === "amplitude") return AMP_UNITS.slice();
    return [];
  }

  function wattsFrom(value, unit) {
    if (!finite(value)) return null;
    if (unit === "W") return value;
    if (unit === "dBW") return Math.pow(10, value / 10);
    if (unit === "dBm") return Math.pow(10, (value - 30) / 10);
    return null;
  }

  function powerFromWatts(watts, unit) {
    if (!finite(watts)) return null;
    if (unit === "W") return watts;
    if (!(watts > 0)) return null;
    if (unit === "dBW") return 10 * Math.log10(watts);
    if (unit === "dBm") return 10 * Math.log10(watts) + 30;
    return null;
  }

  /* Power ratio uses 10 log10. Amplitude ratio uses 20 log10. */
  function ratioToDb(linear, basis) {
    if (!finite(linear) || !(linear > 0)) return null;
    return (basis === "amplitude" ? 20 : 10) * Math.log10(linear);
  }
  function dbToRatio(db, basis) {
    if (!finite(db)) return null;
    return Math.pow(10, db / (basis === "amplitude" ? 20 : 10));
  }

  function toCanonical(kind, value, unit, canonicalUnit) {
    if (value === "" || value == null) return null;
    var n = typeof value === "number" ? value : Number(value);
    if (!finite(n)) return null;
    if (unit === canonicalUnit && kind !== "power" && kind !== "ratio" && kind !== "amplitude") return n;
    var map = scaleMap(kind);
    if (map) {
      if (!map[unit] || !map[canonicalUnit]) return null;
      return n * map[unit] / map[canonicalUnit];
    }
    if (kind === "power") {
      var watts = wattsFrom(n, unit);
      if (watts == null) return null;
      if (canonicalUnit === "W") return watts;
      return powerFromWatts(watts, canonicalUnit);
    }
    if (kind === "ratio" || kind === "amplitude") {
      var basis = kind === "amplitude" ? "amplitude" : "power";
      var canonDb = canonicalUnit === "dB" || canonicalUnit === "dBi";
      if (canonDb) {
        if (unit === "dB" || unit === "dBi") return n;
        if (unit === "linear") return ratioToDb(n, basis);
        return null;
      }
      if (canonicalUnit === "linear") {
        if (unit === "linear") return n;
        if (unit === "dB" || unit === "dBi") return dbToRatio(n, basis);
        return null;
      }
    }
    return null;
  }

  function fromCanonical(kind, canonical, canonicalUnit, unit) {
    if (!finite(canonical)) return null;
    if (unit === canonicalUnit && kind !== "power" && kind !== "ratio" && kind !== "amplitude") return canonical;
    var map = scaleMap(kind);
    if (map) {
      if (!map[unit] || !map[canonicalUnit]) return null;
      return canonical * map[canonicalUnit] / map[unit];
    }
    if (kind === "power") {
      var watts = canonicalUnit === "W" ? canonical : wattsFrom(canonical, canonicalUnit);
      if (watts == null) return null;
      return powerFromWatts(watts, unit);
    }
    if (kind === "ratio" || kind === "amplitude") {
      var basis = kind === "amplitude" ? "amplitude" : "power";
      var canonDb = canonicalUnit === "dB" || canonicalUnit === "dBi";
      var linear = canonDb ? dbToRatio(canonical, basis) : canonical;
      if (unit === "linear") return linear;
      if (unit === "dB" || unit === "dBi") return canonDb && unit === canonicalUnit ? canonical : ratioToDb(linear, basis);
      return null;
    }
    return null;
  }

  function formatNumber(x) {
    if (!finite(x)) return "";
    if (Object.is(x, -0)) x = 0;
    var ax = Math.abs(x);
    if (ax !== 0 && (ax >= 1e7 || ax < 1e-6)) return x.toExponential(8).replace(/\.?0+e/, "e");
    var s = x.toPrecision(12);
    if (s.indexOf("e") >= 0 || s.indexOf("E") >= 0) s = Number(s).toString();
    if (s.indexOf(".") >= 0) s = s.replace(/\.?0+$/, "");
    return s;
  }

  function cleanChartNumber(x, span) {
    if (!finite(x)) return x;
    if (Object.is(x, -0)) x = 0;
    var rounded = Number(Number(x).toPrecision(12));
    var scale = finite(span) && Math.abs(span) > 0 ? Math.abs(span) : 0;
    if (scale > 0 && Math.abs(rounded) < 1e-9 * scale) return 0;
    if (Math.abs(rounded) < 1e-14) return 0;
    return rounded;
  }

  /* Converted chart labels: snap floating-point dust to 0, keep small
     values in plain decimal, and use scientific notation only for very
     large magnitudes. Table display still uses formatNumber. */
  function formatChart(x, span) {
    if (!finite(x)) return "n/a";
    x = cleanChartNumber(x, span);
    if (x === 0) return "0";
    var ax = Math.abs(x);
    if (ax >= 1e7) {
      return x.toExponential(4).replace(/\.?0+e/, "e");
    }
    if (ax >= 1e-3) return String(+x.toPrecision(4));
    var decimals = Math.min(16, Math.max(4, Math.ceil(-Math.log10(ax)) + 3));
    var text = x.toFixed(decimals);
    if (text.indexOf(".") >= 0) text = text.replace(/0+$/, "").replace(/\.$/, "");
    return text;
  }

  function plainNumber(text) {
    return /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(String(text).trim());
  }

  var fields = {};
  var outputPrefs = {};
  var started = false;

  function $(id) { return document.getElementById(id); }

  function labelFor(el) {
    var row = el.closest("tr");
    var name = row && row.children[0] ? row.children[0].textContent.replace(/\s+/g, " ").trim() : el.id;
    return name || el.id;
  }

  function unitCell(el) {
    var row = el.closest("tr");
    return row ? row.querySelector("td.unit") : null;
  }

  function setFieldMessage(el, text) {
    var host = el.parentNode;
    var msg = host.querySelector(".field-err");
    if (!text) {
      if (el.getAttribute("data-unit-invalid") === "1") {
        el.classList.remove("invalid");
        el.removeAttribute("aria-invalid");
        el.removeAttribute("data-unit-invalid");
        if (msg && msg.getAttribute("data-unit-err") === "1") msg.remove();
      }
      return;
    }
    el.classList.add("invalid");
    el.setAttribute("aria-invalid", "true");
    el.setAttribute("data-unit-invalid", "1");
    if (!msg) {
      msg = document.createElement("span");
      msg.className = "field-err";
      host.appendChild(msg);
    }
    msg.setAttribute("data-unit-err", "1");
    msg.textContent = text;
  }

  function logUnitMessage(kind, unit) {
    if (kind === "power") return "Power must be greater than zero to use " + unit + ".";
    if (kind === "amplitude") return "Amplitude ratio must be greater than zero to use dB.";
    return "Ratio must be greater than zero to use dB.";
  }

  function makeSelect(id, kind, canonicalUnit, current, label) {
    var sel = document.createElement("select");
    sel.id = id;
    sel.className = "unit-sel";
    sel.setAttribute("aria-label", label + " unit");
    unitsFor(kind, canonicalUnit).forEach(function (u) {
      var opt = document.createElement("option");
      opt.value = u;
      opt.textContent = u;
      sel.appendChild(opt);
    });
    sel.value = current;
    return sel;
  }

  function displayInput(field) {
    var el = $(field.id);
    if (!el) return;
    if (field.blank) {
      el.value = "";
      field.shown = "";
      setFieldMessage(el, "");
      return;
    }
    var shown = fromCanonical(field.kind, field.canonical, field.canonicalUnit, field.unit);
    if (shown == null) {
      el.value = "";
      field.shown = "";
      field.logBlocked = true;
      setFieldMessage(el, logUnitMessage(field.kind, field.unit));
      return;
    }
    field.logBlocked = false;
    var text = (field.unit === field.canonicalUnit && field.canonicalText != null && Number(field.canonicalText) === field.canonical)
      ? field.canonicalText
      : formatNumber(shown);
    el.value = text;
    field.shown = text;
    setFieldMessage(el, "");
  }

  function readInput(field) {
    var el = $(field.id);
    if (!el) return NaN;
    var raw = String(el.value).trim();
    if (field.optional && raw === "") {
      field.blank = true;
      field.canonical = null;
      field.canonicalText = "";
      field.shown = "";
      setFieldMessage(el, "");
      return NaN;
    }
    if (raw === field.shown && field.canonical != null && !field.blank) return field.canonical;
    if (raw === "" && field.shown === "" && field.logBlocked && finite(field.canonical)) {
      return field.canonical;
    }
    if (raw === "" || !isFinite(Number(raw))) {
      field.canonical = NaN;
      field.shown = raw;
      field.logBlocked = false;
      return NaN;
    }
    var canon = toCanonical(field.kind, Number(raw), field.unit, field.canonicalUnit);
    if (canon == null) {
      field.canonical = NaN;
      field.shown = raw;
      setFieldMessage(el, logUnitMessage(field.kind, field.unit));
      return NaN;
    }
    field.blank = false;
    field.canonical = canon;
    field.canonicalText = field.unit === field.canonicalUnit ? raw : formatNumber(canon);
    field.shown = raw;
    field.logBlocked = false;
    setFieldMessage(el, "");
    return canon;
  }

  function adoptIfRewritten(field) {
    var el = $(field.id);
    if (!el) return;
    var raw = String(el.value);
    if (raw === field.shown) return;
    /* Page code writes canonical values. */
    if (field.optional && raw.trim() === "") {
      field.blank = true;
      field.canonical = null;
      field.canonicalText = "";
      displayInput(field);
      return;
    }
    var n = Number(raw);
    if (!isFinite(n)) {
      field.shown = raw;
      field.canonical = NaN;
      return;
    }
    field.blank = false;
    field.canonical = n;
    field.canonicalText = raw.trim();
    field.shown = raw;
    displayInput(field);
  }

  function bindInputs(specs) {
    specs.forEach(function (spec) {
      var el = $(spec.id);
      if (!el || fields[spec.id]) return;
      var cell = unitCell(el);
      if (!cell) return;
      var field = {
        id: spec.id,
        kind: spec.kind,
        canonicalUnit: spec.canonical,
        unit: spec.canonical,
        optional: !!spec.optional,
        canonical: null,
        canonicalText: String(el.value),
        shown: String(el.value),
        blank: !!spec.optional && String(el.value).trim() === "",
        logBlocked: false
      };
      if (!field.blank && isFinite(Number(el.value))) field.canonical = Number(el.value);
      var sel = makeSelect(spec.id + "_unit", spec.kind, spec.canonical, spec.canonical, labelFor(el));
      cell.textContent = "";
      cell.appendChild(sel);
      field.select = sel;
      fields[spec.id] = field;
      sel.addEventListener("change", function () {
        var raw = String(el.value).trim();
        if (!(raw === "" && field.shown === "" && field.logBlocked && finite(field.canonical))) readInput(field);
        field.unit = sel.value;
        displayInput(field);
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
        notifyDisplayChange();
      });
      el.addEventListener("input", function () { readInput(field); });
    });
  }

  function canonical(id) {
    var field = fields[id];
    if (!field) {
      var el = $(id);
      return el ? parseFloat(el.value) : NaN;
    }
    adoptIfRewritten(field);
    return readInput(field);
  }

  function canonicalText(id) {
    var field = fields[id];
    if (!field) {
      var el = $(id);
      return el ? el.value : "";
    }
    adoptIfRewritten(field);
    if (field.blank) return "";
    readInput(field);
    if (field.canonicalText != null && field.canonicalText !== "") return field.canonicalText;
    return finite(field.canonical) ? formatNumber(field.canonical) : "";
  }

  function isInput(id) { return !!fields[id]; }

  function unitOf(id) {
    var field = fields[id];
    if (field) return field.unit || field.canonicalUnit;
    if (typeof document === "undefined") return null;
    var sel = $(id + "_unit");
    return sel && sel.value ? sel.value : null;
  }

  function rowUnit(label, fallback) {
    if (typeof document === "undefined") return fallback;
    var want = String(label || "").replace(/\s+/g, " ").trim().toLowerCase();
    var found = fallback;
    document.querySelectorAll("main tr").forEach(function (row) {
      var name = row.children[0] ? row.children[0].textContent.replace(/\s+/g, " ").trim().toLowerCase() : "";
      var sel = row.querySelector("select.unit-sel");
      if (sel && name === want) found = sel.value;
    });
    return found;
  }

  function outputPrefKey(label, canonical) {
    var name = String(label || "out").replace(/\s+/g, " ").trim();
    return "unitout_" + name.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "") + "_" + canonical;
  }

  /* Charts call this during run(), after results tables are rebuilt and
     before refreshOutputs recreates the output <select>. Prefer the live
     selector when it exists; otherwise use the stored output preference. */
  function outputUnit(label, canonical) {
    var fallback = canonical;
    if (typeof document !== "undefined") {
      var live = rowUnit(label, null);
      if (live) return live;
    }
    var pref = outputPrefs[outputPrefKey(label, canonical)];
    return pref || fallback;
  }

  var displayListeners = [];
  function onDisplayChange(fn) {
    if (typeof fn === "function") displayListeners.push(fn);
  }
  function notifyDisplayChange() {
    displayListeners.forEach(function (fn) { try { fn(); } catch (e) {} });
  }

  function resetToDefaults() {
    Object.keys(fields).forEach(function (id) {
      var field = fields[id];
      field.unit = field.canonicalUnit;
      if (field.select) field.select.value = field.canonicalUnit;
    });
  }

  function adoptCanonicalInputs() {
    Object.keys(fields).forEach(function (id) {
      var field = fields[id];
      var el = $(id);
      if (!el) return;
      if (field.select) field.unit = field.select.value || field.canonicalUnit;
      var raw = String(el.value);
      if (field.optional && raw.trim() === "") {
        field.blank = true;
        field.canonical = null;
        field.canonicalText = "";
        displayInput(field);
        return;
      }
      var n = Number(raw);
      field.blank = false;
      field.canonical = isFinite(n) ? n : NaN;
      field.canonicalText = raw.trim();
      field.shown = raw;
      field.logBlocked = false;
      displayInput(field);
    });
  }

  function applyUnitsFromHash(q) {
    Object.keys(fields).forEach(function (id) {
      var field = fields[id];
      var key = id + "_unit";
      if (q[key] && field.select && unitsFor(field.kind, field.canonicalUnit).indexOf(q[key]) >= 0) {
        field.select.value = q[key];
        field.unit = q[key];
      }
    });
    Object.keys(q).forEach(function (key) {
      if (key.indexOf("unitout_") === 0) outputPrefs[key] = q[key];
    });
  }

  var OUTPUT_KIND = {
    Hz: { kind: "frequency", canonical: "Hz" },
    kHz: { kind: "frequency", canonical: "kHz" },
    MHz: { kind: "frequency", canonical: "MHz" },
    GHz: { kind: "frequency", canonical: "GHz" },
    m: { kind: "length", canonical: "m" },
    km: { kind: "length", canonical: "km" },
    W: { kind: "power", canonical: "W" },
    dBW: { kind: "power", canonical: "dBW" },
    dBm: { kind: "power", canonical: "dBm" },
    dB: { kind: "ratio", canonical: "dB" },
    dBi: { kind: "ratio", canonical: "dBi" },
    "bit/s": { kind: "bitrate", canonical: "bit/s" },
    "kbit/s": { kind: "bitrate", canonical: "kbit/s" },
    "Mbit/s": { kind: "bitrate", canonical: "Mbit/s" },
    "Gbit/s": { kind: "bitrate", canonical: "Gbit/s" }
  };

  function outputKey(row, unit) {
    var label = row.children[0] ? row.children[0].textContent.replace(/\s+/g, " ").trim() : "out";
    return "unitout_" + label.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "") + "_" + unit;
  }

  function valueCell(row) {
    return row.querySelector("td.num") || row.querySelector("td.c");
  }

  function refreshOutputs() {
    if (typeof document === "undefined") return;
    document.querySelectorAll("main tr").forEach(function (row) {
      var cell = row.querySelector("td.unit");
      if (!cell) return;
      var valueTd = valueCell(row);
      if (!valueTd || valueTd.querySelector("input, select")) return;
      var sel = cell.querySelector("select.unit-sel");
      var unitText = sel ? sel.getAttribute("data-canonical-unit") : cell.textContent.trim();
      var spec = OUTPUT_KIND[unitText];
      if (!spec) return;
      var span = valueTd.querySelector("span");
      var host = span || valueTd;
      var text = host.textContent.trim();
      var key = sel ? sel.id : outputKey(row, unitText);
      if (!plainNumber(text)) {
        if (sel && text !== host.getAttribute("data-shown-text")) {
          host.removeAttribute("data-canonical-text");
          host.setAttribute("data-shown-text", text);
        }
        return;
      }
      if (!sel) {
        var pref = outputPrefs[key] || spec.canonical;
        sel = makeSelect(key, spec.kind, spec.canonical, pref, labelFor(valueTd));
        sel.setAttribute("data-canonical-unit", spec.canonical);
        cell.textContent = "";
        cell.appendChild(sel);
        sel.addEventListener("change", function () {
          outputPrefs[key] = sel.value;
          refreshOutputs();
          if (window.RFSite && RFSite.writeHash) RFSite.writeHash();
          notifyDisplayChange();
        });
      }
      var canonText = host.getAttribute("data-canonical-text");
      var shown = host.getAttribute("data-shown-text");
      if (plainNumber(text) && text !== shown) {
        canonText = text;
        host.setAttribute("data-canonical-text", canonText);
      }
      if (!canonText || !plainNumber(canonText)) return;
      var unit = sel.value;
      outputPrefs[key] = unit;
      if (unit === spec.canonical) {
        host.textContent = canonText;
        host.setAttribute("data-shown-text", canonText);
        return;
      }
      var converted = fromCanonical(spec.kind, Number(canonText), spec.canonical, unit);
      var out = converted == null ? "—" : formatNumber(converted);
      host.textContent = out;
      host.setAttribute("data-shown-text", out);
    });
  }

  function afterRender() {
    Object.keys(fields).forEach(adoptIfRewritten);
    refreshOutputs();
  }

  function start(specs) {
    if (specs) bindInputs(specs);
    if (started || typeof document === "undefined") {
      afterRender();
      return;
    }
    started = true;
    document.addEventListener("input", function () { afterRender(); });
    document.addEventListener("change", function () { afterRender(); });
    afterRender();
  }

  return {
    unitsFor: unitsFor,
    toCanonical: toCanonical,
    fromCanonical: fromCanonical,
    ratioToDb: ratioToDb,
    dbToRatio: dbToRatio,
    formatNumber: formatNumber,
    cleanChartNumber: cleanChartNumber,
    formatChart: formatChart,
    bindInputs: bindInputs,
    canonical: canonical,
    canonicalText: canonicalText,
    isInput: isInput,
    unitOf: unitOf,
    rowUnit: rowUnit,
    outputUnit: outputUnit,
    onDisplayChange: onDisplayChange,
    resetToDefaults: resetToDefaults,
    adoptCanonicalInputs: adoptCanonicalInputs,
    applyUnitsFromHash: applyUnitsFromHash,
    refreshOutputs: refreshOutputs,
    afterRender: afterRender,
    start: start
  };
});
