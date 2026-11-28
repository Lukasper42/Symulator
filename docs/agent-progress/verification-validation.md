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
