/* Node tests for js/rf-math.js. No dependencies.
   Run: node tests/run-tests.mjs */
import RF from "../js/rf-math.js";

var failed = 0;
var passed = 0;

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

/* FSPL: 20 log10(38000) + 20 log10(12000) + 32.44 = 205.619 dB, quoted as ~205.6 dB. */
near("FSPL 12 GHz at 38000 km", RF.fsplDb(38000, 12000), 205.6, 0.05);

/* GEO slant range, spherical Earth Re = 6371 km, altitude 35786 km.
   Horizon range sqrt((Re+h)^2 - Re^2) = 41672.8 km. The often-quoted 41679 km
   uses the equatorial radius 6378 km; both are within the ~ tolerance below. */
near("GEO slant range at 0 deg elevation", RF.slantRangeKm(RF.GEO_H, 0), 41679, 10);
near("GEO slant range at 90 deg elevation", RF.slantRangeKm(RF.GEO_H, 90), 35786, 1e-6);

/* GEO elevation, hand calculation.
   Station 47.6 N, 122.2 W; satellite 119 W. East longitude is negative west.
   dLon = -119 - (-122.2) = 3.2 deg.
   cos(psi) = cos(47.6 deg) * cos(3.2 deg) = 0.673251
   psi = 47.682 deg
   Re = 6371 km, Rs = 6371 + 35786 = 42157 km, Re/Rs = 0.151149
   elevation = atan2(cos(psi) - Re/Rs, sin(psi))
             = atan2(0.522102, 0.739414) = 35.227 deg.
   Expected value used below: 35.23 deg. */
var geo = RF.geoLook(47.6, -122.2, -119);
near("GEO elevation Seattle-like station to 119 W", geo.el, 35.23, 0.05);
check("GEO azimuth is southward for a station north of the equator", geo.az > 150 && geo.az < 200, "az " + geo.az);
check("GEO range is between zenith and horizon ranges", geo.range > 35786 && geo.range < 42000, "range " + geo.range);

/* Uniform circular aperture: first sidelobe of the Airy pattern is -17.6 dB.
   HPBW rule of thumb is 1.02 lambda/D radians for a large aperture. */
var uni = RF.apertureMetrics(0);
near("uniform aperture first sidelobe", uni.sll, -17.6, 0.15);
var fGHz = 12;
var lam = RF.C_M / (fGHz * 1e9);
var D = 100 * lam;
var hpbw = RF.apertureHpbwRad(0, D, fGHz);
near("uniform aperture HPBW / (lambda/D)", hpbw / (lam / D), 1.02, 0.03);

/* Parabolic taper p = 1: first sidelobe about -24.6 dB; taper efficiency 0.75. */
var tap = RF.apertureMetrics(1);
near("parabolic taper p=1 first sidelobe", tap.sll, -24.6, 0.2);
near("taper efficiency p=1", RF.taperEfficiency(1), 0.75, 1e-12);

/* Uniform linear array, broadside HPBW ~ 0.886 lambda/(N d). */
near("ULA broadside HPBW factor", RF.ulaHpbwBroadsideRad(32, 0.5) * 32 * 0.5, 0.886, 1e-12);

/* Gaussian pointing loss: 12 (delta/theta)^2 = 3 dB when delta = theta/2. */
near("pointing loss at half beamwidth", RF.pointingLossGaussDb(0.5, 1), 3, 1e-12);

/* Boltzmann constant. */
near("Boltzmann 10 log10(k)", RF.K_DB, -228.6, 0.05);

/* LEO period at 550 km, mu = 398600.4418, Re = 6371 km. */
near("LEO orbital period at 550 km", RF.orbitalPeriodS(550), 5730, 5);

/* Doppler sign: approaching (negative range rate) raises the received frequency. */
check("Doppler positive when approaching", RF.dopplerHz(8.2e9, -4) > 0);
check("Doppler negative when receding", RF.dopplerHz(8.2e9, 4) < 0);
near("Doppler magnitude", Math.abs(RF.dopplerHz(12e9, 1)), 12e9 / RF.C_KM, 1e-6);

/* Rain and gas: attenuation rises as elevation falls, and rises from Ku into Ka.
   The 22 GHz water-vapour line means gaseous zenith attenuation need not rise
   from 20 GHz to 30 GHz; rain attenuation does, and that is checked separately. */
var gasLo = RF.gaseousApprox(12, 10).slantDb;
var gasHi = RF.gaseousApprox(12, 40).slantDb;
check("gas attenuation increases as elevation decreases", gasLo > gasHi, gasLo + " vs " + gasHi);
check("gas zenith attenuation increases from 12 GHz to 20 GHz",
  RF.gaseousApprox(20, 90).zenithDb > RF.gaseousApprox(12, 90).zenithDb);
check("gas slant attenuation increases from 12 GHz to 30 GHz at 20 deg",
  RF.gaseousApprox(30, 20).slantDb > RF.gaseousApprox(12, 20).slantDb);

function rain(f, el) {
  return RF.rainAttenP618({
    fGHz: f, elDeg: el, rainRate001: 25, stationHeightKm: 0.1, latDeg: 47.6, percent: 0.01, pol: "c"
  });
}
check("rain attenuation increases as elevation decreases", rain(12, 10) > rain(12, 30), rain(12, 10) + " vs " + rain(12, 30));
check("rain attenuation increases from 12 GHz to 20 GHz", rain(20, 30) > rain(12, 30), rain(20, 30) + " vs " + rain(12, 30));
check("rain attenuation increases from 20 GHz to 30 GHz", rain(30, 30) > rain(20, 30), rain(30, 30) + " vs " + rain(20, 30));
check("P.838 kH at 12 GHz matches the published table", Math.abs(RF.rainCoeffs(12, 0, "h").kH - 0.02386) < 2e-5);

/* A few supporting identities used by the pages. */
near("LEO overhead range equals altitude", RF.leoLook(550, 0).range, 550, 1e-9);
near("LEO overhead elevation", RF.leoLook(550, 0).el, 90, 1e-9);
near("central angle from 30 deg at GEO recovers elevation", RF.leoLook(RF.GEO_H, RF.centralAngleFromEl(RF.GEO_H, 30)).el, 30, 1e-6);
near("central angle from 20 deg at 550 km recovers elevation", RF.leoLook(550, RF.centralAngleFromEl(550, 20)).el, 20, 1e-6);
near("zenith elevation implies zero central angle", RF.centralAngleFromEl(RF.GEO_H, 90), 0, 1e-9);
check("circular polarization match of two perfect antennas is 0 dB", Math.abs(RF.polLossCircularDb(1, 1, true)) < 1e-9);
near("linear polarization loss at 0 deg tilt", RF.polLossLinearDb(0), 0, 1e-12);
near("DVB-S2 QPSK 1/2 required Eb/N0", RF.modcodReqEbn0(RF.modcodById("qpsk12"), 0), 1.0, 1e-9);

console.log(passed + " passed, " + failed + " failed");
if (failed) process.exit(1);
