/* Shared RF math for the calculator site.
   Plain script: attaches window.RF in the browser, and module.exports under Node.
   Public formulas only. Spherical Earth radius matches the existing pages (6371 km). */
(function (root, factory) {
  var RF = factory();
  if (typeof module === "object" && module.exports) module.exports = RF;
  root.RF = RF;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var RE = 6371;                 /* km, mean spherical Earth, same as the existing pages */
  var GEO_H = 35786;             /* km, geostationary altitude used on this site */
  var MU = 398600.4418;          /* km^3/s^2 */
  var C_KM = 299792.458;         /* km/s */
  var C_M = 299792458;           /* m/s */
  var K_B = 1.380649e-23;        /* J/K */
  var K_DB = 10 * Math.log10(K_B); /* -228.599... dBW/K/Hz, shown as -228.6 */
  var D2R = Math.PI / 180;
  var R2D = 180 / Math.PI;

  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function db10(x) { return 10 * Math.log10(x); }
  function db20(x) { return 20 * Math.log10(x); }

  /* Free-space path loss, ITU-R P.525 form used by the existing link budget:
     L = 20 log10(d_km) + 20 log10(f_MHz) + 32.44 */
  function fsplDb(dKm, fMHz) {
    return 20 * Math.log10(dKm) + 20 * Math.log10(fMHz) + 32.44;
  }

  /* Slant range from elevation, spherical Earth. elDeg in (0, 90]. */
  function slantRangeKm(hKm, elDeg, re) {
    re = re == null ? RE : re;
    var e = elDeg * D2R;
    var rs = re + hKm;
    return Math.sqrt(rs * rs - Math.pow(re * Math.cos(e), 2)) - re * Math.sin(e);
  }

  /* GEO look angles. lat/lon/satLon in degrees, east longitude positive.
     Returns elevation (deg), azimuth (deg from north, clockwise), range (km). */
  function geoLook(latDeg, lonDeg, satLonDeg, hKm, re) {
    re = re == null ? RE : re;
    hKm = hKm == null ? GEO_H : hKm;
    var lat = latDeg * D2R;
    var dLon = (satLonDeg - lonDeg) * D2R;
    var cosPsi = Math.cos(lat) * Math.cos(dLon);
    cosPsi = clamp(cosPsi, -1, 1);
    var sinPsi = Math.sqrt(Math.max(0, 1 - cosPsi * cosPsi));
    var rs = re + hKm;
    var el = Math.atan2(cosPsi - re / rs, sinPsi) * R2D;
    /* Azimuth: atan2(sin dLon, -sin(lat) cos(dLon))? Standard:
       az = atan2(sin(dLon), cos(lat)*something). Use ECEF. */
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
    var az = Math.atan2(dot(rho, east), dot(rho, north)) * R2D;
    if (az < 0) az += 360;
    return { el: el2, az: az, range: range, psi: Math.acos(cosPsi) * R2D, elApprox: el };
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
     Inverse of leoLook: the station-to-subsatellite angle implied by a typed elevation. */
  function centralAngleFromEl(hKm, elDeg, re) {
    re = re == null ? RE : re;
    var el = clamp(elDeg, 0.01, 90);
    var d = slantRangeKm(hKm, el, re);
    var rs = re + hKm;
    var cosPsi = (re * re + rs * rs - d * d) / (2 * re * rs);
    return Math.acos(clamp(cosPsi, -1, 1)) * R2D;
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

  /* First-order Doppler. rangeRateKmS > 0 means opening (receding) -> negative shift. */
  function dopplerHz(fHz, rangeRateKmS) {
    return -fHz * rangeRateKmS / C_KM;
  }

  function pointingLossGaussDb(delta, theta3dB) {
    return 12 * Math.pow(delta / theta3dB, 2);
  }

  /* Bessel J_n by the integral definition, same method as the existing pattern page. */
  function besselJ(n, x) {
    var N = 400, s = 0, i, t;
    for (i = 0; i < N; i++) {
      t = (i + 0.5) * Math.PI / N;
      s += Math.cos(n * t - x * Math.sin(t));
    }
    return s / N;
  }
  function fact(n) { var f = 1, i; for (i = 2; i <= n; i++) f *= i; return f; }

  /* Normalised circular-aperture field, illumination (1-r^2)^p.
     Lambda_{p+1}(u), u = pi (D/lambda) sin(theta). p = 0 is the Airy pattern. */
  function lambdaP(p, u) {
    if (Math.abs(u) < 1e-8) return 1;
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
    var fa = fn(a), i, m, fm;
    for (i = 0; i < 60; i++) {
      m = 0.5 * (a + b); fm = fn(m);
      if ((fm > 0) === (fa > 0)) { a = m; fa = fm; } else b = m;
    }
    return 0.5 * (a + b);
  }

  /* Half-power u, first-null u, first sidelobe (dB) for taper order p. */
  function apertureMetrics(p) {
    var h = bisect(function (u) { return 20 * Math.log10(Math.abs(lambdaP(p, u))) + 3.0103; }, 0.01, 8);
    var u = 0.05, prev = lambdaP(p, u), n1 = null, pk = 0, v;
    for (u = 0.05; u < 40; u += 0.01) {
      v = lambdaP(p, u);
      if (prev * v < 0) { if (n1 === null) n1 = u; else break; }
      if (n1 !== null && Math.abs(v) > pk) pk = Math.abs(v);
      prev = v;
    }
    var n1u = bisect(function (x) { return lambdaP(p, x); }, n1 - 0.03, n1 + 0.03);
    return { hU: h, n1: n1u, sll: 20 * Math.log10(pk) };
  }

  /* HPBW in radians from the half-power u. For electrically large apertures
     theta ≈ 2 hU / (pi D/lambda) when the angle is small; the asin form is exact
     for the pattern variable. */
  function apertureHpbwRad(p, D, fGHz) {
    var lam = C_M / (fGHz * 1e9);
    var m = apertureMetrics(p);
    var s = m.hU / (Math.PI * D / lam);
    if (s >= 1) return Math.PI;
    return 2 * Math.asin(s);
  }

  /* True circular-aperture pointing loss (dB, positive) at offset deltaDeg. */
  function aperturePointingLossDb(p, D, fGHz, deltaDeg) {
    return -apertureFieldDb(p, D, fGHz, deltaDeg);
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

  /* Rectangular planar array, separable uniform illumination.
     nx, ny elements; dx, dy spacing in wavelengths.
     Scan: azimuth az0 and elevation-from-broadside? Use direction cosines.
     theta = polar angle from array normal (broadside), phi = azimuth in the array plane.
     Returns normalised |AF| . */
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

  /* Scan loss of a planar array, dB (positive loss):
     projected-aperture cos(theta0) plus a cos^q element factor. */
  function planarScanLossDb(theta0Deg, q) {
    var c = Math.cos(theta0Deg * D2R);
    if (c <= 1e-6) return 99;
    var proj = -10 * Math.log10(c);          /* directivity ~ projected aperture */
    var elem = -20 * (q == null ? 1 : q) * Math.log10(c);
    return proj + elem;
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
    if (rainRate <= 0) return 0;
    var c = rainCoeffs(fGHz, elDeg, pol || "c");
    return c.k * Math.pow(rainRate, c.alpha);
  }

  /* Approximate rain height (km). ITU-R P.839 style: 0 C isotherm + 0.36 km.
     Isotherm height falls with latitude away from the tropics. Labeled approximate. */
  function rainHeightKm(latDeg) {
    var alat = Math.abs(latDeg);
    var h0 = alat <= 23 ? 5.0 : Math.max(1.0, 5.0 - 0.075 * (alat - 23));
    return h0 + 0.36;
  }

  /* ITU-R P.618 rain attenuation exceeded for p percent of an average year.
     opts: fGHz, elDeg, rainRate001 (mm/h), stationHeightKm, latDeg, pol, percent.
     Returns attenuation in dB. Approximate implementation of the published procedure. */
  function rainAttenP618(opts) {
    var f = opts.fGHz;
    var el = opts.elDeg;
    var R = opts.rainRate001;
    var hs = opts.stationHeightKm || 0;
    var lat = opts.latDeg || 0;
    var p = opts.percent == null ? 0.01 : opts.percent;
    var pol = opts.pol || "c";
    if (!(f > 0) || !(R > 0) || !(el > 0) || el > 90) return NaN;
    var hR = rainHeightKm(lat);
    if (hR <= hs) return 0;
    var th = el * D2R;
    var Ls;
    if (el >= 5) Ls = (hR - hs) / Math.sin(th);
    else {
      var dH = hR - hs;
      Ls = 2 * dH / (Math.sqrt(Math.sin(th) * Math.sin(th) + 2 * dH / RE) + Math.sin(th));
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

  /* Approximate gaseous attenuation, ITU-R P.676 Annex 2 style, sea-level defaults.
     Returns { zenithDb, slantDb, gammaDbPerKm }. Clearly approximate: no full line atlas. */
  function gaseousApprox(fGHz, elDeg, opts) {
    opts = opts || {};
    var p = opts.pressureHpa == null ? 1013 : opts.pressureHpa;
    var tC = opts.tempC == null ? 15 : opts.tempC;
    var rho = opts.rhoGm3 == null ? 7.5 : opts.rhoGm3;
    var rp = p / 1013;
    var rt = 288 / (273 + tC);
    var f = fGHz;
    function phi(a, b, c, d) {
      return Math.pow(rp, a) * Math.pow(rt, b) * Math.exp(c * (1 - rp) + d * (1 - rt));
    }
    var xi1 = phi(0.0717, -1.8132, 0.0156, -1.6515);
    var xi2 = phi(0.5146, -4.6368, -0.1921, -5.7416);
    var xi3 = phi(0.3414, -6.5851, 0.2130, -8.5854);
    var gammaO;
    if (f <= 54) {
      gammaO = (7.2 * Math.pow(rt, 2.8) / (f * f + 0.34 * rp * rp * Math.pow(rt, 1.6))
        + 0.62 * xi3 / (Math.pow(Math.max(0.2, 54 - f), 1.16 * xi1) + 0.83 * xi2))
        * f * f * rp * rp * 1e-3;
    } else {
      /* above the 54 GHz complex the Annex 2 dry formula changes; keep a rising floor */
      gammaO = 15 * rp * rp * rt * rt;
    }
    /* Water-vapour specific attenuation, P.676 approximate form (selected lines). */
    var eta1 = 0.955 * rp * Math.pow(rt, 0.68) + 0.006 * rho;
    var eta2 = 0.735 * rp * Math.pow(rt, 0.5) + 0.0353 * Math.pow(rt, 4) * rho;
    function gLine(f, fi) { return 1 + Math.pow((f - fi) / (f + fi), 2); }
    var gammaW = (
      3.98 * eta1 * Math.exp(2.23 * (1 - rt)) / (Math.pow(f - 22.235, 2) + 9.42 * eta1 * eta1) * gLine(f, 22.235)
      + 11.96 * eta1 * Math.exp(0.7 * (1 - rt)) / (Math.pow(f - 183.31, 2) + 11.14 * eta1 * eta1)
      + 0.081 * eta1 * Math.exp(6.44 * (1 - rt)) / (Math.pow(f - 321.226, 2) + 6.29 * eta1 * eta1)
      + 3.66 * eta1 * Math.exp(1.6 * (1 - rt)) / (Math.pow(f - 325.153, 2) + 9.22 * eta1 * eta1)
      + 25.37 * eta1 * Math.exp(1.09 * (1 - rt)) / (Math.pow(f - 380, 2))
      + 17.4 * eta1 * Math.exp(1.46 * (1 - rt)) / (Math.pow(f - 448, 2))
      + 844.6 * eta1 * Math.exp(0.17 * (1 - rt)) / (Math.pow(f - 557, 2)) * gLine(f, 557)
      + 290 * eta1 * Math.exp(0.41 * (1 - rt)) / (Math.pow(f - 752, 2)) * gLine(f, 752)
      + 8.3328e4 * eta2 * Math.exp(0.99 * (1 - rt)) / (Math.pow(f - 1780, 2)) * gLine(f, 1780)
    ) * f * f * rt * Math.pow(rp, 0) * rho * 1e-4; /* rho already in the leading factors of the recommendation; keep the published scale below */
    /* The published water-vapour sum is multiplied by f^2 * rho * rt^2.5 * 1e-4.
       Recompute with that scale so the line terms dominate correctly. */
    gammaW = (
      3.98 * eta1 * Math.exp(2.23 * (1 - rt)) / (Math.pow(f - 22.235, 2) + 9.42 * eta1 * eta1) * gLine(f, 22.235)
      + 11.96 * eta1 * Math.exp(0.7 * (1 - rt)) / (Math.pow(f - 183.31, 2) + 11.14 * eta1 * eta1)
      + 0.081 * eta1 * Math.exp(6.44 * (1 - rt)) / (Math.pow(f - 321.226, 2) + 6.29 * eta1 * eta1)
      + 3.66 * eta1 * Math.exp(1.6 * (1 - rt)) / (Math.pow(f - 325.153, 2) + 9.22 * eta1 * eta1)
      + 25.37 * eta1 * Math.exp(1.09 * (1 - rt)) / (Math.pow(f - 380, 2) + 1)
      + 17.4 * eta1 * Math.exp(1.46 * (1 - rt)) / (Math.pow(f - 448, 2) + 1)
      + 844.6 * eta1 * Math.exp(0.17 * (1 - rt)) / (Math.pow(f - 557, 2) + 1) * gLine(f, 557)
      + 290 * eta1 * Math.exp(0.41 * (1 - rt)) / (Math.pow(f - 752, 2) + 1) * gLine(f, 752)
      + 8.3328e4 * eta2 * Math.exp(0.99 * (1 - rt)) / (Math.pow(f - 1780, 2) + 1) * gLine(f, 1780)
    ) * f * f * Math.pow(rt, 2.5) * rho * 1e-4;
    /* Equivalent heights, P.676 approximate, km. */
    var hw = 1.6 * (1 + 3.0 / (Math.pow(f - 22.235, 2) + 5) + 5.0 / (Math.pow(f - 183.31, 2) + 6) + 2.5 / (Math.pow(f - 325.153, 2) + 4));
    var t1 = 4.64 / (1 + 0.066 * Math.pow(rp, -2.3)) * Math.exp(-Math.pow((f - 59.7) / (2.87 + 12.4 * Math.exp(-7.9 * rp)), 2));
    var t2 = 0.14 * Math.exp(2.12 * rp) / (Math.pow(f - 118.75, 2) + 0.031 * Math.exp(2.2 * rp));
    var t3 = 0.0114 * f / (1 + 0.14 * Math.pow(rp, -2.6)) * (-0.0247 + 0.0001 * f + 1.61e-6 * f * f) / (1 - 0.0169 * f + 4.1e-5 * f * f + 3.2e-7 * f * f * f);
    var ho = (6.1 / (1 + 0.17 * Math.pow(rp, -1.1))) * (1 + t1 + t2 + t3);
    if (f < 70) ho = Math.min(ho, 10.7 * Math.pow(rp, 0.3));
    var zenith = Math.max(0, gammaO * ho + gammaW * hw);
    var el = Math.max(elDeg, 1); /* 1/sin model; clamp below 1 deg */
    var slant = zenith / Math.sin(el * D2R);
    return { zenithDb: zenith, slantDb: slant, gammaO: gammaO, gammaW: gammaW, ho: ho, hw: hw };
  }

  /* Polarization mismatch. Linear tilt in degrees. Axial ratios are voltage ratios >= 1. */
  function polLossLinearDb(tiltDeg) {
    var c = Math.cos(tiltDeg * D2R);
    if (Math.abs(c) < 1e-12) return 99;
    return -20 * Math.log10(Math.abs(c));
  }
  function polLossCircularDb(ar1, ar2, sameSense) {
    var r1 = Math.max(1, ar1), r2 = Math.max(1, ar2);
    var n1 = r1 * r1 + 1, n2 = r2 * r2 + 1;
    var cross = (r1 * r1 - 1) * (r2 * r2 - 1) / (n1 * n2);
    var mid = 4 * r1 * r2 / (n1 * n2);
    var plf = sameSense === false
      ? 0.5 * (1 - cross)   /* opposite sense, tilt-averaged approximation */
      : 0.5 * (1 + cross + mid);
    plf = clamp(plf, 1e-12, 1);
    return -10 * Math.log10(plf);
  }

  /* Public MODCOD thresholds. DVB-S2 Es/N0 from ETSI EN 302 307-1 Table 13 (AWGN, QEF).
     Uncoded BPSK/QPSK: Eb/N0 for BER 1e-6 is about 10.5 dB; we quote the common 9.6 dB
     uncoded QPSK reference near BER 1e-5, and note it on the page. */
  var MODCODS = [
    { id: "manual", name: "Manual Eb/N0", family: "manual" },
    { id: "bpsk", name: "Uncoded BPSK", family: "uncoded", bits: 1, rate: 1, ebn0: 9.6, note: "approx. BER 1e-5, ideal coherent" },
    { id: "qpsk", name: "Uncoded QPSK", family: "uncoded", bits: 2, rate: 1, ebn0: 9.6, note: "same Eb/N0 as BPSK; 2 bit/symbol" },
    { id: "qpsk14", name: "DVB-S2 QPSK 1/4", family: "dvbs2", bits: 2, rate: 1 / 4, esn0: -2.35 },
    { id: "qpsk13", name: "DVB-S2 QPSK 1/3", family: "dvbs2", bits: 2, rate: 1 / 3, esn0: -1.24 },
    { id: "qpsk25", name: "DVB-S2 QPSK 2/5", family: "dvbs2", bits: 2, rate: 2 / 5, esn0: -0.30 },
    { id: "qpsk12", name: "DVB-S2 QPSK 1/2", family: "dvbs2", bits: 2, rate: 1 / 2, esn0: 1.00 },
    { id: "qpsk35", name: "DVB-S2 QPSK 3/5", family: "dvbs2", bits: 2, rate: 3 / 5, esn0: 2.23 },
    { id: "qpsk23", name: "DVB-S2 QPSK 2/3", family: "dvbs2", bits: 2, rate: 2 / 3, esn0: 3.10 },
    { id: "qpsk34", name: "DVB-S2 QPSK 3/4", family: "dvbs2", bits: 2, rate: 3 / 4, esn0: 4.03 },
    { id: "qpsk45", name: "DVB-S2 QPSK 4/5", family: "dvbs2", bits: 2, rate: 4 / 5, esn0: 4.68 },
    { id: "qpsk56", name: "DVB-S2 QPSK 5/6", family: "dvbs2", bits: 2, rate: 5 / 6, esn0: 5.18 },
    { id: "qpsk89", name: "DVB-S2 QPSK 8/9", family: "dvbs2", bits: 2, rate: 8 / 9, esn0: 6.20 },
    { id: "qpsk910", name: "DVB-S2 QPSK 9/10", family: "dvbs2", bits: 2, rate: 9 / 10, esn0: 6.42 },
    { id: "8psk35", name: "DVB-S2 8PSK 3/5", family: "dvbs2", bits: 3, rate: 3 / 5, esn0: 5.50 },
    { id: "8psk23", name: "DVB-S2 8PSK 2/3", family: "dvbs2", bits: 3, rate: 2 / 3, esn0: 6.62 },
    { id: "8psk34", name: "DVB-S2 8PSK 3/4", family: "dvbs2", bits: 3, rate: 3 / 4, esn0: 7.91 },
    { id: "8psk56", name: "DVB-S2 8PSK 5/6", family: "dvbs2", bits: 3, rate: 5 / 6, esn0: 9.35 },
    { id: "8psk89", name: "DVB-S2 8PSK 8/9", family: "dvbs2", bits: 3, rate: 8 / 9, esn0: 10.69 },
    { id: "8psk910", name: "DVB-S2 8PSK 9/10", family: "dvbs2", bits: 3, rate: 9 / 10, esn0: 10.98 },
    { id: "16apsk23", name: "DVB-S2 16APSK 2/3", family: "dvbs2", bits: 4, rate: 2 / 3, esn0: 8.97 },
    { id: "16apsk34", name: "DVB-S2 16APSK 3/4", family: "dvbs2", bits: 4, rate: 3 / 4, esn0: 10.21 },
    { id: "16apsk45", name: "DVB-S2 16APSK 4/5", family: "dvbs2", bits: 4, rate: 4 / 5, esn0: 11.03 },
    { id: "16apsk56", name: "DVB-S2 16APSK 5/6", family: "dvbs2", bits: 4, rate: 5 / 6, esn0: 11.61 },
    { id: "16apsk89", name: "DVB-S2 16APSK 8/9", family: "dvbs2", bits: 4, rate: 8 / 9, esn0: 12.89 },
    { id: "16apsk910", name: "DVB-S2 16APSK 9/10", family: "dvbs2", bits: 4, rate: 9 / 10, esn0: 13.13 },
    { id: "32apsk34", name: "DVB-S2 32APSK 3/4", family: "dvbs2", bits: 5, rate: 3 / 4, esn0: 12.73 },
    { id: "32apsk45", name: "DVB-S2 32APSK 4/5", family: "dvbs2", bits: 5, rate: 4 / 5, esn0: 13.64 },
    { id: "32apsk56", name: "DVB-S2 32APSK 5/6", family: "dvbs2", bits: 5, rate: 5 / 6, esn0: 14.28 },
    { id: "32apsk89", name: "DVB-S2 32APSK 8/9", family: "dvbs2", bits: 5, rate: 8 / 9, esn0: 15.69 },
    { id: "32apsk910", name: "DVB-S2 32APSK 9/10", family: "dvbs2", bits: 5, rate: 9 / 10, esn0: 16.05 }
  ];
  function modcodById(id) {
    for (var i = 0; i < MODCODS.length; i++) if (MODCODS[i].id === id) return MODCODS[i];
    return MODCODS[0];
  }
  function modcodSpectralEff(m) {
    if (!m || m.family === "manual") return null;
    return m.bits * m.rate;
  }
  /* Required Eb/N0 including implementation loss. */
  function modcodReqEbn0(m, implDb) {
    implDb = implDb || 0;
    if (!m || m.family === "manual") return null;
    if (m.family === "uncoded") return m.ebn0 + implDb;
    var eta = m.bits * m.rate;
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
    if (gmstRad) {
      var cg = Math.cos(gmstRad), sg = Math.sin(gmstRad);
      return [cg * x + sg * y, -sg * x + cg * y, z];
    }
    return [x, y, z];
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
    var az = Math.atan2(dot(rho, east), dot(rho, north)) * R2D;
    if (az < 0) az += 360;
    return { el: el, az: az, range: range };
  }

  return {
    RE: RE, GEO_H: GEO_H, MU: MU, C_KM: C_KM, C_M: C_M, K_B: K_B, K_DB: K_DB,
    D2R: D2R, R2D: R2D,
    fsplDb: fsplDb,
    slantRangeKm: slantRangeKm,
    geoLook: geoLook,
    leoLook: leoLook,
    centralAngleFromEl: centralAngleFromEl,
    footprintCentralAngle: footprintCentralAngle,
    orbitalPeriodS: orbitalPeriodS,
    dopplerHz: dopplerHz,
    pointingLossGaussDb: pointingLossGaussDb,
    besselJ: besselJ,
    lambdaP: lambdaP,
    apertureFieldDb: apertureFieldDb,
    taperEfficiency: taperEfficiency,
    dishGainDbi: dishGainDbi,
    apertureMetrics: apertureMetrics,
    apertureHpbwRad: apertureHpbwRad,
    aperturePointingLossDb: aperturePointingLossDb,
    ulaFactor: ulaFactor,
    ulaHpbwBroadsideRad: ulaHpbwBroadsideRad,
    planarArrayFactor: planarArrayFactor,
    planarScanLossDb: planarScanLossDb,
    rainCoeffs: rainCoeffs,
    specificRainDbPerKm: specificRainDbPerKm,
    rainHeightKm: rainHeightKm,
    rainAttenP618: rainAttenP618,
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
    lookFromSite: lookFromSite
  };
});
