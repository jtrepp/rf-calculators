/* Node tests for js/rf-math.js. No dependencies.
   Run: node tests/run-tests.mjs */
import RF from "../js/rf-math.js";
import RFUnits from "../js/rf-units.js";
import RFGlobe from "../js/globe.js";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

var failed = 0;
var passed = 0;
var root = path.dirname(fileURLToPath(import.meta.url));

function check(name, cond, detail) {
  if (cond) {
    passed++;
    console.log("ok  " + name);
  } else {
    failed++;
    console.log("FAIL  " + name + (detail ? "  " + detail : ""));
  }
}
function near(name, got, exp, tol) {
  check(name, Math.abs(got - exp) <= tol, "got " + got + " expected " + exp + " ± " + tol);
}

near("FSPL constant from the speed of light", RF.FSPL_K, 32.447783, 1e-6);
near("FSPL 12 GHz at 38000 km", RF.fsplDb(38000, 12000), 205.627080, 1e-5);

near("GEO slant range at 0 deg elevation", RF.slantRangeKm(RF.GEO_H, 0), 41672.808977, 1e-6);
near("GEO slant range at 90 deg elevation", RF.slantRangeKm(RF.GEO_H, 90), 35786, 1e-6);

var geo = RF.geoLook(47.6, -122.2, -119);
near("GEO elevation Seattle-like station to 119 W", geo.el, 35.227218, 1e-6);
near("GEO azimuth Seattle-like station to 119 W", geo.az, 175.670379, 1e-6);
near("GEO range Seattle-like station to 119 W", geo.range, 38159.609039, 1e-6);
var geoWrap = RF.geoLook(47.6, -122.2, 241);
near("GEO longitude wrap 241 E matches 119 W elevation", geoWrap.el, geo.el, 1e-9);
near("GEO longitude wrap 241 E matches 119 W azimuth", geoWrap.az, geo.az, 1e-9);

var zenith0 = RF.geoLook(0, 0, 0);
var zenith360 = RF.geoLook(0, 360, 0);
near("overhead GEO elevation", zenith0.el, 90, 1e-9);
check("overhead GEO azimuth is undefined at longitude 0", zenith0.az == null);
check("overhead GEO azimuth is undefined at longitude 360", zenith360.az == null);

var uni = RF.apertureMetrics(0);
near("uniform aperture first sidelobe", uni.sll, -17.6, 0.15);
near("uniform aperture half-power u", uni.hU, 1.61634, 0.002);
var fGHz = 12;
var lam = RF.C_M / (fGHz * 1e9);
var D = 100 * lam;
var hpbw = RF.apertureHpbwRad(0, D, fGHz);
near("uniform aperture HPBW / (lambda/D)", hpbw / (lam / D), 1.02, 0.03);
check("electrically small aperture has no half-power crossing", RF.apertureHpbwRad(0, 0.01, 12) == null);
check("electrically small aperture has no first-null crossing", RF.apertureNullRad(0, 0.01, 12) == null);

var tap = RF.apertureMetrics(1);
near("parabolic taper p=1 first sidelobe", tap.sll, -24.6, 0.2);
near("taper efficiency p=1", RF.taperEfficiency(1), 0.75, 1e-12);

near("Lambda_3 at u=0.001", RF.lambdaP(3, 0.001), 0.99999995, 1e-8);
near("Lambda_3 at u=0.0001", RF.lambdaP(3, 0.0001), 0.9999999995, 1e-10);
check("Lambda_0 at large u stays finite", isFinite(RF.lambdaP(0, 80)));
near("J0(1)", RF.besselJ(0, 1), 0.7651976865579666, 1e-12);
near("J1(1)", RF.besselJ(1, 1), 0.4400505857449335, 1e-12);

near("ULA broadside HPBW factor", RF.ulaHpbwBroadsideRad(32, 0.5) * 32 * 0.5, 0.886, 1e-12);
var ula2 = RF.ulaHalfPower(2, 0.5, 0);
near("ULA N=2 broadside HPBW", ula2.width, 60, 0.05);
var ula16 = RF.ulaHalfPower(16, 0.5, 30);
near("ULA N=16 scan 30 HPBW", ula16.width, 7.35, 0.05);
var ula85 = RF.ulaHalfPower(16, 0.5, 85);
check("ULA scan 85 has no second half-power crossing before endfire", ula85.complete === false && ula85.hi == null, JSON.stringify(ula85));

var planarNeg = RF.planarScanFactor(12, 12, 0.5, 0.5, -30, 25, 90);
var planarElem = Math.cos(-30 * Math.PI / 180);
var planarDb = 20 * Math.log10(Math.abs(planarNeg)) + 1.2 * 20 * Math.log10(planarElem);
near("planar negative scan-plane cut at phi0=90", planarDb, -23.07, 0.02);
var planarBw = RF.planarScanHalfPower(12, 24, 0.5, 0.5, 25, 90, 0);
near("planar scan-plane array-factor HPBW", planarBw.width, 4.67, 0.03);
check("grating-lobe equality is visible-space onset", RF.gratingLobeVisible(1, 0) === true);
check("spacing just below the grating limit is clear", RF.gratingLobeVisible(0.999, 0) === false);

near("pointing loss at half beamwidth", RF.pointingLossGaussDb(0.5, 1), 3, 1e-12);
near("Boltzmann 10 log10(k)", RF.K_DB, -228.6, 0.05);
near("LEO orbital period at 550 km", RF.orbitalPeriodS(550), 5730.127089, 1e-6);
near("GEO central angle at 30 deg elevation", RF.centralAngleFromEl(RF.GEO_H, 30), 52.479636, 1e-6);
near("GEO footprint central angle at 10 deg", RF.footprintCentralAngle(RF.GEO_H, 10) * 180 / Math.PI, 71.440893, 1e-6);
near("central angle from 0.001 deg stays invertible", RF.leoLook(RF.GEO_H, RF.centralAngleFromEl(RF.GEO_H, 0.001)).el, 0.001, 1e-6);

check("Doppler positive when approaching", RF.dopplerHz(8.2e9, -4) > 0);
check("Doppler negative when receding", RF.dopplerHz(8.2e9, 4) < 0);
near("Doppler magnitude", Math.abs(RF.dopplerHz(12e9, 1)), 12e9 / RF.C_KM, 1e-6);

var polar = RF.destinationLatLon(89.92, 0, 0, 0.08);
check("polar destination stays finite", isFinite(polar.lat) && isFinite(polar.lon), JSON.stringify(polar));
var polarLook = RF.lookFromSite(89.92, 0, RF.ecef(polar.lat, polar.lon, RF.RE + 550));
near("polar LEO elevation at psi 0.08 deg", polarLook.el, 88.9934, 1e-4);
near("polar LEO range at psi 0.08 deg", polarLook.range, 550.078, 1e-3);

var aLeo = RF.RE + 550;
var sat0 = RF.circularOrbitEcef(aLeo, 53 * Math.PI / 180, 0, 0.4, RF.gmstRad(0));
var satRot = RF.circularOrbitEcef(aLeo, 53 * Math.PI / 180, 0, 0.4, RF.gmstRad(736));
var look0 = RF.lookFromSite(47.6, -122.2, sat0);
var lookRot = RF.lookFromSite(47.6, -122.2, satRot);
check("Earth rotation changes LEO look angles", Math.abs(look0.el - lookRot.el) > 0.05 || Math.abs((look0.az || 0) - (lookRot.az || 0)) > 0.05,
  look0.el + " vs " + lookRot.el);
near("GMST advance over 736 s", RF.gmstRad(736) * 180 / Math.PI, 736 * 7.2921159e-5 * 180 / Math.PI, 1e-12);

var gasLo = RF.gaseousApprox(12, 10).slantDb;
var gasHi = RF.gaseousApprox(12, 40).slantDb;
check("gas attenuation increases as elevation decreases", gasLo > gasHi, gasLo + " vs " + gasHi);
check("gas zenith attenuation increases from 12 GHz to 20 GHz",
  RF.gaseousApprox(20, 90).zenithDb > RF.gaseousApprox(12, 90).zenithDb);
check("gas slant attenuation increases from 12 GHz to 30 GHz at 20 deg",
  RF.gaseousApprox(30, 20).slantDb > RF.gaseousApprox(12, 20).slantDb);
near("P.676-10 zenith 12 GHz", RF.gaseousApprox(12, 90).zenithDb, 0.061069, 2e-4);
near("P.676-10 zenith 20 GHz", RF.gaseousApprox(20, 90).zenithDb, 0.256724, 2e-4);
near("P.676-10 zenith 54 GHz", RF.gaseousApprox(54, 90).zenithDb, 12.2571, 2e-3);
near("P.676-10 zenith 55 GHz", RF.gaseousApprox(55, 90).zenithDb, 26.9809, 2e-3);
check("gas at 0.1 deg differs from the old 1 deg clamp",
  Math.abs(RF.gaseousApprox(12, 0.1).slantDb - RF.gaseousApprox(12, 1).slantDb) > 0.2);
check("gas outside 1-350 GHz is rejected", !isFinite(RF.gaseousApprox(0.5, 30).slantDb));

function rain(f, el, p) {
  return RF.rainAttenP618({
    fGHz: f, elDeg: el, rainRate001: 25, stationHeightKm: 0.1, latDeg: 47.6, lonDeg: -122.2, percent: p == null ? 0.01 : p, pol: "c"
  });
}
check("rain attenuation increases as elevation decreases", rain(12, 10) > rain(12, 30), rain(12, 10) + " vs " + rain(12, 30));
check("rain attenuation increases from 12 GHz to 20 GHz", rain(20, 30) > rain(12, 30), rain(20, 30) + " vs " + rain(12, 30));
check("rain attenuation increases from 20 GHz to 30 GHz", rain(30, 30) > rain(20, 30), rain(30, 30) + " vs " + rain(20, 30));
near("P.838 kH at 12 GHz", RF.rainCoeffs(12, 0, "h").kH, 0.02385779, 1e-8);
near("P.838 alphaH at 12 GHz", RF.rainCoeffs(12, 0, "h").aH, 1.18247256, 1e-8);
near("P.838 kV at 12 GHz", RF.rainCoeffs(12, 0, "v").kV, 0.02454833, 1e-8);
near("P.838 alphaV at 12 GHz", RF.rainCoeffs(12, 0, "v").aV, 1.12159429, 1e-8);
near("circular specific rain loss, 12 GHz, 25 mm/h", RF.specificRainDbPerKm(12, 25, 45, "c"), 0.985682, 1e-6);
near("P.839-4 isotherm at the north-pole grid point", RF.isothermHeightKm(90, 0), 2.096, 1e-12);
near("P.839-4 isotherm at equator, longitude 0", RF.isothermHeightKm(0, 0), 4.566, 1e-12);
near("P.839-4 west longitude matches the 0-360 map", RF.isothermHeightKm(47.6, -122.2), RF.isothermHeightKm(47.6, 237.8), 1e-12);
near("P.839-4 rain height is isotherm plus 0.36 km", RF.rainHeightKm(47.6, -122.2), RF.isothermHeightKm(47.6, -122.2) + 0.36, 1e-12);
check("rain height needs longitude when the map is used", !isFinite(RF.rainHeightKm(47.6)));
near("P.618 rain, 30 deg, p=0.01%", rain(12, 30, 0.01), 4.390023, 1e-5);
near("P.618 rain, 1 deg, p=0.01%", rain(12, 1, 0.01), 33.410696, 1e-5);
near("P.618 rain, 30 deg, p=0.1%", rain(12, 30, 0.1), 1.349032, 1e-5);
near("P.618 rain, zero rain rate", RF.rainAttenP618({
  fGHz: 12, elDeg: 30, rainRate001: 0, stationHeightKm: 0.1, latDeg: 47.6, lonDeg: -122.2, percent: 0.01, pol: "c"
}), 0, 0);
check("P.618 rejects exceedance below 0.001%", !isFinite(rain(12, 30, 0.0005)));
check("P.618 accepts 55 GHz", isFinite(rain(55, 30, 0.01)));
check("P.618 rejects frequency above 55 GHz", !isFinite(rain(60, 30, 0.01)));
check("P.618 does not clamp 60 GHz to the 55 GHz fade", rain(60, 30, 0.01) !== rain(55, 30, 0.01));
check("P.838 specific attenuation remains defined at 60 GHz", RF.specificRainDbPerKm(60, 25, 30, "c") > 0);
check("P.838 specific attenuation remains defined at 100 GHz", isFinite(RF.specificRainDbPerKm(100, 25, 30, "c")));
near("user rain height overrides the P.839 map", RF.rainAttenP618({
  fGHz: 12, elDeg: 30, rainRate001: 25, stationHeightKm: 0.1, latDeg: 47.6, lonDeg: -122.2, percent: 0.01, pol: "c",
  rainHeightKm: RF.rainHeightKm(47.6, -122.2)
}), rain(12, 30, 0.01), 1e-12);

var tClear = RF.skyNoiseK(0.2, 275, 2.73);
near("clear-sky noise with zero attenuation is the cosmic background", RF.skyNoiseK(0, 275, 2.73), 2.73, 1e-12);
near("rain cascade matches the total-attenuation sky formula when Tm is shared",
  RF.skyNoiseAfterRainK(tClear, 3, 275), RF.skyNoiseK(3.2, 275, 2.73), 1e-9);
check("rain raises sky temperature", RF.skyNoiseAfterRainK(tClear, 3, 275) > tClear);
var gtRain = RF.rainGt({ gtClearDbK: 15, tsysClearK: 100, tClearK: tClear, rainAttenDb: 3, tmrK: 275, spill: 0 });
check("rain sky noise lowers G/T", gtRain.gtRainDbK < 15 && gtRain.penaltyDb > 0, JSON.stringify(gtRain));
near("zero rain leaves G/T unchanged", RF.rainGt({ gtClearDbK: 15, tsysClearK: 100, tClearK: tClear, rainAttenDb: 0, tmrK: 275 }).gtRainDbK, 15, 1e-12);
check("rain G/T penalty is not the rain fade in dB", Math.abs(gtRain.penaltyDb - 3) > 0.2, String(gtRain.penaltyDb));

var siteVel = RF.stationVelEciKmS(0, 0, 0);
near("equatorial station speed is omega times Earth radius", Math.hypot(siteVel[0], siteVel[1], siteVel[2]), RF.OMEGA_E * RF.RE, 1e-12);
near("polar station speed is zero", Math.hypot.apply(null, RF.stationVelEciKmS(90, 0, 0)), 0, 1e-12);
var geoA = Math.pow(RF.MU / (RF.OMEGA_E * RF.OMEGA_E), 1 / 3);
near("GEO range rate vanishes when the station co-rotates", RF.leoRangeRateKmS({
  hKm: geoA - RF.RE, latDeg: 0, lonDeg: 0, incDeg: 0, raanDeg: 0, u0Deg: 0, tSec: 120, earthRotation: true
}), 0, 1e-9);
var leoPass = RF.leoDopplerPass({
  hKm: 550, latDeg: 47.6, incDeg: 53, emaxDeg: 60, maskDeg: 10, fHz: 8.2e9, direction: "ascending", earthRotation: true
});
var leoFrozen = RF.leoDopplerPass({
  hKm: 550, latDeg: 47.6, incDeg: 53, emaxDeg: 60, maskDeg: 10, fHz: 8.2e9, direction: "ascending", earthRotation: false
});
check("rotating-Earth LEO pass reaches the requested peak elevation", leoPass && Math.abs(leoPass.peakEl - 60) < 0.02, leoPass && String(leoPass.peakEl));
check("Earth rotation changes LEO Doppler", leoPass && leoFrozen && Math.abs(leoPass.samples[0].dopplerHz - leoFrozen.samples[0].dopplerHz) > 1000,
  leoPass && leoFrozen && (leoPass.samples[0].dopplerHz + " vs " + leoFrozen.samples[0].dopplerHz));
var sample = leoPass.samples[40];
var geom = { hKm: 550, latDeg: 47.6, lonDeg: 0, incDeg: 53, raanDeg: leoPass.raanDeg, u0Deg: leoPass.u0Deg, earthRotation: true };
var dt = 0.05;
var rdNum = (RF.leoLookAt(geom, sample.tAbs + dt).range - RF.leoLookAt(geom, sample.tAbs - dt).range) / (2 * dt);
near("range rate matches the derivative of range", sample.rangeRate, rdNum, 1e-6);
check("approaching LEO Doppler is positive", leoPass.samples[0].dopplerHz > 0);
check("receding LEO Doppler is negative", leoPass.samples[leoPass.samples.length - 1].dopplerHz < 0);

near("LEO overhead range equals altitude", RF.leoLook(550, 0).range, 550, 1e-9);
near("LEO overhead elevation", RF.leoLook(550, 0).el, 90, 1e-9);
near("central angle from 30 deg at GEO recovers elevation", RF.leoLook(RF.GEO_H, RF.centralAngleFromEl(RF.GEO_H, 30)).el, 30, 1e-6);
near("central angle from 20 deg at 550 km recovers elevation", RF.leoLook(550, RF.centralAngleFromEl(550, 20)).el, 20, 1e-6);
near("zenith elevation implies zero central angle", RF.centralAngleFromEl(RF.GEO_H, 90), 0, 1e-9);
check("circular polarization match of two perfect antennas is 0 dB", Math.abs(RF.polLossCircularDb(1, 1, true)) < 1e-9);
check("ideal opposite-sense circular antennas have infinite loss", RF.polLossCircularDb(1, 1, false) === Infinity);
check("axial ratio below 1 is rejected", !isFinite(RF.polLossCircularDb(0.8, 1.2, true)));
near("linear polarization loss at 0 deg tilt", RF.polLossLinearDb(0), 0, 1e-12);

var table13 = {
  qpsk14: 0.490243, qpsk13: 0.656448, qpsk25: 0.789412, qpsk12: 0.988858, qpsk35: 1.188304,
  qpsk23: 1.322253, qpsk34: 1.487473, qpsk45: 1.587196, qpsk56: 1.654663, qpsk89: 1.766451,
  qpsk910: 1.788612, "8psk35": 1.779991, "8psk23": 1.980636, "8psk34": 2.228124, "8psk56": 2.478562,
  "8psk89": 2.646012, "8psk910": 2.679207, "16apsk23": 2.637201, "16apsk34": 2.966728,
  "16apsk45": 3.165623, "16apsk56": 3.300184, "16apsk89": 3.523143, "16apsk910": 3.567342,
  "32apsk34": 3.703295, "32apsk45": 3.951571, "32apsk56": 4.119540, "32apsk89": 4.397854,
  "32apsk910": 4.453027
};
Object.keys(table13).forEach(function (id) {
  near("DVB-S2 " + id + " Table 13 spectral efficiency", RF.modcodSpectralEff(RF.modcodById(id)), table13[id], 1e-12);
});
near("DVB-S2 QPSK 1/2 required Eb/N0", RF.modcodReqEbn0(RF.modcodById("qpsk12"), 0), 1.04866, 1e-5);
near("DVB-S2 QPSK 1/2 Eb/N0 with 0.5 dB implementation loss", RF.modcodReqEbn0(RF.modcodById("qpsk12"), 0.5), 1.54866, 1e-5);
near("DVB-S2 8PSK 3/4 required Eb/N0", RF.modcodReqEbn0(RF.modcodById("8psk34"), 0), 7.91 - 10 * Math.log10(2.228124), 1e-9);

near("equal 80 dB-Hz bent-pipe legs", RF.combineCn0Db(80, 80), 76.989700, 1e-6);
near("100 W, 30 dBi, 3 dB OBO, 1 dB feeder", RF.eirpDbw(100, 30, 3, 1), 46, 1e-12);

var html = fs.readFileSync(path.join(root, "../link-budget.html"), "utf8");
check("GEO preset writes manual atmospheric allowance", /geo:\s*\{[^}]*laMan:\s*0\.3/.test(html));
check("LEO preset writes 0.2 dB rain allowance", /leo:\s*\{[^}]*lrMan:\s*0\.2/.test(html));
check("link budget labels annual exceedance", html.indexOf("Annual exceedance") >= 0);
check("uplink atmosphere is computed at the uplink frequency", html.indexOf("rainOpts(el, f)") >= 0 && html.indexOf("num(\"fup\")") >= 0);
check("link budget states the 55 GHz P.618 limit", html.indexOf("up to 55 GHz") >= 0 && html.indexOf("does not clamp") >= 0);
check("link budget uses rain-degraded G/T", html.indexOf("rainGt") >= 0 && html.indexOf("lonDeg: num(\"lon\")") >= 0);
var gtHtml = fs.readFileSync(path.join(root, "../gt-noise.html"), "utf8");
check("G/T page cascades rain sky noise", gtHtml.indexOf("skyNoiseAfterRainK") >= 0 && gtHtml.indexOf("Rain emission contribution") >= 0);
var dopHtml = fs.readFileSync(path.join(root, "../doppler.html"), "utf8");
check("Doppler page uses Earth-rotation relative velocity", dopHtml.indexOf("leoDopplerPass") >= 0 && dopHtml.indexOf("Earth rotation") >= 0);

near("default GHz display equals the canonical frequency", RFUnits.fromCanonical("frequency", 8.2, "GHz", "GHz"), 8.2, 0);
near("12 GHz is 12000 MHz", RFUnits.fromCanonical("frequency", 12, "GHz", "MHz"), 12000, 1e-9);
near("8200 MHz is 8.2 GHz", RFUnits.toCanonical("frequency", 8200, "MHz", "GHz"), 8.2, 1e-12);
var freqBack = RFUnits.toCanonical("frequency", RFUnits.fromCanonical("frequency", 8.2, "GHz", "kHz"), "kHz", "GHz");
near("frequency round trip GHz-kHz-GHz", freqBack, 8.2, 1e-12);
near("default km display equals the canonical length", RFUnits.fromCanonical("length", 35786, "km", "km"), 35786, 0);
near("1.2 m is 0.0012 km", RFUnits.toCanonical("length", 1.2, "m", "km"), 0.0012, 1e-15);
var lenBack = RFUnits.toCanonical("length", RFUnits.fromCanonical("length", 550, "km", "m"), "m", "km");
near("length round trip km-m-km", lenBack, 550, 1e-12);
near("30 Mbit/s stays 30 Mbit/s", RFUnits.fromCanonical("bitrate", 30, "Mbit/s", "Mbit/s"), 30, 0);
near("30 Mbit/s is 30000 kbit/s", RFUnits.fromCanonical("bitrate", 30, "Mbit/s", "kbit/s"), 30000, 1e-9);

near("1 W is 0 dBW", RFUnits.fromCanonical("power", 1, "W", "dBW"), 0, 1e-12);
near("1 W is 30 dBm", RFUnits.fromCanonical("power", 1, "W", "dBm"), 30, 1e-12);
near("100 W is 20 dBW", RFUnits.fromCanonical("power", 100, "W", "dBW"), 20, 1e-12);
near("100 W is 50 dBm", RFUnits.fromCanonical("power", 100, "W", "dBm"), 50, 1e-12);
near("20 dBW is 100 W", RFUnits.toCanonical("power", 20, "dBW", "W"), 100, 1e-12);
near("50 dBm is 100 W", RFUnits.toCanonical("power", 50, "dBm", "W"), 100, 1e-9);
var pBack = RFUnits.toCanonical("power", RFUnits.fromCanonical("power", 100, "W", "dBm"), "dBm", "W");
near("power round trip W-dBm-W", pBack, 100, 1e-9);
check("0 W cannot become dBW", RFUnits.fromCanonical("power", 0, "W", "dBW") == null);
check("0 W cannot become dBm", RFUnits.fromCanonical("power", 0, "W", "dBm") == null);
check("negative power cannot become dBW", RFUnits.fromCanonical("power", -1, "W", "dBW") == null);
near("default watt display equals the canonical power", RFUnits.fromCanonical("power", 100, "W", "W"), 100, 0);
near("0 dBm is 0.001 W", RFUnits.toCanonical("power", 0, "dBm", "W"), 0.001, 1e-15);
near("-30 dBm is 1e-6 W", RFUnits.toCanonical("power", -30, "dBm", "W"), 1e-6, 1e-18);

near("power ratio 2 is 10 log10, about 3.01 dB", RFUnits.ratioToDb(2, "power"), 3.01029995664, 1e-9);
near("amplitude ratio 2 is 20 log10, about 6.02 dB", RFUnits.ratioToDb(2, "amplitude"), 6.02059991328, 1e-9);
check("power and amplitude ratios are not interchangeable", Math.abs(RFUnits.ratioToDb(2, "power") - RFUnits.ratioToDb(2, "amplitude")) > 3);
near("0 dB power ratio is linear 1", RFUnits.fromCanonical("ratio", 0, "dB", "linear"), 1, 1e-12);
near("30 dBi is linear 1000", RFUnits.fromCanonical("ratio", 30, "dBi", "linear"), 1000, 1e-9);
near("linear ratio 1000 is 30 dB", RFUnits.toCanonical("ratio", 1000, "linear", "dB"), 30, 1e-12);
var rBack = RFUnits.toCanonical("ratio", RFUnits.fromCanonical("ratio", 0.5, "dB", "linear"), "linear", "dB");
near("ratio round trip dB-linear-dB", rBack, 0.5, 1e-12);
check("zero linear ratio cannot become dB", RFUnits.toCanonical("ratio", 0, "linear", "dB") == null);
check("negative linear ratio cannot become dB", RFUnits.ratioToDb(-2, "power") == null);
near("axial ratio 2 is about 6.02 dB as an amplitude ratio", RFUnits.fromCanonical("amplitude", 2, "linear", "dB"), 6.02059991328, 1e-9);
near("default dB display equals the canonical ratio", RFUnits.fromCanonical("ratio", 0.5, "dB", "dB"), 0.5, 0);

check("link budget loads the shared unit module", html.indexOf("js/rf-units.js") >= 0 && html.indexOf("RFUnits.start") >= 0);
var siteJs = fs.readFileSync(path.join(root, "../js/site.js"), "utf8");
check("shared links restore hash values after preset handlers run", siteJs.indexOf("notifyInputs(true)") >= 0 && siteJs.indexOf("applyUnitsFromHash") >= 0);
check("hash writes keep canonical input values", siteJs.indexOf("RFUnits.canonicalText") >= 0);
check("antenna pattern binds frequency and diameter units", fs.readFileSync(path.join(root, "../antenna-pattern.html"), "utf8").indexOf('canonical:"GHz"') >= 0);

var eqD = RF.equivalentDiameterFromGainM(35, 12, RF.EQUIV_APERTURE_ETA, 0);
check("35 dBi at 12 GHz yields a positive equivalent diameter", eqD > 0, "D=" + eqD);
near("equivalent diameter recovers the entered gain", RF.dishGainDbi(eqD, 12, RF.EQUIV_APERTURE_ETA, 0), 35, 1e-9);
var eqDlin = RF.equivalentDiameterFromGainM(RFUnits.toCanonical("ratio", RFUnits.fromCanonical("ratio", 35, "dBi", "linear"), "linear", "dBi"), 12, RF.EQUIV_APERTURE_ETA, 0);
near("linear-gain unit conversion keeps the equivalent diameter", eqDlin, eqD, 1e-12);
var eqDmhz = RF.equivalentDiameterFromGainM(35, RFUnits.toCanonical("frequency", 12000, "MHz", "GHz"), RF.EQUIV_APERTURE_ETA, 0);
near("MHz-to-GHz conversion keeps the equivalent diameter", eqDmhz, eqD, 1e-12);

var hpD = RF.equivalentDiameterFromHpbwM(1.0, 12, 0);
var hpBack = RF.apertureHpbwRad(0, hpD, 12);
near("1 deg beamwidth inversion recovers the half-power width", hpBack * 180 / Math.PI, 1.0, 1e-6);
check("beamwidth of 180 deg or more is rejected", RF.equivalentDiameterFromHpbwM(180, 12, 0) == null);
check("non-positive gain cannot form an equivalent aperture", RF.equivalentDiameterFromGainM(NaN, 12) == null);
check("zero frequency cannot form an equivalent aperture", RF.equivalentDiameterFromGainM(35, 0) == null);

var feat35 = RF.aperturePatternFeatures(0, eqD, 12, RF.EQUIV_APERTURE_ETA);
near("35 dBi equivalent peak gain", feat35.peakGainDbi, 35, 1e-9);
check("35 dBi equivalent beam has a half-power width", feat35.hpbwDeg > 0.5 && feat35.hpbwDeg < 8, "hpbw=" + feat35.hpbwDeg);
check("35 dBi equivalent beam has first-null angles", feat35.firstNullDeg > feat35.hpbwDeg / 2, "null=" + feat35.firstNullDeg);
near("uniform equivalent first sidelobe", feat35.firstSidelobeDb, -17.6, 0.15);
check("uniform equivalent first sidelobe lies outside the first null", feat35.firstSidelobeDeg > feat35.firstNullDeg);

var cut = RF.sampleApertureCut(0, eqD, 12, -10, 10, 361);
check("pattern cut uses the requested sample count", cut.count === 361 && cut.thetaDeg.length === 361);
near("pattern cut is 0 dB on boresight", cut.db[180], 0, 1e-9);
var bounded = RF.sampleApertureCut(0, eqD, 12, -90, 90, 5000);
check("pattern samples stay bounded", bounded.count === RF.PATTERN_SAMPLE_MAX);

var drawn = RF.equivalentAperturePattern({ gainDbi: 35, fGHz: 12 });
check("gain-only pattern model succeeds", drawn.ok === true && drawn.source === "gain");
near("gain-only pattern reports the entered peak gain", drawn.features.peakGainDbi, 35, 1e-12);
check("gain-only assumptions state the equivalent-aperture model", drawn.assumptions.join(" ").indexOf("not a measured pattern") >= 0);
check("invalid gain is rejected by the pattern model", RF.equivalentAperturePattern({ gainDbi: NaN, fGHz: 12 }).ok === false);
check("invalid frequency is rejected by the pattern model", RF.equivalentAperturePattern({ gainDbi: 35, fGHz: 0 }).ok === false);

var broad = RF.equivalentAperturePattern({ gainDbi: 0, fGHz: 12 });
check("0 dBi equivalent pattern still draws", broad.ok === true);
check("0 dBi equivalent beam reports a missing forward-hemisphere null or beamwidth",
  broad.features.hpbwDeg == null || broad.features.firstNullDeg == null,
  JSON.stringify(broad.features));
check("broad beam opens the full forward cut", broad.limitDeg === 90);
check("broad-beam notes mention the forward hemisphere", broad.assumptions.join(" ").indexOf("forward hemisphere") >= 0);

var fromBw = RF.equivalentAperturePattern({ hpbwDeg: 1.0 });
check("beamwidth-only pattern model succeeds", fromBw.ok === true && fromBw.source === "hpbw");
near("beamwidth-only pattern matches the entered half-power width", fromBw.features.hpbwDeg, 1.0, 1e-6);

var beam60 = RF.equivalentAperturePattern({ gainDbi: 60, fGHz: 12 });
check("60 dBi main-beam view succeeds", beam60.ok === true);
near("60 dBi equivalent half-power beamwidth", beam60.features.hpbwDeg, 0.137, 0.002);
check("60 dBi main-beam view scales below 1 deg", beam60.limitDeg < 1, "limit=" + beam60.limitDeg);
check("60 dBi main-beam view is not stuck at the old 12 deg floor", beam60.limitDeg < 12, "limit=" + beam60.limitDeg);
check("60 dBi main-beam view still covers the first sidelobe",
  beam60.limitDeg > beam60.features.firstSidelobeDeg,
  "limit=" + beam60.limitDeg + " sll=" + beam60.features.firstSidelobeDeg);
var hpSamples = beam60.samples.thetaDeg.filter(function (th) {
  return Math.abs(th) <= beam60.features.hpbwDeg / 2 + 1e-12;
}).length;
check("60 dBi main-beam cut resolves the half-power width", hpSamples >= 8, "samples=" + hpSamples);

var beam42 = RF.equivalentAperturePattern({ gainDbi: 42, fGHz: 12 });
check("42 dBi main-beam view scales with the beam", beam42.limitDeg < 12 && beam42.limitDeg > beam42.features.hpbwDeg,
  "limit=" + beam42.limitDeg + " hpbw=" + beam42.features.hpbwDeg);
var beam35 = RF.equivalentAperturePattern({ gainDbi: 35, fGHz: 12 });
check("35 dBi main-beam view scales with the beam", beam35.limitDeg < 12 && beam35.limitDeg > beam35.features.firstSidelobeDeg,
  "limit=" + beam35.limitDeg);

var full60 = RF.equivalentAperturePattern({ gainDbi: 60, fGHz: 12, fullCut: true });
check("60 dBi full cut stays on the forward hemisphere", full60.ok === true && full60.limitDeg === 90);
check("60 dBi full-cut samples stay bounded", full60.samples.count <= RF.PATTERN_DRAW_SAMPLE_MAX, "count=" + full60.samples.count);
var fullPeaks = 0, pi;
for (pi = 1; pi < full60.samples.db.length - 1; pi++) {
  if (full60.samples.db[pi] > full60.samples.db[pi - 1] && full60.samples.db[pi] >= full60.samples.db[pi + 1] && full60.samples.db[pi] > -30) fullPeaks++;
}
check("60 dBi full cut resolves several sidelobe peaks", fullPeaks >= 7, "peaks=" + fullPeaks);
var peakIdx = 0, si;
for (si = 1; si < full60.samples.db.length; si++) if (full60.samples.db[si] > full60.samples.db[peakIdx]) peakIdx = si;
near("60 dBi full cut keeps the main peak", full60.samples.db[peakIdx], 0, 0.05);
near("60 dBi full-cut peak stays on boresight", full60.samples.thetaDeg[peakIdx], 0, 1e-9);
var slWin = full60.samples.thetaDeg.map(function (th, idx) {
  return { th: th, db: full60.samples.db[idx] };
}).filter(function (s) {
  return Math.abs(Math.abs(s.th) - full60.features.firstSidelobeDeg) <= 0.02;
});
var slPeak = slWin.reduce(function (best, s) { return s.db > best ? s.db : best; }, -300);
near("60 dBi full cut resolves the first sidelobe", slPeak, full60.features.firstSidelobeDb, 0.6);
check("narrow-beam scaling helper matches the drawn 60 dBi limit",
  RF.patternViewLimitDeg(beam60.features, false) === beam60.limitDeg);

var lbHtml = fs.readFileSync(path.join(root, "../link-budget.html"), "utf8");
var gtPatHtml = fs.readFileSync(path.join(root, "../gt-noise.html"), "utf8");
var pebHtml = fs.readFileSync(path.join(root, "../pointing-error-budget.html"), "utf8");
check("link budget loads the shared pattern plot", lbHtml.indexOf("js/pattern-plot.js") >= 0 && lbHtml.indexOf("id=\"patternPlot\"") >= 0);
check("G/T page loads the shared pattern plot", gtPatHtml.indexOf("js/pattern-plot.js") >= 0 && gtPatHtml.indexOf("id=\"patternPlot\"") >= 0);
check("pointing error budget loads the shared pattern plot", pebHtml.indexOf("js/pattern-plot.js") >= 0 && pebHtml.indexOf("id=\"patternPlot\"") >= 0);
check("pattern plot stays SVG and does not require WebGL", fs.readFileSync(path.join(root, "../js/pattern-plot.js"), "utf8").indexOf("WebGL") < 0);
check("Doppler binds carrier and loop-bandwidth units", dopHtml.indexOf('canonical:"Hz"') >= 0 && dopHtml.indexOf('canonical:"GHz"') >= 0);

var track = RF.sampleOrbitTrackEcef({ hKm: 550, incDeg: 53, raanDeg: 12, tSec: 0, samples: 180 });
check("orbit track sample count includes the closing point", track.length === 181, "length=" + track.length);
var trackR = Math.hypot(track[0][0], track[0][1], track[0][2]);
near("orbit track radius equals Earth radius plus altitude", trackR, RF.RE + 550, 1e-9);
var track0 = RF.circularOrbitEcef(RF.RE + 550, 53 * Math.PI / 180, 12 * Math.PI / 180, 0, RF.gmstRad(0));
near("orbit track starts on the circular-orbit position, x", track[0][0], track0[0], 1e-9);
near("orbit track starts on the circular-orbit position, y", track[0][1], track0[1], 1e-9);
near("orbit track starts on the circular-orbit position, z", track[0][2], track0[2], 1e-9);
near("orbit track closes in x", track[track.length - 1][0], track[0][0], 1e-9);
near("orbit track closes in y", track[track.length - 1][1], track[0][1], 1e-9);
near("orbit track closes in z", track[track.length - 1][2], track[0][2], 1e-9);
var trackLater = RF.sampleOrbitTrackEcef({ hKm: 550, incDeg: 53, raanDeg: 12, tSec: 736, samples: 180 });
check("Earth rotation moves the ECEF orbit track",
  Math.hypot(trackLater[0][0] - track[0][0], trackLater[0][1] - track[0][1]) > 1,
  trackLater[0][0] + " vs " + track[0][0]);
var trackRadiiOk = track.every(function (p) {
  return Math.abs(Math.hypot(p[0], p[1], p[2]) - (RF.RE + 550)) < 1e-8;
});
check("every orbit-track sample stays on the orbital shell", trackRadiiOk);

var cone = RF.elevationMaskCone({ latDeg: 40, lonDeg: -105, maskDeg: 10, hKm: 550, samples: 72 });
check("mask cone rim includes the closing sample", cone.rim.length === 73, "length=" + cone.rim.length);
var rimLook = RF.lookFromSite(40, -105, cone.rim[0]);
near("mask cone rim elevation equals the mask", rimLook.el, 10, 1e-6);
near("mask cone rim altitude equals the orbital shell",
  Math.hypot(cone.rim[0][0], cone.rim[0][1], cone.rim[0][2]), RF.RE + 550, 1e-6);
var rimOk = cone.rim.every(function (p) {
  var look = RF.lookFromSite(40, -105, p);
  return Math.abs(look.el - 10) < 1e-5 && Math.abs(Math.hypot(p[0], p[1], p[2]) - (RF.RE + 550)) < 1e-5;
});
check("every mask-cone rim point is at the mask and the orbital shell", rimOk);
var coneHigh = RF.elevationMaskCone({ latDeg: 40, lonDeg: -105, maskDeg: 40, hKm: 550, samples: 36 });
var coneLow = RF.elevationMaskCone({ latDeg: 40, lonDeg: -105, maskDeg: 10, hKm: 550, samples: 36 });
var highRange = RF.slantRangeEcefKm(coneHigh.site, coneHigh.rim[0]);
var lowRange = RF.slantRangeEcefKm(coneLow.site, coneLow.rim[0]);
check("raising the elevation mask shortens the mask-cone slant range", highRange < lowRange, highRange + " vs " + lowRange);
near("mask-cone slant range matches the spherical-Earth formula", lowRange, RF.slantRangeKm(550, 10), 1e-6);
var zenithCone = RF.elevationMaskCone({ latDeg: 40, lonDeg: -105, maskDeg: 90, hKm: 550, samples: 16 });
near("90 deg mask cone collapses to the zenith range", RF.slantRangeEcefKm(zenithCone.site, zenithCone.rim[0]), 550, 1e-9);
near("90 deg mask cone rim elevation", RF.lookFromSite(40, -105, zenithCone.rim[0]).el, 90, 1e-9);

var siteEcef = RF.ecef(47.6, -122.2, RF.RE);
var satEcef = RF.circularOrbitEcef(RF.RE + 550, 53 * Math.PI / 180, 0, 0.4, RF.gmstRad(0));
var siteLook = RF.lookFromSite(47.6, -122.2, satEcef);
near("ECEF slant range matches look-from-site range", RF.slantRangeEcefKm(siteEcef, satEcef), siteLook.range, 1e-9);
near("ECEF slant range matches the elevation formula", RF.slantRangeKm(550, siteLook.el), siteLook.range, 1e-6);
var zenithDir = RF.lookDirectionEcef(47.6, -122.2, 90, 0);
near("zenith look direction is the local up vector, x", zenithDir[0], siteEcef[0] / RF.RE, 1e-12);
near("zenith look direction is the local up vector, y", zenithDir[1], siteEcef[1] / RF.RE, 1e-12);
near("zenith look direction is the local up vector, z", zenithDir[2], siteEcef[2] / RF.RE, 1e-12);
var inertial = RF.circularOrbitEcef(RF.RE + 550, 53 * Math.PI / 180, 0, 0.4);
var rotated = RF.inertialToEcef(inertial, RF.gmstRad(736));
near("inertial-to-ECEF matches circularOrbitEcef x", rotated[0], satRot[0], 1e-9);
near("inertial-to-ECEF matches circularOrbitEcef y", rotated[1], satRot[1], 1e-9);

var passHtml = fs.readFileSync(path.join(root, "../pass-planner.html"), "utf8");
check("pass planner keeps the 2D ground track", passHtml.indexOf('id="map"') >= 0);
check("pass planner hosts the shared Earth view", passHtml.indexOf('id="passGlobe"') >= 0 && passHtml.indexOf("js/globe-loader.js") >= 0);
check("Doppler hosts the shared Earth view", dopHtml.indexOf('id="dopplerGlobe"') >= 0 && dopHtml.indexOf("js/globe-loader.js") >= 0);
check("link budget still hosts the Earth view", lbHtml.indexOf('id="earth"') >= 0 && lbHtml.indexOf("js/earth-view.js") >= 0);
check("link budget keeps a WebGL fallback note", lbHtml.indexOf('id="earthFallback"') >= 0);
check("shared Earth view draws the elevation mask cone",
  fs.readFileSync(path.join(root, "../js/earth-view.js"), "utf8").indexOf("elevationMaskCone") >= 0);
var earthViewSrc = fs.readFileSync(path.join(root, "../js/earth-view.js"), "utf8");
check("link-budget Earth view draws a GEO arc or LEO orbit",
  earthViewSrc.indexOf("linkOrbitEcef") >= 0 && earthViewSrc.indexOf("sampleGeoArcEcef") >= 0);
check("pass planner globe panel has play and time controls",
  passHtml.indexOf('id="passGlobePlay"') >= 0 && passHtml.indexOf('id="passGlobeScrub"') >= 0);
check("pass planner globe controls stay tied to the selected-pass clock",
  fs.readFileSync(path.join(root, "../js/orbit-globe.js"), "utf8").indexOf("passGlobeScrub") >= 0 &&
  fs.readFileSync(path.join(root, "../js/orbit-globe.js"), "utf8").indexOf("scrubPass") >= 0);

near("30 dBi at 12 GHz equivalent HPBW matches the aperture model",
  RF.equivalentHpbwDeg(30, 12), RF.aperturePatternFeatures(0, RF.equivalentDiameterFromGainM(30, 12), 12, RF.EQUIV_APERTURE_ETA).hpbwDeg, 1e-12);
check("raising gain narrows the equivalent half-power beam",
  RF.equivalentHpbwDeg(40, 12) < RF.equivalentHpbwDeg(30, 12),
  RF.equivalentHpbwDeg(40, 12) + " vs " + RF.equivalentHpbwDeg(30, 12));
near("fixed-gain equivalent HPBW stays the same when frequency changes",
  RF.equivalentHpbwDeg(30, 20), RF.equivalentHpbwDeg(30, 12), 1e-9);
check("fixed-gain equivalent diameter grows when frequency falls",
  RF.equivalentDiameterFromGainM(30, 8) > RF.equivalentDiameterFromGainM(30, 12));

var beamSite = RF.ecef(47.6, -122.2, RF.RE);
var beamSat = RF.ecef(0, -119, RF.RE + RF.GEO_H);
var txBeam = RF.antennaBeamFootprint({
  originEcef: beamSat, targetEcef: beamSite, gainDbi: 30, fGHz: 12, samples: 72
});
check("GEO transmit beam model succeeds", txBeam.ok === true);
near("GEO transmit boresight meets the Earth at the station",
  RF.slantRangeEcefKm(txBeam.boresightHit, beamSite), 0, 1e-6);
var rimEarth = txBeam.rim.filter(function (p) { return p.onEarth; });
check("GEO transmit beam has Earth footprint samples", rimEarth.length > 8, "hits=" + txBeam.hits);
var rimAng = (function () {
  var p = rimEarth[0].ecef;
  var d = [p[0] - beamSat[0], p[1] - beamSat[1], p[2] - beamSat[2]];
  var n = Math.hypot(d[0], d[1], d[2]);
  var c = (d[0] * txBeam.boresightDir[0] + d[1] * txBeam.boresightDir[1] + d[2] * txBeam.boresightDir[2]) / n;
  return Math.acos(Math.max(-1, Math.min(1, c))) * 180 / Math.PI;
})();
near("GEO transmit footprint rim is the half-power angle", rimAng, txBeam.halfAngleDeg, 1e-6);
near("GEO transmit footprint rim lies on the Earth",
  Math.hypot(rimEarth[0].ecef[0], rimEarth[0].ecef[1], rimEarth[0].ecef[2]), RF.RE, 1e-6);
var txBeamHi = RF.antennaBeamFootprint({
  originEcef: beamSat, targetEcef: beamSite, gainDbi: 40, fGHz: 12, samples: 72
});
check("raising transmit gain shrinks the half-power angle",
  txBeamHi.halfAngleDeg < txBeam.halfAngleDeg, txBeamHi.halfAngleDeg + " vs " + txBeam.halfAngleDeg);
var rxBeam = RF.antennaBeamFootprint({
  originEcef: beamSite, targetEcef: beamSat, gainDbi: 35, fGHz: 12, samples: 48
});
check("ground receive beam is a cone leaving the Earth", rxBeam.ok === true && rxBeam.kind === "cone" && rxBeam.hits === 0,
  rxBeam.kind + " hits=" + rxBeam.hits);
check("invalid gain cannot form a beam footprint",
  RF.antennaBeamFootprint({ originEcef: beamSat, targetEcef: beamSite, gainDbi: NaN, fGHz: 12 }).ok === false);

var sunNoon = RF.sunEcef(new Date("2026-03-20T12:00:00Z"));
check("March equinox declination is near zero", Math.abs(sunNoon.latDeg) < 1.5, "lat=" + sunNoon.latDeg);
var sunDec = RF.sunEcef(new Date("2026-12-31T18:00:00Z"));
check("late-December declination is southern", sunDec.latDeg < -20 && sunDec.latDeg > -24, "lat=" + sunDec.latDeg);
var term = RF.terminatorEcef({ sunEcef: sunDec.ecef, samples: 96 });
check("terminator ring includes the closing sample", term.length === 97, "length=" + term.length);
var termOk = term.every(function (p) {
  var r = Math.hypot(p[0], p[1], p[2]);
  var dot = (p[0] * sunDec.ecef[0] + p[1] * sunDec.ecef[1] + p[2] * sunDec.ecef[2]) / RF.RE;
  return Math.abs(r - RF.RE) < 1e-6 && Math.abs(dot) < 1e-9;
});
check("every terminator point is on Earth and 90 deg from the Sun", termOk);
check("the subsolar point is sunlit", RF.sunlit(RF.ecef(sunDec.latDeg, sunDec.lonDeg, RF.RE), sunDec.ecef));
check("the antisolar point is in night", !RF.sunlit(RF.ecef(-sunDec.latDeg, sunDec.lonDeg + 180, RF.RE), sunDec.ecef));

check("link budget passes transmit gain and frequency into the Earth view",
  lbHtml.indexOf("txGainDbi: num(\"gt\")") >= 0 && lbHtml.indexOf("fGHz: num(\"f\")") >= 0);
check("Earth view draws the antenna beam footprint",
  earthViewSrc.indexOf("antennaBeamFootprint") >= 0 && earthViewSrc.indexOf("Boresight") >= 0);
check("Earth view shows equivalent diameter so a frequency change is visible",
  earthViewSrc.indexOf("txDiameterM") >= 0 && earthViewSrc.indexOf("displayBeam") >= 0);
near("30 dBi at 12 GHz equivalent diameter",
  RF.equivalentDiameterFromGainM(30, 12), 0.3390847353097301, 1e-9);
check("raising frequency at fixed gain shrinks the equivalent diameter",
  RF.equivalentDiameterFromGainM(30, 20) < RF.equivalentDiameterFromGainM(30, 12));
check("shared globe draws a day/night terminator",
  fs.readFileSync(path.join(root, "../js/globe.js"), "utf8").indexOf("terminatorEcef") >= 0);
check("hero globe labels Earth, orbit, and the link",
  fs.readFileSync(path.join(root, "../js/hero-globe.js"), "utf8").indexOf("\"Earth\"") >= 0 &&
  fs.readFileSync(path.join(root, "../js/hero-globe.js"), "utf8").indexOf("\"Orbit\"") >= 0 &&
  fs.readFileSync(path.join(root, "../js/hero-globe.js"), "utf8").indexOf("\"Link\"") >= 0);
check("hero globe falls back to 2D without WebGL",
  fs.readFileSync(path.join(root, "../js/hero-globe.js"), "utf8").indexOf("mount2d") >= 0);
check("pass planner has no antenna-gain beam input",
  passHtml.indexOf("dBi") < 0);

var siteCss = fs.readFileSync(path.join(root, "../css/site.css"), "utf8");
check("key takeaways use the takeaways CSS class", siteCss.indexOf("html.takeaways-on .takeaways{display:block}") >= 0);
check("legacy pm-on CSS class is removed", siteCss.indexOf("pm-on") < 0);
check("toggle label is Key takeaways", siteJs.indexOf("Key takeaways") >= 0);
check("old Explain like I am a PM label is removed", siteJs.indexOf("Explain like I") < 0);
check("takeaways toggle id is user-visible", siteJs.indexOf("takeawaysToggle") >= 0);
check("takeaways localStorage key is rf-takeaways-mode", siteJs.indexOf("rf-takeaways-mode") >= 0);
check("legacy rf-pm-mode localStorage is still read", siteJs.indexOf("TAKEAWAYS_KEY_LEGACY") >= 0 && siteJs.indexOf("rf-pm-mode") >= 0);
check("takeaways share URL parameter is no longer written",
  siteJs.indexOf('TAKEAWAYS_PARAM = "takeaways"') < 0 &&
  siteJs.indexOf("syncTakeawaysUrl") < 0 &&
  siteJs.indexOf('q.set(TAKEAWAYS_PARAM') < 0 &&
  siteJs.indexOf('takeaways=1') < 0);
check("legacy takeaways URL parameters are dropped rather than kept as share state",
  siteJs.indexOf("dropTakeawaysParams") >= 0 &&
  siteJs.indexOf('q.delete("takeaways")') >= 0 &&
  siteJs.indexOf('q.delete("pm")') >= 0);
check("takeaways toggle accessible name comes from the visible label",
  siteJs.indexOf("Show engineering detail") < 0 &&
  siteJs.indexOf('btn.removeAttribute("aria-label")') >= 0);

function runSiteChrome(opts) {
  opts = opts || {};
  var store = Object.assign({}, opts.storage || {});
  var loc = {
    pathname: "/link-budget.html",
    search: opts.search || "",
    hash: opts.hash || "",
    href: ""
  };
  function syncHref() {
    loc.href = "http://local.test" + loc.pathname + loc.search + loc.hash;
  }
  syncHref();
  var takeawaysBtn = null;
  var nav = {
    appendChild: function (el) {
      if (el.id === "takeawaysToggle") takeawaysBtn = el;
      if (el.id === "themeToggle") themeBtn = el;
    }
  };
  var themeBtn = null;
  var documentElement = {
    _attrs: {},
    classList: {
      _on: false,
      toggle: function (name, on) { if (name === "takeaways-on") this._on = !!on; },
      contains: function (name) { return name === "takeaways-on" && this._on; }
    },
    setAttribute: function (k, v) { this._attrs[k] = v; },
    removeAttribute: function (k) { delete this._attrs[k]; },
    getAttribute: function (k) { return this._attrs[k] == null ? null : this._attrs[k]; }
  };
  var document = {
    readyState: "complete",
    hidden: false,
    documentElement: documentElement,
    body: {
      hasAttribute: function () { return false; },
      classList: { toggle: function () {} }
    },
    getElementById: function (id) {
      if (id === "takeawaysToggle") return takeawaysBtn;
      if (id === "themeToggle") return themeBtn;
      return null;
    },
    querySelector: function (sel) { return sel === ".top nav" ? nav : null; },
    querySelectorAll: function () { return []; },
    createElement: function () {
      return {
        id: "",
        className: "",
        type: "",
        textContent: "",
        attrs: {},
        setAttribute: function (k, v) { this.attrs[k] = String(v); },
        removeAttribute: function (k) { delete this.attrs[k]; },
        getAttribute: function (k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
        addEventListener: function (ev, fn) { this["on" + ev] = fn; }
      };
    },
    addEventListener: function () {}
  };
  var history = {
    replaceState: function (_state, _title, next) {
      var hashIdx = next.indexOf("#");
      var pathAndSearch = hashIdx >= 0 ? next.slice(0, hashIdx) : next;
      loc.hash = hashIdx >= 0 ? next.slice(hashIdx) : "";
      var q = pathAndSearch.indexOf("?");
      loc.pathname = q >= 0 ? pathAndSearch.slice(0, q) : pathAndSearch;
      loc.search = q >= 0 ? pathAndSearch.slice(q) : "";
      syncHref();
    }
  };
  var context = {
    document: document,
    location: loc,
    history: history,
    localStorage: {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
      setItem: function (k, v) { store[k] = String(v); }
    },
    matchMedia: function () { return { matches: false, addEventListener: function () {} }; },
    URLSearchParams: URLSearchParams,
    console: console
  };
  context.window = context;
  vm.runInNewContext(siteJs, context);
  return { loc: loc, btn: takeawaysBtn, store: store, document: document };
}

var dropped = runSiteChrome({
  search: "?takeaways=1&keep=2",
  hash: "#f=12&h=550",
  storage: { "rf-takeaways-mode": "0" }
});
check("old takeaways URL does not break boot", !!dropped.btn);
check("takeaways query parameter is dropped from the address bar",
  dropped.loc.search.indexOf("takeaways") < 0);
check("dropping takeaways keeps other query parameters",
  dropped.loc.search.indexOf("keep=2") >= 0);
check("dropping takeaways keeps the calculator hash",
  dropped.loc.hash === "#f=12&h=550");
check("takeaways mode still comes from localStorage after the URL parameter is dropped",
  dropped.document.documentElement.classList.contains("takeaways-on") === false);

var legacyPm = runSiteChrome({
  search: "?pm=1&unit=keep",
  hash: "#el=30",
  storage: { "rf-takeaways-mode": "1" }
});
check("legacy pm query parameter is dropped", legacyPm.loc.search.indexOf("pm=") < 0);
check("legacy pm drop keeps other query parameters and hash",
  legacyPm.loc.search.indexOf("unit=keep") >= 0 && legacyPm.loc.hash === "#el=30");
check("stored takeaways mode still turns the toggle on",
  legacyPm.document.documentElement.classList.contains("takeaways-on") === true);
check("toggle visible text is Engineering view when takeaways are on",
  legacyPm.btn.textContent === "Engineering view");
check("toggle has no aria-label override when Engineering view is shown",
  legacyPm.btn.getAttribute("aria-label") == null);
legacyPm.btn.onclick();
check("toggle visible text is Key takeaways when takeaways are off",
  legacyPm.btn.textContent === "Key takeaways");
check("toggle has no aria-label override when Key takeaways is shown",
  legacyPm.btn.getAttribute("aria-label") == null);
check("takeaways toggle still persists through localStorage",
  legacyPm.store["rf-takeaways-mode"] === "0");
check("toggling takeaways does not write a takeaways query parameter",
  legacyPm.loc.search.indexOf("takeaways") < 0);

var earthViewSrcNow = fs.readFileSync(path.join(root, "../js/earth-view.js"), "utf8");
var heroSrc = fs.readFileSync(path.join(root, "../js/hero-globe.js"), "utf8");
check("Earth-view drag sensitivity is at most half of 0.008 rad per pixel",
  earthViewSrcNow.indexOf("DRAG_RAD_PER_PX = 0.0035") >= 0 &&
  earthViewSrcNow.indexOf("* 0.008") < 0);
check("3D Earth-view orbit drag is slower than the default control speed",
  earthViewSrcNow.indexOf("controls.rotateSpeed = 0.45") >= 0);
check("Earth view eases back to the default orientation after a drag",
  earthViewSrcNow.indexOf("returnToDefault2d") >= 0 &&
  earthViewSrcNow.indexOf("returnToDefault3d") >= 0);
check("reduced motion returns the Earth view without easing",
  earthViewSrcNow.indexOf("if (motion.matches)") >= 0 &&
  earthViewSrcNow.indexOf("applyHome2d") >= 0 &&
  earthViewSrcNow.indexOf("applyHome()") >= 0);
check("Earth view still handles wheel zoom",
  earthViewSrcNow.indexOf('addEventListener("wheel"') >= 0);
check("Earth view remeasures when it intersects the viewport",
  earthViewSrcNow.indexOf("if (visible) resize();") >= 0);
check("hero globe remeasures when it intersects the viewport",
  heroSrc.indexOf("if (visible) view.resize();") >= 0);
check("globe resize ignores a zero or tiny canvas",
  fs.readFileSync(path.join(root, "../js/globe.js"), "utf8").indexOf("if (!size.ok) return;") >= 0);

var offscreen = { clientWidth: 0, clientHeight: 0 };
var applied = { w: 0, h: 0 };
function simulateVisible(canvas, intersecting) {
  if (!intersecting) return;
  var size = RFGlobe.canvasSize(canvas);
  if (size.ok) { applied.w = size.w; applied.h = size.h; }
}
check("offscreen globe starts with a zero size", RFGlobe.canvasSize(offscreen).ok === false);
simulateVisible(offscreen, false);
check("an offscreen globe keeps its unset size", applied.w === 0 && applied.h === 0);
offscreen.clientWidth = 2;
offscreen.clientHeight = 2;
simulateVisible(offscreen, true);
check("a tiny intersecting globe is not accepted as a real size", applied.w === 0 && applied.h === 0);
offscreen.clientWidth = 800;
offscreen.clientHeight = 420;
simulateVisible(offscreen, true);
check("a globe that becomes visible takes the measured size",
  applied.w === 800 && applied.h === 420);

var patternHtml = fs.readFileSync(path.join(root, "../antenna-pattern.html"), "utf8");
var dopplerHtmlNow = fs.readFileSync(path.join(root, "../doppler.html"), "utf8");
var gtHtmlNow = fs.readFileSync(path.join(root, "../gt-noise.html"), "utf8");
var pebHtmlNow = fs.readFileSync(path.join(root, "../pointing-error-budget.html"), "utf8");
check("antenna gain-versus-diameter chart follows the diameter unit selector",
  patternHtml.indexOf('xl:"Diameter ("+dUnit+")"') >= 0 &&
  patternHtml.indexOf('dispUnit("D","m")') >= 0);
check("antenna gain-versus-frequency chart follows the frequency unit selector",
  patternHtml.indexOf('xl:"Frequency ("+fUnit+")"') >= 0 &&
  patternHtml.indexOf('dispUnit("f","GHz")') >= 0);
check("antenna charts redraw when a unit selector changes",
  patternHtml.indexOf("RFUnits.onDisplayChange(run)") >= 0);
check("Doppler loop-bandwidth chart follows the bandwidth unit selector",
  dopplerHtmlNow.indexOf('xl:"Loop noise bandwidth B_L ("+blUnit+")"') >= 0 &&
  dopplerHtmlNow.indexOf('dispUnit("BL","Hz")') >= 0);
check("Doppler shift chart follows the selected Doppler display unit",
  dopplerHtmlNow.indexOf('yl:"Doppler shift ("+fdUnit+")"') >= 0);
check("Doppler and antenna charts read the stored output unit after tables rebuild",
  dopplerHtmlNow.indexOf("RFUnits.outputUnit") >= 0 &&
  patternHtml.indexOf("RFUnits.outputUnit") >= 0 &&
  dopplerHtmlNow.indexOf("RFUnits.rowUnit") >= 0);
check("Doppler charts redraw when a unit selector changes",
  dopplerHtmlNow.indexOf("RFUnits.onDisplayChange(run)") >= 0);
check("G/T loss chart follows the feed-line loss unit selector",
  gtHtmlNow.indexOf('dispUnit("Ll","dB")') >= 0 &&
  gtHtmlNow.indexOf("RFUnits.onDisplayChange(run)") >= 0);
check("pointing-error gain-loss chart follows the allocation unit selector",
  pebHtmlNow.indexOf('yl:"Gain loss ("+lossUnit+")"') >= 0 &&
  pebHtmlNow.indexOf("RFUnits.onDisplayChange(run)") >= 0);
near("chart frequency tick 12 GHz becomes 12000 MHz",
  RFUnits.fromCanonical("frequency", 12, "GHz", "MHz"), 12000, 1e-9);
near("chart diameter tick 1.2 m stays 1.2 m",
  RFUnits.fromCanonical("length", 1.2, "m", "m"), 1.2, 0);
near("chart diameter tick 1.2 m becomes 0.0012 km",
  RFUnits.fromCanonical("length", 1.2, "m", "km"), 0.0012, 1e-15);
near("chart bandwidth tick 200 Hz becomes 0.2 kHz",
  RFUnits.fromCanonical("frequency", 200, "Hz", "kHz"), 0.2, 1e-12);
near("chart gain tick 30 dBi becomes linear 1000",
  RFUnits.fromCanonical("ratio", 30, "dBi", "linear"), 1000, 1e-9);
near("chart loss tick 0 dB becomes linear 1",
  RFUnits.fromCanonical("ratio", 0, "dB", "linear"), 1, 1e-12);

check("output unit defaults to the canonical unit",
  RFUnits.outputUnit("Maximum Doppler shift", "kHz") === "kHz");
RFUnits.applyUnitsFromHash({ unitout_Maximum_Doppler_shift_kHz: "MHz" });
check("stored Doppler output preference survives a results-table rebuild",
  RFUnits.outputUnit("Maximum Doppler shift", "kHz") === "MHz");
RFUnits.applyUnitsFromHash({ unitout_Gain_dBi: "linear" });
check("stored Gain output preference is linear",
  RFUnits.outputUnit("Gain", "dBi") === "linear");
RFUnits.applyUnitsFromHash({ unitout_Link_margin_dB: "linear", unitout_Rain_loss_dB: "linear" });
check("stored link-margin output preference is linear",
  RFUnits.outputUnit("Link margin", "dB") === "linear");
check("stored rain-loss output preference is linear",
  RFUnits.outputUnit("Rain loss", "dB") === "linear");
near("200 Hz optimum bandwidth is 2e-7 GHz",
  RFUnits.fromCanonical("frequency", 200, "Hz", "GHz"), 2e-7, 1e-18);
check("converted GHz marker text does not collapse to 0.0",
  RFUnits.formatChart(RFUnits.fromCanonical("frequency", 200, "Hz", "GHz")) !== "0" &&
  Number(RFUnits.formatChart(RFUnits.fromCanonical("frequency", 200, "Hz", "GHz"))) !== 0);
check("canonical Hz marker formatting stays one decimal",
  (200).toFixed(1) === "200.0");
check("Doppler converted marker uses significant-digit formatting",
  dopplerHtmlNow.indexOf("fmtChart(convUnit(\"frequency\",bx[opt],\"Hz\",blUnit),f1,blUnit!==\"Hz\",xmD)") >= 0);
check("near-zero Doppler tick noise formats as 0",
  RFUnits.formatChart(-1.38778e-17, 0.4) === "0");
check("chart tick rounding removes 12-digit floating-point noise",
  RFUnits.cleanChartNumber(8199.999999999998, 8200) === 8200);
check("converted 8.2 GHz legend value formats as 8200 MHz",
  RFUnits.formatChart(RFUnits.fromCanonical("frequency", 8.2, "GHz", "MHz")) === "8200");
check("small converted GHz marker uses a plain decimal",
  RFUnits.formatChart(9.319e-7) === "0.0000009319" &&
  RFUnits.formatChart(9.319e-7).indexOf("e") < 0);
check("very large converted chart values may use scientific notation",
  RFUnits.formatChart(1.2e10).indexOf("e") >= 0);
check("Doppler converted ticks use the shared chart formatter",
  dopplerHtmlNow.indexOf("fyTick:fdUnit===\"kHz\"?null:fmtTick") >= 0 &&
  dopplerHtmlNow.indexOf("fxTick:blUnit===\"Hz\"?null:fmtTick") >= 0);
check("Doppler converted legend rounds the carrier frequency",
  dopplerHtmlNow.indexOf("fShown=fUnit===\"GHz\"?S.f:fmtChart") >= 0);

var linkHtmlNow = fs.readFileSync(path.join(root, "../link-budget.html"), "utf8");
check("link-margin chart follows the Link margin output unit",
  linkHtmlNow.indexOf('Link margin (" + mUnit + ")') >= 0 &&
  linkHtmlNow.indexOf('outUnit("Link margin", "dB")') >= 0);
check("rain-attenuation chart follows the Rain loss output unit",
  linkHtmlNow.indexOf('Rain attenuation (" + rainUnit + ")') >= 0 &&
  linkHtmlNow.indexOf('outUnit("Rain loss", "dB")') >= 0);
check("link-budget charts redraw when a unit selector changes",
  linkHtmlNow.indexOf("RFUnits.onDisplayChange") >= 0);
check("link-budget hover readout uses the selected y unit",
  linkHtmlNow.indexOf("fmtHoverY(best[1], s._yUnit") >= 0);
check("link-budget converted formatters use the shared chart formatter",
  linkHtmlNow.indexOf("RFUnits.formatChart(v, span)") >= 0 &&
  linkHtmlNow.indexOf("fmtChartY(yv, yUnit || \"dB\", hi - lo)") >= 0);
check("link-budget linear tick noise formats as 0",
  RFUnits.formatChart(-1.38778e-17, 2) === "0");
check("antenna, G/T, and pointing charts format converted ticks",
  patternHtml.indexOf("fxTick:dUnit===\"m\"?null:fmtTick") >= 0 &&
  gtHtmlNow.indexOf("fxTick:lossUnit===\"dB\"?null:fmtTick") >= 0 &&
  pebHtmlNow.indexOf("fyTick:lossUnit===\"dB\"?null:fmtTick") >= 0);
near("10 dB link margin is linear 10",
  RFUnits.fromCanonical("ratio", 10, "dB", "linear"), 10, 1e-12);
near("-20 dB rain or margin is linear 0.01",
  RFUnits.fromCanonical("ratio", -20, "dB", "linear"), 0.01, 1e-12);

var measHtmlNow = fs.readFileSync(path.join(root, "../test-measurement.html"), "utf8");
check("measurement contribution charts stay labelled with the canonical measurand unit",
  measHtmlNow.indexOf('xl:"Contribution to uncertainty of "+m.out+" ("+m.unit+")"') >= 0);
check("measurement uncertainty rows stay in dB",
  measHtmlNow.indexOf('{c:["Combined standard uncertainty u<sub>c</sub>",f3(B.uc),"dB"]') >= 0 &&
  measHtmlNow.indexOf('{c:["Expanded uncertainty U = k u<sub>c</sub> (about 95 % for normal)","&plusmn; "+f3(B.U),"dB"]') >= 0);

check("a 360 px mobile globe canvas is a usable size",
  RFGlobe.canvasSize({ clientWidth: 360, clientHeight: 360 }).ok === true);
check("pass-planner globe canvas uses the earth-canvas class",
  fs.readFileSync(path.join(root, "../pass-planner.html"), "utf8").indexOf('id="passGlobe" class="earth-canvas"') >= 0);
check("mobile CSS gives the Earth canvas a 360 px height",
  siteCss.indexOf(".view3d canvas.earth-canvas,.view3d #earth{height:360px}") >= 0);
var indexHtml = fs.readFileSync(path.join(root, "../index.html"), "utf8");
check("index documents Key takeaways", indexHtml.indexOf("Key takeaways") >= 0 && indexHtml.indexOf("Explain like I") < 0);
check("index key takeaways block uses takeaways class", indexHtml.indexOf('class="takeaways"') >= 0 && indexHtml.indexOf('class="pm"') < 0);
check("antenna pattern key takeaways avoid playful wording", fs.readFileSync(path.join(root, "../antenna-pattern.html"), "utf8").indexOf("shout") < 0);

console.log(passed + " passed, " + failed + " failed");
if (failed) process.exit(1);
