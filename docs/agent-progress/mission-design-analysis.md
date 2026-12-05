# Mission Design & Analysis — Agent Progress

## 2026-11-27 — circular Hohmann transfer reference baseline

### Task selection

The live branch had no pre-flight transfer-design API. Existing orbital mechanics provides point-mass gravity and instantaneous osculating elements, while mission analysis owns phase execution and replay. No traceable launch-site, launch-window, vehicle-performance or ephemeris inputs were available for a higher-fidelity targeting or optimization task.

Selected one bounded, analytically closed task: provide a two-impulse Hohmann reference between two distinct coplanar circular orbit radii. This is a pre-flight trade calculation; it does not duplicate the mission runner, modify flight physics, or implement in-flight GNC.

### Implemented

- Added the public `mission-design` module and package subpath export.
- Added `computeCircularHohmannTransfer` with explicit primary-body and caller-declared inertial-frame identities, SI radii, positive gravitational parameter, and required gravitational-parameter source ID/version/URI.
- Returns transfer semi-major axis, circular and transfer speeds, signed tangential departure/arrival impulses (positive prograde, negative retrograde), each impulse magnitude, total delta-v magnitude, transfer half-period, model version and explicit assumptions.
- Uses the vis-viva expression in the scaled form `sqrt(mu / r) * sqrt(2 - r / a)`; rejects invalid input, unrepresentable semi-major axes, non-finite derived values and impulse differences that Float64 cannot resolve. Results and nested provenance/assumption objects are immutable.
- Updated public architecture, roadmap and README documentation without claiming Phase 5 or mission feasibility complete.

### Analytical model

For initial and target circular radii `r1` and `r2`, gravitational parameter `mu`, and transfer semi-major axis `a = (r1 + r2) / 2`:

- Circular speed: `vc(r) = sqrt(mu / r)`.
- Transfer speed at either apsis: `vt(r) = sqrt(mu / r * (2 - r / a))`.
- Signed burns along local prograde: `dv1 = vt(r1) - vc(r1)`, `dv2 = vc(r2) - vt(r2)`.
- Total ideal delta-v: `abs(dv1) + abs(dv2)`.
- Transfer time: `pi * a * sqrt(a / mu)`.

### Verification evidence

- Added six Node regression tests covering an Earth LEO-to-GEO analytic case, inward/outward sign and reversal symmetry, specific-energy equality at both apses, angular-momentum equality, dimensional scaling, deterministic immutable output, invalid inputs/provenance and Float64 overflow rejection.
- GitHub Actions push run: https://github.com/Lukasper42/Symulator/actions/runs/46047928291 — succeeded.
- GitHub Actions PR run: https://github.com/Lukasper42/Symulator/actions/runs/46047934709 — succeeded.
- Both workflows ran the repository's `npm run verify` gate (strict TypeScript typecheck, production build and complete Node suite): **207 passed, 0 failed**.
- Local typecheck/build/tests were not run in this GitHub-API-only execution environment. No benchmark, browser test, propagated trajectory, ephemeris comparison or physical/vehicle validation was run.

### Commit and files

Implementation commit: `83e3c75b3730b0e319a94cd60b23380192c7f673`

- `src/mission-design/circular-hohmann-transfer.ts`
- `src/mission-design/index.ts`
- `src/index.ts`
- `package.json`
- `tests/mission-design/circular-hohmann-transfer.test.mjs`
- `ARCHITECTURE.md`
- `ROADMAP.md`
- `README.md`

The change is on `feat/phase-1-deterministic-kernel` and remains part of existing PR #1. The branch was 144 commits ahead of `master` and zero behind at verification; PR #1 remained open and unmerged.

### Sources and provenance

No external reference dataset or vehicle parameter was introduced. The test case uses the repository's existing Earth standard gravitational parameter constant and independently checks the transfer's specific-energy and angular-momentum invariants. The API requires callers to preserve the source identity/version/URI for the supplied gravitational parameter; it validates non-empty metadata but does not fetch or authenticate that source.

### Limitations and next step

This is an ideal Newtonian single-primary, coplanar circular-orbit, two-instantaneous-tangential-impulse calculation. It does not construct or propagate a Cartesian trajectory; calculate orbit phase, launch epoch or launch window; perform plane changes; model finite burns, staging, engine/vehicle performance or propellant budgets; include perturbations; or propagate uncertainty. The caller must ensure that the gravitational parameter belongs to the selected primary and that the declared frame is inertial. No mission/vehicle feasibility, flight accuracy, qualification or readiness is implied.

Next bounded mission-design work should wait for traceable ephemerides, frame/time contracts and explicit mission constraints before adding launch-window/phase-angle analysis, targeting or performance optimization. A vehicle-coupled delta-v/propellant trade also requires independently sourced vehicle and propulsion data.


## 2026-11-28 — capture validated Hohmann identity inputs once

### Repository inventory and task selection

- Re-inspected `ROADMAP.md`, `ARCHITECTURE.md`, `DEVELOPMENT.md`, `README.md`, `package.json`, the mission-design implementation and tests, PR #1, the development-branch head, recent commits and the actual CI job logs.
- Pre-change development-branch HEAD: `cfe0d0faced7dc43eac0577df9fbd007931385ae`; `master`: `12893ca8eef75056cf63b2ccb81a82dfe534f231`.
- PR #1 remained open, unmerged and targeted `master`; its head matched the development branch. The branch was 154 commits ahead and zero behind at task selection.
- Selected one bounded mission-design correctness defect in the existing Hohmann input boundary; no launch-window, trajectory-targeting or vehicle-performance feature was started because the repository still lacks traceable ephemerides, mission constraints and vehicle propulsion data.

### Finding and implementation

- `computeCircularHohmannTransfer` read `primaryBody` and `inertialFrame` from the runtime-validated candidate, then read those same properties again from the typed request when constructing the result.
- An object with accessor properties could therefore return a different identity or throw on the second read after validation, allowing a result to diverge from the validated inputs or escape the documented `Result` path.
- Captured both typed identity values once after the non-null object guard, validated those captured values, and reused the same values in the immutable output.
- Added a regression test with accessors that throw if either identity is read more than once. The test verifies one read per property and preservation of the validated identities.
- No orbital equations, model parameters, frames, flight physics, GNC, roadmap completion state or public API shape changed.

### Commit and files

Implementation commit: `efd5474aa51b80c46eef03ff769a139c7c858c23`.

- `src/mission-design/circular-hohmann-transfer.ts`
- `tests/mission-design/circular-hohmann-transfer.test.mjs`

This change is on `feat/phase-1-deterministic-kernel` and remains within existing PR #1. `master` was not modified.

### Verification

- Push CI [run 46174898550](https://github.com/Lukasper42/Symulator/actions/runs/46174898550) — succeeded.
- PR CI [run 46174903291](https://github.com/Lukasper42/Symulator/actions/runs/46174903291) — succeeded.
- Both actual job logs show `npm run verify`: strict TypeScript typecheck, production build and complete Node.js suite — **222 passed, 0 failed**.
- Local format/typecheck/build/test commands were not run in this GitHub-API-only session. The repository defines no dedicated formatter script.
- No benchmark, browser test, propagated trajectory, ephemeris comparison, vehicle-performance analysis or physical validation was run.

### Sources, limitations and next step

- No external scientific source or new physical reference value was needed; this is a runtime input-capture defect, not an orbital-mechanics change.
- The Hohmann calculator remains an ideal single-primary, coplanar circular-orbit, two-instantaneous-impulse reference. It does not authenticate gravitational-parameter provenance or the caller's inertial-frame declaration and does not establish vehicle feasibility.
- Launch-window/phase-angle analysis and vehicle-coupled propellant trades remain blocked on traceable ephemerides, explicit frame/time/mission constraints and independently sourced vehicle/propulsion data.
- Next mission-design work should address those prerequisites before introducing higher-fidelity targeting or optimization.

## 2026-11-29 — contain throwing Hohmann request accessors

### Repository inventory and task selection

- Re-inspected `ROADMAP.md`, `ARCHITECTURE.md`, `DEVELOPMENT.md`, `README.md`, `package.json`, the mission-design implementation/tests, mission-analysis contracts and phase-session implementation, PR #1, branch HEAD, recent commits and the actual latest push/PR CI job logs.
- Pre-change development-branch HEAD: `e3bc5b1c2cec82e1cad02bf04be61578d142c980`; `master`: `12893ca8eef75056cf63b2ccb81a82dfe534f231`. The branch was 168 commits ahead and zero behind. PR #1 was open, unmerged and targeted `master`.
- The current branch's latest pre-change push and PR workflows both ran `npm run verify`: strict TypeScript typecheck, production build and **249 passed, 0 failed**.
- Selected one bounded defect in the owned `mission-design` input boundary. The prior identity-capture fix read accessor properties once, but a getter or proxy trap that threw on that first read still escaped the documented `Result` return path. No mission-analysis checkpoint code, GNC, flight physics or orbital equations were changed.

### Implementation

- Snapshot the primary-body ID, inertial-frame ID, gravitational parameter, orbit radii and provenance fields once inside a guarded property-read boundary.
- Convert exceptions from top-level property access, nested provenance access and record inspection (including a revoked proxy) into `validation.failed`, preserving the original thrown value in `DomainError.cause`.
- Keep all subsequent validation and calculations based only on the captured values; no property is re-read after validation.
- Added regression coverage for a throwing primary-body getter, a throwing provenance-version getter and a revoked request proxy. Existing exactly-once identity-access tests remain in place.
- No orbital equations, model parameters, physical assumptions, public result fields or feasibility claims changed.

### Commit and files

Implementation commit: `87a6884f86339cb439f1bddb958961da4ebee31b`.

- `src/mission-design/circular-hohmann-transfer.ts`
- `tests/mission-design/circular-hohmann-transfer.test.mjs`

Architecture contract update: `ARCHITECTURE.md`. This progress record is maintained in `docs/agent-progress/mission-design-analysis.md`.

### Verification evidence

- Push CI [run 46294843561](https://github.com/Lukasper42/Symulator/actions/runs/46294843561) — succeeded.
- PR CI [run 46294848412](https://github.com/Lukasper42/Symulator/actions/runs/46294848412) — succeeded.
- Both actual job logs show `npm run verify`: strict TypeScript typecheck, production build and complete Node.js suite — **250 passed, 0 failed, 0 skipped**.
- Local typecheck/build/test commands were not run: this environment could access GitHub through the repository connector but could not resolve `github.com` for a local checkout. The repository has no dedicated formatter script.
- No browser test, benchmark, propagated trajectory, ephemeris comparison, vehicle-performance analysis or physical validation was run.

### Sources, limitations and next step

- No external scientific reference or new physical parameter was needed. This is an input-boundary/error-path correction; the Hohmann equations and their existing analytic energy/angular-momentum reference tests are unchanged.
- The calculator remains an ideal Newtonian single-primary, coplanar circular-orbit, two-instantaneous-impulse reference. It does not authenticate the gravitational-parameter provenance or inertial-frame declaration and does not establish vehicle feasibility.
- Launch-window/phase-angle analysis and vehicle-coupled propellant trades remain blocked on traceable ephemerides, explicit frame/time/mission constraints and independently sourced vehicle/propulsion data.
- Next mission-design work should address those prerequisites before adding targeting, optimization or performance trades.


## 2026-12-01 — preserve small Hohmann impulses for near-equal radii

### Repository inventory and task selection

- Re-inspected the live `ROADMAP.md`, `ARCHITECTURE.md`, `DEVELOPMENT.md`, `README.md`, mission-design source/tests, PR #1, recent commits, branch head and actual push/PR CI.
- Pre-change branch head: `5b6dc7fc65b798fdeaba3cf1a230190fbd2b33d2`; `master`: `12893ca8eef75056cf63b2ccb81a82dfe534f231`. The branch was 187 commits ahead and zero behind. PR #1 remained open, unmerged and targeted `master`.
- Both pre-change workflows on the branch head succeeded. The push job log confirms `npm run verify`, acceptance-policy check, strict TypeScript typecheck, production build and **282 passed, 0 failed, 0 skipped**.
- Selected one bounded numerical-correctness defect in the owned circular Hohmann reference calculator. No launch-window or vehicle-performance feature was started because the required traceable ephemerides, mission constraints and propulsion data are still absent.

### Finding

- For `r1 = 7,000,000 m` and `r2` two successive representable Float64 values above `r1`, the transfer semi-major axis is representable, but `2 - r1/a` rounds to exactly `1`. Subtracting the rounded transfer speed from the circular speed therefore produced a zero departure impulse, and the calculator rejected the distinct-radius request.
- A standalone Node 22.16.0 IEEE-754 probe reproduced the cancellation: the old departure difference was `0 m/s`, while the rationalized analytic expression yielded approximately `5.019864127377542e-13 m/s`. This is a numerical representability defect, not evidence about physical orbit accuracy.

### Implementation

- Evaluate the departure and arrival vis-viva factors as the opposite apsis radius divided by the transfer semi-major axis.
- Compute the signed radius difference relative to the semi-major axis and rationalize `sqrt(x) - 1` as `(x - 1) / (sqrt(x) + 1)` for each impulse. This avoids subtracting two rounded absolute speeds.
- Add a regression test using two adjacent Float64 steps at a 7,000,000 m radius. It verifies nonzero outward impulses, inward sign/reversal symmetry, the representable semi-major axis, and the rationalized analytic reference values.
- Preserve the existing absolute speed outputs and explicitly document that those values can round equal when a separately computed impulse is smaller than one speed ULP.
- No flight-physics, GNC, mission-runner or external-data code changed.

### Files

- `src/mission-design/circular-hohmann-transfer.ts`
- `tests/mission-design/circular-hohmann-transfer.test.mjs`
- `ARCHITECTURE.md`
- `docs/agent-progress/mission-design-analysis.md`

### Verification

- Standalone Node 22.16.0 numerical probe: passed; reproduced the old zero result and confirmed positive rationalized impulses in both directions.
- Local package typecheck/build/full test suite: not run; this execution has no checked-out repository or installed project dependencies.
- Implementation commit: `18c8a22cbef07e61a025693f2bde8e09cc357690`.
- Push CI [run 46715960853](https://github.com/Lukasper42/Symulator/actions/runs/46715960853) — succeeded.
- PR CI [run 46715973307](https://github.com/Lukasper42/Symulator/actions/runs/46715973307) — succeeded.
- Both actual job logs show `npm run verify`: acceptance-policy check, strict TypeScript typecheck, production build and complete Node suite — **283 passed, 0 failed, 0 skipped**.
- No browser, benchmark, propagated trajectory, ephemeris comparison, vehicle-performance analysis or physical validation was run.

### Sources, limitations and next step

- No external scientific reference or new physical parameter was introduced. The change follows algebraically from the existing Newtonian two-body vis-viva relation and the existing Earth test gravitational parameter.
- The calculator remains an ideal single-primary, coplanar circular-orbit, two-instantaneous-impulse reference. It does not propagate a trajectory, calculate launch windows, include perturbations, estimate uncertainty, or establish vehicle/mission feasibility.
- Launch-window/phase-angle analysis and vehicle-coupled propellant trades remain blocked on traceable ephemerides, explicit frame/time/mission constraints and independently sourced vehicle/propulsion data.
- Next step: retain the analytical reference boundary until those prerequisites exist; do not infer a launch window or vehicle feasibility from this calculator.


## 2026-12-02 — avoid intermediate overflow/underflow in Hohmann outputs

### Repository inventory and task selection

- Re-inspected the live `ROADMAP.md`, `ARCHITECTURE.md`, `DEVELOPMENT.md`, `README.md`, mission-design implementation/tests, PR #1, development-branch HEAD, recent commits and actual GitHub Actions state.
- Pre-change branch HEAD: `c70fb49415f54cadcb05ee8bec5c0e946f733c78`; `master`: `12893ca8eef75056cf63b2ccb81a82dfe534f231`. The branch was 207 commits ahead and zero behind. PR #1 was open, unmerged and targeted `master`.
- The pre-change push and PR workflows on `c70fb494...` both succeeded. Their job logs show the acceptance-policy check, strict TypeScript typecheck, production build, **288 Node tests (288 passed, 0 failed, 0 skipped)** and **1 Chromium browser acceptance test (1 passed)**.
- Selected one bounded numerical-correctness defect in the owned circular Hohmann calculator. Launch-window, trajectory-targeting and vehicle-performance features remain out of scope because authoritative ephemerides, explicit mission frame/time constraints and independently sourced vehicle/propulsion inputs are not present.

### Finding

- For the finite SI inputs `mu = 1e-300 m^3/s^2`, `r1 = 1e100 m`, and `r2 = 2e100 m`, the prior intermediate `mu / r1` underflowed to zero and `a / mu` overflowed to infinity, although the requested circular speeds, signed impulses and Hohmann half-period are all positive finite Float64 values.
- An independent 80-digit decimal calculation gives initial speed `1e-200 m/s`, target speed approximately `7.071067811865475244e-201 m/s`, departure impulse approximately `1.547005383792515290e-201 m/s`, arrival impulse approximately `1.297565119969217599e-201 m/s`, and transfer time approximately `5.771474235728387992e300 s`. This is a numerical range test, not a physical mission scenario or a sourced celestial-body parameter.

### Implementation

- Compute circular speeds as `sqrt(mu) / sqrt(r)`, avoiding the underflow-prone intermediate `mu / r`.
- Evaluate `pi * a^(3/2) / sqrt(mu)` with a multiplication order selected from the SI numeric magnitude of `a`, avoiding the overflow-prone intermediate `a / mu` while retaining final positive finite results.
- Retain explicit rejection when required outputs are themselves zero or non-finite.
- Added a regression case for the finite large-radius/small-`mu` calculation and a boundary case whose final transfer time is genuinely unrepresentable.
- Follow-up test commit `4dce19fa3fe4c50d3dbd27ebe25d70e58debd262` also exercises the `a < 1 m` multiplication-order branch with `mu = Number.MIN_VALUE`, radii 0.05 m and 0.15 m: the direct `a / mu` intermediate overflows, while the final half-period remains finite.
- No mission-runner, GNC, core flight-physics, vehicle parameter, model version, frame contract or orbital assumption changed.

### Implementation commit and files

Implementation commit: `c1044beffd8fd2222f5d323bd1efa3c7133ff304`.

Follow-up regression-test commit: `4dce19fa3fe4c50d3dbd27ebe25d70e58debd262`.

- `src/mission-design/circular-hohmann-transfer.ts`
- `tests/mission-design/circular-hohmann-transfer.test.mjs`
- `ARCHITECTURE.md`

This progress-record update is a separate documentation commit.

### Verification status

- Independent Python IEEE-754 probe reproduced the old intermediate values (`mu/r1 = 0`, `a/mu = Infinity`) and confirmed the reordered expressions return finite positive outputs matching the 80-digit decimal reference to Float64 precision.
- Local project typecheck/build/test and browser acceptance were not run: no repository checkout or installed project dependencies were available; a local GitHub clone attempt failed because the execution environment could not resolve `github.com`.
- No GitHub Actions run had been created for implementation commit `c1044be...` at the time this record was written. The latest actual CI evidence remains the successful pre-change runs [push 46892151674](https://github.com/Lukasper42/Symulator/actions/runs/46892151674) and [PR 46892167978](https://github.com/Lukasper42/Symulator/actions/runs/46892167978). Those runs do not verify `c1044be...`; CI for the new commit remains unverified.
- No dedicated formatter script is defined in `package.json`.

### Sources, limitations and next step

- No external scientific source or physical reference parameter was introduced. The change is an algebraic/numerical evaluation of the existing two-body circular-speed, vis-viva and Hohmann half-period expressions.
- The model remains an ideal Newtonian single-primary, coplanar circular-orbit, two-instantaneous-impulse reference. It does not propagate a Cartesian trajectory, calculate launch windows, include perturbations, estimate uncertainty or establish vehicle/mission feasibility.
- Next step: obtain an actual CI run on the implementation commit before treating this change as fully verified; continue to require traceable ephemerides, mission frame/time contracts and sourced vehicle/propulsion data before adding higher-fidelity mission design.


## 2026-12-04 — restore a meaningful derived-overflow regression after stable formula changes

### Repository inventory and finding

- Re-inspected the live roadmap, architecture, development guide, README, mission-design source/tests, PR #1, branch HEAD, recent commits and Actions state. Current branch HEAD at inspection: `f9be71d208f74ecf1d61e5d0450211847bf63f5f`; branch is 214 commits ahead of `master`, zero behind. PR #1 remains open and unmerged.
- The latest PR workflow on `f9be71d208f74ecf1d61e5d0450211847bf63f5f` failed in the complete Node suite: 289 passed, 1 failed. The failing test was `derived Float64 overflow is reported instead of returning a non-finite plan` at `tests/mission-design/circular-hohmann-transfer.test.mjs:231`.
- The test used `mu = Number.MAX_VALUE`, radii 0.5 m and 1 m. After the stable square-root evaluation introduced earlier, those inputs produce finite speeds and transfer time; the test's expectation of failure was obsolete. This is a test defect, not evidence that the implementation returned a non-finite result.

### Bounded correction

- Updated the regression input to `mu = Number.MAX_VALUE`, `r1 = 1e-310 m`, `r2 = 2e-310 m`. The radii and transfer semi-major axis remain positive finite Float64 values, but the circular speed `sqrt(mu) / sqrt(r1)` is not representable as a finite Float64 value. The expected `validation.failed` result now tests a genuinely unrepresentable derived output.
- No production source, physical model, frame contract, mission runner or GNC code changed.

### Files and evidence

- `tests/mission-design/circular-hohmann-transfer.test.mjs` — changed only the input values in the existing derived-overflow test.
- The observed failing PR run is [47184389881](https://github.com/Lukasper42/Symulator/actions/runs/47184389881); its job log records 289 passing tests and the single obsolete assertion above. The other mission-design regression cases passed in that same run.
- Local typecheck/build/test and browser checks were not run in this automation environment. A new GitHub Actions run must verify the corrected test on the resulting commit.

### Limitations and next step

- This change corrects the test's boundary case; it does not add physical validation or extend the Hohmann model's domain beyond representable Float64 outputs.
- Next step: inspect the newly triggered push and PR workflows on the correction commit. If the suite exposes another failure, reconcile it before further mission-design work.
