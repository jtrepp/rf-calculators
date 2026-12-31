/* Site chrome: theme, key-takeaways toggle, URL state, copy buttons, validation, KaTeX. */
(function () {
  var THEME_KEY = "rf-theme";
  var TAKEAWAYS_KEY = "rf-takeaways-mode";
  var TAKEAWAYS_KEY_LEGACY = "rf-pm-mode";
  var TAKEAWAYS_PARAM = "takeaways";
  var TAKEAWAYS_PARAM_LEGACY = "pm";

  function $(id) { return document.getElementById(id); }

  function storedTheme() {
    try { return localStorage.getItem(THEME_KEY); } catch (e) { return null; }
  }
  function applyTheme(mode) {
    var root = document.documentElement;
    if (mode === "light" || mode === "dark") root.setAttribute("data-theme", mode);
    else root.removeAttribute("data-theme");
    var btn = $("themeToggle");
    if (btn) {
      var dark = mode === "dark" || (!mode && window.matchMedia("(prefers-color-scheme: dark)").matches);
      btn.setAttribute("aria-pressed", dark ? "true" : "false");
      btn.textContent = dark ? "Light mode" : "Dark mode";
    }
  }
  function storedTakeaways() {
    var v = null;
    try {
      v = localStorage.getItem(TAKEAWAYS_KEY);
      if (v == null) v = localStorage.getItem(TAKEAWAYS_KEY_LEGACY);
    } catch (e) {}
    return v;
  }

  function takeawaysFromUrl() {
    var q = new URLSearchParams(location.search);
    if (q.has(TAKEAWAYS_PARAM)) return q.get(TAKEAWAYS_PARAM);
    if (q.has(TAKEAWAYS_PARAM_LEGACY)) return q.get(TAKEAWAYS_PARAM_LEGACY);
    return null;
  }

  function syncTakeawaysUrl(on) {
    var q = new URLSearchParams(location.search);
    q.delete(TAKEAWAYS_PARAM_LEGACY);
    if (on) q.set(TAKEAWAYS_PARAM, "1");
    else q.delete(TAKEAWAYS_PARAM);
    var search = q.toString();
    var next = location.pathname + (search ? "?" + search : "") + location.hash;
    if (location.pathname + location.search + location.hash !== next) {
      history.replaceState(null, "", next);
    }
  }

  function applyTakeaways(on) {
    document.documentElement.classList.toggle("takeaways-on", !!on);
    var btn = $("takeawaysToggle");
    if (btn) {
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      btn.textContent = on ? "Engineering view" : "Key takeaways";
      btn.setAttribute("aria-label", on ? "Show engineering detail" : "Show key takeaways");
      btn.title = on ? "Hide key takeaways and show engineering detail" : "Show a short plain-language summary";
    }
  }

  function ensureChrome() {
    var nav = document.querySelector(".top nav");
    if (!nav || $("themeToggle")) return;
    var theme = document.createElement("button");
    theme.type = "button";
    theme.id = "themeToggle";
    theme.className = "toolbtn";
    theme.setAttribute("aria-pressed", "false");
    var takeaways = document.createElement("button");
    takeaways.type = "button";
    takeaways.id = "takeawaysToggle";
    takeaways.className = "toolbtn";
    takeaways.setAttribute("aria-pressed", "false");
    nav.appendChild(takeaways);
    nav.appendChild(theme);
    theme.addEventListener("click", function () {
      var cur = document.documentElement.getAttribute("data-theme");
      var darkNow = cur === "dark" || (!cur && window.matchMedia("(prefers-color-scheme: dark)").matches);
      var next = darkNow ? "light" : "dark";
      try { localStorage.setItem(THEME_KEY, next); } catch (e) {}
      applyTheme(next);
    });
    takeaways.addEventListener("click", function () {
      var on = !document.documentElement.classList.contains("takeaways-on");
      try { localStorage.setItem(TAKEAWAYS_KEY, on ? "1" : "0"); } catch (e) {}
      applyTakeaways(on);
      syncTakeawaysUrl(on);
    });
  }

  function calculatorInputs() {
    return Array.prototype.slice.call(document.querySelectorAll("main input[id], main select[id]"));
  }

  function readHash() {
    var q = {};
    var raw = (location.hash || "").replace(/^#/, "");
    if (!raw) return q;
    raw.split("&").forEach(function (part) {
      if (!part) return;
      var kv = part.split("=");
      q[decodeURIComponent(kv[0])] = decodeURIComponent(kv.slice(1).join("=") || "");
    });
    return q;
  }

  function writeHash() {
    if (!document.body.hasAttribute("data-calc")) return;
    var parts = [];
    calculatorInputs().forEach(function (el) {
      if (!el.id || el.type === "button") return;
      var val = el.type === "checkbox" ? (el.checked ? "1" : "0") : el.value;
      if (window.RFUnits && RFUnits.isInput(el.id)) val = RFUnits.canonicalText(el.id);
      parts.push(encodeURIComponent(el.id) + "=" + encodeURIComponent(val));
    });
    var next = "#" + parts.join("&");
    if (location.hash !== next) history.replaceState(null, "", next);
  }

  function applyHashValues(q) {
    var changed = false;
    Object.keys(q).forEach(function (k) {
      var el = $(k);
      if (!el) return;
      if (el.classList && el.classList.contains("unit-sel")) {
        el.value = q[k];
        changed = true;
        return;
      }
      if (el.type === "checkbox") el.checked = q[k] === "1" || q[k] === "true";
      else el.value = q[k];
      changed = true;
    });
    return changed;
  }

  function notifyInputs(skipPreset) {
    calculatorInputs().forEach(function (el) {
      if (skipPreset && el.id === "preset") return;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }

  function applyHash() {
    var q = readHash();
    if (window.RFUnits) RFUnits.applyUnitsFromHash(q);
    var changed = applyHashValues(q);
    if (window.RFUnits) RFUnits.adoptCanonicalInputs();
    if (changed) notifyInputs(false);
    /* A preset change handler can reload defaults while a shared link is applied.
       Put the hash values and units back, then recalculate without reloading the preset. */
    if (changed) {
      if (window.RFUnits) RFUnits.applyUnitsFromHash(q);
      applyHashValues(q);
      if (window.RFUnits) RFUnits.adoptCanonicalInputs();
      notifyInputs(true);
    }
    if (window.RFUnits) RFUnits.afterRender();
  }

  function fieldMessage(el, text) {
    var host = el.parentNode;
    var msg = host.querySelector(".field-err");
    if (!text) {
      el.classList.remove("invalid");
      el.removeAttribute("aria-invalid");
      if (msg) msg.remove();
      return;
    }
    el.classList.add("invalid");
    el.setAttribute("aria-invalid", "true");
    if (!msg) {
      msg = document.createElement("span");
      msg.className = "field-err";
      host.appendChild(msg);
    }
    msg.textContent = text;
  }

  function validate() {
    var bad = false;
    calculatorInputs().forEach(function (el) {
      if (el.tagName === "SELECT" || el.type === "checkbox" || el.type === "range" || el.type === "hidden") {
        fieldMessage(el, "");
        return;
      }
      if (el.type !== "number" && el.tagName !== "INPUT") return;
      if (el.type !== "number") return;
      var raw = String(el.value).trim();
      if (el.hasAttribute("data-optional") && raw === "") {
        fieldMessage(el, "");
        el.removeAttribute("data-site-invalid");
      } else if (el.getAttribute("data-unit-invalid") === "1") {
        bad = true;
      } else if (raw === "" || !isFinite(Number(raw))) {
        fieldMessage(el, "Enter a number.");
        bad = true;
      } else if (el.getAttribute("data-site-invalid") === "1") {
        fieldMessage(el, "");
        el.removeAttribute("data-site-invalid");
      } else if (el.classList.contains("invalid")) {
        bad = true;
      }
      if (!(el.hasAttribute("data-optional") && raw === "") && (raw === "" || !isFinite(Number(raw)))) {
        el.setAttribute("data-site-invalid", "1");
      }
    });
    document.body.classList.toggle("results-stale", bad);
    var note = $("staleNote");
    if (note) note.hidden = !bad;
    return !bad;
  }

  function copyText(text, btn) {
    function done() {
      var old = btn.textContent;
      btn.textContent = "Copied";
      setTimeout(function () { btn.textContent = old; }, 1200);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallback(text); done(); });
    } else { fallback(text); done(); }
  }
  function fallback(text) {
    var ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); } catch (e) {}
    ta.remove();
  }

  function resultsText() {
    var lines = [document.title, location.href];
    document.querySelectorAll("main table").forEach(function (tb) {
      tb.querySelectorAll("tr").forEach(function (tr) {
        var cells = Array.prototype.map.call(tr.children, function (td) {
          var inp = td.querySelector("input, select");
          return (inp ? inp.value : td.textContent).replace(/\s+/g, " ").trim();
        }).filter(Boolean);
        if (cells.length) lines.push(cells.join(" | "));
      });
      lines.push("");
    });
    var result = document.querySelector(".result");
    if (result) lines.push(result.textContent.replace(/\s+/g, " ").trim());
    return lines.join("\n");
  }

  function ensureActions() {
    if (!document.body.hasAttribute("data-calc") || $("copyLink")) return;
    var main = document.querySelector("main");
    if (!main) return;
    var bar = document.createElement("div");
    bar.className = "actions";
    bar.innerHTML = '<button type="button" class="b" id="copyLink">Copy link</button>' +
      '<button type="button" class="b" id="copyResults">Copy results</button>' +
      '<span class="stale-note" id="staleNote" hidden>Some inputs are invalid. Results below are from the last valid values and are marked stale.</span>';
    var h1 = main.querySelector("h1");
    if (h1 && h1.nextSibling) main.insertBefore(bar, h1.nextSibling);
    else main.insertBefore(bar, main.firstChild);
    $("copyLink").addEventListener("click", function () {
      writeHash();
      syncTakeawaysUrl(document.documentElement.classList.contains("takeaways-on"));
      copyText(location.href, $("copyLink"));
    });
    $("copyResults").addEventListener("click", function () {
      copyText(resultsText(), $("copyResults"));
    });
  }

  function wrapTables() {
    document.querySelectorAll("main table").forEach(function (tb) {
      if (!(tb.parentNode && tb.parentNode.classList.contains("table-wrap"))) {
        var w = document.createElement("div");
        w.className = "table-wrap";
        tb.parentNode.insertBefore(w, tb);
        w.appendChild(tb);
      }
      tb.querySelectorAll("thead th").forEach(function (th) {
        if (/^symbol$/i.test(th.textContent.trim())) th.classList.add("sym");
      });
    });
  }

  var GREEK = {
    alpha: "\\alpha", beta: "\\beta", gamma: "\\gamma", delta: "\\delta", epsilon: "\\epsilon",
    zeta: "\\zeta", eta: "\\eta", theta: "\\theta", lambda: "\\lambda", mu: "\\mu", nu: "\\nu",
    xi: "\\xi", pi: "\\pi", rho: "\\rho", sigma: "\\sigma", tau: "\\tau", phi: "\\phi",
    chi: "\\chi", psi: "\\psi", omega: "\\omega", Gamma: "\\Gamma", Delta: "\\Delta",
    Theta: "\\Theta", Lambda: "\\Lambda", Sigma: "\\Sigma", Phi: "\\Phi", Psi: "\\Psi", Omega: "\\Omega"
  };

  function htmlToTex(html) {
    var s = String(html);
    s = s.replace(/<br\s*\/?>/gi, " ");
    s = s.replace(/&nbsp;/g, " ");
    s = s.replace(/&minus;|&ndash;|&mdash;/g, "-");
    s = s.replace(/&prime;/g, "'");
    s = s.replace(/&times;/g, "\\times ");
    s = s.replace(/&middot;/g, "\\cdot ");
    s = s.replace(/&ge;/g, "\\ge ");
    s = s.replace(/&le;/g, "\\le ");
    s = s.replace(/&radic;/g, "\\surd ");
    s = s.replace(/&infin;/g, "\\infty ");
    s = s.replace(/&plusmn;/g, "\\pm ");
    s = s.replace(/&asymp;/g, "\\approx ");
    s = s.replace(/&#(\d+);/g, function (_, n) { return String.fromCharCode(+n); });
    s = s.replace(/&([a-zA-Z]+);/g, function (_, name) { return GREEK[name] ? GREEK[name] + " " : " "; });
    s = s.replace(/<su[bp]>([\s\S]*?)<\/su[bp]>/gi, function (m, inner) {
      var tag = m.slice(1, 4).toLowerCase() === "sub" ? "_" : "^";
      return tag + "{" + htmlToTex(inner) + "}";
    });
    s = s.replace(/<\/?(i|b|em|strong|span)[^>]*>/gi, "");
    s = s.replace(/<[^>]+>/g, "");
    s = s.replace(/√/g, "\\surd ");
    s = s.replace(/[−–—]/g, "-");
    s = s.replace(/′/g, "'");
    s = s.replace(/û/g, "u");
    s = s.replace(/×/g, "\\times ");
    s = s.replace(/·/g, "\\cdot ");
    s = s.replace(/≈/g, "\\approx ");
    s = s.replace(/≥/g, "\\ge ");
    s = s.replace(/≤/g, "\\le ");
    s = s.replace(/²/g, "^{2}");
    s = s.replace(/³/g, "^{3}");
    s = s.replace(/[αβγδεζηθλμνξπρστυφχψωΓΔΘΛΣΦΨΩ]/g, function (ch) {
      var map = { "α": "\\alpha", "β": "\\beta", "γ": "\\gamma", "δ": "\\delta", "ε": "\\epsilon", "ζ": "\\zeta", "η": "\\eta", "θ": "\\theta", "λ": "\\lambda", "μ": "\\mu", "ν": "\\nu", "ξ": "\\xi", "π": "\\pi", "ρ": "\\rho", "σ": "\\sigma", "τ": "\\tau", "υ": "\\upsilon", "φ": "\\phi", "χ": "\\chi", "ψ": "\\psi", "ω": "\\omega", "Γ": "\\Gamma", "Δ": "\\Delta", "Θ": "\\Theta", "Λ": "\\Lambda", "Σ": "\\Sigma", "Φ": "\\Phi", "Ψ": "\\Psi", "Ω": "\\Omega" };
      return (map[ch] || ch) + " ";
    });
    return s.replace(/\s+/g, " ").trim();
  }

  function renderKatex() {
    if (!window.katex) return;
    document.querySelectorAll("[data-tex]").forEach(function (el) {
      try {
        window.katex.render(el.getAttribute("data-tex"), el, { throwOnError: false, strict: "ignore", displayMode: el.hasAttribute("data-display") });
      } catch (e) {}
    });
    document.querySelectorAll(".eq .f").forEach(function (el) {
      if (el.getAttribute("data-tex") || el.querySelector(".katex")) return;
      var tex = htmlToTex(el.innerHTML);
      if (!tex) return;
      try {
        window.katex.render(tex, el, { throwOnError: true, strict: "ignore", displayMode: true });
      } catch (e) { /* keep the original readable equation */ }
    });
  }

  function webglAvailable() {
    try {
      var probe = document.createElement("canvas");
      return !!(probe.getContext("webgl") || probe.getContext("experimental-webgl"));
    } catch (e) { return false; }
  }

  function keyboardPlots() {
    document.querySelectorAll("svg[id]").forEach(function (svg) {
      if (svg.getAttribute("tabindex") == null) svg.setAttribute("tabindex", "0");
      if (!svg.getAttribute("role")) svg.setAttribute("role", "img");
      svg.addEventListener("keydown", function (e) {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        var rc = svg.getBoundingClientRect();
        var x = (svg._kx == null ? rc.width / 2 : svg._kx) + (e.key === "ArrowRight" ? 12 : -12);
        svg._kx = Math.max(0, Math.min(rc.width, x));
        svg.dispatchEvent(new MouseEvent("mousemove", { clientX: rc.left + svg._kx, clientY: rc.top + rc.height / 2, bubbles: true }));
        e.preventDefault();
      });
    });
  }

  function boot() {
    ensureChrome();
    var theme = storedTheme();
    applyTheme(theme === "light" || theme === "dark" ? theme : null);
    var urlTakeaways = takeawaysFromUrl();
    var takeawaysOn = urlTakeaways != null ? (urlTakeaways === "1" || urlTakeaways === "true") : storedTakeaways() === "1";
    applyTakeaways(takeawaysOn);
    syncTakeawaysUrl(takeawaysOn);
    wrapTables();
    ensureActions();
    renderKatex();
    keyboardPlots();
    if (document.body.hasAttribute("data-calc")) {
      applyHash();
      validate();
      writeHash();
      document.addEventListener("input", function () { validate(); writeHash(); });
      document.addEventListener("change", function () { validate(); writeHash(); });
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();

  window.RFSite = { validate: validate, writeHash: writeHash, renderKatex: renderKatex, webglAvailable: webglAvailable };
})();
