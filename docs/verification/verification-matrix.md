# Independent Verification & Validation Matrix

**Initial baseline date:** 2026-11-27  
**Repository:** [Lukasper42/Symulator](https://github.com/Lukasper42/Symulator)  
**Initial baseline head:** `667951dd127863de6163cd21d8b30b9fa122f67a`  
**Latest audited pre-change head:** `269930fbb047bec64a059779b0a8d28919b48c45`  
**PR:** [#1 — open, unmerged](https://github.com/Lukasper42/Symulator/pull/1)  
**Scope:** independent evidence and traceability. This document does not certify the physical models or qualify an operational simulator.

## 1. Evidence terminology

| Class | Meaning | What it does not establish |
|---|---|---|
| **SV — software verification** | Contracts, ordering, deterministic behavior, invalid-input rejection, failure handling and regression behavior | Correctness of the physical assumptions |
| **AV — analytic verification** | Comparison with a separately derived closed-form solution, invariant or limiting case | Agreement with a real vehicle or environment |
| **SR — standards/reference comparison** | Comparison with a named standard, published table, authoritative algorithm or pinned dataset | Validation outside that source's scope and uncertainty |
| **MV — model validation** | Agreement with independent observed or accepted physical data over a declared operating envelope | Flight qualification by itself |
| **UQ — uncertainty characterization** | Quantified input/model uncertainty and its effect on outputs | Operational acceptability without acceptance criteria |
| **OQ — operational qualification** | System-level evidence against approved operational requirements and procedures | Certification unless the responsible authority grants it |

A passing unit test is SV, AV or SR evidence only as described by its actual oracle. It is not automatically MV, UQ or OQ evidence.

## 2. Current verification matrix

The paths below are present at the latest audited development head unless a dated subsection records an earlier baseline. Status describes the evidence actually exercised, not feature maturity.

| Area | Existing tests | Evidence present | Independent source / oracle | Evidence gap and current status |
|---|---|---|---|---|
| Deterministic kernel | `tests/simulation-core/deterministic-runtime.test.mjs` | SV: stable dependency ordering, event dispatch, immutable snapshots, repeat-run equality, cycle/missing-dependency rejection and transactional failure | Deterministic contract properties; no external physical reference is applicable | Good software-contract coverage. No formal state-space/property-based campaign or operational qualification. |
| Dormand–Prince 5(4), events and restart | `tests/numerical-integration/dormand-prince-54.test.mjs` | AV/SV: exponential analytic solution, harmonic oscillator convergence when tolerances tighten, rejected-step accounting, earliest event selection, direction filters and checkpoint compatibility | Closed-form ODE solutions used directly in tests | No independently sourced tableau/coefficient audit, measured global-order study over a documented step sequence, stiff-system validation, dense-output validation or broad event-tangency/multiple-crossing guarantee. |
| Time scales | `tests/foundation/time-scales.test.mjs` | SR/SV: IERS Bulletin C 72 metadata, 2016 leap-second boundary, UTC/TAI/TT conversions, bounded conversion failures and TDB round-trip | IERS Bulletin C 72 (2026-07-06); SOFA *Time Scale and Calendar Tools*, §4.3.4 for the simplified geocentric TDB series | The latest bulletin confirms UTC−TAI = −37 s from 2017-01-01 and no leap second at 2026-12-31. The historical transition table is not accompanied by a pinned source snapshot/checksum per transition. TDB round-trip is not an independent comparison against full SOFA/ERFA over 1980–2100; the declared 50 μs is a model uncertainty declaration, not a measured validation result. |
| Geodesy, EOP and Earth rotation | `tests/coordinate-systems/phase-2-reference-frames.test.mjs`, `tests/coordinate-systems/kinematic-transform.test.mjs` | SR/AV/SV: WGS 84 semi-major axis, geodetic/ECEF round-trip, ENU axis orientation, C04 parser layouts, interpolation/validity checks, one SOFA ERA00-labelled matrix case and kinematic transforms | NGA WGS 84 defining parameters; IERS Conventions (2010), Technical Note 36, Chapter 5; IERS EOP C04 20u24; IAU SOFA `iauEra00` | C04 parser fixtures are synthetic records, not a pinned official file/sample with checksum. The ERA fixture lacks a recorded SOFA release, official test-vector identifier and complete input-time provenance. The implemented CIRS→ITRS chain is not a full GCRS→ITRS transformation because Q/precession-nutation is absent; this limitation is documented. WGS 84 fixture provenance/version should be pinned. |
| Standard atmosphere | `tests/atmospheric-models/us-standard-atmosphere-1976.test.mjs` | Existing assertions are SV/self-consistency, not independent SR: boundary pressures duplicate the production layer bases and the geometric-altitude helper reads the production radius. | COESA (1976), *U.S. Standard Atmosphere, 1976*, Table 2, Table 4, §1.2.3 eqs. (15), (17)–(19), §1.3.1 eqs. (33a)–(33b), and Table I (geopotential altitude, metric units). | **Open V&V blocker, audited 2026-11-28:** the primary source specifies `r₀ = 6,356,766 m`, while production uses `6,356,660 m`; the boundary test is circular for this conversion. The primary Table I pressure values also show that production base pressures are rounded, with the largest relative discrepancy at 71 km; the test's blanket 0.01 Pa claim is not supported by the table's variable precision. In addition, the seven-layer formula is molecular-scale temperature `T_M`; the standard distinguishes kinetic temperature `T` from `T_M` between 80 and 86 km, while the API returns only `temperature`. Details and exact source rows are recorded in §2.1. Do not mark the COESA implementation independently reference-verified until the Flight Physics owner reconciles these items. |
| Gravity, propulsion and aerodynamics | `tests/orbital-mechanics/point-mass-gravity.test.mjs`, `tests/physics-models/rocket-performance.test.mjs`, `tests/physics-models/aerodynamic-lift.test.mjs` | AV/SV: inverse-square scaling and direction, ideal nozzle pressure correction, quadratic dynamic-pressure scaling, force direction, zero-relative-speed and invalid-boundary cases | Independently evaluated analytic equations and synthetic inputs | No pinned primary source record for every constant/fixture; no vehicle-specific thrust/ISP map, measured aerodynamic coefficient set, wind/weather dataset or uncertainty envelope. These are equation/contract checks, not vehicle-model validation. |
| Rigid-body flight and staging | `tests/flight-dynamics/six-dof-rocket-flight.test.mjs`, `tests/flight-dynamics/stage-separation.test.mjs`, `tests/flight-dynamics/vertical-rocket-flight.test.mjs` | AV/SV: free rigid-body rotation, thrust-frame transformation, moment sign, root-located terminal events, circular two-body orbit case and centre-of-mass momentum conservation at ideal separation | Analytic rigid-body/two-body/linear-momentum cases with synthetic vehicle inputs | No independent launch-vehicle flight trajectory, attitude history, engine transient or separation-test dataset. The 6-DOF burn model still assumes constant inertia; these tests do not validate variable-mass flight dynamics. |
| Vehicle mass properties and propellant tank | `tests/vehicle-models/mass-properties.test.mjs`, `tests/vehicle-models/cylindrical-propellant-tank.test.mjs`, `tests/vehicle-models/cylindrical-propellant-tank-state.test.mjs`, `tests/vehicle-models/rocket-mass-state.test.mjs` | AV/SV: parallel-axis aggregation, uniform-cylinder closed forms, constant-flow mass balance, depletion timing, axis orientation, finite-difference cross-check and malformed/forged-state rejection | Closed-form rigid-body geometry and constant-flow inventory equations | No measured fluid/tank reference dataset or slosh/free-surface validation. The separate point-stream flux evidence is recorded below; neither tank rates nor exhaust flux are integrated into the 6-DOF solver. |
| Point-stream exhaust angular-momentum flux | `tests/vehicle-models/exhaust-angular-momentum-flux.test.mjs`, `tests/verification/point-stream-exhaust-angular-momentum-flux.test.mjs` | AV/SV: existing boundary/error cases plus an independent non-axis-aligned scalar cross-product oracle, SI dimensional check and proper-rotation covariance | White, *Fluid Mechanics*, 4th ed. (1999), §3.5, Eqs. (3.51)–(3.56), pp. 158–159; see source register item 9 | Verifies only the one-dimensional point-stream flux term for a fixed-origin analytic case. It does not validate the full translating/rotating control-volume balance, distributed exit profile, inlet flux, internal fluid angular momentum or 6-DOF coupling. |
| Single-outlet rocket open-system angular-momentum balance | `tests/verification/rocket-open-system-angular-momentum-balance-reference.test.mjs` | AV/SV: independent scalar oracle with non-diagonal inertia, inertia rate, supplied internal H/Hdot, moving-centre outlet kinematics and non-flux external moment; proper-rotation covariance | Gantmacher & Levin, NACA TM 1255 (1950), §§1–2, pp. 2–10; Cline, *Variational Principles in Classical Mechanics*, §13.17; White, *Fluid Mechanics*, 4th ed., §3.5, Eq. (3.56) | Verifies only the instantaneous centre-of-mass, one-point-outlet equation with synthetic source-tagged internal momentum/rate and external moment. No tank-derived internal-flow model, nozzle pressure-traction model, multiple/distributed outlet, mass-continuity cross-check or 6-DOF coupling is validated. |
| GNC and actuators | `tests/guidance-control/attitude-regulation-controller.test.mjs`, `tests/guidance-control/attitude-gnc-boundary.test.mjs`, `tests/guidance-control/tvc-gimbal-actuator.test.mjs` | AV/SV: quaternion sign equivalence, computed-torque/gyroscopic term, damping, saturation, actuator rate/stops, frame/time/provenance validation and deterministic repeat | Wie, Weiss & Arapostathis (1989), DOI 10.2514/3.20418; Sanner (1995), NASA N95-27385, §2, as documented in the GNC progress record | The implemented controller is narrower than the cited literature and has no general stability/robustness proof. No vehicle-identified actuator, sensor/noise, navigation estimator, latency or hardware-in-loop dataset. |
| Mission, replay, telemetry, local persistence and browser viewer | `tests/mission-analysis/*`, `tests/telemetry/telemetry-recorder.test.mjs`, `tests/application/*`, `tests/persistence/mission-result-store.test.mjs`, `tests/visualization-3d/mission-result-loader.test.mjs`, `tests/visualization-3d/mission-viewer-geometry.test.mjs`, `tests/verification/persisted-mission-result-browser-roundtrip.test.mjs` | SV: mission phase validation, replay fingerprint repeatability/tamper detection, telemetry archive ordering/restoration, create-only local result persistence, writer-produced file decoding, SHA-256 verification, domain restoration, renderer-neutral telemetry projection, frame/time preservation and projection determinism | Explicit synthetic contract fixtures and the version-1 persisted-result interchange contract; Node SHA-256 writer output is checked by the browser loader's Web Crypto path | No real-browser automation, keyboard-only/accessibility review or visual regression evidence. SHA-256 is a corruption check, not authenticity. Local file persistence is not a database, cloud backup or multi-host repository. No external physical truth or real flight-data replay validation is established. |
| Configuration and public API boundaries | `tests/configuration/mission-configuration.test.mjs` plus module-specific invalid-input tests | SV: schema-version rejection, required explicit values, SI/frame/time compatibility, provenance URL checks, invalid inertia/solver/vehicle inputs and Float64 overflow | Contract and negative-test oracles | Source URIs are metadata and are not fetched or authenticated. Configuration validation does not validate caller-supplied physical parameters against external evidence. |

## 2.1 COESA primary-source audit — 2026-11-28

**Audited development head:** `563c489389d899b1a021dd7d0f604c59eaf83993`  
**Production source:** `src/atmospheric-models/us-standard-atmosphere-1976.ts`  
**Reference test:** `tests/atmospheric-models/us-standard-atmosphere-1976.test.mjs`

### Primary-source contract

The primary report is COESA, *U.S. Standard Atmosphere, 1976*, NOAA-S/T-76-1562 / NASA-TM-X-74335, publication date 1976-10-01. NASA NTRS document ID 19770009539 identifies the report as a public technical memorandum and describes Parts 1–4 and the use of SI units. The complete report is available from the NOAA-hosted PDF linked in source-register item 1.

For the implementation's lower-atmosphere scope:

- **Table 2 — Adopted constants:** `r0 = 6.356766 × 10^3 km = 6,356,766 m`; `g0 = 9.80665 m/s²`; `g0' = 9.80665 m²/(s²·m′)`; `R* = 8.31432 × 10^3 N·m/(kmol·K)`; `M0 = 28.9644 kg/kmol`; `P0 = 1.013250 × 10^5 Pa`; `T0 = 288.15 K`.
- **Table 4 — reference levels and gradients:** `Hb = 0, 11, 20, 32, 47, 51, 71, 84.852 km′`, with `LM,b = −6.5, 0, +1.0, +2.8, 0, −2.8, −2.0 K/km′` for the seven layers.
- **§1.2.3, equations (15), (17)–(19):** defines geopotential altitude, the inverse-square gravity approximation and the geometric/geopotential conversion. With `Γ = 1 m′/m`, equation (19) gives `Z = r0 H / (r0 − H)`.
- **§1.2.5, equation (23):** defines the linearly segmented molecular-scale temperature `TM(H)`.
- **§1.3.1, equations (33a)–(33b):** defines pressure from `TM` and geopotential altitude for non-zero and zero layer lapse rate.
- **Table I, “Geopotential Altitude, Metric Units”:** tabulates `H` and `Z` in metres, `T` and `TM` in kelvin, and `P` in millibar. The pressure conversion used below is `1 mb = 100 Pa`. The tabulated geometric altitudes are rounded to whole metres.

### Findings against the live implementation

1. **Geopotential reference radius mismatch.** Table 2 and §1.2.3 equation (17) specify `r0 = 6,356,766 m`. The implementation exports `6,356,660 m`, 106 m lower. At `H = 84,852 m′`, equation (19) gives `Z = 85,999.952906 m` with the primary value, versus `85,999.972308 m` with the implementation value (difference `0.019402 m`). The current test helper reads the production radius, so its round-trip assertion cannot detect this. The whole-metre Table I altitude column cannot resolve a 1.94 cm difference; Table 2 and equations (17)–(19) are the governing evidence.

2. **Layer-base pressure assertions are self-referential and the stated precision is incorrect.** The boundary array in the test repeats the six `LAYERS.basePressure` values from production. The test comment says COESA pressures are published to 0.01 Pa, but Table I publishes pressure in millibar with precision that varies by row. The following primary Table I boundary rows are transcribed in millibar and converted by ×100 to pascals:

   | H (m′) | Z (m, table) | T (K) | P (mb, table) | P (Pa, ×100) | Production base Pb (Pa) |
   |---:|---:|---:|---:|---:|---:|
   | 11,000 | 11,019 | 216.650 | 226.32 | 22,632.0 | 22,632.06 |
   | 20,000 | 20,063 | 216.650 | 54.748 | 5,474.8 | 5,474.89 |
   | 32,000 | 32,162 | 228.650 | 8.6801 | 868.01 | 868.02 |
   | 47,000 | 47,350 | 270.650 | 1.1090 | 110.90 | 110.91 |
   | 51,000 | 51,413 | 270.650 | 0.66938 | 66.938 | 66.94 |
   | 71,000 | 71,802 | 214.650 | 0.039564 | 3.9564 | 3.96 |

   The 71 km production base is 3.96 Pa versus the table's 3.9564 Pa (difference 0.0036 Pa); the current 0.01 Pa assertion accepts it. The table's printed precision at 11 km is 0.01 mb (1 Pa), at 20 km 0.001 mb (0.1 Pa), at 32/47 km 0.0001 mb (0.01 Pa), at 51 km 0.00001 mb (0.001 Pa), and at 71 km 0.000001 mb (0.0001 Pa). These are tabular display increments, not automatically uncertainty bounds. The current fixture neither cites these row values nor applies row-specific rounding limits.

3. **Kinetic temperature versus molecular-scale temperature at the top of the range.** The seven lapse rates in Table 4 define `TM`, not kinetic `T`. The report §1.2.6 and Table 8 state that at `Z = 86 km`, `T = 186.8673 K`, which is 0.0787 K below `TM`; `M/M0 = 0.9995788` there. The current implementation extends the final Table 4 line to `H = 84,852 m′` and returns `214.65 − 0.002 × (84,852 − 71,000) = 186.946 K` as the sole `temperature` field. The source distinguishes `T` and `TM`, but the API does not expose which semantic is returned. Density and sound-speed algebra may use the paired `M0, TM` combination; that does not make the returned kinetic-temperature field equivalent to the report's `T` in the 80–86 km transition band.

### V&V disposition

This audit is an **evidence-backed blocker**, not a production correction. The V&V work area does not own the atmosphere algorithm or its public API, and changing the radius, pressure bases or temperature semantics here would cross into Flight Physics ownership. No production source or feature test was changed in this run.

Before adding a green independent reference test, the Flight Physics owner must reconcile the intended fidelity and API semantics against the primary constants/equations. If the values are intentionally approximated, that approximation and validity scope must be explicit. If the implementation intends to claim the primary COESA 1976 model, the constants and `T/TM` handling require owner-reviewed correction first. V&V can then add a source-derived regression fixture with explicit units, conversions and row-specific tolerances.


## 2.2 Point-stream exhaust angular-momentum flux — 2026-11-29

**Production boundary:** `evaluatePointStreamExhaustAngularMomentumFlux` in `src/vehicle-models/exhaust-angular-momentum-flux.ts`. The production API and six module-owned tests were added by the Flight Physics work area; the independent evidence below is separate and does not change production behavior.

The additional V&V test uses a fixed instantaneous centre of mass so the one-dimensional outlet term can be compared directly with the inertial-control-volume form in White's Eq. (3.56). The input vectors, all in the declared body axes, are:

- nozzle-centroid offset `r = (2, −1, 3) m`;
- body angular velocity `ω = (1, 2, −1) rad/s`;
- nozzle-centroid body-coordinate rate `ṙ = (0.5, −0.5, 1) m/s`;
- exhaust velocity relative to the nozzle `u = (4, 2, −6) m/s`;
- outward mass flow `ṁ = 0.25 kg/s`.

The independent scalar calculation gives `ω × r = (5, −5, −5) m/s`, `V = ω × r + ṙ + u = (9.5, −3.5, −10) m/s`, and `r × V = (20.5, 48.5, 2.5) m²/s`. Therefore the expected outward flux is `ṁ(r × V) = (5.125, 12.125, 0.625) N·m`. The dimensional conversion is `(kg/s)(m)(m/s) = kg·m²/s² = N·m`.

A second case applies the proper +90° rotation about the body z axis, `Q(x,y,z) = (−y,x,z)`, to every input vector. The expected output is rotated by the same Q: `(−12.125, 5.125, 0.625) N·m`. This checks the cross-product orientation and coordinate covariance without reusing the production cross-product helper.

This is AV for the bounded point-stream term and SV for the public boundary; it is not model validation against measured exhaust data. White's Eqs. (3.53)–(3.54) explicitly include additional relative-acceleration terms for a non-inertial control volume. Those terms, translating/rotating control-volume balance, inlet streams, finite exit-plane profiles, swirl, pressure moments, internal propellant/nozzle angular momentum and coupling to the 6-DOF solver remain outside this evaluator and this test. The existing module test for moving aggregate-centre kinematics remains feature-owned; it is not represented here as an independent full-balance validation.



## 2.3 Single-outlet rocket open-system angular-momentum balance — 2026-11-30

**Production boundary:** `evaluateRocketOpenSystemAngularMomentumBalance` in `src/vehicle-models/open-system-angular-momentum-balance.ts`. The implementation and its module-owned boundary tests belong to Flight Physics. This V&V case is separate and does not change production behavior.

The instantaneous equation under test, about the vehicle's instantaneous centre of mass and expressed in one fixed body basis, is

`H_C = I_C omega + H_internal`

`M_nonflux = I_C alpha + dot(I_C) omega + dot(H_internal) + omega x H_C + Phi_H,out`.

The synthetic analytic case uses:

- `I_C = [[4, 1, 0], [1, 3, 0], [0, 0, 2]] kg·m²` (symmetric positive definite; determinant 22 (kg·m²)^3);
- `dot(I_C) = [[0.5, 0.25, 0], [0.25, -0.5, 0], [0, 0, 0.2]] kg·m²/s`;
- `omega = (1, -2, 0.5) rad/s`;
- caller-supplied `H_internal = (0.5, -1, 2) kg·m²/s` and body-component rate `dot(H_internal) = (0.1, -0.2, 0.3) N·m`;
- instantaneous centre `R = (0.5, -0.25, 0.75) m`, `Rdot = (0.1, 0.2, -0.1) m/s`;
- nozzle centroid `p_exit = (2, -1, 1.75) m`, `pDot_exit = (0.3, 0.1, 0.2) m/s`, relative exit velocity `u = (3, 1, -2) m/s`, and outward flow `mdot = 0.4 kg/s`;
- total mass 12 kg with supplied aggregate mass rate -0.4 kg/s, consistent with the one outlet for this fixture;
- non-flux external moment `M_nonflux = (2, -1, 3) N·m`.

The independent scalar calculation gives `r = p_exit - R = (1.5, -0.75, 1) m`, `rDot = pDot_exit - Rdot = (0.2, -0.1, 0.3) m/s`, and `omega x r = (-1.625, -0.25, 2.25) m/s`. Therefore the outlet-centroid velocity relative to the moving centre is `v = omega x r + rDot + u = (1.575, 0.65, 0.55) m/s`; `r x v = (-1.0625, 0.75, 2.15625) m²/s`; and `Phi_H,out = mdot (r x v) = (-0.425, 0.3, 0.8625) N·m`.

The stored momentum is `H_C = I omega + H_internal = (2.5, -6, 3) kg·m²/s`; the body transport term is `omega x H_C = (-3, -1.75, -1) N·m`; and `dot(I) omega = (0, 1.25, 0.1) N·m`. Substitution yields `I alpha = (5.325, -0.6, 2.7375) N·m`, hence the independently solved angular acceleration is `alpha = (16.575/11, -7.725/11, 1.36875) rad/s²`. The test checks each intermediate output as well as the final solve, without calling production cross-product, matrix multiplication, inversion or mass-property aggregation helpers.

A second test applies the proper rotation `Q(x,y,z) = (-y,x,z)` to every vector and transforms both inertia tensors by `Q I Q^T`. Every returned vector, including angular acceleration, must transform by the same Q. The comparison tolerance is 3e-12 relative to `max(1, |expected|)`; this is a Float64 arithmetic comparison tolerance for a closed-form algebraic case, not a physical uncertainty bound or measured model accuracy.

The reference basis is the rocket control-volume moment theorem in Gantmacher & Levin's NACA TM 1255, combined with White's one-dimensional angular-momentum flux equation and the body-fixed transport derivative in Cline §13.17 (source register item 10; White is item 9). The case verifies an instantaneous equation evaluator with explicitly supplied source samples. It does **not** validate the physical origin of `H_internal` or its derivative: the cylindrical tank model does not yet provide them. It also does not validate pressure traction, finite exit-plane flow, swirl, inlets, multiple outlets, a non-CM origin or integration into 6-DOF propagation.

The aggregate mass rate and outlet flow are consistent in this test, but the current evaluator does not enforce `massRate = -outgoingMassFlowRate`. Whether this invariant is mandatory for the declared single-outlet boundary must be resolved by the owning Flight Physics contract before treating arbitrary caller combinations as physically consistent. This remains an explicit evidence gap, not a silently assumed validation result.

## 2.4 Persisted mission-result to browser-viewer round-trip — 2026-12-01

**Production boundaries:** `writeMissionResultFile` in `scripts/mission-result-store.mjs`; `decodeMissionResultBytes` and `restoreMissionResultDocument` in `web/mission-result-loader.js`; `restoreMissionResultPayload` in `src/persistence/mission-result.ts`; and `projectTelemetryArchive` in `src/visualization-3d/telemetry-projection.ts`.

The new V&V test writes an actual version-1 local mission-result file using the production create-only writer, reads the emitted bytes, decodes strict UTF-8 JSON through the browser loader, verifies the writer's canonical-payload SHA-256 using Node Web Crypto, restores the mission/telemetry domain objects, and projects the restored archive into renderer-neutral frames. The fixture has two contiguous telemetry snapshots at the explicit mission start/end instants, one vehicle, an identified inertial reference frame, SI-metre positions and a scalar-last unit body-to-reference-frame quaternion. Assertions retain the schema identity, integration endpoint, frame sequence, exact sample instants, vehicle identity/frame, positions and orientation.

A second case edits the bytes of a writer-produced file without updating its digest. The browser restoration rejects the file with an integrity error before domain restoration/projection. Existing persistence tests cover the local writer/reader path; existing browser-loader tests use a separately synthesized envelope. This V&V case connects those previously separate boundaries and exercises the actual writer output as browser input.

This is SV integration evidence only. The oracle is the explicit version-1 interchange contract and fixture expectations; the test does not independently authenticate the payload or provide an external SHA-256 known-answer test. The digest is corruption detection, not a signature. The loader is exercised under Node with Web Crypto, not in an actual browser. No physical-model or flight-data claim follows from this test.

## 3. Source register and traceability notes

The sources below are suitable anchors for the specific claims stated. A source being listed does not mean every test in the matrix has already been tied to a source-derived datum.

1. **U.S. Standard Atmosphere, 1976 — primary publication.** Committee on Extension to the Standard Atmosphere (COESA), NOAA-S/T-76-1562 / NASA-TM-X-74335, published 1976-10-01, NASA NTRS document 19770009539: <https://ntrs.nasa.gov/citations/19770009539>. The complete public report is also hosted by NOAA: <https://www.ngdc.noaa.gov/stp/space-weather/online-publications/miscellaneous/us-standard-atmosphere-1976/us-standard-atmosphere_st76-1562_noaa.pdf>. For the implemented 0–84.852 km geopotential domain: Table 2 gives the adopted constants and units; Table 4 gives the seven geopotential layers and molecular-scale lapse rates; §1.2.3 eqs. (15), (17)–(19) define geopotential altitude, gravity and the geometric/geopotential conversion; §1.2.5 eq. (23) defines `T_M(H)`; §1.3.1 eqs. (33a)–(33b) define pressure below 86 geometric km; Table I, **Geopotential Altitude, Metric Units**, gives `H` and `Z` in metres, `T`/`T_M` in kelvin and pressure in millibar. Table I pressure values are converted to pascals by `1 mb = 100 Pa`; geometric altitude is mapped with eq. (19) and the Table 2 `r₀`. The model's domain is 0 ≤ H ≤ 84.852 km′ (the standard's 86 km geometric transition). Exact discrepancies are listed in the 2026-11-28 audit below.
2. **Current atmosphere fixture source (secondary reproduction).** K.H. Liew, E. Urip, S.L. Yang, J.D. Mattingly & C.J. Marek, *Performance (Off-Design) Cycle Analysis for a Turbofan Engine With Interstage Turbine Burner*, NASA/TM—2005-213659 (July 2005), Appendix A, Table A1 and equations A.1–A.5: <https://ntrs.nasa.gov/api/citations/20050207438/downloads/20050207438.pdf>. This is the URL currently embedded in `US_STANDARD_ATMOSPHERE_1976.source`; it is not the original 1976 COESA publication.
3. **WGS 84 defining parameters.** National Geospatial-Intelligence Agency, WGS 84 Geomatics page: <https://earth-info.nga.mil/index.php?action=wgs84&dir=wgs84>. The page gives semi-major axis (a=6378137.0\,\mathrm{m}) and flattening (1/f=298.257223563). The current test asserts the semi-major axis but does not embed a pinned NGA document version or source snapshot.
4. **Leap seconds.** IERS, *Bulletin C 72*, Paris, 2026-07-06: <https://datacenter.iers.org/data/html/bulletinc-072.html>. It states UTC−TAI = −37 s from 2017-01-01 until further notice and no leap second at the end of December 2026. The code's exclusive table coverage boundary of 2027-01-01 is an implementation validity boundary, not a promise about later leap-second decisions.
5. **Earth orientation conventions.** Petit & Luzum (eds.), *IERS Conventions (2010)*, IERS Technical Note 36, official release v1.0.0 (2010-12-15), Chapter 5: <https://iers-conventions.obspm.fr/conventions_versions.php>. Relevant sections include §5.4 (CIO-based transformation), §5.5.3 (Earth Rotation Angle) and the associated W/P/Q rotation chain. The implementation currently covers only its documented CIRS→ITRS subset.
6. **EOP data.** IERS EOP 20u24 C04 IAU2000A dX/dY, 0h UTC series: <https://datacenter.iers.org/data/254/eopc04_20u24.1962-now.txt>. The test suite checks parser layouts and synthetic interpolation fixtures; it does not yet retain a pinned source-file checksum and selected official records.
7. **SOFA algorithms.** IAU Standards of Fundamental Astronomy (SOFA), official software collection: <https://www.iausofa.org/home>. The project identifies the ERA fixture as `iauEra00` and the simplified geocentric TDB series as *SOFA Time Scale and Calendar Tools*, §4.3.4. The exact SOFA release and reference-vector provenance are not yet recorded beside the ERA fixture.
8. **Attitude-control literature.** B. Wie, H. Weiss & A. Arapostathis (1989), “Quaternion Feedback Regulator for Spacecraft Eigenaxis Rotations,” *Journal of Guidance, Control, and Dynamics*, 12(3), 375–380, DOI <https://doi.org/10.2514/3.20418>; R. M. Sanner (1995), *Stable Adaptive Neurocontrollers for Spacecraft and Space Robots*, NASA N95-27385, §2: <https://ntrs.nasa.gov/api/citations/19950020964/downloads/19950020964.pdf>. These provide literature context; they do not prove the stability or robustness of Symulator's narrower controller.


9. **One-dimensional control-volume angular-momentum flux.** Frank M. White, *Fluid Mechanics*, 4th ed., WCB/McGraw-Hill, 1999, ISBN 0-07-116848-6, §3.5 “The Angular-Momentum Theorem,” Eqs. (3.51)–(3.56), pp. 158–159. Eq. (3.51) defines angular momentum per unit mass as `r × V`; Eq. (3.56) gives the one-dimensional outlet sum `Σ_out (r × V)_out ṁ_out` minus the corresponding inlet sum. Eqs. (3.53)–(3.54) show additional relative-acceleration terms for non-inertial control volumes, which are not evaluated by the point-stream function. Bibliographic record: <https://books.google.com/books?id=fa_pAAAAMAAJ>; consulted text copy: <https://hydraulics.unibs.it/hydraulics/wp-content/uploads/2013/09/White_-_Fluid_mechanics%2C_4th_edition.pdf>.



10. **Single-outlet rocket moment balance and rotating-basis derivative.** F. R. Gantmacher and L. M. Levin, *Equations of Motion of a Rocket*, NACA Technical Memorandum 1255, April 1950, translation of “Ob Uravneniakh Dvizhenia Rakety,” *Prikladnaya Matematika i Mekhanika*, Vol. XI, No. 3 (1947), NASA NTRS document 20050242072: <https://ntrs.nasa.gov/citations/20050242072>; complete public PDF: <https://ntrs.nasa.gov/api/citations/20050242072/downloads/20050242072.pdf>. Section 1, “Theorem of Momentum and Theorem of Moments,” pp. 2–8, defines the rocket control surface through the body exterior and nozzle exit and derives the moment balance about the centre of inertia; Section 2, “Reactive Forces,” pp. 8–10, discusses the reactive moment and pressure-related contributions. The report's rocket-specific derivation is context for the declared control-volume boundary; this test is a bounded single-point-stream algebraic case, not a reproduction of the report's complete variable-mass equations. Douglas Cline, *Variational Principles in Classical Mechanics*, Ch. 13, §13.17, “Euler’s equations of motion for rigid-body rotation,” online text last modified 2021-03-14: <https://phys.libretexts.org/Bookshelves/Classical_Mechanics/Variational_Principles_in_Classical_Mechanics_(Cline)/13:_Rigid-body_Rotation/13.17:_Eulers_equations_of_motion_for_rigid-body_rotation>. The section states `N = (dL/dt)_space = (dL/dt)_body + omega x L`; it is used only for the rotating-basis derivative. White's §3.5 Eq. (3.56), source-register item 9, supplies the one-dimensional outlet angular-momentum flux. None of these sources supplies a vehicle-specific internal-propellant angular-momentum history or pressure-moment dataset for Symulator.


## 4. Prioritized evidence gaps

| Priority | Gap | Required closure evidence |
|---|---|---|
| **P1** | COESA primary-source reconciliation is incomplete: production radius differs from Table 2; boundary tests use production values as their own expected values; the 80–86 km kinetic/molecular-scale temperature distinction is not represented explicitly | Flight Physics owner to decide whether the implementation is intended to reproduce the primary 1976 standard or a documented approximation. Reconcile `r₀`, layer base pressures and the `T` versus `T_M` API meaning against Table 2, Table 4, §1.2.3, §1.2.5, §1.3.1 and Table I. Then add independent source-derived tests with row-specific precision and transformations. V&V must not change production constants under another area's ownership. |
| **P1** | SOFA ERA00 reference fixture is not reproducibly traceable | Record SOFA release, routine/test-vector identifier, two-part date and time scale, EOP assumptions, angle units and expected output; compare against an independent SOFA execution or official test vector. |
| **P1** | IERS C04 tests do not pin real source records | Pin the selected C04 file version/date and SHA-256; add a small, licensed/redistributable set of exact official records with source line/columns, units and parser transformation recorded. |
| **P1** | WGS 84 expected values lack an in-test source/version pointer | Record the NGA defining-parameter source/version and the precise parameter mapping; add independent forward/inverse reference coordinates with explicit latitude/longitude/height units and tolerances. |
| **P2** | Physical vehicle models lack vehicle-specific validation datasets | Obtain an approved, provenance-complete vehicle/engine/aero/flight dataset and acceptance envelope before claiming predictive validation. Synthetic reference vehicles remain software fixtures only. |
| **P2** | Variable-mass 6-DOF remains unvalidated and unintegrated. Flight Physics' 2026-12-01 entry review found that the static cylindrical liquid-column geometry and tank mass-property rates do not determine the required internal fluid velocity field, `H_internal` or its body-axis rate; the tank state also has no frame identity. The tank-outlet versus nozzle-exit control-volume boundary and retained feed/chamber/nozzle inventory are unresolved. | Choose and document the control-volume boundary; supply a validated distributed velocity/density field or justified reduced-order flow state for every included fluid volume; bind `H_internal` and its derivative to the exact body frame and `TimeInstant`; define inlet/outlet mass continuity and pressure/moment conventions; then add independent torque-free and known-moment coupled conservation cases before any 6-DOF integration. |
| **P2** | No quantified end-to-end uncertainty propagation or operational acceptance criteria | Define input/model uncertainty sources, propagation method, output metrics and approved acceptance criteria before any UQ/OQ claim. |

## 5. CI and measurement baseline

At baseline head `667951dd127863de6163cd21d8b30b9fa122f67a`:

- Push CI: <https://github.com/Lukasper42/Symulator/actions/runs/45957398611> — completed successfully.
- PR CI: <https://github.com/Lukasper42/Symulator/actions/runs/45957406095> — completed successfully.
- Both jobs ran `npm run verify`: strict TypeScript typecheck, production build and Node.js test suite.
- Actual log summary in each run: **200 passed, 0 failed, 0 skipped**.
- The workflow does not run a coverage reporter or publish coverage thresholds. No coverage percentage is claimed.
- Local commands were not run in this API-only repository session. No browser, benchmark, flight-data comparison, uncertainty campaign or operational qualification was run.

### 2026-11-28 COESA audit commit

For documentation commit `c562c80378864330e244c2f80668f04b58db4a89`:

- Push CI: <https://github.com/Lukasper42/Symulator/actions/runs/46136063745> — success.
- PR CI: <https://github.com/Lukasper42/Symulator/actions/runs/46136067821> — success.
- Both actual job logs show `npm run verify`, strict TypeScript typecheck, production build and **219 passed, 0 failed, 0 skipped**.
- This commit changed documentation only; local commands were not run.


### 2026-11-29 point-stream flux independent evidence

For test-and-matrix commit `867f86d65db26bddb4e1d350f130c4aadd0d33f2`:

- Push CI: <https://github.com/Lukasper42/Symulator/actions/runs/46253936212> — succeeded.
- PR CI: <https://github.com/Lukasper42/Symulator/actions/runs/46253941192> — succeeded.
- Both actual job logs show `npm run verify`, strict TypeScript typecheck, production build and **244 passed, 0 failed, 0 skipped**.
- The two additional tests are under `tests/verification/point-stream-exhaust-angular-momentum-flux.test.mjs`; they add an independent non-axis-aligned scalar oracle and proper-rotation covariance check.
- Local typecheck/build/tests were not run in this GitHub-API-only session. The workflow publishes no coverage metric. No distributed exhaust-flow, full non-inertial control-volume, CFD, flight-data, uncertainty or operational qualification evidence was produced.


## 6. Interpretation

The repository has a useful software-verification and selected analytic/reference-case foundation. The evidence is uneven: some areas use exact analytic or standards-derived oracles, while several fixture sources are not pinned sufficiently to reproduce their origin. There is currently no independent real-vehicle flight-data validation, quantified end-to-end uncertainty campaign or operational qualification. Passing the present CI suite must not be interpreted as flight safety, flight readiness or certification.


## 2.5 Real Chromium mission-viewer acceptance — 2026-12-05

**Evidence state:** browser-level software acceptance for one bounded headless Chromium workflow; not full WCAG conformance or broad cross-browser qualification.

The repository now includes `scripts/verify-mission-viewer-browser.mjs`, exposed as `npm run test:browser` and invoked by `.github/workflows/ci.yml` after `npm run verify`. The test starts the actual local viewer server and a Chromium process, drives the page through the Chrome DevTools Protocol, and selects files through the real file input using the browser's file-input API.

The single end-to-end test verifies:

- A writer-produced mission-result JSON file loads in Chromium and the viewer reports two recorded telemetry frames.
- Mission summary, selected sample, telemetry channel/value and simulation time are rendered.
- Keyboard Home changes the selected telemetry sample; Tab moves focus through camera controls; Space activates the focused camera button and changes the canvas projection.
- The accessibility tree exposes the named “Rotate right” button, the “Recorded telemetry sample” slider and a status role.
- A subsequently selected file with a modified payload and stale SHA-256 digest is rejected; the prior valid mission summary and selected time remain displayed.
- No uncaught page exceptions are recorded.

**Exact CI evidence at branch HEAD `a2d7e5a5e8bc3fe6df9b97b7aaadd99ad67bd7c5`:**

- Push workflow [47493717696](https://github.com/Lukasper42/Symulator/actions/runs/47493717696), job 145591975304: `npm run verify` succeeded; Node test log reports 290 tests, then `npm run test:browser` reports 1 Chromium test passed.
- Pull-request workflow [47493712834](https://github.com/Lukasper42/Symulator/actions/runs/47493712834), job 145591959270: same verification and browser test outcomes.
- Both workflows completed successfully on the exact current branch HEAD. No test failure or skip is reported by the browser test; the core test log reports 290 tests (the captured excerpt does not expose pass/fail summary fields beyond the successful command exit).

**Scope limits:** one headless Chromium version on GitHub's Ubuntu runner; one synthetic two-frame fixture; one successful file load and one integrity-failure replacement. This does not establish support across browsers, operating systems, screen readers or assistive technologies. The accessibility-tree assertions are a small semantic smoke test, not a WCAG 2.2 audit. No automated axe/Accessibility Insights scan, contrast audit, responsive viewport matrix, visual-regression baseline, pointer/touch interaction campaign or manual screen-reader review is evidenced. The SHA-256 digest is an integrity/corruption check, not an authenticity signature. No physical-model validation is involved.

**Disposition:** the 2026-12-01 V&V note that real-browser acceptance was still absent is superseded for this narrow workflow. Keep broad accessibility, visual regression and cross-browser acceptance open. The V&V team did not change application implementation or CI configuration in this run; it audited and traced the evidence already integrated by the Application owner.
