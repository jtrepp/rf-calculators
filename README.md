# RF calculators

Interactive browser calculators and simulators for satellite communications, antennas, and antenna pointing. Built with Grok.

**Live site:** https://jtrepp.github.io/rf-calculators/

## Repository

- Canonical repository: Cursor Origin, https://cursor.com/codebase/jt-repp/rf-calculators (clone: https://origin.cursor.com/jt-repp/rf-calculators.git).
- GitHub, https://github.com/jtrepp/rf-calculators, is a mirror kept for public visibility and GitHub Pages hosting. Push changes to Origin, not to GitHub.

## Tools

- [Satellite downlink budget](https://jtrepp.github.io/rf-calculators/link-budget.html) — geometry, free-space loss, gaseous and rain attenuation, MODCOD thresholds, optional bent-pipe C/N0, and a 3D Earth view.
- [Antenna patterns](https://jtrepp.github.io/rf-calculators/antenna-pattern.html) — circular-aperture and phased-array patterns, including a planar array, polar and 3D views, gain versus frequency, and pointing loss.
- [Pointing error budget](https://jtrepp.github.io/rf-calculators/pointing-error-budget.html)
- [3D antenna pointing simulator](https://jtrepp.github.io/rf-calculators/pointing-sim.html)
- Also: Doppler shift, G/T and noise, pointing calibration, measurement uncertainty, satellite pass planning, and a requirements matrix.

Each page lists its equations, assumptions, and references. All calculations use public formulas and illustrative example values. The site is static: open `index.html` in a browser, or serve this folder with `python3 -m http.server`.

## New in this revision

- Shared math in `js/rf-math.js`, covered by `node tests/run-tests.mjs`.
- Link budget geometry from station coordinates, approximate gaseous attenuation, ITU-R P.618 rain fade, public DVB-S2 thresholds, and margin and rain-availability charts.
- Rain height from the official ITU-R P.839-4 map. P.618 slant-path rain is limited to 55 GHz; P.838 specific attenuation is documented through 1000 GHz. Rain lowers G/T through sky noise, separately from rain path loss. LEO Doppler includes Earth rotation.
- 3D Earth view on the link budget, pass planner, and Doppler pages, with orbit track, elevation-mask cone, slant range, and a time scrubber. The link-budget globe also draws the equivalent-aperture −3 dB beam and boresight from the gain and frequency inputs. A day/night terminator is drawn on the shared globe. A 2D view is shown when WebGL is unavailable.
- Landing globe, dark mode, a persisted **Key takeaways** toggle (plain-language summaries), shareable URL state, and copy buttons.
- Equations on the updated calculator pages are typeset with vendored KaTeX.
- Unit selectors on the calculator pages convert frequency, length, power, and ratios for display. Calculations stay in the original units, and older shared links keep those defaults.

## Tests

```bash
node tests/run-tests.mjs
```

Origin CI (origin.ci.ts) and GitHub Actions both run the same command on push and pull request.

## Libraries

The 3D views use [three.js](https://threejs.org/), bundled under the MIT license (`vendor/LICENSE-three.txt`). Equations use [KaTeX](https://katex.org/), vendored under `vendor/katex/` with its license and fonts. No network access is required at runtime.
