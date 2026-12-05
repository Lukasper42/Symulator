# Verification & Validation — Agent Progress

## 2026-11-27 — initial independent evidence baseline

### Repository inventory

- Re-read `ROADMAP.md`, `ARCHITECTURE.md`, `DEVELOPMENT.md`, `README.md`, `package.json`, the CI workflow, the relevant public source modules and the current tests across the deterministic kernel, integrator/events, time/frames, atmosphere, gravity/propulsion/aerodynamics, 6-DOF/staging, vehicle mass properties, GNC, mission/replay, telemetry, application and visualization.
- Development branch: `feat/phase-1-deterministic-kernel`.
- Pre-change branch head: `667951dd127863de6163cd21d8b30b9fa122f67a`.
- `master`: `12893ca8eef75056cf63b2ccb81a82dfe534f231`; unchanged by this task.
- PR #1: open, unmerged, targets `master`; pre-change PR head matched the development branch.
- The live PR metadata reports 140 commits, 101 changed files, 16,910 additions and 230 deletions relative to its base. These are repository statistics, not a measure of engineering completeness.
- Current CI workflow executes `npm ci` and `npm run verify`; that script performs strict TypeScript typecheck followed by build and `node --test`. It does not publish coverage metrics.

### One bounded task delivered

Created an initial independent V&V matrix and source-traceability register at `docs/verification/verification-matrix.md`.

- Mapped current tests to evidence classes: software verification (SV), analytic verification (AV), standards/reference comparison (SR), model validation (MV), uncertainty characterization (UQ) and operational qualification (OQ).
- Recorded test paths and the actual type of oracle used; did not re-label synthetic contract fixtures as physical validation.
- Identified that the COESA implementation's embedded source URL resolves to NASA/TM—2005-213659, a turbofan-engine cycle report whose Appendix A reproduces U.S. Standard Atmosphere 1976. The primary 1976 publication record is NOAA-S/T-76-1562 / NASA-TM-X-74335. Exact original-report table/page mapping for the current boundary fixtures remains an open traceability item; no production model or source metadata was changed in this V&V-only task.
- Identified incomplete provenance for the SOFA ERA00 expected value and the absence of a pinned/checksummed official C04 sample in the parser tests.
- Recorded the NGA WGS 84 parameter reference, IERS Bulletin C 72, IERS Conventions 2010 Chapter 5, official SOFA collection and existing GNC literature references.
- Explicitly separated CI test success from real-vehicle model validation, uncertainty propagation and operational qualification.

### Commit and files

- Matrix: `docs/verification/verification-matrix.md`.
- Progress record: `docs/agent-progress/verification-validation.md`.
- No production source, numerical algorithm, feature test, CI workflow or roadmap exit criterion was changed.

### Verification evidence at pre-change head

- Push CI [run 45957398611](https://github.com/Lukasper42/Symulator/actions/runs/45957398611): succeeded.
- PR CI [run 45957406095](https://github.com/Lukasper42/Symulator/actions/runs/45957406095): succeeded.
- Both actual job logs show `npm run verify`, strict TypeScript typecheck, production build and **200 passed, 0 failed, 0 skipped**.
- Local typecheck/build/tests were not run in this API-only repository session. No coverage percentage, browser result, benchmark, physical flight-data comparison, uncertainty campaign or operational qualification is claimed.

### Sources consulted

- NASA NTRS, *U.S. Standard Atmosphere, 1976*, document 19770009539, publication date 1976-10-01, report NOAA-S/T-76-1562 / NASA-TM-X-74335: https://ntrs.nasa.gov/citations/19770009539
- NASA/TM—2005-213659, *Performance (Off-Design) Cycle Analysis for a Turbofan Engine With Interstage Turbine Burner*, Appendix A, Table A1 and equations A.1–A.5 (the secondary source currently embedded in the atmosphere model): https://ntrs.nasa.gov/api/citations/20050207438/downloads/20050207438.pdf
- NGA, WGS 84 defining parameters: https://earth-info.nga.mil/index.php?action=wgs84&dir=wgs84
- IERS, *Bulletin C 72*, 2026-07-06: https://datacenter.iers.org/data/html/bulletinc-072.html
- IERS, *Conventions (2010)*, Technical Note 36, Chapter 5: https://iers-conventions.obspm.fr/conventions_versions.php
- IERS EOP 20u24 C04 IAU2000A dX/dY 0hUTC: https://datacenter.iers.org/data/254/eopc04_20u24.1962-now.txt
- IAU SOFA official collection: https://www.iausofa.org/home
- Wie, Weiss & Arapostathis (1989), DOI 10.2514/3.20418; Sanner (1995), NASA N95-27385, §2 (URLs recorded in the matrix).

### Limitations and next step

- This matrix is an initial traceability baseline, not a formal safety case or approved requirements-to-test compliance matrix. No approved system-level requirements or acceptance criteria were supplied in the repository.
- No independent real-vehicle trajectory/engine/aerodynamic dataset is present in the inspected tests. UQ and OQ therefore remain unestablished.
- Next bounded V&V task: reconcile the COESA fixture values and source metadata directly against the original 1976 publication, recording exact primary-source pages/tables and all unit/altitude conversions. Keep the physics implementation unchanged unless the evidence review identifies a separately reviewed discrepancy.


## 2026-11-28 — COESA primary-source audit

### Repository inventory and selected task
- Re-read `ROADMAP.md`, `ARCHITECTURE.md`, `DEVELOPMENT.md`, `README.md`, `package.json`, `.github/workflows/ci.yml`, the COESA implementation and its boundary tests, PR #1, the current development-branch head, recent commits and the actual GitHub Actions job logs.
- Development branch: `feat/phase-1-deterministic-kernel`; pre-change head: `563c489389d899b1a021dd7d0f604c59eaf83993`; `master`: `12893ca8eef75056cf63b2ccb81a82dfe534f231`.
- PR #1 remained open, unmerged, and targeted `master`. The branch was 150 commits ahead and zero behind, with 114 changed files.
- The two latest pre-change workflows for the branch head both completed successfully: push run 46121004109 and PR run 46121007906. Their actual logs show `npm run verify`, strict TypeScript typecheck, production build and **219 passed, 0 failed, 0 skipped**.
- Selected exactly one bounded V&V task: audit the COESA 1976 source chain and the existing layer-boundary fixture against the original 1976 publication. No concurrent work-area implementation was changed.

### Evidence and findings
- Located the original public report: COESA, `U.S. Standard Atmosphere, 1976`, NOAA-S/T-76-1562 / NASA-TM-X-74335, published 1976-10-01, NASA NTRS document 19770009539. The official NOAA-hosted PDF is recorded in the matrix.
- Mapped Table 2 constants, Table 4 geopotential layer levels/lapse rates, §1.2.3 equations (15), (17)–(19), §1.2.5 equation (23), §1.3.1 equations (33a)–(33b), and the Table I geopotential-altitude metric rows.
- Found an exact radius discrepancy: primary `r0 = 6,356,766 m`; production `r0 = 6,356,660 m`. The existing test derives its geometric altitude from the production constant, so it cannot detect the discrepancy.
- Transcribed six primary Table I boundary pressure values and compared them with production base pressures. The 71 km base is 3.96 Pa in production versus 3.9564 Pa in Table I; the current 0.01 Pa assertion passes this discrepancy. The test's expected values duplicate production constants, and its blanket claim that table pressures are published to 0.01 Pa is not supported by the source's variable millibar precision.
- Found the upper-band semantic gap: Table 4 defines molecular-scale `TM`, while §1.2.6 distinguishes kinetic `T` from `TM` between 80 and 86 km. The production API returns the final `TM` line as its only `temperature` field; at 86 km geometric, the report states kinetic `T = 186.8673 K`, 0.0787 K below `TM`.
- These findings are source-reconciliation blockers. No production algorithm or feature test was changed because atmosphere implementation ownership belongs to Flight Physics; V&V must not make an unreviewed physical-model change.

### Commit and files
- Audit content commit: `c562c80378864330e244c2f80668f04b58db4a89` — `docs/verification/verification-matrix.md` and `docs/agent-progress/verification-validation.md`.
- Updated the matrix with the primary-source mapping, tabulated boundary values, radius/pressure/temperature findings, and owner action.
- Updated this progress record with the dated audit and evidence record.
- Production source, public API, ordinary feature tests, CI configuration and roadmap exit criteria were not changed.

### Verification
- Pre-change branch-head push CI: [run 46121004109](https://github.com/Lukasper42/Symulator/actions/runs/46121004109) — success; actual job log: typecheck, production build, 219/219 Node tests.
- Pre-change branch-head PR CI: [run 46121007906](https://github.com/Lukasper42/Symulator/actions/runs/46121007906) — success; actual job log: typecheck, production build, 219/219 Node tests.
- Audit commit push CI: [run 46136063745](https://github.com/Lukasper42/Symulator/actions/runs/46136063745) — success; actual job log: `npm run verify`, strict TypeScript typecheck, production build, 219/219 Node tests.
- Audit commit PR CI: [run 46136067821](https://github.com/Lukasper42/Symulator/actions/runs/46136067821) — success; actual job log: `npm run verify`, strict TypeScript typecheck, production build, 219/219 Node tests.
- Local typecheck/build/tests were not run; this session used repository and Actions APIs and had no checked-out package runtime. The follow-up progress-record synchronization is documentation-only and will receive its own CI runs.
- No coverage percentage, independent executable COESA reference test, benchmark, browser test, real-atmosphere comparison or physical model validation is claimed.

### Sources and scientific scope
- COESA, `U.S. Standard Atmosphere, 1976`, NOAA-S/T-76-1562 / NASA-TM-X-74335, 1976-10-01, NASA NTRS document 19770009539: https://ntrs.nasa.gov/citations/19770009539
- Complete NOAA-hosted primary report PDF: https://www.ngdc.noaa.gov/stp/space-weather/online-publications/miscellaneous/us-standard-atmosphere-1976/us-standard-atmosphere_st76-1562_noaa.pdf
- Secondary reproduction currently referenced by production metadata: NASA/TM—2005-213659, Appendix A, Table A1 and equations A.1–A.5: https://ntrs.nasa.gov/api/citations/20050207438/downloads/20050207438.pdf
- All tabular pressure conversions use `1 mb = 100 Pa`. The exact geometric-altitude comparison uses equation (19) and the primary Table 2 `r0`; the whole-metre Table I altitude entries are not treated as centimetre-precision evidence.
- This is software/reference-source traceability work only. It does not establish model validation against observations, uncertainty characterization, operational qualification, flight readiness or certification.

### Next step
- Flight Physics owner to reconcile the radius, base-pressure precision and `T` versus `TM` contract with the primary report, and document whether the current behavior is intended as a bounded approximation or a primary-standard implementation.
- After that owner-reviewed resolution, V&V should add a non-circular source-derived fixture with explicit primary values, SI conversions, validity range and row-specific precision.


## 2026-11-29 — independent point-stream exhaust-flux verification

### Live repository inventory and task selection
- Re-read `ROADMAP.md`, `ARCHITECTURE.md`, `DEVELOPMENT.md`, `README.md`, `package.json`, `.github/workflows/ci.yml`, the point-stream flux implementation and module-owned tests, the V&V matrix, PR #1 metadata and relevant PR patches, recent commits, and actual Actions job logs.
- Pre-change development head: `97a79007a4da09d9be5bf31f1a9aeedaff60fc80`; `master`: `12893ca8eef75056cf63b2ccb81a82dfe534f231`. PR #1 remained open, unmerged and targeted `master`; it contained 163 commits and 121 changed files.
- Pre-change head push and PR workflows 46240509869 and 46240516504 both succeeded. Their actual logs show strict TypeScript typecheck, production build and **242 passed, 0 failed, 0 skipped**.
- Selected exactly one bounded V&V task: add independent analytic evidence for the newly introduced one-dimensional point-stream exhaust angular-momentum flux term. The Flight Physics implementation and its six feature-owned tests were inspected but not modified.

### Evidence delivered
- Added `tests/verification/point-stream-exhaust-angular-momentum-flux.test.mjs`.
- The fixed-origin non-axis-aligned case uses `r = (2, −1, 3) m`, `ω = (1, 2, −1) rad/s`, `ṙ = (0.5, −0.5, 1) m/s`, `u = (4, 2, −6) m/s`, and `ṁ = 0.25 kg/s`. An independent scalar calculation gives `V = ω × r + ṙ + u = (9.5, −3.5, −10) m/s`, `r × V = (20.5, 48.5, 2.5) m²/s`, and `Φ_H,out = (5.125, 12.125, 0.625) N·m`.
- A second test rotates every input by a proper +90° body-z rotation and checks that the output rotates to `(−12.125, 5.125, 0.625) N·m`. The test uses scalar expected values and does not call the production cross-product helper.
- Dimensional check: `(kg/s)(m)(m/s) = kg·m²/s² = N·m`.
- Updated `docs/verification/verification-matrix.md` with the separate AV/SV row, exact textbook edition/section/equation/page citation, fixed-origin scope and explicit non-inertial limitations.
- Test-and-matrix commit: `867f86d65db26bddb4e1d350f130c4aadd0d33f2`.

### Verification
- Push CI [run 46253936212](https://github.com/Lukasper42/Symulator/actions/runs/46253936212): succeeded; actual log shows `npm run verify`, strict TypeScript typecheck, production build and **244 passed, 0 failed, 0 skipped**.
- PR CI [run 46253941192](https://github.com/Lukasper42/Symulator/actions/runs/46253941192): succeeded; actual log shows the same checks and **244 passed, 0 failed, 0 skipped**.
- Local typecheck/build/tests were not run because this session used the GitHub repository and Actions APIs without a checked-out package runtime. The workflow does not report coverage. No browser, benchmark, CFD/nozzle-profile, measured exhaust, flight-reference, uncertainty or operational qualification test was run.

### Source and interpretation
- Frank M. White, `Fluid Mechanics`, 4th ed., WCB/McGraw-Hill, 1999, ISBN 0-07-116848-6, §3.5, Eqs. (3.51)–(3.56), pp. 158–159. Equation (3.51) defines specific angular momentum as `r × V`; Eq. (3.56) gives the one-dimensional outlet/inlet control-surface flux. Bibliographic record: https://books.google.com/books?id=fa_pAAAAMAAJ. Consulted text copy: https://hydraulics.unibs.it/hydraulics/wp-content/uploads/2013/09/White_-_Fluid_mechanics%2C_4th_edition.pdf.
- White's Eqs. (3.53)–(3.54) include relative-acceleration terms for a non-inertial control volume. The new independent case fixes the instantaneous centre of mass so it tests the one-dimensional inertial-control-volume flux term only. Existing feature tests exercise the moving-centre kinematic term, but this run does not claim an independent complete translating/rotating control-volume balance.
- The evaluator remains a single point stream at the mass-flow centroid. Finite exit-plane profiles, swirl, pressure moments, inlet streams, internal fluid angular momentum, acceleration/transport terms and 6-DOF coupling remain outside the verified scope. No production code, ordinary feature tests, CI configuration, roadmap or other work-area files were changed.

### Limitations and next step
- This is analytic/software verification of one bounded flux term, not validation against measured exhaust data and not a complete open-system rotational model.
- Next dependency: define the vehicle control volume and reference-origin convention, derive the complete translating/rotating angular-momentum balance including storage and transport terms, and obtain independent conservation cases before any 6-DOF integration.
- The COESA source-reconciliation blocker from 2026-11-28 remains assigned to Flight Physics; this V&V run did not alter its implementation or evidence.


## 2026-11-30 — independent single-outlet open-system balance verification

### Live repository inventory and task selection

- Re-read `ROADMAP.md`, `ARCHITECTURE.md`, `DEVELOPMENT.md`, `README.md`, `package.json`, `.github/workflows/ci.yml`, the current open-system balance and point-stream source, aggregate mass-property contracts, feature-owned and V&V tests, the V&V matrix, PR #1 metadata, recent commits and the actual latest Actions job logs.
- Pre-change development HEAD: `edb93560d6dc0ca9cb1216da1bc9203fcf861fd6`; `master`: `12893ca8eef75056cf63b2ccb81a82dfe534f231`. PR #1 remained open, unmerged and targeted `master`; its head matched the development branch. The branch was 176 commits ahead and zero behind, with 125 changed files in the PR.
- The latest pre-change push workflow [46392179640](https://github.com/Lukasper42/Symulator/actions/runs/46392179640) and PR workflow [46392187124](https://github.com/Lukasper42/Symulator/actions/runs/46392187124) both succeeded. Their actual job logs show `npm run verify`, strict TypeScript typecheck, production build and **262 passed, 0 failed, 0 skipped**.
- The Flight Physics owner had just introduced `evaluateRocketOpenSystemAngularMomentumBalance` and clarified that the external-moment input excludes the outlet momentum flux. Its feature tests already cover input rejection and selected analytic examples, but the V&V layer had no separate scalar oracle for a non-diagonal inertia tensor with all supplied terms active.
- Selected exactly one bounded V&V task: independently verify the instantaneous single-outlet centre-of-mass balance and its proper-rotation covariance. No production model, feature-owned test, GNC, application code or six-DOF solver was changed.

### Evidence delivered

- Added `tests/verification/rocket-open-system-angular-momentum-balance-reference.test.mjs`, separate from the feature-owned tests.
- The reference case constructs `AggregateMassPropertyRates` directly; it does not call the production mass-property aggregator, cross-product helper, matrix multiplication or matrix inverse to form its expected values.
- Inputs are a symmetric positive-definite body inertia `[[4,1,0],[1,3,0],[0,0,2]] kg·m²`, its symmetric rate `[[0.5,0.25,0],[0.25,-0.5,0],[0,0,0.2]] kg·m²/s`, `omega=(1,-2,0.5) rad/s`, source-tagged synthetic `H_internal=(0.5,-1,2) kg·m²/s`, `dot(H_internal)=(0.1,-0.2,0.3) N·m`, moving centre `R=(0.5,-0.25,0.75) m`, `Rdot=(0.1,0.2,-0.1) m/s`, nozzle centroid `p=(2,-1,1.75) m`, `pDot=(0.3,0.1,0.2) m/s`, relative exit velocity `u=(3,1,-2) m/s`, outward flow `0.4 kg/s`, and non-flux external moment `(2,-1,3) N·m`. The aggregate mass rate is supplied as `-0.4 kg/s`, consistent with the single outlet in this fixture.
- Independent scalar results are: `H_C=(2.5,-6,3) kg·m²/s`; `omega x H_C=(-3,-1.75,-1) N·m`; `dot(I)omega=(0,1.25,0.1) N·m`; outlet velocity relative to the moving centre `(1.575,0.65,0.55) m/s`; outlet flux `(-0.425,0.3,0.8625) N·m`; effective moment `(5.325,-0.6,2.7375) N·m`; solved angular acceleration `(16.575/11,-7.725/11,1.36875) rad/s²`.
- A second independent invariant rotates every vector and both tensors with the proper +90° body-z rotation and verifies that all returned vector quantities, including angular acceleration, rotate by the same Q.
- Comparison tolerance is 3e-12 relative to `max(1, |expected|)` for the closed-form Float64 calculation; this is not a physical uncertainty bound.
- Updated `docs/verification/verification-matrix.md` with the new AV/SV row, derivation, exact input units, expected outputs, source register entries and remaining evidence gaps.
- Evidence/test/matrix commit: `5fcb4a572b3b7488a424eac975d3de354739ab71`.

### Verification

- Push CI [run 46399021953](https://github.com/Lukasper42/Symulator/actions/runs/46399021953): succeeded. The actual job log shows `npm run verify`, strict TypeScript typecheck, production build and **264 passed, 0 failed, 0 skipped**.
- PR CI [run 46399032035](https://github.com/Lukasper42/Symulator/actions/runs/46399032035): succeeded with the same checks and **264 passed, 0 failed, 0 skipped**.
- Local typecheck/build/tests were not run because this execution had no repository checkout or local package runtime. The container could not resolve GitHub for a local clone. No dedicated formatter script is defined in `package.json`.
- The CI workflow does not publish coverage metrics. No browser, benchmark, CFD/nozzle-profile, measured flight-data, uncertainty campaign or operational qualification was run.

### Sources and scientific scope

- F. R. Gantmacher and L. M. Levin, `Equations of Motion of a Rocket`, NACA Technical Memorandum 1255, April 1950, translation of the 1947 Russian article, Section 1 “Theorem of Momentum and Theorem of Moments,” pp. 2–8, and Section 2 “Reactive Forces,” pp. 8–10. NASA NTRS document 20050242072: https://ntrs.nasa.gov/citations/20050242072; PDF: https://ntrs.nasa.gov/api/citations/20050242072/downloads/20050242072.pdf.
- Douglas Cline, `Variational Principles in Classical Mechanics`, Chapter 13, §13.17, “Euler’s equations of motion for rigid-body rotation,” online text last modified 2021-03-14: https://phys.libretexts.org/Bookshelves/Classical_Mechanics/Variational_Principles_in_Classical_Mechanics_(Cline)/13:_Rigid-body_Rotation/13.17:_Eulers_equations_of_motion_for_rigid-body_rotation. The cited transport relation is `N=(dL/dt)_space=(dL/dt)_body+omega x L`.
- Frank M. White, `Fluid Mechanics`, 4th ed., WCB/McGraw-Hill, 1999, §3.5, Eq. (3.56), pp. 158–159, for the one-dimensional outlet angular-momentum flux; bibliographic and consulted-source URLs remain in matrix source-register item 9.
- This is analytic/software verification of a bounded instantaneous equation evaluator with synthetic, caller-supplied internal angular momentum/rate and non-flux external moment. It does not validate the physical origin of those samples or any real vehicle.
- The cylindrical tank model still does not provide `H_internal` or `dot(H_internal)`. Pressure traction, finite exit-plane flow, swirl, inlets, multiple outlets, non-CM origin corrections and six-DOF integration remain outside the verified scope.
- The test supplies aggregate mass rate consistent with its one outlet, but the evaluator does not enforce `massRate = -outgoingMassFlowRate`. Whether this invariant is mandatory for the declared single-outlet boundary requires an explicit decision by the Flight Physics owner; it remains a contract/evidence gap.
- No vehicle-specific model validation, uncertainty characterization, operational qualification, flight readiness or certification is claimed.

### Next step

- Flight Physics to define and independently justify the internal propellant angular-momentum model and its body-axis rate, and to decide whether single-outlet mass continuity must be enforced at the public boundary.
- After those inputs/contracts exist, V&V should add a coupled torque-free and known-moment conservation case before any six-DOF variable-mass integration.
- The COESA primary-source reconciliation blocker recorded on 2026-11-28 remains with Flight Physics and was not changed in this run.


## 2026-12-01 — persisted mission-result to browser-viewer round-trip

### Live repository inventory and task selection

- Re-read `ROADMAP.md`, `ARCHITECTURE.md`, `DEVELOPMENT.md`, `README.md`, `package.json`, `.github/workflows/ci.yml`, PR #1, the development-branch HEAD, recent commits, the verification matrix, the persistence writer/reader, browser result loader/viewer, telemetry restoration/projection and their existing tests.
- Pre-change branch HEAD: `269930fbb047bec64a059779b0a8d28919b48c45`; `master`: `12893ca8eef75056cf63b2ccb81a82dfe534f231`. PR #1 remained open, unmerged, targeted `master`, and GitHub reported it mergeable.
- Four commits had landed since the previous V&V evidence commit. They added engineering acceptance policy, a read-only local browser mission-result viewer and its server/loader/geometry tests, plus a Flight Physics entry-blocker record for internal propellant angular momentum.
- The latest pre-change push and PR workflows on the pre-change HEAD both succeeded: [push run 46598514737](https://github.com/Lukasper42/Symulator/actions/runs/46598514737) and [PR run 46598520299](https://github.com/Lukasper42/Symulator/actions/runs/46598520299). Their actual logs show `npm run verify`, quality-policy check, strict TypeScript typecheck, production build and **279 passed, 0 failed, 0 skipped**.
- Existing persistence tests exercised the local writer/reader round-trip. Existing browser-loader tests exercised a separately synthesized version-1 envelope. No V&V test connected the exact bytes emitted by the production writer to the browser decoder, Web Crypto verification, domain restoration and telemetry projection.
- Selected exactly one bounded task: add an independent cross-module software-verification case for that persisted-file-to-browser-viewer path, including a tampered-file rejection case. No application, persistence, telemetry, visualization or physical-model production implementation was changed.

### Evidence delivered

- Added `tests/verification/persisted-mission-result-browser-roundtrip.test.mjs`.
- Updated `docs/verification/verification-matrix.md` to record the implemented local persistence/browser-viewer scope, the new integration evidence, the remaining real-browser acceptance gaps, and the precise variable-mass internal-flow entry blocker recorded by Flight Physics on 2026-12-01.
- The happy-path case writes an actual version-1 file with `writeMissionResultFile`, reads its emitted bytes, decodes strict UTF-8 JSON with `decodeMissionResultBytes`, verifies the writer-produced canonical-payload SHA-256 through the browser loader's Web Crypto path, restores the mission/telemetry domain payload, and projects the restored archive into renderer-neutral frames.
- The fixture uses two contiguous telemetry snapshots at the explicit mission start/end instants, one identified vehicle, an explicit reference frame, metre-valued positions and a scalar-last unit body-to-reference-frame quaternion. Assertions check the persisted digest, mission identity, integration endpoint, sequence, exact frame instants, vehicle identity/frame, positions and orientation.
- The error-path case modifies the bytes of a writer-produced file without updating its digest. Browser restoration rejects the document with the SHA-256 integrity error before domain restoration/projection.
- Test and matrix commit: `423f011178f59e6fbdb409cc6d5ba87e6498b074` (`test(vv): verify persisted result browser round-trip`).

### Verification

- Push CI [run 46625210348](https://github.com/Lukasper42/Symulator/actions/runs/46625210348): succeeded on `423f011178f59e6fbdb409cc6d5ba87e6498b074`. The actual job log confirms `npm run verify`, quality-policy check, strict TypeScript typecheck, production build, and **281 passed, 0 failed, 0 skipped**.
- PR CI [run 46625218895](https://github.com/Lukasper42/Symulator/actions/runs/46625218895): succeeded on the same SHA with the same checks and **281 passed, 0 failed, 0 skipped**.
- Local format, typecheck, build and test commands were not run because this execution used repository/GitHub Actions APIs without a checked-out local package runtime. `package.json` defines no formatter script.
- The new test runs the browser loader module under Node with `node:crypto` Web Crypto. It is not a real-browser test. No browser automation, visual snapshot, keyboard-only review, accessibility scan, coverage measurement, benchmark, physical-model validation, flight-data replay, uncertainty campaign or operational qualification was run.

### Sources and evidence basis

- Project acceptance policy: `docs/quality/ENGINEERING-ACCEPTANCE-STANDARD.md`, §§6.11 (application/API integration) and 6.12 (persistence, telemetry and provenance), which require cross-module workflow and export/import/replay round-trip evidence.
- Production boundaries inspected: `scripts/mission-result-store.mjs`, `scripts/persistence-json.mjs`, `web/mission-result-loader.js`, `web/mission-viewer.js`, `src/persistence/mission-result.ts`, and `src/visualization-3d/telemetry-projection.ts`.
- Existing feature evidence inspected: `tests/persistence/mission-result-store.test.mjs`, `tests/visualization-3d/mission-result-loader.test.mjs`, `tests/visualization-3d/mission-viewer-geometry.test.mjs`, and `tests/application/mission-viewer-server.test.mjs`.
- No external scientific reference is applicable to this software data-interchange test. Its oracle is the explicit version-1 file/schema contract and the declared synthetic telemetry fixture. The test checks consistency between Node SHA-256 output and the browser loader's Web Crypto verification; it is not an independent cryptographic known-answer test.

### Limitations and next step

- This is SV integration evidence only. SHA-256 detects accidental payload changes; it is not a signature, authenticity proof or authorization control. The local result adapter remains a create-only local-file adapter, not database/cloud backup or multi-host persistence.
- The test does not execute a browser engine or exercise actual file-picker/UI state. Phase 6 still lacks real-browser end-to-end workflows, keyboard-only/manual focus review, automated accessibility scanning and visual regression evidence.
- The variable-mass 6-DOF blocker remains: the static cylindrical liquid-column geometry and its mass-property rates do not determine the internal fluid velocity field, `H_internal` or its body-axis rate. The tank-outlet versus nozzle-exit control-volume boundary, retained feed/chamber/nozzle inventory and exact frame/time-bound flow state must be defined by the owning Flight Physics work area before V&V can add a physically meaningful coupled conservation case.
- Next bounded V&V task: run real-browser file-load success/failure-preservation tests and accessibility review once a browser automation environment is part of the repository's supported CI workflow. Do not represent the current Node loader integration test as browser acceptance.


## 2026-12-05 — audit of real Chromium mission-viewer acceptance

### Live inventory and selected task

- Re-read `ROADMAP.md`, `ARCHITECTURE.md`, `DEVELOPMENT.md`, `README.md`, `package.json`, `.github/workflows/ci.yml`, PR #1, current branch HEAD, recent commits, verification matrix and V&V progress record.
- Also inspected `scripts/verify-mission-viewer-browser.mjs`, `web/mission-result-loader.js`, `web/mission-viewer.js` and the existing writer-to-loader V&V test.
- Branch HEAD before the documentation update: `a2d7e5a5e8bc3fe6df9b97b7aaadd99ad67bd7c5`. PR #1 was open, unmerged, based on `master`, and pointed at this same HEAD.
- Recent work had added a real Chromium acceptance script to CI. This superseded the 2026-12-01 statement that no browser automation was run, but the V&V matrix and progress record had not yet recorded that evidence.
- Selected exactly one bounded task: audit the browser test and actual final-HEAD push/PR workflow logs, then reconcile the V&V evidence documents. No application code, test code, CI workflow or physical model was changed.

### Evidence audited

- `scripts/verify-mission-viewer-browser.mjs` launches headless Chromium, starts the actual local viewer server and uses CDP to select a valid persisted file through the browser file input.
- It checks loaded mission summary, telemetry values and time, Home-key sample selection, Tab focus traversal, Space activation of a camera control, selected accessibility-tree roles/names, rejection of a tampered file while preserving the previous valid view, and absence of uncaught page exceptions.
- The script contains one Node test case that exercises this end-to-end browser workflow. Accessibility assertions cover a small semantic subset only.
- Updated `docs/verification/verification-matrix.md` with the exact scope, evidence state, workflow/job IDs, limitations and the superseded portion of the previous browser-gap statement.

### CI evidence on exact pre-change HEAD

- Push CI [run 47493717696](https://github.com/Lukasper42/Symulator/actions/runs/47493717696), job 145591975304: completed successfully. Logs show `npm run verify` with the Node test runner reporting 290 tests, followed by `npm run test:browser`; the Chromium subtest passed.
- PR CI [run 47493712834](https://github.com/Lukasper42/Symulator/actions/runs/47493712834), job 145591959270: completed successfully with the same 290-test command and one passing Chromium browser test.
- Both runs target exactly `a2d7e5a5e8bc3fe6df9b97b7aaadd99ad67bd7c5`.
- No local commands were run in this API-only session. No new test was added, so this run contributes evidence reconciliation, not new execution coverage.

### Limitations and next step

- Browser evidence is limited to one headless Chromium build on GitHub Ubuntu and one synthetic mission-result fixture.
- Accessibility-tree role/name checks are not a WCAG 2.2 audit. No automated axe/Accessibility Insights scan, contrast assessment, responsive viewport matrix, visual regression, manual keyboard-only review across all controls, or screen-reader evaluation is recorded.
- Cross-browser/OS coverage and browser-version pinning are not established by this V&V run.
- SHA-256 is only a corruption/integrity check; it is not authenticity or authorization.
- Next bounded V&V task: audit the test's keyboard/focus assertions against the actual viewer's full interactive control set and, if a concrete missing contract is found, add a deterministic browser regression without duplicating ordinary UI tests. Otherwise, record a precise accessibility evidence blocker and request a defined WCAG test scope from the Application owner.
