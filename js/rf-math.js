/* Shared RF math for the calculator site.
   Plain script: attaches window.RF in the browser, and module.exports under Node.
   Public formulas only. Spherical Earth radius matches the existing pages (6371 km).
   P.618 rain paths below 5° elevation use the 8500 km effective Earth radius. */
(function (root, factory) {
  var RF = factory();
  if (typeof module === "object" && module.exports) module.exports = RF;
  root.RF = RF;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var RE = 6371;                 /* km, mean spherical Earth, same as the existing pages */
  var RE_RAIN = 8500;            /* km, P.618 / P.676 effective Earth radius */
  var GEO_H = 35786;             /* km, geostationary altitude used on this site */
  var MU = 398600.4418;          /* km^3/s^2 */
  var C_KM = 299792.458;         /* km/s */
  var C_M = 299792458;           /* m/s */
  var K_B = 1.380649e-23;        /* J/K */
  var K_DB = 10 * Math.log10(K_B); /* -228.599... dBW/K/Hz, shown as -228.6 */
  var D2R = Math.PI / 180;
  var R2D = 180 / Math.PI;
  var OMEGA_E = 7.2921159e-5;    /* rad/s, Earth rotation */
  var FSPL_K = 20 * Math.log10(4 * Math.PI * 1e9 / C_M); /* dB, km and MHz */
  var HALF_POWER_DB = 10 * Math.log10(2);

  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function db10(x) { return 10 * Math.log10(x); }
  function db20(x) { return 20 * Math.log10(x); }
  function finite(x) { return typeof x === "number" && isFinite(x); }

  /* Free-space path loss from the exact speed of light:
     L = 20 log10(d_km) + 20 log10(f_MHz) + 20 log10(4 pi * 1e9 / c). */
  function fsplDb(dKm, fMHz) {
    return 20 * Math.log10(dKm) + 20 * Math.log10(fMHz) + FSPL_K;
  }

  /* Slant range from elevation, spherical Earth. elDeg in [0, 90]. */
  function slantRangeKm(hKm, elDeg, re) {
    re = re == null ? RE : re;
    var e = elDeg * D2R;
    var rs = re + hKm;
    return Math.sqrt(rs * rs - Math.pow(re * Math.cos(e), 2)) - re * Math.sin(e);
  }

  function azimuthFromEnu(eastComp, northComp, range) {
    var horiz = Math.hypot(eastComp, northComp);
    if (!(range > 0) || horiz / range < 1e-10) return null;
    var az = Math.atan2(eastComp, northComp) * R2D;
    if (az < 0) az += 360;
    return az;
  }

  /* GEO look angles. lat/lon/satLon in degrees, east longitude positive.
     Returns elevation (deg), azimuth (deg from north, clockwise, or null at zenith), range (km). */
  function geoLook(latDeg, lonDeg, satLonDeg, hKm, re) {
    re = re == null ? RE : re;
    hKm = hKm == null ? GEO_H : hKm;
    var lat = latDeg * D2R;
    var dLon = (satLonDeg - lonDeg) * D2R;
    var cosPsi = clamp(Math.cos(lat) * Math.cos(dLon), -1, 1);
    var sinPsi = Math.sqrt(Math.max(0, 1 - cosPsi * cosPsi));
    var rs = re + hKm;
    var el = Math.atan2(cosPsi - re / rs, sinPsi) * R2D;
    var slat = Math.sin(lat), clat = Math.cos(lat);
    var slon = Math.sin(lonDeg * D2R), clon = Math.cos(lonDeg * D2R);
    var site = [re * clat * clon, re * clat * slon, re * slat];
    var sat = [rs * Math.cos(satLonDeg * D2R), rs * Math.sin(satLonDeg * D2R), 0];
    var rho = [sat[0] - site[0], sat[1] - site[1], sat[2] - site[2]];
    var range = Math.hypot(rho[0], rho[1], rho[2]);
    var east = [-slon, clon, 0];
    var north = [-slat * clon, -slat * slon, clat];
    var up = [clat * clon, clat * slon, slat];
    function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
    var el2 = Math.asin(clamp(dot(rho, up) / range, -1, 1)) * R2D;
    return {
      el: el2,
      az: azimuthFromEnu(dot(rho, east), dot(rho, north), range),
      range: range,
      psi: Math.acos(cosPsi) * R2D,
      elApprox: el
    };
  }

  /* LEO look angles from altitude and Earth-central angle psi (deg) between
     the station and the sub-satellite point. Azimuth is not defined by psi alone. */
  function leoLook(hKm, psiDeg, re) {
    re = re == null ? RE : re;
    var psi = psiDeg * D2R;
    var rs = re + hKm;
    var range = Math.sqrt(re * re + rs * rs - 2 * re * rs * Math.cos(psi));
    var el = Math.atan2(rs * Math.cos(psi) - re, rs * Math.sin(psi)) * R2D;
    return { el: el, range: range };
  }

  /* Earth-central angle (deg) that produces elevation elDeg at altitude hKm.
     Inverse of leoLook. Elevation is used as typed; no artificial 0.01° floor. */
  function centralAngleFromEl(hKm, elDeg, re) {
    re = re == null ? RE : re;
    var el = clamp(elDeg, 0, 90);
    var d = slantRangeKm(hKm, el, re);
    var rs = re + hKm;
    var cosPsi = (re * re + rs * rs - d * d) / (2 * re * rs);
    return Math.acos(clamp(cosPsi, -1, 1)) * R2D;
  }

  /* Destination from a start latitude/longitude, bearing, and central angle.
     Built from ECEF tangent vectors so polar arguments stay inside [-1, 1]. */
  function destinationLatLon(latDeg, lonDeg, bearingDeg, centralDeg) {
    var lat = latDeg * D2R, lon = lonDeg * D2R;
    var br = bearingDeg * D2R, d = centralDeg * D2R;
    var up = [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
    var east = [-Math.sin(lon), Math.cos(lon), 0];
    var north = [-Math.sin(lat) * Math.cos(lon), -Math.sin(lat) * Math.sin(lon), Math.cos(lat)];
    var dir = [
      north[0] * Math.cos(br) + east[0] * Math.sin(br),
      north[1] * Math.cos(br) + east[1] * Math.sin(br),
      north[2] * Math.cos(br) + east[2] * Math.sin(br)
    ];
    var p = [
      up[0] * Math.cos(d) + dir[0] * Math.sin(d),
      up[1] * Math.cos(d) + dir[1] * Math.sin(d),
      up[2] * Math.cos(d) + dir[2] * Math.sin(d)
    ];
    var n = Math.hypot(p[0], p[1], p[2]) || 1;
    return {
      lat: Math.asin(clamp(p[2] / n, -1, 1)) * R2D,
      lon: Math.atan2(p[1], p[0]) * R2D
    };
  }

  /* Earth-central angle of the coverage footprint for a minimum elevation. */
  function footprintCentralAngle(hKm, elMinDeg, re) {
    re = re == null ? RE : re;
    var el = elMinDeg * D2R;
    return Math.acos(clamp(re * Math.cos(el) / (re + hKm), -1, 1)) - el;
  }

  function orbitalPeriodS(hKm, re) {
    re = re == null ? RE : re;
    var a = re + hKm;
    return 2 * Math.PI * Math.sqrt(a * a * a / MU);
  }

  function gmstRad(tSec, gmst0) {
    return (gmst0 || 0) + OMEGA_E * tSec;
  }

  /* First-order Doppler. rangeRateKmS > 0 means opening (receding) -> negative shift. */
  function dopplerHz(fHz, rangeRateKmS) {
    return -fHz * rangeRateKmS / C_KM;
  }

  function pointingLossGaussDb(delta, theta3dB) {
    return 12 * Math.pow(delta / theta3dB, 2);
  }

  function besselSeries(n, x) {
    var half = 0.5 * x;
    var term = 1, i;
    for (i = 1; i <= n; i++) term *= half / i;
    var sum = term;
    for (i = 1; i < 80; i++) {
      term *= -half * half / (i * (i + n));
      sum += term;
      if (Math.abs(term) <= 1e-18 * Math.abs(sum)) break;
    }
    return sum;
  }

  function besselAsymp(n, x) {
    var mu = 4 * n * n;
    var chi = x - (2 * n + 1) * Math.PI / 4;
    var y = 1 / (8 * x);
    var p = 1 - (mu - 1) * (mu - 9) * y * y / 2
      + (mu - 1) * (mu - 9) * (mu - 25) * (mu - 49) * Math.pow(y, 4) / 24
      - (mu - 1) * (mu - 9) * (mu - 25) * (mu - 49) * (mu - 81) * (mu - 121) * Math.pow(y, 6) / 720;
    var q = (mu - 1) * y
      - (mu - 1) * (mu - 9) * (mu - 25) * y * y * y / 6
      + (mu - 1) * (mu - 9) * (mu - 25) * (mu - 49) * (mu - 81) * Math.pow(y, 5) / 120;
    return Math.sqrt(2 / (Math.PI * x)) * (p * Math.cos(chi) - q * Math.sin(chi));
  }

  /* Bessel J_n for integer n. Series for moderate arguments, Hankel form for large |x|. */
  function besselJ(n, x) {
    n = Math.round(n);
    var sign = 1;
    if (n < 0) {
      if ((-n) % 2) sign = -1;
      n = -n;
    }
    if (x < 0) {
      if (n % 2) sign = -sign;
      x = -x;
    }
    if (x === 0) return n === 0 ? sign : 0;
    if (x < 28 + 2 * n) return sign * besselSeries(n, x);
    return sign * besselAsymp(n, x);
  }
  function fact(n) { var f = 1, i; for (i = 2; i <= n; i++) f *= i; return f; }

  function lambdaSeries(p, u) {
    var sum = 1, term = 1, k;
    var u2 = u * u;
    for (k = 1; k < 24; k++) {
      term *= -u2 / (4 * k * (k + p + 1));
      sum += term;
      if (Math.abs(term) < 1e-18) break;
    }
    return sum;
  }

  /* Normalised circular-aperture field, illumination (1-r^2)^p.
     Lambda_{p+1}(u), u = pi (D/lambda) sin(theta). p = 0 is the Airy pattern. */
  function lambdaP(p, u) {
    var au = Math.abs(u);
    if (au < 1e-8) return 1;
    if (au < 0.4) return lambdaSeries(p, u);
    var n = p + 1;
    return fact(n) * besselJ(n, u) / Math.pow(u / 2, n);
  }
  function apertureFieldDb(p, D, fGHz, thetaDeg) {
    var lam = C_M / (fGHz * 1e9);
    var u = Math.PI * (D / lam) * Math.sin(thetaDeg * D2R);
    return 20 * Math.log10(Math.max(Math.abs(lambdaP(p, u)), 1e-12));
  }
  function taperEfficiency(p) { return (2 * p + 1) / Math.pow(p + 1, 2); }
  function dishGainDbi(D, fGHz, etaOther, p) {
    var lam = C_M / (fGHz * 1e9);
    return 10 * Math.log10(etaOther * taperEfficiency(p) * Math.pow(Math.PI * D / lam, 2));
  }

  function bisect(fn, a, b) {
    var fa = fn(a), fb = fn(b), i, m, fm;
    if (!finite(fa) || !finite(fb) || fa === 0) return fa === 0 ? a : null;
    if (fb === 0) return b;
    if ((fa > 0) === (fb > 0)) return null;
    for (i = 0; i < 60; i++) {
      m = 0.5 * (a + b); fm = fn(m);
      if (fm === 0) return m;
      if ((fm > 0) === (fa > 0)) { a = m; fa = fm; } else b = m;
    }
    return 0.5 * (a + b);
  }

  /* Half-power u, first-null u, first sidelobe (dB) for taper order p. */
  function apertureMetrics(p) {
    var h = bisect(function (u) { return 20 * Math.log10(Math.abs(lambdaP(p, u))) + HALF_POWER_DB; }, 0.01, 8);
    var u = 0.05, prev = lambdaP(p, u), n1 = null, pk = 0, v;
    for (u = 0.05; u < 40; u += 0.01) {
      v = lambdaP(p, u);
      if (prev * v < 0) { if (n1 === null) n1 = u; else break; }
      if (n1 !== null && Math.abs(v) > pk) pk = Math.abs(v);
      prev = v;
    }
    var n1u = n1 == null ? null : bisect(function (x) { return lambdaP(p, x); }, n1 - 0.03, n1 + 0.03);
    var sllU = null;
    if (n1u != null && pk > 0) {
      var uPk = n1u + 0.05, best = 0, uu, vv;
      for (uu = n1u + 0.02; uu < 40; uu += 0.01) {
        vv = Math.abs(lambdaP(p, uu));
        if (vv > best) { best = vv; uPk = uu; }
        if (uu > n1u + 0.2 && lambdaP(p, uu - 0.01) * lambdaP(p, uu) < 0) break;
      }
      var loU = Math.max(n1u + 1e-4, uPk - 0.04), hiU = uPk + 0.04, mid, iPk;
      for (iPk = 0; iPk < 40; iPk++) {
        var aU = loU + (hiU - loU) / 3, bU = hiU - (hiU - loU) / 3;
        if (Math.abs(lambdaP(p, aU)) < Math.abs(lambdaP(p, bU))) loU = aU;
        else hiU = bU;
      }
      sllU = 0.5 * (loU + hiU);
    }
    return { hU: h, n1: n1u, sll: pk > 0 ? 20 * Math.log10(pk) : null, sllU: sllU };
  }

  function apertureAngleFromU(u, D, fGHz) {
    if (u == null) return null;
    var lam = C_M / (fGHz * 1e9);
    var s = u / (Math.PI * D / lam);
    if (!(s < 1)) return null;
    return Math.asin(s);
  }

  /* HPBW in radians from the half-power u. Returns null when the forward
     hemisphere never falls to half power. */
  function apertureHpbwRad(p, D, fGHz) {
    var m = apertureMetrics(p);
    var half = apertureAngleFromU(m.hU, D, fGHz);
    return half == null ? null : 2 * half;
  }
  function apertureNullRad(p, D, fGHz) {
    return apertureAngleFromU(apertureMetrics(p).n1, D, fGHz);
  }

  /* True circular-aperture pointing loss (dB, positive) at offset deltaDeg. */
  function aperturePointingLossDb(p, D, fGHz, deltaDeg) {
    return -apertureFieldDb(p, D, fGHz, deltaDeg);
  }

  /* Gain-only pages do not specify a measured aperture. The plot uses a
     uniform circular aperture whose diameter is chosen so that
     G = η (π D/λ)^2 with the stated efficiency. This is a model, not a measurement. */
  var EQUIV_APERTURE_ETA = 0.55;
  var EQUIV_APERTURE_P = 0;
  var EQUIV_APERTURE_F_GHZ = 12;
  var PATTERN_SAMPLE_MAX = 721;
  var PATTERN_DRAW_SAMPLE_MAX = 1801;
  var PATTERN_FLOOR_DB = -40;

  function equivalentDiameterFromGainM(gainDbi, fGHz, eta, p) {
    p = p == null ? EQUIV_APERTURE_P : p;
    eta = eta == null ? EQUIV_APERTURE_ETA : eta;
    if (!finite(gainDbi) || !(fGHz > 0) || !(eta > 0) || eta > 1) return null;
    if (p !== Math.round(p) || p < 0 || p > 3) return null;
    var gLin = Math.pow(10, gainDbi / 10);
    if (!(gLin > 0)) return null;
    var lam = C_M / (fGHz * 1e9);
    var dOverLam = Math.sqrt(gLin / (eta * taperEfficiency(p))) / Math.PI;
    if (!(dOverLam > 0) || !finite(dOverLam)) return null;
    return dOverLam * lam;
  }

  /* Diameter whose circular-aperture half-power width equals hpbwDeg.
     Frequency only sets the physical diameter; the angular pattern depends on D/λ. */
  function equivalentDiameterFromHpbwM(hpbwDeg, fGHz, p) {
    p = p == null ? EQUIV_APERTURE_P : p;
    if (!(hpbwDeg > 0) || hpbwDeg >= 180 || !(fGHz > 0)) return null;
    if (p !== Math.round(p) || p < 0 || p > 3) return null;
    var m = apertureMetrics(p);
    if (m.hU == null) return null;
    var half = 0.5 * hpbwDeg * D2R;
    var s = Math.sin(half);
    if (!(s > 0)) return null;
    var dOverLam = m.hU / (Math.PI * s);
    if (!(dOverLam > 0) || !finite(dOverLam)) return null;
    return dOverLam * (C_M / (fGHz * 1e9));
  }

  function apertureSidelobeRad(p, D, fGHz) {
    return apertureAngleFromU(apertureMetrics(p).sllU, D, fGHz);
  }

  function aperturePatternFeatures(p, D, fGHz, eta) {
    eta = eta == null ? 1 : eta;
    if (!(D > 0) || !(fGHz > 0) || !(eta > 0) || eta > 1) return null;
    if (p !== Math.round(p) || p < 0 || p > 3) return null;
    var m = apertureMetrics(p);
    var hp = apertureHpbwRad(p, D, fGHz);
    var nl = apertureNullRad(p, D, fGHz);
    var sl = apertureSidelobeRad(p, D, fGHz);
    var notes = [];
    if (hp == null) notes.push("The forward hemisphere never falls to half power, so the half-power beamwidth is undefined.");
    if (nl == null) notes.push("The first null lies outside the forward hemisphere.");
    if (sl == null && m.sll != null) notes.push("The first sidelobe peak lies outside the forward hemisphere.");
    var lam = C_M / (fGHz * 1e9);
    return {
      p: p,
      D: D,
      fGHz: fGHz,
      eta: eta,
      dOverLam: D / lam,
      peakGainDbi: dishGainDbi(D, fGHz, eta, p),
      hpbwDeg: hp == null ? null : hp * R2D,
      firstNullDeg: nl == null ? null : nl * R2D,
      firstSidelobeDeg: sl == null ? null : sl * R2D,
      firstSidelobeDb: m.sll,
      notes: notes
    };
  }

  function sampleApertureCut(p, D, fGHz, loDeg, hiDeg, count) {
    count = Math.round(count == null ? 361 : count);
    if (!(count >= 3)) count = 3;
    if (count > PATTERN_SAMPLE_MAX) count = PATTERN_SAMPLE_MAX;
    if (!(D > 0) || !(fGHz > 0) || !finite(loDeg) || !finite(hiDeg) || hiDeg === loDeg) return null;
    var thetaDeg = [], db = [], i, th;
    for (i = 0; i < count; i++) {
      th = loDeg + (hiDeg - loDeg) * i / (count - 1);
      thetaDeg.push(th);
      db.push(apertureFieldDb(p, D, fGHz, th));
    }
    return { thetaDeg: thetaDeg, db: db, count: count };
  }

  function uFromTheta(thetaDeg, D, fGHz) {
    var lam = C_M / (fGHz * 1e9);
    return Math.PI * (D / lam) * Math.sin(thetaDeg * D2R);
  }
  function thetaFromU(u, D, fGHz) {
    var lam = C_M / (fGHz * 1e9);
    var s = u / (Math.PI * D / lam);
    if (s >= 1) return 90;
    if (s <= -1) return -90;
    return Math.asin(s) * R2D;
  }

  function pushLinear(out, a, b, n) {
    var i;
    if (!(n >= 2) || !finite(a) || !finite(b)) return;
    for (i = 0; i < n; i++) out.push(a + (b - a) * i / (n - 1));
  }

  function uniqueSortedAngles(angles) {
    angles.sort(function (a, b) { return a - b; });
    var out = [], i;
    for (i = 0; i < angles.length; i++) {
      if (!finite(angles[i])) continue;
      if (!out.length || Math.abs(angles[i] - out[out.length - 1]) > 1e-12) out.push(angles[i]);
    }
    return out;
  }

  function thinAngles(angles, maxCount) {
    if (angles.length <= maxCount) return angles;
    var keep = {}, i, idx, out = [];
    keep[0] = true;
    keep[angles.length - 1] = true;
    for (i = 0; i < angles.length; i++) if (Math.abs(angles[i]) < 1e-12) keep[i] = true;
    for (i = 0; i < maxCount; i++) {
      idx = Math.round(i * (angles.length - 1) / (maxCount - 1));
      keep[idx] = true;
    }
    for (i = 0; i < angles.length; i++) if (keep[i]) out.push(angles[i]);
    return uniqueSortedAngles(out);
  }

  /* Uniform theta sampling is enough when the step is small compared with the
     half-power width. High-gain full cuts otherwise skip the main lobe and the
     first sidelobes, so those cuts are sampled densely near boresight and then
     in u = π (D/λ) sin θ so later sidelobes stay reasonably resolved. */
  function samplePatternCut(p, D, fGHz, loDeg, hiDeg, count, features) {
    count = Math.round(count == null ? 361 : count);
    if (!(count >= 3)) count = 3;
    if (count > PATTERN_DRAW_SAMPLE_MAX) count = PATTERN_DRAW_SAMPLE_MAX;
    if (!(D > 0) || !(fGHz > 0) || !finite(loDeg) || !finite(hiDeg) || hiDeg === loDeg) return null;
    var hp = features && features.hpbwDeg;
    var span = hiDeg - loDeg;
    var step = Math.abs(span) / (count - 1);
    if (!(hp > 0) || step <= hp / 10) {
      if (count > PATTERN_SAMPLE_MAX) count = PATTERN_SAMPLE_MAX;
      return sampleApertureCut(p, D, fGHz, loDeg, hiDeg, count);
    }

    var sl = features && features.firstSidelobeDeg;
    var nl = features && features.firstNullDeg;
    var inner = Math.max(3.2 * hp, sl > 0 ? 2.6 * sl : 0, nl > 0 ? 3.2 * nl : 0);
    var loInner = Math.max(loDeg, -inner);
    var hiInner = Math.min(hiDeg, inner);
    var uLo = uFromTheta(loDeg, D, fGHz);
    var uHi = uFromTheta(hiDeg, D, fGHz);
    var uCount = Math.ceil(Math.abs(uHi - uLo) / 1.15) + 1;
    var budget = Math.min(PATTERN_DRAW_SAMPLE_MAX, Math.max(count, uCount + 121));
    var innerCount = Math.max(121, Math.round(budget * 0.28));
    var outerCount = Math.max(8, budget - innerCount);
    var angles = [], i, db = [], thetaDeg = [];

    pushLinear(angles, loInner, hiInner, innerCount);
    for (i = 0; i < outerCount; i++) {
      angles.push(thetaFromU(uLo + (uHi - uLo) * i / (outerCount - 1), D, fGHz));
    }
    function addFeature(th) {
      if (th != null && finite(th) && th >= loDeg - 1e-12 && th <= hiDeg + 1e-12) angles.push(th);
    }
    addFeature(0);
    addFeature(-hp / 2); addFeature(hp / 2);
    if (nl > 0) { addFeature(-nl); addFeature(nl); }
    if (sl > 0) { addFeature(-sl); addFeature(sl); }
    angles = thinAngles(uniqueSortedAngles(angles), PATTERN_DRAW_SAMPLE_MAX);
    for (i = 0; i < angles.length; i++) {
      thetaDeg.push(angles[i]);
      db.push(apertureFieldDb(p, D, fGHz, angles[i]));
    }
    return { thetaDeg: thetaDeg, db: db, count: thetaDeg.length };
  }

  function nicePatternLimitDeg(span) {
    if (!(span > 0) || !finite(span)) return 90;
    if (span >= 90) return 90;
    var exp = Math.floor(Math.log10(span));
    var base = Math.pow(10, exp);
    var n = span / base;
    var nice = n <= 1 + 1e-12 ? 1 : n <= 2 + 1e-12 ? 2 : n <= 5 + 1e-12 ? 5 : 10;
    return Math.min(90, nice * base);
  }

  function patternViewLimitDeg(features, fullCut) {
    if (fullCut) return 90;
    var hp = features && features.hpbwDeg;
    var nl = features && features.firstNullDeg;
    var sl = features && features.firstSidelobeDeg;
    if (!(hp > 0) || !(nl > 0)) return 90;
    var span = 3.2 * hp;
    span = Math.max(span, 2.6 * nl);
    if (sl > 0) span = Math.max(span, 1.55 * sl);
    return nicePatternLimitDeg(Math.min(90, span));
  }

  /* Build a drawable pattern from gain, aperture, or half-power beamwidth.
     opts: gainDbi and fGHz, or D and fGHz, or hpbwDeg. Optional eta, p, samples, fullCut. */
  function equivalentAperturePattern(opts) {
    opts = opts || {};
    var p = opts.p == null ? EQUIV_APERTURE_P : Math.round(opts.p);
    var eta = opts.eta == null ? EQUIV_APERTURE_ETA : opts.eta;
    var f = opts.fGHz;
    var D = opts.D;
    var source = "aperture";
    var assumptions = [];
    if (opts.gainDbi != null) {
      source = "gain";
      if (!(f > 0) || !finite(opts.gainDbi)) {
        return { ok: false, error: "Enter a finite antenna gain and a frequency above zero." };
      }
      D = equivalentDiameterFromGainM(opts.gainDbi, f, eta, p);
      assumptions.push("This is not a measured pattern. Equivalent uniform circular aperture with η = " + eta +
        " and taper p = " + p + "; diameter chosen so G = η (π D/λ)².");
    } else if (opts.hpbwDeg != null) {
      source = "hpbw";
      if (!(f > 0)) f = EQUIV_APERTURE_F_GHZ;
      if (!(opts.hpbwDeg > 0) || opts.hpbwDeg >= 180) {
        return { ok: false, error: "Half-power beamwidth must be greater than 0° and less than 180°." };
      }
      D = equivalentDiameterFromHpbwM(opts.hpbwDeg, f, p);
      assumptions.push("This is not a measured pattern. Equivalent uniform circular aperture with η = " + eta +
        " and taper p = " + p + ", matched to the entered half-power beamwidth.");
      assumptions.push("Reference frequency " + f + " GHz sets the diameter; the angular cut depends on D/λ.");
    } else {
      if (!(D > 0) || !(f > 0)) {
        return { ok: false, error: "Enter a diameter and frequency above zero." };
      }
      assumptions.push("Circular-aperture pattern from the entered diameter, frequency, and taper.");
    }
    if (!(D > 0) || !(f > 0) || !(eta > 0) || eta > 1) {
      return { ok: false, error: "The equivalent aperture could not be formed from these inputs." };
    }
    var features = aperturePatternFeatures(p, D, f, eta);
    if (!features || !finite(features.peakGainDbi)) {
      return { ok: false, error: "The pattern metrics are not finite for these inputs." };
    }
    if (source === "gain") features.peakGainDbi = opts.gainDbi;
    var fullCut = !!opts.fullCut;
    var limit = patternViewLimitDeg(features, fullCut);
    var sampleCount = opts.samples;
    if (sampleCount == null) sampleCount = fullCut ? PATTERN_DRAW_SAMPLE_MAX : 361;
    var samples = samplePatternCut(p, D, f, -limit, limit, sampleCount, features);
    features.notes.forEach(function (n) { assumptions.push(n); });
    return {
      ok: true,
      source: source,
      p: p,
      eta: eta,
      D: D,
      fGHz: f,
      features: features,
      limitDeg: limit,
      fullCut: fullCut,
      samples: samples,
      assumptions: assumptions,
      floorDb: PATTERN_FLOOR_DB
    };
  }

  /* Uniform linear array factor, isotropic elements. Angles in degrees from broadside. */
  function ulaFactor(N, dOverLam, thetaDeg, scanDeg) {
    var psi = 2 * Math.PI * dOverLam * (Math.sin(thetaDeg * D2R) - Math.sin(scanDeg * D2R));
    var s = Math.sin(psi / 2);
    if (Math.abs(s) < 1e-12) return 1;
    return Math.sin(N * psi / 2) / (N * s);
  }
  function ulaHpbwBroadsideRad(N, dOverLam) {
    return 0.886 / (N * dOverLam);
  }

  function firstCrossing(fn, start, end, step) {
    var prev = start, fprev = fn(start), th, f, root;
    if (!finite(fprev)) return null;
    if (fprev === 0) return start;
    var dir = end >= start ? 1 : -1;
    var h = Math.abs(step) * dir;
    for (th = start + h; dir > 0 ? th <= end + 1e-12 : th >= end - 1e-12; th += h) {
      if (dir > 0 && th > end) th = end;
      if (dir < 0 && th < end) th = end;
      f = fn(th);
      if (!finite(f)) return null;
      if (f === 0) return th;
      if (fprev * f < 0) {
        root = bisect(fn, prev, th);
        return root;
      }
      prev = th;
      fprev = f;
      if (th === end) break;
    }
    return null;
  }

  /* Half-power crossings of a sampled pattern. sampleDb(angle) returns field dB.
     Searches outward from the peak and requires a real sign change. */
  function halfPowerWidth(sampleDb, peakDeg, loDeg, hiDeg, stepDeg) {
    stepDeg = stepDeg || 0.05;
    var peak = sampleDb(peakDeg);
    if (!finite(peak)) return { lo: null, hi: null, width: null, complete: false };
    function f(th) { return sampleDb(th) - (peak - HALF_POWER_DB); }
    var lo = firstCrossing(f, peakDeg, loDeg, stepDeg);
    var hi = firstCrossing(f, peakDeg, hiDeg, stepDeg);
    var complete = lo != null && hi != null;
    return {
      lo: lo,
      hi: hi,
      width: complete ? hi - lo : null,
      complete: complete
    };
  }

  function ulaHalfPower(N, dOverLam, scanDeg) {
    return halfPowerWidth(function (th) {
      return 20 * Math.log10(Math.max(Math.abs(ulaFactor(N, dOverLam, th, scanDeg)), 1e-12));
    }, scanDeg, -90, 90, 0.02);
  }

  /* Rectangular planar array, separable uniform illumination.
     nx, ny elements; dx, dy spacing in wavelengths.
     theta = polar angle from array normal (broadside), phi = azimuth in the array plane.
     Returns the signed field factor. Callers that need magnitude take the absolute value. */
  function planarArrayFactor(nx, ny, dx, dy, thetaDeg, phiDeg, theta0Deg, phi0Deg) {
    var th = thetaDeg * D2R, ph = phiDeg * D2R;
    var th0 = theta0Deg * D2R, ph0 = phi0Deg * D2R;
    var u = Math.sin(th) * Math.cos(ph) - Math.sin(th0) * Math.cos(ph0);
    var v = Math.sin(th) * Math.sin(ph) - Math.sin(th0) * Math.sin(ph0);
    function af1(n, d, w) {
      var psi = 2 * Math.PI * d * w;
      var s = Math.sin(psi / 2);
      if (Math.abs(s) < 1e-12) return 1;
      return Math.sin(n * psi / 2) / (n * s);
    }
    return af1(nx, dx, u) * af1(ny, dy, v);
  }

  /* Scan-plane sample. Negative angles use azimuth phi0 + 180°. */
  function planarScanFactor(nx, ny, dx, dy, signedDeg, scanDeg, phi0Deg) {
    var phi = signedDeg < 0 ? phi0Deg + 180 : phi0Deg;
    return planarArrayFactor(nx, ny, dx, dy, Math.abs(signedDeg), phi, scanDeg, phi0Deg);
  }

  function planarScanHalfPower(nx, ny, dx, dy, scanDeg, phi0Deg, q) {
    q = q == null ? 0 : q;
    return halfPowerWidth(function (ang) {
      var af = planarScanFactor(nx, ny, dx, dy, ang, scanDeg, phi0Deg);
      var elem = Math.cos(ang * D2R);
      var db = 20 * Math.log10(Math.max(Math.abs(af), 1e-12));
      if (elem > 0) db += q * 20 * Math.log10(elem);
      else db = -300;
      return db;
    }, scanDeg, -90, 90, 0.02);
  }

  /* Scan loss of a planar array, dB (positive loss):
     projected-aperture cos(theta0) plus a cos^q element factor.
     Returns Infinity at 90°, where the ideal model diverges. */
  function planarScanLossDb(theta0Deg, q) {
    var c = Math.cos(theta0Deg * D2R);
    if (c <= 0) return Infinity;
    var proj = -10 * Math.log10(c);          /* directivity ~ projected aperture */
    var elem = -20 * (q == null ? 1 : q) * Math.log10(c);
    return proj + elem;
  }

  function gratingLobeVisible(dOverLam, scanDeg) {
    var limit = 1 / (1 + Math.abs(Math.sin(scanDeg * D2R)));
    return dOverLam >= limit;
  }

  /* ITU-R P.838-3 coefficients. pol: "h", "v", or "c" (circular, tau = 45 deg). */
  var P838 = {
    kH: { a: [-5.33980, -0.35351, -0.23789, -0.94158], b: [-0.10008, 1.26970, 0.86036, 0.64552], c: [1.13098, 0.45400, 0.15354, 0.16817], m: -0.18961, k: 0.71147 },
    kV: { a: [-3.80595, -3.44965, -0.39902, 0.50167], b: [0.56934, -0.22911, 0.73042, 1.07319], c: [0.81061, 0.51059, 0.11899, 0.27195], m: -0.16398, k: 0.63297 },
    aH: { a: [-0.14318, 0.29591, 0.32177, -5.37610, 16.1721], b: [1.82442, 0.77564, 0.63773, -0.96230, -3.29980], c: [-0.55187, 0.19822, 0.13164, 1.47828, 3.43990], m: 0.67849, k: -1.95537 },
    aV: { a: [-0.07771, 0.56727, -0.20238, -48.2991, 48.5833], b: [2.33840, 0.95545, 1.14520, 0.791669, 0.791459], c: [-0.76284, 0.54039, 0.26809, 0.116226, 0.116479], m: -0.053739, k: 0.83433 }
  };
  function p838fit(coef, fGHz, logk) {
    var lf = Math.log10(fGHz), s = 0, j;
    for (j = 0; j < coef.a.length; j++) {
      s += coef.a[j] * Math.exp(-Math.pow((lf - coef.b[j]) / coef.c[j], 2));
    }
    s += coef.m * lf + coef.k;
    return logk ? Math.pow(10, s) : s;
  }
  function rainCoeffs(fGHz, elDeg, pol) {
    var kH = p838fit(P838.kH, fGHz, true);
    var kV = p838fit(P838.kV, fGHz, true);
    var aH = p838fit(P838.aH, fGHz, false);
    var aV = p838fit(P838.aV, fGHz, false);
    var tau = pol === "v" ? 90 : pol === "h" ? 0 : 45;
    var th = (elDeg == null ? 0 : elDeg) * D2R;
    var c2 = Math.pow(Math.cos(th), 2) * Math.cos(2 * tau * D2R);
    var k = (kH + kV + (kH - kV) * c2) / 2;
    var alpha = (kH * aH + kV * aV + (kH * aH - kV * aV) * c2) / (2 * k);
    return { k: k, alpha: alpha, kH: kH, kV: kV, aH: aH, aV: aV };
  }
  function specificRainDbPerKm(fGHz, rainRate, elDeg, pol) {
    if (!(rainRate > 0)) return rainRate === 0 ? 0 : NaN;
    if (!(fGHz >= 1 && fGHz <= 1000)) return NaN;
    var c = rainCoeffs(fGHz, elDeg, pol || "c");
    return c.k * Math.pow(rainRate, c.alpha);
  }

  var P839_ROWS = 121;
  var P839_COLS = 241;
  var P839_STEP = 1.5;
  var p839Grid = null;

  function parseP839Text(text) {
    var rows = text.trim().split(/\r?\n/);
    if (rows.length !== P839_ROWS) return null;
    var grid = new Array(P839_ROWS * P839_COLS);
    var r, c, cols;
    for (r = 0; r < P839_ROWS; r++) {
      cols = rows[r].trim().split(/\s+/);
      if (cols.length !== P839_COLS) return null;
      for (c = 0; c < P839_COLS; c++) grid[r * P839_COLS + c] = parseFloat(cols[c]);
    }
    return grid;
  }

  function loadP839Grid() {
    if (p839Grid) return p839Grid;
    if (typeof RF_P839_H0 !== "undefined" && RF_P839_H0 && RF_P839_H0.length === P839_ROWS * P839_COLS) {
      p839Grid = RF_P839_H0;
      return p839Grid;
    }
    if (typeof require === "function" && typeof __dirname === "string") {
      try {
        var fs = require("fs");
        var path = require("path");
        p839Grid = parseP839Text(fs.readFileSync(path.join(__dirname, "..", "data", "itu-r-p839-4-h0.txt"), "utf8"));
      } catch (err) {
        p839Grid = null;
      }
    }
    return p839Grid;
  }

  function p839At(grid, row, col) {
    return grid[row * P839_COLS + col];
  }

  /* ITU-R P.839-4 mean annual 0 °C isotherm height, bilinear interpolation
     on the official 1.5° map. Longitude is east-positive and may be negative. */
  function isothermHeightKm(latDeg, lonDeg) {
    var grid = loadP839Grid();
    if (!grid || !(latDeg >= -90 && latDeg <= 90) || !finite(lonDeg)) return NaN;
    var lon = lonDeg % 360;
    if (lon < 0) lon += 360;
    var y = (90 - latDeg) / P839_STEP;
    var x = lon / P839_STEP;
    var r0 = Math.floor(y);
    var c0 = Math.floor(x);
    if (r0 >= P839_ROWS - 1) { r0 = P839_ROWS - 2; y = P839_ROWS - 1; }
    if (c0 >= P839_COLS - 1) { c0 = P839_COLS - 2; x = P839_COLS - 1; }
    var fy = y - r0;
    var fx = x - c0;
    var h00 = p839At(grid, r0, c0);
    var h10 = p839At(grid, r0, c0 + 1);
    var h01 = p839At(grid, r0 + 1, c0);
    var h11 = p839At(grid, r0 + 1, c0 + 1);
    return (1 - fy) * ((1 - fx) * h00 + fx * h10) + fy * ((1 - fx) * h01 + fx * h11);
  }

  /* ITU-R P.839-4 rain height: hR = h0 + 0.36 km.
     h0 comes from the official digital map, interpolated by latitude and longitude. */
  function rainHeightKm(latDeg, lonDeg) {
    var h0 = isothermHeightKm(latDeg, lonDeg);
    return finite(h0) ? h0 + 0.36 : NaN;
  }

  /* ITU-R P.618 sky noise. A is atmospheric attenuation in dB, excluding scintillation.
     Tsky = Tmr (1 - 10^(-A/10)) + Tc 10^(-A/10). Default Tc is 2.73 K; P.618 writes 2.7 K. */
  function skyNoiseK(attenDb, tmrK, tcK) {
    if (!(attenDb >= 0) || !(tmrK > 0)) return NaN;
    tcK = tcK == null ? 2.73 : tcK;
    var trans = Math.pow(10, -attenDb / 10);
    return tmrK * (1 - trans) + tcK * trans;
  }

  /* Rain cascade on a clear-sky brightness temperature:
     T = Tclear * 10^(-A/10) + Tm * (1 - 10^(-A/10)).
     A is rain attenuation only, so gaseous loss already inside Tclear is not counted twice. */
  function skyNoiseAfterRainK(tClearK, rainAttenDb, tmrK) {
    if (!(tClearK >= 0) || !(rainAttenDb >= 0) || !(tmrK > 0)) return NaN;
    var trans = Math.pow(10, -rainAttenDb / 10);
    return tClearK * trans + tmrK * (1 - trans);
  }

  /* Rain changes G/T through sky noise, not by subtracting the fade from antenna gain.
     tsysClearK is the clear-sky system temperature at the antenna port.
     spill is the fraction of the antenna temperature that sees ground rather than sky. */
  function rainGt(opts) {
    var gtClear = opts.gtClearDbK;
    var tsysClear = opts.tsysClearK;
    var tClear = opts.tClearK;
    var rainDb = opts.rainAttenDb;
    var tmr = opts.tmrK == null ? 275 : opts.tmrK;
    var spill = opts.spill == null ? 0 : opts.spill;
    if (!(tsysClear > 0) || !(spill >= 0 && spill < 1)) return null;
    var tRain = skyNoiseAfterRainK(tClear, rainDb, tmr);
    if (!finite(tRain)) return null;
    var dTa = (1 - spill) * (tRain - tClear);
    var tsysRain = tsysClear + dTa;
    if (!(tsysRain > 0)) return null;
    var penalty = 10 * Math.log10(tsysRain / tsysClear);
    return {
      tClearK: tClear,
      tRainK: tRain,
      tsysClearK: tsysClear,
      tsysRainK: tsysRain,
      gtClearDbK: gtClear,
      gtRainDbK: gtClear - penalty,
      penaltyDb: penalty
    };
  }

  /* ITU-R P.618 rain attenuation exceeded for p percent of an average year.
     The slant-path method is stated for frequencies up to 55 GHz. Above that
     the function returns NaN. It does not clamp the frequency or substitute a
     55 GHz result. P.838-3 specific attenuation remains available from 1 to 1000 GHz.
     opts: fGHz, elDeg, rainRate001 (mm/h), stationHeightKm, latDeg, lonDeg, pol, percent,
     optional rainHeightKm. Longitude is required unless rainHeightKm is supplied.
     Returns attenuation in dB. */
  function rainAttenP618(opts) {
    var f = opts.fGHz;
    var el = opts.elDeg;
    var R = opts.rainRate001;
    var hs = opts.stationHeightKm == null ? 0 : opts.stationHeightKm;
    var lat = opts.latDeg == null ? 0 : opts.latDeg;
    var p = opts.percent == null ? 0.01 : opts.percent;
    var pol = opts.pol || "c";
    if (R === 0) return 0;
    if (!(R > 0) || !(f >= 1 && f <= 55) || !(el > 0) || el > 90) return NaN;
    if (!(p >= 0.001 && p <= 5)) return NaN;
    var hR = finite(opts.rainHeightKm) ? opts.rainHeightKm : rainHeightKm(lat, opts.lonDeg);
    if (!finite(hR)) return NaN;
    if (hR <= hs) return 0;
    var th = el * D2R;
    var Ls;
    if (el >= 5) Ls = (hR - hs) / Math.sin(th);
    else {
      var dH = hR - hs;
      Ls = 2 * dH / (Math.sqrt(Math.sin(th) * Math.sin(th) + 2 * dH / RE_RAIN) + Math.sin(th));
    }
    var Lg = Ls * Math.cos(th);
    var gamma = specificRainDbPerKm(f, R, el, pol);
    var r001 = 1 / (1 + 0.78 * Math.sqrt(Lg * gamma / f) - 0.38 * (1 - Math.exp(-2 * Lg)));
    var zeta = Math.atan2(hR - hs, Lg * r001) * R2D;
    var Lr = zeta > el ? (Lg * r001) / Math.cos(th) : (hR - hs) / Math.sin(th);
    var chi = Math.abs(lat) < 36 ? 36 - Math.abs(lat) : 0;
    var v001 = 1 / (1 + Math.sqrt(Math.sin(th)) * (31 * (1 - Math.exp(-el / (1 + chi))) * Math.sqrt(Lr * gamma) / (f * f) - 0.45));
    var Le = Lr * v001;
    var A001 = gamma * Le;
    if (Math.abs(p - 0.01) < 1e-12) return Math.max(0, A001);
    var beta;
    if (p >= 1 || Math.abs(lat) >= 36) beta = 0;
    else if (p < 1 && Math.abs(lat) < 36 && el >= 25) beta = -0.005 * (Math.abs(lat) - 36);
    else beta = -0.005 * (Math.abs(lat) - 36) + 1.8 - 4.25 * Math.sin(th);
    var expo = -(0.655 + 0.033 * Math.log(p) - 0.045 * Math.log(Math.max(A001, 1e-6)) - beta * (1 - p) * Math.sin(th));
    return Math.max(0, A001 * Math.pow(p / 0.01, expo));
  }

  function p676Phi(rp, rt, a, b, c, d) {
    return Math.pow(rp, a) * Math.pow(rt, b) * Math.exp(c * (1 - rp) + d * (1 - rt));
  }

  function oxygenGamma(f, rp, rt) {
    var xi1 = p676Phi(rp, rt, 0.0717, -1.8132, 0.0156, -1.6515);
    var xi2 = p676Phi(rp, rt, 0.5146, -4.6368, -0.1921, -5.7416);
    var xi3 = p676Phi(rp, rt, 0.3414, -6.5851, 0.2130, -8.5854);
    var xi4 = p676Phi(rp, rt, -0.0112, 0.0092, -0.1033, -0.0009);
    var xi5 = p676Phi(rp, rt, 0.2705, -2.7192, -0.3016, -4.1033);
    var xi6 = p676Phi(rp, rt, 0.2445, -5.9191, 0.0422, -8.0719);
    var xi7 = p676Phi(rp, rt, -0.1833, 6.5589, -0.2402, 6.131);
    var g54 = 2.192 * p676Phi(rp, rt, 1.8286, -1.9487, 0.4051, -2.8509);
    var g58 = 12.59 * p676Phi(rp, rt, 1.0045, 3.5610, 0.1588, 1.2834);
    var g60 = 15.00 * p676Phi(rp, rt, 0.9003, 4.1335, 0.0427, 1.6088);
    var g62 = 14.28 * p676Phi(rp, rt, 0.9886, 3.4176, 0.1827, 1.3429);
    var g64 = 6.819 * p676Phi(rp, rt, 1.4320, 0.6258, 0.3177, -0.5914);
    var g66 = 1.908 * p676Phi(rp, rt, 2.0717, -4.1404, 0.4910, -4.8718);
    var delta = -0.00306 * p676Phi(rp, rt, 3.211, -14.94, 1.583, -16.37);
    if (f <= 54) {
      return (7.2 * Math.pow(rt, 2.8) / (f * f + 0.34 * rp * rp * Math.pow(rt, 1.6))
        + 0.62 * xi3 / (Math.pow(54 - f, 1.16 * xi1) + 0.83 * xi2))
        * f * f * rp * rp * 1e-3;
    }
    if (f <= 60) {
      return Math.exp(Math.log(g54) / 24 * (f - 58) * (f - 60)
        - Math.log(g58) / 8 * (f - 54) * (f - 60)
        + Math.log(g60) / 12 * (f - 54) * (f - 58));
    }
    if (f <= 62) return g60 + (g62 - g60) * (f - 60) / 2;
    if (f <= 66) {
      return Math.exp(Math.log(g62) / 8 * (f - 64) * (f - 66)
        - Math.log(g64) / 4 * (f - 62) * (f - 66)
        + Math.log(g66) / 8 * (f - 62) * (f - 64));
    }
    if (f <= 120) {
      return (3.02e-4 * Math.pow(rt, 3.5)
        + 0.283 * Math.pow(rt, 3.8) / (Math.pow(f - 118.75, 2) + 2.91 * rp * rp * Math.pow(rt, 1.6))
        + 0.502 * xi6 * (1 - 0.0163 * xi7 * (f - 66)) / (Math.pow(f - 66, 1.4346 * xi4) + 1.15 * xi5))
        * f * f * rp * rp * 1e-3;
    }
    return ((3.02e-4) / (1 + 1.9e-5 * Math.pow(f, 1.5))
      + 0.283 * Math.pow(rt, 0.3) / (Math.pow(f - 118.75, 2) + 2.91 * rp * rp * Math.pow(rt, 1.6)))
      * f * f * rp * rp * Math.pow(rt, 3.5) * 1e-3 + delta;
  }

  function waterGamma(f, rp, rt, rho) {
    var eta1 = 0.955 * rp * Math.pow(rt, 0.68) + 0.006 * rho;
    var eta2 = 0.735 * rp * Math.pow(rt, 0.5) + 0.0353 * Math.pow(rt, 4) * rho;
    function gLine(fi) { return 1 + Math.pow((f - fi) / (f + fi), 2); }
    return (
      3.98 * eta1 * Math.exp(2.23 * (1 - rt)) / (Math.pow(f - 22.235, 2) + 9.42 * eta1 * eta1) * gLine(22.235)
      + 11.96 * eta1 * Math.exp(0.7 * (1 - rt)) / (Math.pow(f - 183.31, 2) + 11.14 * eta1 * eta1)
      + 0.081 * eta1 * Math.exp(6.44 * (1 - rt)) / (Math.pow(f - 321.226, 2) + 6.29 * eta1 * eta1)
      + 3.66 * eta1 * Math.exp(1.6 * (1 - rt)) / (Math.pow(f - 325.153, 2) + 9.22 * eta1 * eta1)
      + 25.37 * eta1 * Math.exp(1.09 * (1 - rt)) / Math.pow(f - 380, 2)
      + 17.4 * eta1 * Math.exp(1.46 * (1 - rt)) / Math.pow(f - 448, 2)
      + 844.6 * eta1 * Math.exp(0.17 * (1 - rt)) / Math.pow(f - 557, 2) * gLine(557)
      + 290 * eta1 * Math.exp(0.41 * (1 - rt)) / Math.pow(f - 752, 2) * gLine(752)
      + 8.3328e4 * eta2 * Math.exp(0.99 * (1 - rt)) / Math.pow(f - 1780, 2) * gLine(1780)
    ) * f * f * Math.pow(rt, 2.5) * rho * 1e-4;
  }

  function gasHeights(f, rp) {
    var t1 = 4.64 / (1 + 0.066 * Math.pow(rp, -2.3)) * Math.exp(-Math.pow((f - 59.7) / (2.87 + 12.4 * Math.exp(-7.9 * rp)), 2));
    var t2 = 0.14 * Math.exp(2.12 * rp) / (Math.pow(f - 118.75, 2) + 0.031 * Math.exp(2.2 * rp));
    var t3 = 0.0114 * f / (1 + 0.14 * Math.pow(rp, -2.6)) * (-0.0247 + 0.0001 * f + 1.61e-6 * f * f) / (1 - 0.0169 * f + 4.1e-5 * f * f + 3.2e-7 * f * f * f);
    var ho = (6.1 / (1 + 0.17 * Math.pow(rp, -1.1))) * (1 + t1 + t2 + t3);
    if (f < 70) ho = Math.min(ho, 10.7 * Math.pow(rp, 0.3));
    var sigmaw = 1.013 / (1 + Math.exp(-8.6 * (rp - 0.57)));
    var hw = 1.66 * (1
      + 1.39 * sigmaw / (Math.pow(f - 22.235, 2) + 2.56 * sigmaw)
      + 3.37 * sigmaw / (Math.pow(f - 183.31, 2) + 4.69 * sigmaw)
      + 1.58 * sigmaw / (Math.pow(f - 325.1, 2) + 2.89 * sigmaw));
    return { ho: ho, hw: hw };
  }

  function lowElevGasTerm(gamma, hEq, hs, elDeg) {
    var Re = RE_RAIN;
    var h2 = 100;
    var el1 = elDeg * D2R;
    var el2 = Math.acos(clamp(((Re + hs) / (Re + h2)) * Math.cos(el1), -1, 1));
    function F(x) { return 1 / (0.661 * x + 0.339 * Math.sqrt(x * x + 5.51)); }
    function term(h, el, x) {
      return Math.sqrt(Re + h) * F(x) * Math.exp(-h / hEq) / Math.cos(el);
    }
    var x1 = Math.tan(el1) * Math.sqrt((Re + hs) / hEq);
    var x2 = Math.tan(el2) * Math.sqrt((Re + h2) / hEq);
    return gamma * Math.sqrt(hEq) * (term(hs, el1, x1) - term(h2, el2, x2));
  }

  /* Approximate gaseous attenuation, ITU-R P.676-10 Annex 2, sea-level defaults.
     Returns { zenithDb, slantDb, gammaO, gammaW, ho, hw, warning }.
     Cosecant scaling is used from 5° to 90°. Below 5° the curved equivalent-height path is used. */
  function gaseousApprox(fGHz, elDeg, opts) {
    opts = opts || {};
    var warning = "";
    if (!(fGHz >= 1 && fGHz <= 350)) {
      return { zenithDb: NaN, slantDb: NaN, warning: "P.676 Annex 2 applies from 1 to 350 GHz." };
    }
    if (!(elDeg > 0) || elDeg > 90) {
      return { zenithDb: NaN, slantDb: NaN, warning: "Gaseous slant attenuation needs elevation in (0, 90]." };
    }
    var p = opts.pressureHpa == null ? 1013 : opts.pressureHpa;
    var tC = opts.tempC == null ? 15 : opts.tempC;
    var rho = opts.rhoGm3 == null ? 7.5 : opts.rhoGm3;
    var hs = opts.stationHeightKm == null ? 0 : opts.stationHeightKm;
    var rp = p / 1013;
    var rt = 288 / (273 + tC);
    var f = fGHz;
    var gammaO = oxygenGamma(f, rp, rt);
    var gammaW = waterGamma(f, rp, rt, rho);
    var ht = gasHeights(f, rp);
    var zenith = Math.max(0, gammaO * ht.ho + gammaW * ht.hw);
    var slant;
    if (elDeg >= 5) slant = zenith / Math.sin(elDeg * D2R);
    else {
      slant = lowElevGasTerm(gammaO, ht.ho, hs, elDeg) + lowElevGasTerm(gammaW, ht.hw, hs, elDeg);
      warning = "Elevation is below 5°. Gaseous attenuation uses the curved equivalent-height path.";
    }
    return {
      zenithDb: zenith,
      slantDb: slant,
      gammaO: gammaO,
      gammaW: gammaW,
      ho: ht.ho,
      hw: ht.hw,
      warning: warning
    };
  }

  /* Polarization mismatch. Linear tilt in degrees. Axial ratios are voltage ratios >= 1.
     Circular coupling assumes aligned ellipse axes. Opposite-sense ideal antennas have infinite loss. */
  function polLossLinearDb(tiltDeg) {
    var c = Math.cos(tiltDeg * D2R);
    if (Math.abs(c) < 1e-12) return Infinity;
    return -20 * Math.log10(Math.abs(c));
  }
  function polLossCircularDb(ar1, ar2, sameSense) {
    if (!(ar1 >= 1) || !(ar2 >= 1)) return NaN;
    var r1 = ar1, r2 = ar2;
    var plf = Math.pow(r1 * r2 + (sameSense === false ? -1 : 1), 2) / ((r1 * r1 + 1) * (r2 * r2 + 1));
    if (!(plf > 0)) return Infinity;
    return -10 * Math.log10(Math.min(1, plf));
  }

  /* Public MODCOD thresholds. DVB-S2 Es/N0 and spectral efficiency from
     ETSI EN 302 307-1 Table 13 (AWGN, QEF, normal FECFRAME, no pilots).
     Uncoded BPSK/QPSK: Eb/N0 for BER 1e-6 is about 10.5 dB; we quote the common 9.6 dB
     uncoded QPSK reference near BER 1e-5, and note it on the page. */
  var MODCODS = [
    { id: "manual", name: "Manual Eb/N0", family: "manual" },
    { id: "bpsk", name: "Uncoded BPSK", family: "uncoded", bits: 1, rate: 1, ebn0: 9.6, note: "approx. BER 1e-5, ideal coherent" },
    { id: "qpsk", name: "Uncoded QPSK", family: "uncoded", bits: 2, rate: 1, ebn0: 9.6, note: "same Eb/N0 as BPSK; 2 bit/symbol" },
    { id: "qpsk14", name: "DVB-S2 QPSK 1/4", family: "dvbs2", bits: 2, rate: 1 / 4, esn0: -2.35, eff: 0.490243 },
    { id: "qpsk13", name: "DVB-S2 QPSK 1/3", family: "dvbs2", bits: 2, rate: 1 / 3, esn0: -1.24, eff: 0.656448 },
    { id: "qpsk25", name: "DVB-S2 QPSK 2/5", family: "dvbs2", bits: 2, rate: 2 / 5, esn0: -0.30, eff: 0.789412 },
    { id: "qpsk12", name: "DVB-S2 QPSK 1/2", family: "dvbs2", bits: 2, rate: 1 / 2, esn0: 1.00, eff: 0.988858 },
    { id: "qpsk35", name: "DVB-S2 QPSK 3/5", family: "dvbs2", bits: 2, rate: 3 / 5, esn0: 2.23, eff: 1.188304 },
    { id: "qpsk23", name: "DVB-S2 QPSK 2/3", family: "dvbs2", bits: 2, rate: 2 / 3, esn0: 3.10, eff: 1.322253 },
    { id: "qpsk34", name: "DVB-S2 QPSK 3/4", family: "dvbs2", bits: 2, rate: 3 / 4, esn0: 4.03, eff: 1.487473 },
    { id: "qpsk45", name: "DVB-S2 QPSK 4/5", family: "dvbs2", bits: 2, rate: 4 / 5, esn0: 4.68, eff: 1.587196 },
    { id: "qpsk56", name: "DVB-S2 QPSK 5/6", family: "dvbs2", bits: 2, rate: 5 / 6, esn0: 5.18, eff: 1.654663 },
    { id: "qpsk89", name: "DVB-S2 QPSK 8/9", family: "dvbs2", bits: 2, rate: 8 / 9, esn0: 6.20, eff: 1.766451 },
    { id: "qpsk910", name: "DVB-S2 QPSK 9/10", family: "dvbs2", bits: 2, rate: 9 / 10, esn0: 6.42, eff: 1.788612 },
    { id: "8psk35", name: "DVB-S2 8PSK 3/5", family: "dvbs2", bits: 3, rate: 3 / 5, esn0: 5.50, eff: 1.779991 },
    { id: "8psk23", name: "DVB-S2 8PSK 2/3", family: "dvbs2", bits: 3, rate: 2 / 3, esn0: 6.62, eff: 1.980636 },
    { id: "8psk34", name: "DVB-S2 8PSK 3/4", family: "dvbs2", bits: 3, rate: 3 / 4, esn0: 7.91, eff: 2.228124 },
    { id: "8psk56", name: "DVB-S2 8PSK 5/6", family: "dvbs2", bits: 3, rate: 5 / 6, esn0: 9.35, eff: 2.478562 },
    { id: "8psk89", name: "DVB-S2 8PSK 8/9", family: "dvbs2", bits: 3, rate: 8 / 9, esn0: 10.69, eff: 2.646012 },
    { id: "8psk910", name: "DVB-S2 8PSK 9/10", family: "dvbs2", bits: 3, rate: 9 / 10, esn0: 10.98, eff: 2.679207 },
    { id: "16apsk23", name: "DVB-S2 16APSK 2/3", family: "dvbs2", bits: 4, rate: 2 / 3, esn0: 8.97, eff: 2.637201 },
    { id: "16apsk34", name: "DVB-S2 16APSK 3/4", family: "dvbs2", bits: 4, rate: 3 / 4, esn0: 10.21, eff: 2.966728 },
    { id: "16apsk45", name: "DVB-S2 16APSK 4/5", family: "dvbs2", bits: 4, rate: 4 / 5, esn0: 11.03, eff: 3.165623 },
    { id: "16apsk56", name: "DVB-S2 16APSK 5/6", family: "dvbs2", bits: 4, rate: 5 / 6, esn0: 11.61, eff: 3.300184 },
    { id: "16apsk89", name: "DVB-S2 16APSK 8/9", family: "dvbs2", bits: 4, rate: 8 / 9, esn0: 12.89, eff: 3.523143 },
    { id: "16apsk910", name: "DVB-S2 16APSK 9/10", family: "dvbs2", bits: 4, rate: 9 / 10, esn0: 13.13, eff: 3.567342 },
    { id: "32apsk34", name: "DVB-S2 32APSK 3/4", family: "dvbs2", bits: 5, rate: 3 / 4, esn0: 12.73, eff: 3.703295 },
    { id: "32apsk45", name: "DVB-S2 32APSK 4/5", family: "dvbs2", bits: 5, rate: 4 / 5, esn0: 13.64, eff: 3.951571 },
    { id: "32apsk56", name: "DVB-S2 32APSK 5/6", family: "dvbs2", bits: 5, rate: 5 / 6, esn0: 14.28, eff: 4.119540 },
    { id: "32apsk89", name: "DVB-S2 32APSK 8/9", family: "dvbs2", bits: 5, rate: 8 / 9, esn0: 15.69, eff: 4.397854 },
    { id: "32apsk910", name: "DVB-S2 32APSK 9/10", family: "dvbs2", bits: 5, rate: 9 / 10, esn0: 16.05, eff: 4.453027 }
  ];
  function modcodById(id) {
    for (var i = 0; i < MODCODS.length; i++) if (MODCODS[i].id === id) return MODCODS[i];
    return MODCODS[0];
  }
  function modcodSpectralEff(m) {
    if (!m || m.family === "manual") return null;
    if (m.family === "dvbs2") return m.eff;
    return m.bits * m.rate;
  }
  /* Required Eb/N0 including implementation loss. DVB-S2 uses Table 13 spectral efficiency. */
  function modcodReqEbn0(m, implDb) {
    implDb = implDb || 0;
    if (!m || m.family === "manual") return null;
    if (m.family === "uncoded") return m.ebn0 + implDb;
    var eta = modcodSpectralEff(m);
    return m.esn0 - 10 * Math.log10(eta) + implDb;
  }

  /* Bent-pipe combination of two C/N0 values given in dB-Hz. */
  function combineCn0Db(upDb, downDb) {
    var u = Math.pow(10, upDb / 10), d = Math.pow(10, downDb / 10);
    return 10 * Math.log10(1 / (1 / u + 1 / d));
  }

  function eirpDbw(powerW, gainDbi, backoffDb, feederDb) {
    return 10 * Math.log10(powerW) + gainDbi - (backoffDb || 0) - (feederDb || 0);
  }

  /* ECEF, km. lat/lon degrees, east positive. */
  function ecef(latDeg, lonDeg, radiusKm) {
    var lat = latDeg * D2R, lon = lonDeg * D2R;
    var r = radiusKm == null ? RE : radiusKm;
    return [r * Math.cos(lat) * Math.cos(lon), r * Math.cos(lat) * Math.sin(lon), r * Math.sin(lat)];
  }

  /* Circular orbit position. u = argument of latitude, Omega = RAAN, i = inclination, all rad.
     Returns ECEF km in an Earth-fixed frame if gmstRad is supplied (Earth rotation). */
  function circularOrbitEcef(aKm, incRad, raanRad, uRad, gmstRad) {
    var cO = Math.cos(raanRad), sO = Math.sin(raanRad);
    var ci = Math.cos(incRad), si = Math.sin(incRad);
    var cu = Math.cos(uRad), su = Math.sin(uRad);
    var x = aKm * (cO * cu - sO * su * ci);
    var y = aKm * (sO * cu + cO * su * ci);
    var z = aKm * (su * si);
    if (typeof gmstRad === "number" && isFinite(gmstRad)) {
      var cg = Math.cos(gmstRad), sg = Math.sin(gmstRad);
      return [cg * x + sg * y, -sg * x + cg * y, z];
    }
    return [x, y, z];
  }

  /* Station position in an Earth-centred inertial frame, km.
     Longitude is east-positive. At t = 0 the inertial longitude equals lonDeg. */
  function stationEciKm(latDeg, lonDeg, tSec, radiusKm) {
    var r = radiusKm == null ? RE : radiusKm;
    var th = lonDeg * D2R + OMEGA_E * (tSec || 0);
    var lat = latDeg * D2R;
    return [r * Math.cos(lat) * Math.cos(th), r * Math.cos(lat) * Math.sin(th), r * Math.sin(lat)];
  }

  /* Ground-station velocity from Earth rotation, omega x r, km/s. */
  function stationVelEciKmS(latDeg, lonDeg, tSec, radiusKm) {
    var r = radiusKm == null ? RE : radiusKm;
    var th = lonDeg * D2R + OMEGA_E * (tSec || 0);
    var lat = latDeg * D2R;
    var speed = OMEGA_E * r * Math.cos(lat);
    return [-speed * Math.sin(th), speed * Math.cos(th), 0];
  }

  /* Circular-orbit position and velocity in the inertial frame, km and km/s. */
  function circularOrbitStateEci(aKm, incRad, raanRad, uRad) {
    var cO = Math.cos(raanRad), sO = Math.sin(raanRad);
    var ci = Math.cos(incRad), si = Math.sin(incRad);
    var cu = Math.cos(uRad), su = Math.sin(uRad);
    var n = Math.sqrt(MU / (aKm * aKm * aKm));
    var pos = [
      aKm * (cO * cu - sO * su * ci),
      aKm * (sO * cu + cO * su * ci),
      aKm * (su * si)
    ];
    var vel = [
      aKm * n * (-cO * su - sO * cu * ci),
      aKm * n * (-sO * su + cO * cu * ci),
      aKm * n * (cu * si)
    ];
    return { pos: pos, vel: vel, n: n };
  }

  function vecSub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function vecDot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function vecNorm(a) { return Math.hypot(a[0], a[1], a[2]); }

  /* Range rate from relative velocity in one inertial frame.
     Positive means the range is opening. earthRotation false holds the station fixed. */
  function leoRangeRateKmS(opts) {
    var t = opts.tSec || 0;
    var a = RE + opts.hKm;
    var state = circularOrbitStateEci(a, opts.incDeg * D2R, opts.raanDeg * D2R, opts.u0Deg * D2R + stateN(a) * t);
    var site = stationEciKm(opts.latDeg, opts.lonDeg, opts.earthRotation === false ? 0 : t, RE);
    var siteVel = opts.earthRotation === false ? [0, 0, 0] : stationVelEciKmS(opts.latDeg, opts.lonDeg, t, RE);
    var rho = vecSub(state.pos, site);
    var range = vecNorm(rho);
    if (!(range > 0)) return NaN;
    return vecDot(vecSub(state.vel, siteVel), rho) / range;
  }
  function stateN(aKm) { return Math.sqrt(MU / (aKm * aKm * aKm)); }

  function leoLookAt(opts, tSec) {
    var a = RE + opts.hKm;
    var state = circularOrbitStateEci(a, opts.incDeg * D2R, opts.raanDeg * D2R, opts.u0Deg * D2R + stateN(a) * tSec);
    var site = stationEciKm(opts.latDeg, opts.lonDeg, opts.earthRotation === false ? 0 : tSec, RE);
    var rho = vecSub(state.pos, site);
    var range = vecNorm(rho);
    var up = stationEciKm(opts.latDeg, opts.lonDeg, opts.earthRotation === false ? 0 : tSec, 1);
    var el = Math.asin(clamp(vecDot(rho, up) / range, -1, 1)) * R2D;
    return { el: el, range: range, pos: state.pos, vel: state.vel, site: site };
  }

  function satelliteLonDeg(pos) {
    return Math.atan2(pos[1], pos[0]) * R2D;
  }

  /* Build one LEO pass whose peak elevation matches emaxDeg, including Earth rotation.
     direction: "ascending" or "descending". Returns null if that peak elevation is unreachable. */
  function leoDopplerPass(opts) {
    var h = opts.hKm;
    var lat = opts.latDeg;
    var inc = opts.incDeg;
    var emax = opts.emaxDeg;
    var mask = opts.maskDeg;
    var lon = opts.lonDeg == null ? 0 : opts.lonDeg;
    var ascending = opts.direction !== "descending";
    var rotate = opts.earthRotation !== false;
    if (!(h > 0) || !(emax > mask) || !(mask > 0) || emax > 90) return null;
    if (!(inc >= 0 && inc <= 180) || !(lat >= -90 && lat <= 90)) return null;
    var a = RE + h;
    var n = stateN(a);
    var incRad = inc * D2R;
    var latRad = lat * D2R;
    if (Math.abs(Math.sin(incRad)) < 1e-8) return null;
    var s = Math.sin(latRad) / Math.sin(incRad);
    if (Math.abs(s) > 1) return null;
    var uCross = Math.asin(clamp(s, -1, 1));
    if (!ascending) uCross = Math.PI - uCross;
    var u0 = uCross * R2D;

    function geometry(offsetDeg) {
      var probe = {
        hKm: h, latDeg: lat, lonDeg: lon, incDeg: inc, u0Deg: u0, raanDeg: 0,
        earthRotation: rotate
      };
      var sat0 = circularOrbitStateEci(a, incRad, 0, uCross).pos;
      var satLon = satelliteLonDeg(sat0);
      probe.raanDeg = lon + offsetDeg - satLon;
      return probe;
    }

    function peakOf(offsetDeg) {
      var g = geometry(offsetDeg);
      var best = -90, bestT = 0, t, look;
      var span = Math.PI / n;
      for (t = -span; t <= span; t += 5) {
        look = leoLookAt(g, t);
        if (look.el > best) { best = look.el; bestT = t; }
      }
      for (t = bestT - 5; t <= bestT + 5; t += 0.25) {
        look = leoLookAt(g, t);
        if (look.el > best) { best = look.el; bestT = t; }
      }
      return { el: best, t: bestT, geom: g };
    }

    var overhead = peakOf(0);
    if (!(overhead.el + 0.05 >= emax)) return null;
    var targetOffset = 0;
    if (emax < overhead.el - 0.02) {
      var lo = 0, hi = 1, guard = 0, mid, peak;
      while (peakOf(hi).el > emax && hi < 80 && guard < 20) { hi *= 1.6; guard++; }
      if (peakOf(hi).el > emax) return null;
      for (guard = 0; guard < 40; guard++) {
        mid = 0.5 * (lo + hi);
        peak = peakOf(mid);
        if (peak.el > emax) lo = mid; else hi = mid;
      }
      targetOffset = 0.5 * (lo + hi);
    }
    var chosen = peakOf(targetOffset);
    var g = chosen.geom;
    var tPeak = chosen.t;

    function elAt(t) { return leoLookAt(g, t).el; }
    var tAos = tPeak, tLos = tPeak;
    while (tAos > tPeak - Math.PI / n && elAt(tAos) >= mask) tAos -= 1;
    while (tLos < tPeak + Math.PI / n && elAt(tLos) >= mask) tLos += 1;
    if (!(elAt(tAos) < mask) || !(elAt(tLos) < mask)) return null;
    var aos = bisect(function (t) { return elAt(t) - mask; }, tAos, tAos + 1);
    var los = bisect(function (t) { return mask - elAt(t); }, tLos - 1, tLos);
    if (aos == null || los == null) return null;

    var samples = [];
    var count = opts.samples == null ? 300 : opts.samples;
    var i, t, look, rd, fd;
    var fHz = opts.fHz;
    for (i = 0; i <= count; i++) {
      t = aos + (los - aos) * i / count;
      look = leoLookAt(g, t);
      rd = leoRangeRateKmS({
        hKm: h, latDeg: lat, lonDeg: lon, incDeg: inc, raanDeg: g.raanDeg, u0Deg: g.u0Deg,
        tSec: t, earthRotation: rotate
      });
      fd = finite(fHz) ? dopplerHz(fHz, rd) : NaN;
      samples.push({ t: t - tPeak, tAbs: t, el: look.el, range: look.range, rangeRate: rd, dopplerHz: fd });
    }
    var siteSpeed = rotate ? vecNorm(stationVelEciKmS(lat, lon, 0, RE)) : 0;
    return {
      raanDeg: g.raanDeg,
      u0Deg: g.u0Deg,
      tPeak: tPeak,
      peakEl: chosen.el,
      aos: aos - tPeak,
      los: los - tPeak,
      duration: los - aos,
      siteSpeedKmS: siteSpeed,
      earthRotation: rotate,
      samples: samples
    };
  }

  function lookFromSite(siteLat, siteLon, satEcef, re) {
    re = re == null ? RE : re;
    var site = ecef(siteLat, siteLon, re);
    var rho = [satEcef[0] - site[0], satEcef[1] - site[1], satEcef[2] - site[2]];
    var range = Math.hypot(rho[0], rho[1], rho[2]);
    var lat = siteLat * D2R, lon = siteLon * D2R;
    var up = [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
    var east = [-Math.sin(lon), Math.cos(lon), 0];
    var north = [-Math.sin(lat) * Math.cos(lon), -Math.sin(lat) * Math.sin(lon), Math.cos(lat)];
    function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
    var el = Math.asin(clamp(dot(rho, up) / range, -1, 1)) * R2D;
    return { el: el, az: azimuthFromEnu(dot(rho, east), dot(rho, north), range), range: range };
  }

  /* Distance between two ECEF points, km. */
  function slantRangeEcefKm(a, b) {
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  }

  /* Unit look direction in ECEF. Azimuth is degrees from north, clockwise. */
  function lookDirectionEcef(latDeg, lonDeg, elDeg, azDeg) {
    var lat = latDeg * D2R, lon = lonDeg * D2R;
    var el = elDeg * D2R, az = (azDeg || 0) * D2R;
    var up = [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
    var east = [-Math.sin(lon), Math.cos(lon), 0];
    var north = [-Math.sin(lat) * Math.cos(lon), -Math.sin(lat) * Math.sin(lon), Math.cos(lat)];
    var ce = Math.cos(el), se = Math.sin(el);
    var hx = north[0] * Math.cos(az) + east[0] * Math.sin(az);
    var hy = north[1] * Math.cos(az) + east[1] * Math.sin(az);
    var hz = north[2] * Math.cos(az) + east[2] * Math.sin(az);
    return [hx * ce + up[0] * se, hy * ce + up[1] * se, hz * ce + up[2] * se];
  }

  /* Far intersection of a ray with a sphere centred at the origin. */
  function raySphereFarKm(origin, dir, radiusKm) {
    var b = origin[0] * dir[0] + origin[1] * dir[1] + origin[2] * dir[2];
    var c = origin[0] * origin[0] + origin[1] * origin[1] + origin[2] * origin[2] - radiusKm * radiusKm;
    var disc = b * b - c;
    if (!(disc >= 0)) return null;
    var t = -b + Math.sqrt(disc);
    if (!(t >= 0)) return null;
    return [origin[0] + t * dir[0], origin[1] + t * dir[1], origin[2] + t * dir[2]];
  }

  /* Rotate an inertial position into ECEF. gmstRad is the Earth rotation angle. */
  function inertialToEcef(pos, gmst) {
    if (typeof gmst !== "number" || !isFinite(gmst)) return [pos[0], pos[1], pos[2]];
    var cg = Math.cos(gmst), sg = Math.sin(gmst);
    return [cg * pos[0] + sg * pos[1], -sg * pos[0] + cg * pos[1], pos[2]];
  }

  /* Closed circular-orbit track in ECEF at one Earth-rotation angle.
     samples is the number of intervals; the last point repeats the first. */
  function sampleOrbitTrackEcef(opts) {
    var re = opts.re == null ? RE : opts.re;
    var samples = opts.samples == null ? 180 : Math.max(8, Math.round(opts.samples));
    var a = re + opts.hKm;
    var inc = opts.incDeg * D2R;
    var raan = opts.raanDeg * D2R;
    var u0 = (opts.u0Deg || 0) * D2R;
    var gmst = opts.gmstRad != null ? opts.gmstRad : gmstRad(opts.tSec || 0);
    var pts = [], i;
    for (i = 0; i <= samples; i++) {
      pts.push(circularOrbitEcef(a, inc, raan, u0 + 2 * Math.PI * i / samples, gmst));
    }
    return pts;
  }

  /* Station elevation-mask cone: rays at maskDeg that meet the orbital shell.
     Rim points therefore sit at altitude hKm and at the mask elevation. */
  function elevationMaskCone(opts) {
    var re = opts.re == null ? RE : opts.re;
    var lat = opts.latDeg, lon = opts.lonDeg;
    var mask = clamp(opts.maskDeg, 0, 90);
    var h = opts.hKm;
    var samples = opts.samples == null ? 72 : Math.max(8, Math.round(opts.samples));
    var site = ecef(lat, lon, re);
    var shell = re + h;
    var rim = [], i, az, dir, hit, zenith;
    if (mask >= 90 - 1e-9) {
      zenith = ecef(lat, lon, shell);
      for (i = 0; i <= samples; i++) rim.push([zenith[0], zenith[1], zenith[2]]);
      return { site: site, rim: rim, maskDeg: mask, hKm: h, samples: samples };
    }
    for (i = 0; i <= samples; i++) {
      az = 360 * i / samples;
      dir = lookDirectionEcef(lat, lon, mask, az);
      hit = raySphereFarKm(site, dir, shell);
      rim.push(hit || ecef(lat, lon, shell));
    }
    return { site: site, rim: rim, maskDeg: mask, hKm: h, samples: samples };
  }

  function vecAdd(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function vecScale(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
  function vecCross(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  }
  function vecUnit(a) {
    var n = vecNorm(a);
    if (!(n > 0)) return null;
    return [a[0] / n, a[1] / n, a[2] / n];
  }

  /* Near intersection of a ray with a sphere centred at the origin. */
  function raySphereNearKm(origin, dir, radiusKm, minTKm) {
    var b = vecDot(origin, dir);
    var c = vecDot(origin, origin) - radiusKm * radiusKm;
    var disc = b * b - c;
    var t, root, minT = minTKm == null ? 0 : minTKm;
    if (!(disc >= 0)) return null;
    root = Math.sqrt(disc);
    t = -b - root;
    if (!(t > minT)) t = -b + root;
    if (!(t > minT)) return null;
    return vecAdd(origin, vecScale(dir, t));
  }

  function axisBasis(axis) {
    var helper = Math.abs(axis[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    var u = vecUnit(vecCross(helper, axis));
    var v;
    if (!u) return null;
    v = vecCross(axis, u);
    return { u: u, v: v };
  }

  function coneDirection(axis, halfRad, phiRad, basis) {
    var c = Math.cos(halfRad), s = Math.sin(halfRad);
    var cp = Math.cos(phiRad), sp = Math.sin(phiRad);
    return vecUnit([
      axis[0] * c + (basis.u[0] * cp + basis.v[0] * sp) * s,
      axis[1] * c + (basis.u[1] * cp + basis.v[1] * sp) * s,
      axis[2] * c + (basis.u[2] * cp + basis.v[2] * sp) * s
    ]);
  }

  /* Half-power beamwidth from the same equivalent uniform circular aperture
     used by the gain-only pattern plot: η = 0.55, taper p = 0. */
  function equivalentHpbwDeg(gainDbi, fGHz, eta, p) {
    var D = equivalentDiameterFromGainM(gainDbi, fGHz, eta, p);
    var hp;
    if (!(D > 0) || !(fGHz > 0)) return null;
    hp = apertureHpbwRad(p == null ? EQUIV_APERTURE_P : p, D, fGHz);
    return hp == null ? null : hp * R2D;
  }

  /* Antenna beam from origin toward target.
     The −3 dB cone uses the equivalent-aperture HPBW. Rays that meet the
     Earth form a ground footprint; rays that miss Earth stay on the cone. */
  function antennaBeamFootprint(opts) {
    opts = opts || {};
    var origin = opts.originEcef;
    var target = opts.targetEcef;
    var re = opts.re == null ? RE : opts.re;
    var samples = opts.samples == null ? 72 : Math.max(8, Math.round(opts.samples));
    var gain = opts.gainDbi;
    var f = opts.fGHz;
    var D, hpbwDeg, halfRad, axis, basis, range, coneLen, i, phi, dir, hit, rim, hits, kind;
    if (!origin || !target) return { ok: false, error: "Beam geometry needs an origin and a target." };
    D = equivalentDiameterFromGainM(gain, f, opts.eta, opts.p);
    if (!(D > 0)) return { ok: false, error: "Enter a finite antenna gain and a frequency above zero." };
    hpbwDeg = equivalentHpbwDeg(gain, f, opts.eta, opts.p);
    halfRad = hpbwDeg == null ? Math.PI / 2 : 0.5 * hpbwDeg * D2R;
    axis = vecUnit(vecSub(target, origin));
    if (!axis) return { ok: false, error: "The antenna origin and target coincide." };
    basis = axisBasis(axis);
    if (!basis) return { ok: false, error: "The boresight basis could not be formed." };
    range = vecNorm(vecSub(target, origin));
    coneLen = opts.coneLengthKm > 0 ? opts.coneLengthKm : range;
    rim = [];
    hits = 0;
    for (i = 0; i <= samples; i++) {
      phi = 2 * Math.PI * i / samples;
      dir = coneDirection(axis, halfRad, phi, basis);
      hit = dir ? raySphereNearKm(origin, dir, re, 1e-4) : null;
      if (hit) {
        hits++;
        rim.push({ ecef: hit, onEarth: true, dir: dir });
      } else {
        rim.push({
          ecef: vecAdd(origin, vecScale(dir || axis, coneLen)),
          onEarth: false,
          dir: dir || axis
        });
      }
    }
    kind = hits === rim.length ? "ground" : hits === 0 ? "cone" : "mixed";
    return {
      ok: true,
      gainDbi: gain,
      fGHz: f,
      diameterM: D,
      hpbwDeg: hpbwDeg,
      halfAngleDeg: halfRad * R2D,
      undefinedHpbw: hpbwDeg == null,
      origin: origin,
      target: target,
      boresightDir: axis,
      boresightHit: raySphereNearKm(origin, axis, re, 1e-4),
      rangeKm: range,
      rim: rim,
      hits: hits,
      samples: samples,
      kind: kind
    };
  }

  /* Approximate geocentric Sun direction in ECEF.
     Low-precision solar coordinates, adequate for a day/night terminator. */
  function sunEcef(date) {
    var when = date instanceof Date ? date : new Date();
    var jd = when.getTime() / 86400000 + 2440587.5;
    var n = jd - 2451545.0;
    var L = (280.460 + 0.9856474 * n) % 360;
    var g = ((357.528 + 0.9856003 * n) % 360) * D2R;
    var lambda, eps, ra, dec, gmst, lon, lat;
    if (L < 0) L += 360;
    lambda = (L + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * D2R;
    eps = (23.439 - 4e-7 * n) * D2R;
    ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
    dec = Math.asin(clamp(Math.sin(eps) * Math.sin(lambda), -1, 1));
    gmst = ((280.46061837 + 360.98564736629 * n) % 360) * D2R;
    lon = (ra - gmst) * R2D;
    lat = dec * R2D;
    while (lon > 180) lon -= 360;
    while (lon < -180) lon += 360;
    return {
      latDeg: lat,
      lonDeg: lon,
      decDeg: lat,
      ecef: ecef(lat, lon, 1),
      jd: jd
    };
  }

  /* Terminator ring: Earth points 90° from the subsolar direction. */
  function terminatorEcef(opts) {
    opts = opts || {};
    var re = opts.re == null ? RE : opts.re;
    var samples = opts.samples == null ? 96 : Math.max(12, Math.round(opts.samples));
    var sun = opts.sunEcef || (opts.date ? sunEcef(opts.date).ecef : sunEcef().ecef);
    var axis = vecUnit(sun);
    var basis, pts = [], i, phi, p;
    if (!axis) return [];
    basis = axisBasis(axis);
    if (!basis) return [];
    for (i = 0; i <= samples; i++) {
      phi = 2 * Math.PI * i / samples;
      p = [
        re * (basis.u[0] * Math.cos(phi) + basis.v[0] * Math.sin(phi)),
        re * (basis.u[1] * Math.cos(phi) + basis.v[1] * Math.sin(phi)),
        re * (basis.u[2] * Math.cos(phi) + basis.v[2] * Math.sin(phi))
      ];
      pts.push(p);
    }
    return pts;
  }

  function sunlit(ecefPoint, sunDir) {
    var p = vecUnit(ecefPoint);
    var s = vecUnit(sunDir);
    if (!p || !s) return false;
    return vecDot(p, s) > 0;
  }

  return {
    RE: RE, RE_RAIN: RE_RAIN, GEO_H: GEO_H, MU: MU, C_KM: C_KM, C_M: C_M, K_B: K_B, K_DB: K_DB,
    D2R: D2R, R2D: R2D, OMEGA_E: OMEGA_E, FSPL_K: FSPL_K,
    fsplDb: fsplDb,
    slantRangeKm: slantRangeKm,
    geoLook: geoLook,
    leoLook: leoLook,
    centralAngleFromEl: centralAngleFromEl,
    destinationLatLon: destinationLatLon,
    footprintCentralAngle: footprintCentralAngle,
    orbitalPeriodS: orbitalPeriodS,
    gmstRad: gmstRad,
    dopplerHz: dopplerHz,
    pointingLossGaussDb: pointingLossGaussDb,
    besselJ: besselJ,
    lambdaP: lambdaP,
    apertureFieldDb: apertureFieldDb,
    taperEfficiency: taperEfficiency,
    dishGainDbi: dishGainDbi,
    apertureMetrics: apertureMetrics,
    apertureHpbwRad: apertureHpbwRad,
    apertureNullRad: apertureNullRad,
    aperturePointingLossDb: aperturePointingLossDb,
    EQUIV_APERTURE_ETA: EQUIV_APERTURE_ETA,
    EQUIV_APERTURE_P: EQUIV_APERTURE_P,
    EQUIV_APERTURE_F_GHZ: EQUIV_APERTURE_F_GHZ,
    PATTERN_SAMPLE_MAX: PATTERN_SAMPLE_MAX,
    PATTERN_DRAW_SAMPLE_MAX: PATTERN_DRAW_SAMPLE_MAX,
    PATTERN_FLOOR_DB: PATTERN_FLOOR_DB,
    equivalentDiameterFromGainM: equivalentDiameterFromGainM,
    equivalentDiameterFromHpbwM: equivalentDiameterFromHpbwM,
    apertureSidelobeRad: apertureSidelobeRad,
    aperturePatternFeatures: aperturePatternFeatures,
    sampleApertureCut: sampleApertureCut,
    samplePatternCut: samplePatternCut,
    patternViewLimitDeg: patternViewLimitDeg,
    equivalentAperturePattern: equivalentAperturePattern,
    ulaFactor: ulaFactor,
    ulaHpbwBroadsideRad: ulaHpbwBroadsideRad,
    halfPowerWidth: halfPowerWidth,
    ulaHalfPower: ulaHalfPower,
    planarArrayFactor: planarArrayFactor,
    planarScanFactor: planarScanFactor,
    planarScanHalfPower: planarScanHalfPower,
    planarScanLossDb: planarScanLossDb,
    gratingLobeVisible: gratingLobeVisible,
    rainCoeffs: rainCoeffs,
    specificRainDbPerKm: specificRainDbPerKm,
    isothermHeightKm: isothermHeightKm,
    rainHeightKm: rainHeightKm,
    rainAttenP618: rainAttenP618,
    skyNoiseK: skyNoiseK,
    skyNoiseAfterRainK: skyNoiseAfterRainK,
    rainGt: rainGt,
    stationEciKm: stationEciKm,
    stationVelEciKmS: stationVelEciKmS,
    circularOrbitStateEci: circularOrbitStateEci,
    leoRangeRateKmS: leoRangeRateKmS,
    leoLookAt: leoLookAt,
    leoDopplerPass: leoDopplerPass,
    gaseousApprox: gaseousApprox,
    polLossLinearDb: polLossLinearDb,
    polLossCircularDb: polLossCircularDb,
    MODCODS: MODCODS,
    modcodById: modcodById,
    modcodSpectralEff: modcodSpectralEff,
    modcodReqEbn0: modcodReqEbn0,
    combineCn0Db: combineCn0Db,
    eirpDbw: eirpDbw,
    ecef: ecef,
    circularOrbitEcef: circularOrbitEcef,
    lookFromSite: lookFromSite,
    slantRangeEcefKm: slantRangeEcefKm,
    lookDirectionEcef: lookDirectionEcef,
    raySphereFarKm: raySphereFarKm,
    inertialToEcef: inertialToEcef,
    sampleOrbitTrackEcef: sampleOrbitTrackEcef,
    elevationMaskCone: elevationMaskCone,
    raySphereNearKm: raySphereNearKm,
    equivalentHpbwDeg: equivalentHpbwDeg,
    antennaBeamFootprint: antennaBeamFootprint,
    sunEcef: sunEcef,
    terminatorEcef: terminatorEcef,
    sunlit: sunlit
  };
});
