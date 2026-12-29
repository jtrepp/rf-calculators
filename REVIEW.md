# RF Calculators: state-of-the-art review

Reviewed 2026-12-29 against commit a1d6d72 ("Publish RF calculators"). Scope: engineering correctness of every calculator, and design/UX against the best public RF and space-modeling tools. Findings are ranked by impact within each part. The "Plan" column says what this upgrade does about each finding.

The site today is a set of ten static pages in a clean "engineering notes" style (serif body, ruled tables, SVG figures). The math that is there is mostly right: free-space loss (ITU-R P.525 form), the spherical-Earth slant-range formula, the circular-aperture pattern Lambda_(p+1)(u) for the (1-r^2)^p taper, taper efficiency (2p+1)/(p+1)^2, the uniform linear array factor, the pass planner's circular-orbit look angles with Earth rotation, and the LEO Doppler geometry all check out against the cited textbooks. The gaps are in what is missing, in how the site explains itself, and in how it looks and behaves on a phone.

## Part A. Engineering correctness

| Rank | Finding | Where | Plan |
|---|---|---|---|
| A1 | Rain and gaseous losses are fixed, user-typed allowances, although ITU-R P.618 and P.676 are cited. The margin-vs-elevation plot holds them constant, so the low-elevation end is optimistic (the caption says so). | link-budget.html | Add a computed mode: gaseous attenuation from a P.676-style zenith attenuation vs frequency (approximate, stated as such) scaled by 1/sin(elevation), and rain attenuation from the P.618 procedure with user rain rate R0.01 and station height/latitude, with the elevation and frequency dependence. Plot margin vs elevation with the real elevation dependence, and rain fade vs availability (0.001% to 5%). |
| A2 | Slant range and elevation come only from a typed elevation angle. There is no ground-station latitude/longitude to GEO longitude calculation, and no LEO position to look angles on the link budget page. | link-budget.html | Add a geometry panel: station lat/lon and GEO satellite longitude give elevation, azimuth and range (standard GEO look-angle formulas); LEO altitude plus central angle gives elevation and range. Feed the result into the budget and the 3D Earth view. |
| A3 | Required Eb/N0 is typed in directly. There is no modulation and coding choice, so a reader cannot see where the threshold comes from, and there is no implementation loss. | link-budget.html | Add a MODCOD selector with public ideal thresholds (Shannon-limit references plus uncoded BPSK/QPSK, and DVB-S2 QPSK/8PSK/16APSK/32APSK thresholds from the public ETSI EN 302 307 table), spectral efficiency, and an implementation-loss input. Keep manual entry. |
| A4 | No uplink/downlink combination, no transponder view, no HPA output backoff. EIRP is computed from port power with no backoff or feeder loss. | link-budget.html | Add optional output backoff and feeder loss on EIRP, and an optional bent-pipe end-to-end C/N0 = 1/(1/C/N0_up + 1/C/N0_down). |
| A5 | Boltzmann's constant is an editable input cell. Changing it silently changes every result. | link-budget.html | Make it a displayed constant (-228.6 dBW/K/Hz). |
| A6 | Invalid input (blank, zero power, elevation 0 or > 90) silently leaves the previous results on screen, so stale numbers look current. Other pages do the same. | most pages | Inline validation with a message next to the field, and mark results as stale or invalid. |
| A7 | Polarization mismatch is a fixed dB. There is no way to compute it from axial ratios or tilt angle. | link-budget.html | Add a small polarization-mismatch helper: linear tilt angle loss -20 log cos(dphi); circular from axial ratios. |
| A8 | G/T page models rain only as extra path attenuation added to sky noise; fine, but the link to the link budget's rain term is manual. | gt-noise.html | Link the computed rain attenuation into the G/T rain curve where practical; otherwise document. |
| A9 | Phased array is a 1-D linear array. Real electronically steered terminals are planar arrays; scan loss and beam broadening in two planes, and the projected-aperture cos(theta) directivity loss, are not shown. | antenna-pattern.html | Add a planar (rectangular lattice) array pattern with steering in azimuth and elevation, scan loss from element pattern plus projected aperture, shown in the 3D/polar view. |
| A10 | Pointing loss uses the Gaussian-beam approximation 12 (delta/theta_3dB)^2. Correct near boresight; it diverges from the true Airy pattern beyond about half a beamwidth. | pointing-error-budget.html, pointing-sim.html | Keep it, state the range of validity, and show the true circular-aperture loss next to it in the pointing-error visual. |
| A11 | LEO Doppler uses a non-rotating Earth (documented). Earth rotation changes Doppler by a few percent. | doppler.html | Document only, or add Earth-rotation correction if cheap. |
| A12 | No unit tests and no CI, so a regression in any formula would go unnoticed. | repo | Shared math module with unit tests against textbook values, run by GitHub Actions. |

Reference checks used: ITU-R P.525-4 (free-space attenuation, 32.45 with f in MHz and d in km; 32.44 is the common rounded form), ITU-R P.618 (rain attenuation), ITU-R P.676 (gaseous attenuation), Pratt, Bostian and Allnutt, Satellite Communications; Balanis, Antenna Theory; Pozar, Microwave Engineering; Maral and Bousquet; ETSI EN 302 307-1 (DVB-S2).

## Part B. Design and UX

Inspiration, from public screenshots and documentation only: Ansys STK (3D scenario globe, orbit tracks, access windows, timeline scrubber), MATLAB satelliteScenario and Antenna Toolbox viewers, Ansys HFSS 3D far-field patterns, CesiumJS globe visuals, and public satellite-tracking maps. The goal is that clarity and polish, made more approachable for non-specialists. No proprietary assets, names, code, or affiliation; nothing should read as derived from any commercial planning product.

| Rank | Finding | Plan |
|---|---|---|
| B1 | The landing page is a list of links. There is no visual hook, and nothing tells a PM or recruiter what the tools do in plain English. | Striking landing hero: live 3D globe with a LEO constellation, ground stations, and a steerable beam; one-line plain-English description per tool; an "Explain like I'm a PM" toggle that swaps in plain-language explanations while full engineering depth stays one click away. |
| B2 | No 3D Earth view tied to the link budget. The pointing simulator has an Earth view of one pass, but the link budget geometry is numbers only. | 3D Earth view on the link budget: ground station, GEO or LEO satellite, slant-range line, elevation angle arc, coverage footprint, live-linked to inputs. |
| B3 | Antenna patterns are 2-D cuts only. No polar or 3D pattern, no visual of beam offset from pointing error. | Animated 3D/polar radiation pattern for the circular aperture and a steered planar array, updating with diameter, frequency and scan angle; main lobe, -3 dB beamwidth, sidelobes, scan loss; pointing-error visual with beam offset and resulting loss. |
| B4 | Pass playback exists in the pointing simulator, but the pass planner has no timeline scrubber. | Time scrubber on the pass planner and the Earth view, with play/pause and speed. |
| B5 | Shareable state: most pages read URL hash values but never write them, and the link budget does neither. There is no "copy link" or "copy results". | Write state to the URL as inputs change, add "Copy link" and "Copy results" buttons. |
| B6 | Mobile: tables with five columns and 960-wide SVG figures are hard to read on a phone; no horizontal scroll handling was found. | Responsive layout: tables stack or scroll inside their own container, figures scale, controls are touch sized, hero works on phone. |
| B7 | No dark mode, and no reduced-motion handling. | Dark mode following prefers-color-scheme with a toggle; animations respect prefers-reduced-motion. |
| B8 | Equations are HTML entities, readable but not typeset. | Typeset equations with KaTeX (vendored, no runtime network needed), keep sources cited. |
| B9 | Accessibility: inputs have aria-labels, but figures are mouse-hover only, and focus styles are minimal. | Keyboard access for scrubbers and plots, visible focus, sufficient contrast in both themes. |
| B10 | Performance: pages are light, but the 12 MB Doppler video and a 572 KB three.js bundle load eagerly where used. | Lazy-load the video (preload none / poster), keep three.js only on pages that need it, keep hero animation paused when offscreen or hidden. |
| B11 | Unit switching is absent (GHz, km, MHz fixed). | Add unit selectors where they help (frequency GHz/MHz, distance km/mi) without changing stored math. |
| B12 | Footer says "Page last revised October 2026" although the site was published in December 2026. | Update dates. |

## Build order

1. Shared, tested math module (A12) and the link-budget correctness fixes (A1-A7).
2. Landing hero, PM toggle, theme, and responsive shell (B1, B6, B7).
3. 3D Earth view linked to the link budget, with scrubber (B2, B4).
4. Antenna 3D/polar patterns, planar array, pointing-error visual (B3, A9, A10).
5. Charts: margin vs elevation, rain fade vs availability, gain vs frequency.
6. Share links, copy results, KaTeX, validation (B5, B8, A6).
7. Tests in GitHub Actions, README.
