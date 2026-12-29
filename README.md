# RF calculators

Interactive browser calculators and simulators for satellite communications, antennas, and antenna pointing. Built with Grok.

**Live site:** https://jtrepp.github.io/rf-calculators/

- [Satellite downlink budget](https://jtrepp.github.io/rf-calculators/link-budget.html)
- [Antenna patterns, gain, and beamwidth](https://jtrepp.github.io/rf-calculators/antenna-pattern.html)
- [Pointing error budget](https://jtrepp.github.io/rf-calculators/pointing-error-budget.html)
- [3D antenna pointing simulator](https://jtrepp.github.io/rf-calculators/pointing-sim.html)
- Other tools: Doppler shift, G/T and noise, pointing calibration, measurement uncertainty, satellite passes, and requirements verification.

Each page lists its equations, assumptions, and references. All calculations use public formulas and illustrative example values. The site is static: open `index.html` in a browser, or serve this folder with `python3 -m http.server`.

The 3D simulator uses [three.js](https://threejs.org/), which is bundled under the MIT license (`vendor/LICENSE-three.txt`).
