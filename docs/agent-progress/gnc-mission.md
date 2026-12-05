# GNC & mission engineering progress

## 2026-11-23 — fixed-attitude quaternion PD regulator

**Base commit:** `320b435b48148081f056409cd943dec7c693e5bc`  
**Implementation commit:** `a02e5e13ec2e1dbe3bdbfcc7f81c935646c07130`

### Implemented
- Added the public `guidance-control` module and package export.
- Added `evaluateAttitudeRegulationController`, a pure fixed-attitude quaternion PD controller for a constant rigid-body inertia tensor.
- Relative attitude uses `conjugate(q_current) ⊗ q_desired`, with the scalar-last Hamilton convention and a deterministic shortest-arc sign choice. The rotation-vector error is expressed in current body axes.
- The computed-torque command is `I * (Kp * attitudeError - Kd * omega) + omega × (I * omega)`. Gains are diagonal angular-acceleration/rate gains (s⁻² and s⁻¹); the output is bounded independently on each body axis.
- The output retains unconstrained moment, commanded moment and saturation flags.
- Integrated the optional target/settings into `SixDofRocketFlightConfiguration`; the controller is evaluated from the current ODE state and its moment is added to the existing external body moment.
- Added unit tests for a 90-degree target, quaternion sign equivalence, gyroscopic cancellation, rate damping, per-axis saturation, invalid gains/inertia and six-DOF coupling.

### Reference basis
- Wie, B., Weiss, H. & Arapostathis, A. (1989), “Quaternion Feedback Regulator for Spacecraft Eigenaxis Rotations,” *Journal of Guidance, Control, and Dynamics*, 12(3), 375–380. DOI: https://doi.org/10.2514/3.20418. The paper describes quaternion error/body-rate feedback and gyroscopic decoupling.
- Sanner, R. M. (1995), “Stable Adaptive Neurocontrollers for Spacecraft and Space Robots,” NASA N95-27385, Section 2. https://ntrs.nasa.gov/api/citations/19950020964/downloads/19950020964.pdf. Provides rigid-body attitude dynamics, quaternion error definitions and conventional control-law context.

The implemented law is a deliberately narrower fixed-reference computed-torque PD baseline, not a reproduction of either paper's full controller or proof.

### Scope and limitations
- Fixed desired attitude; zero desired angular rate.
- Constant, symmetric positive-definite body inertia tensor.
- Ideal body moment is applied directly at ODE derivative evaluation points; this is not a sampled onboard controller.
- No guidance trajectory generation, navigation estimator, sensor errors, TVC/actuator dynamics, delays, rate limits, flexible modes, disturbance observer, fault management or complete closed-loop stability proof.
- Independent per-axis saturation can prevent exact gyroscopic cancellation. Gain values require vehicle-specific analysis; no flight-readiness claim is made.

### Verification
- Local typecheck/build/tests: not run in this GitHub-API-only execution environment.
- Push CI for implementation commit `a02e5e13ec2e1dbe3bdbfcc7f81c935646c07130`: [run 45195703317](https://github.com/Lukasper42/Symulator/actions/runs/45195703317) succeeded.
- Pull-request CI for the same commit: [run 45195715867](https://github.com/Lukasper42/Symulator/actions/runs/45195715867) succeeded.
- Both workflows ran `npm run verify`: strict TypeScript typecheck, production build and complete Node suite — **123 passed, 0 failed**.
- The first implementation attempt exposed one incorrect expected torque value in a new unit test (not a production-code failure); the expected value was corrected in commit `5282d24a75f2717512ec32f4dc81cd2944043798`. A separate six-DOF closed-loop coupling test was then added in the implementation commit above.
- The successful CI tests establish software-level contract/reference behavior only; they do not establish controller stability for arbitrary vehicles or operating envelopes.


## 2026-11-23 — bounded two-axis TVC actuator-rate model

**Base commit:** `634219025e1babce6c8d245ee32f437a67c3b489`  
**Implementation commit:** `6ed909bb19c8d71646fd7592635dfb1ffe2e10d8`  
**Test-fixture correction:** `acafb9a85ca6b2bcfd1f90e77c1aac13dbd4c5c9`

### Implemented
- Added `evaluateTvcGimbalActuator` to the public `guidance-control` module.
- Defines two independent generalized gimbal coordinates: pitch about vehicle body Y and yaw about vehicle body Z.
- Each axis uses the explicit continuous-time first-order rate law `rate = clamp((command - actual) / timeConstant, -maximumRate, +maximumRate)`.
- Enforces symmetric mechanical travel and rate limits. At a travel stop, outward rate is zero; inward motion remains available.
- Validates finite SI angles/rates/time constants and rejects actual or commanded angles outside declared travel rather than silently clamping.
- Returns immutable angle derivatives. The integrating vehicle model owns actuator positions and integration state; the actuator function has no hidden state or side effects.

### Flight-physics interface check and deliberate boundary
The existing six-DOF model has a fixed configured body thrust axis and no gimbal-angle state, nozzle rotation sequence, engine/actuator geometry or actuator parameter data. Its engine model is a fixed-nozzle point model. The new API therefore supplies a real, testable actuator derivative law but is not yet wired to the rocket thrust vector. Connecting it now would require inventing vehicle-specific geometry and state that the repository does not define.

### Verification
- GitHub Actions push CI for `acafb9a85ca6b2bcfd1f90e77c1aac13dbd4c5c9`: [run 45220615992](https://github.com/Lukasper42/Symulator/actions/runs/45220615992) — succeeded.
- GitHub Actions pull-request CI for the same commit: [run 45220631692](https://github.com/Lukasper42/Symulator/actions/runs/45220631692) — succeeded.
- Both workflows executed `npm run verify`: strict TypeScript typecheck, production build, and complete Node suite — **130 passed, 0 failed**.
- The initial implementation commit `6ed909bb19c8d71646fd7592635dfb1ffe2e10d8` had one failing test fixture: it called the SI constructor with NaN, which correctly throws before reaching the public actuator validation boundary. The fixture was corrected to pass raw invalid values to the boundary; production code did not require a change. The corrected commit above is the verified implementation state.
- Local format/typecheck/build/test commands were not run; this execution used GitHub Actions as the verification environment.
- No external actuator parameter values or physical reference data were used. This generic first-order model is not vehicle-identified and is not evidence of TVC performance or closed-loop stability.

### Remaining integration requirements
- Obtain authoritative vehicle-specific maximum deflection, maximum rate and response time constant.
- Define the engine/nozzle gimbal rotation sequence, body-axis mapping and thrust application-point geometry.
- Add actuator position to the integrated six-DOF state and verify thrust-vector/moment coupling against independent geometry cases before connecting the attitude controller.


## 2026-11-24 — time-tagged attitude GNC handoff contract

**Base commit:** `a59e883d74c9de7c6228f2ce7ecfc55deb375960`  
**Implementation commit:** `ac1c40db146e759a9bbcb38d4bdcf2a935f6ebd0`

### Repository decision

The current branch already contains a fixed-attitude quaternion PD controller and a standalone two-axis TVC actuator-rate law. Flight physics provides a 14-state rigid-body baseline with fixed configured thrust axis and constant inertia during each burn, but no integrated gimbal-angle state, nozzle rotation sequence or vehicle-specific actuator geometry. Therefore this increment does not connect TVC to six-DOF dynamics and does not modify mission transition physics.

### Implemented

- Added an attitude-specific Guidance reference with a body-to-inertial target quaternion, vehicle/body/inertial frame IDs, source model/version and inclusive validity interval.
- Added an externally supplied Navigation estimate with body-to-inertial attitude, body-expressed angular rate, exact sample TimeInstant, estimator identity/version and explicit valid/degraded/invalid quality.
- Added evaluateAttitudeControl as the Control handoff. It requires matching vehicle identity, exact body/inertial frame identity, valid and ordered guidance time bounds, navigation sample inclusion, matching epoch/time standard, non-empty provenance and valid navigation quality.
- The output is an immutable, time-tagged ideal body-frame moment request with unconstrained moment, saturation flags, controller identity/version and Guidance/Navigation provenance.
- Degraded and invalid navigation quality fail closed. The existing lower-level fixed-attitude controller API remains available and unchanged.

### Verification

- Added 10 focused contract tests for nominal output, target response, vehicle/frame mismatch, epoch mismatch, reversed/out-of-range validity, inclusive boundaries, degraded/invalid quality, malformed quality, non-finite rates, invalid quaternion, missing provenance, determinism and input immutability.
- Local typecheck/build/tests: not run; this execution used the GitHub repository/Actions interface and did not have a checked-out working tree.
- Push CI for implementation commit: [run 45403727489](https://github.com/Lukasper42/Symulator/actions/runs/45403727489) — succeeded.
- Pull-request CI for implementation commit: [run 45403738034](https://github.com/Lukasper42/Symulator/actions/runs/45403738034) — succeeded.
- Both Actions jobs completed the workflow verification step; strict TypeScript check, production build and complete Node suite passed: **163 passed, 0 failed**.

### Sources and scientific scope

- Internal contract basis: ARCHITECTURE.md, DEVELOPMENT.md, foundation TimeInstant/epoch validation, the existing quaternion mathematics API, and the existing attitude-regulation controller.
- No new physical equation, actuator parameter, reference value or performance claim was introduced. The existing computed-torque PD implementation is reused.
- No external scientific source was required for this interface-only increment.

### Limitations

- This is an attitude-channel boundary, not a complete GNC stack. It has no translational/trajectory guidance generator, navigation estimator, sensor model, covariance/uncertainty propagation, asynchronous input resampling or controller scheduler.
- The controller remains fixed-target with zero desired angular rate, constant inertia and ideal direct moment output.
- The returned body moment is not a TVC actuator command. Gimbal geometry, vehicle-specific travel/rate/response data and integrated actuator state are still absent.
- No closed-loop robustness, flight safety, qualification or vehicle-specific accuracy is claimed.

### Next open step

Define translational guidance and navigation state contracts only after the mission trajectory representation, reference frame/time contract and estimator measurement/uncertainty sources are explicit. Do not invent sensor noise, covariance or trajectory data. Keep TVC-to-six-DOF coupling blocked until verified nozzle geometry and vehicle-specific actuator data exist.

## 2026-11-25 — translational GNC entry gate (blocked; no speculative interface)

**Inspected branch HEAD:** `1a73fa2178a60afa4bcd02dd91a85094f55e7630`  
**Blocker record commit:** `9790a107e3498fbf454314e1b653dbab98d02dd1`  
**Progress-record sync commit:** `bc9e2968b86b795fa0ebb43002f05efc81c83f5c`  
**Decision:** No translational guidance/navigation API or controller was added in this run. The repository does not yet define the trajectory and navigation measurement contracts that such an API would have to preserve.

### Repository evidence

- `src/mission-analysis/contracts.ts`: `MissionExecutionPlan` represents ordered mission phases, positive durations, optional phase-boundary events, solver settings and data-source references. It contains no time-indexed desired position/velocity trajectory, trajectory interpolation policy, target frame, or trajectory validity contract.
- `src/mission-analysis/mission-runner.ts`: mission execution schedules registered events at phase end instants and advances the deterministic runtime by phase duration. It does not generate or interpolate a flight trajectory.
- `README.md`: the headless mission input is explicitly bounded to an Earth-only, single-burn configuration. Its telemetry export contains actual initial and final states, not a sampled guidance path.
- `src/guidance-control/attitude-gnc-boundary.ts`: `AttitudeNavigationEstimate` is attitude-only (body-to-inertial quaternion and body angular rate). It has a timestamp and coarse valid/degraded/invalid quality, but no translational state, sensor measurements, estimator state, covariance, uncertainty model, or measurement provenance.
- `src/flight-dynamics/six-dof-rocket-flight.ts`: the 14-component 6-DOF state contains translational position/velocity, but this is the propagated plant state, not an independently produced navigation estimate. The reference model retains a fixed configured thrust axis and constant body inertia during a burn.
- `src/guidance-control/tvc-gimbal-actuator.ts`: the standalone two-axis rate law has generalized pitch/yaw coordinates only; it does not define nozzle rotation order, thrust-vector mapping, vehicle geometry, or vehicle-identified actuator parameters.
- `src/vehicle-models/cylindrical-propellant-tank-state.ts` and `src/vehicle-models/mass-properties.ts`: the new tank state advances inventory under caller-supplied piecewise-constant mass flow, while mass-property aggregation is a rigid-component calculation. Neither supplies moving-centre-of-mass variable-mass 6-DOF equations or exhaust momentum-flux terms.

### Exact prerequisites to unblock the next translational GNC increment

1. **Guidance source contract:** a versioned, time-tagged reference-state representation with explicitly named position/velocity components, units, central body, frame and origin, epoch/time standard, validity interval, interpolation/extrapolation behavior, source provenance and uncertainty semantics. Optional acceleration must be defined only if the selected guidance method requires it.
2. **Navigation source contract:** the selected measurement sources and estimator model, including sensor/reference frames, measurement timestamps and latency handling, state definition, uncertainty/covariance representation, quality/fault states and source/version provenance. Independent reference data and acceptance tolerances must be identified before implementation.
3. **Control/plant contract before closed-loop coupling:** vehicle-specific actuator geometry and parameters, a defined thrust-vector rotation sequence, and an integrated actuator state. Variable-mass coupling must remain separate until moving-origin and mass-flux equations have independent reference cases.

The missing items are not safely inferable from the current mission phase schedule or from the simulator's own propagated truth state. Using truth as a navigation estimate, inventing sensor noise/covariance, or choosing an undocumented trajectory interpolation policy would create a misleading GNC contract. Therefore the correct result for this run is a documented entry blocker, not placeholder TypeScript.

### Verification and scope

- No production source or test file was changed; no local format, typecheck, build or test command was run.
- Push CI for blocker record commit `9790a107e3498fbf454314e1b653dbab98d02dd1`: [run 45627760925](https://github.com/Lukasper42/Symulator/actions/runs/45627760925) — succeeded.
- Pull-request CI for the same commit: [run 45627772405](https://github.com/Lukasper42/Symulator/actions/runs/45627772405) — succeeded.
- Both workflows ran `npm run verify`: strict TypeScript checking, production build and complete Node suite — **179 passed, 0 failed**.
- The documentation synchronization commit `bc9e2968b86b795fa0ebb43002f05efc81c83f5c` was also verified: push CI [run 45627952883](https://github.com/Lukasper42/Symulator/actions/runs/45627952883) and PR CI [run 45627963102](https://github.com/Lukasper42/Symulator/actions/runs/45627963102) both succeeded; the PR job again reported **179 passed, 0 failed**.
- These CI checks validate the unchanged software baseline and documentation commits; they do not validate a translational GNC model.
- No external physical model or parameter source was used; no new scientific or performance claim was introduced.
- The PR remains open and unmerged. No roadmap exit criterion was marked complete.
### Next open step

Obtain and approve the trajectory reference schema and the navigation measurement/estimator source contract. Then implement one translational Guidance/Navigation boundary with explicit frame/time/uncertainty semantics and independent reference tests. Keep vehicle-coupled TVC and variable-mass staging blocked until their separate physical prerequisites are met.

## 2026-11-26 — reject collapsed final mission phase duration

**Inspected branch HEAD:** `e9ef5da65c47f35a7e76f4a3a0d9f7d17070c080`  
**Implementation commit:** `a85c59b5b89322af01ab05275fab374531e170a1`

### Finding and priority

- `executeMissionPlan` validates that every input phase duration is positive and that their Float64 sum matches the requested run interval within a small summation tolerance.
- `normalizedPhases` then replaces the final duration with `endAt - sum(preceding durations)`. A schedule can pass the sum tolerance even when that normalized final duration is zero or negative due to Float64 rounding. The run would be created before the invalid duration was rejected by the runtime during phase advancement.
- This is a mission-schedule integrity defect: a positive input phase could disappear or reverse at the execution boundary. It was fixed as a preflight validation issue.

### Implemented

- `validatePlan` now calculates the final phase duration exactly as `normalizedPhases` will and rejects non-finite or non-positive results with stable code `simulation.invalid-time`.
- Added a regression case using preceding durations 0.1 s and 0.2 s, a positive 1e-17 s final phase, and a requested 0.3 s endpoint. The case verifies rejection occurs before `runtime.createRun`.
- Documented the normalization and rejection contract in `DEVELOPMENT.md`.
- No physical model, guidance law, vehicle dynamics or roadmap completion state changed.

### Verification

- Push CI for implementation commit: [run 45828438777](https://github.com/Lukasper42/Symulator/actions/runs/45828438777) — succeeded.
- Pull-request CI for implementation commit: [run 45828449730](https://github.com/Lukasper42/Symulator/actions/runs/45828449730) — succeeded.
- Both workflows completed `npm run verify`: strict TypeScript typecheck, production build and complete Node.js suite — **186 passed, 0 failed**.
- Local format/typecheck/build/test commands were not run; this execution used GitHub Actions. The package defines no dedicated formatter script.
- No external scientific source was required: this change concerns discrete schedule validation and Float64 endpoint normalization, not a physical equation or parameter.

### Limitations and next open step

Mission phases still schedule registered boundary events; they do not themselves implement engine cutoff, physical staging, separation impulse, payload deployment or recovery. The mission executor also has no durable pause/resume checkpoint. The separate translational GNC entry gate remains blocked on an approved time-tagged trajectory source contract and a selected navigation measurement/estimator contract with uncertainty semantics and independent reference data. Do not infer either from the propagated truth state.


## 2026-11-27 — total structural validation at the mission-plan boundary

**Inspected branch HEAD:** `577185784f38ad3a125dcbb3b4a46eef90c7f4dc`  
**Implementation commit:** `203435eb5a5399bc6bc043229f990207c81d972a`

### Finding

`validatePlan` dereferenced nested run/scenario epoch values and phase, boundary-event and data-source entries without first checking that those values were non-null objects. JavaScript callers could supply a null plan or malformed nested entry and receive a rejected `executeMissionPlan` promise (a `TypeError`) instead of the documented `Result` error. The affected checks run before simulation execution, so this was an input-boundary and error-contract defect rather than a physical-model issue.

### Implemented

- Added structural guards for the mission plan, run request, scenario, epoch objects, phase entries, boundary-event entries and data-source entries.
- Validates non-empty mission/run/scenario identities, supported UTC/TAI/TT/TDB time standards, matching scenario/end epochs and a positive finite end instant before reading dependent values.
- Retains phase-duration normalization and uniqueness checks; rejects malformed optional checksums instead of accepting an empty checksum.
- All added structural checks complete before `runtime.createRun`.
- Added regression coverage for a null plan, null phase, null boundary event, null data source, missing end instant and missing scenario epoch. The test verifies a stable error result and zero calls to `runtime.createRun`.

### Verification

- Push CI [run 46008683710](https://github.com/Lukasper42/Symulator/actions/runs/46008683710) — succeeded.
- Pull-request CI [run 46008690922](https://github.com/Lukasper42/Symulator/actions/runs/46008690922) — succeeded.
- Both workflows ran `npm run verify`: strict TypeScript typecheck, production build and complete Node.js suite — **201 passed, 0 failed, 0 skipped**.
- Local typecheck/build/tests were not run in this API-only execution environment. No dedicated formatter script is defined.
- No external scientific source was required; no physical equation, model parameter or GNC control law changed.

### Limitations and next step

- The API remains typed as `MissionExecutionPlan`; the runtime guards defend malformed JavaScript inputs at the public boundary. The deterministic runtime still validates the complete scenario graph, while replay-manifest construction checks canonical JSON compatibility of nested payloads and solver settings.
- This change does not add mission pause/resume, persistent checkpoints, automatic engine cutoff, physical staging, restart, payload deployment or recovery transitions.
- Next mission step: define and test a phase-boundary checkpoint/resume contract against the existing runtime lifecycle and replay manifest before implementing physical mission transitions. The translational GNC path remains separately blocked on an approved trajectory-reference contract and navigation measurement/estimator uncertainty model.

## 2026-11-28 — reject collapsed intermediate mission phase boundaries

**Inspected branch HEAD:** `e9708b1d02ac597080a41f082a15e3da04677205`  
**Implementation commit:** `f1c46bfd1aa2ddf3eed6f39b207a23ba2659c3ee`

### Finding and priority

- The existing preflight check required positive finite phase durations, accepted a total-duration mismatch within a Float64 summation tolerance, and required the normalized final duration to remain positive.
- It did not prove that every intermediate cumulative elapsed-time boundary was representable.
- At a large accumulated elapsed value, adding a positive phase duration smaller than the local Float64 spacing can produce the same elapsed value. The runtime still accepts the positive duration and increments its advance sequence, while the phase boundary and any event at that boundary remain at the previous timestamp.
- Reproducer: phase durations `1e16 s`, `1 s`, `1 s`, with requested endpoint `1e16 + 2 s`. The raw sum differs from the endpoint by only 2 s, within the existing scale-dependent tolerance; final normalization remains positive, but the intermediate `1 s` addition does not advance the Float64 elapsed value.

### Implemented

- Retained the normalized duration sequence during plan validation.
- Replayed the exact cumulative Float64 addition order used by mission execution before creating a runtime run.
- Rejected any non-finite or non-increasing cumulative boundary with stable code `simulation.invalid-time`.
- Required the final accumulated boundary to equal the requested elapsed endpoint exactly.
- Added a negative regression test that verifies the collapsed intermediate phase is rejected before `runtime.createRun`, plus a positive large-interval case whose boundaries remain representable.
- Documented the boundary contract in `DEVELOPMENT.md`.
- No physical equations, GNC laws, vehicle parameters or roadmap completion states changed.

### Verification

- Push CI for implementation commit: [run 46151707956](https://github.com/Lukasper42/Symulator/actions/runs/46151707956) — succeeded.
- Pull-request CI for implementation commit: [run 46151711245](https://github.com/Lukasper42/Symulator/actions/runs/46151711245) — succeeded.
- Both workflows ran `npm run verify`: strict TypeScript typecheck, production build and complete Node.js suite — **221 passed, 0 failed, 0 skipped**.
- Actual workflow logs show Node.js 22, `tsc -p tsconfig.json --noEmit`, `tsc -p tsconfig.build.json` and the complete `node --test` suite.
- Local format/typecheck/build/test commands were not run in this GitHub-API-only execution environment. No dedicated formatter script is defined.
- No external scientific source was required: this is a Float64 time-boundary representability check, not a physical model or parameter change.

### Limitations and next step

- This validates representable mission phase timestamps; it does not prove that the chosen phase durations or event schedule are physically correct.
- Mission phases still schedule registered events only. Engine cutoff, stage mass transition, separation impulse, restart, payload deployment and recovery remain separate physical transitions.
- The next mission increment remains an explicit phase-boundary pause/resume session. Durable process-restart recovery requires a runtime checkpoint import/restore contract; the current deterministic runtime is in-memory only.
- Translational GNC remains blocked on an approved time-tagged trajectory source and navigation measurement/estimator contract with uncertainty semantics and independent reference data.
- The current V&V matrix also records an independent COESA source-reconciliation blocker (reference radius, layer pressure precision and kinetic versus molecular-scale temperature semantics); that belongs to Flight Physics ownership and was not changed in this GNC/Mission increment.


## 2026-11-29 — in-process mission phase-boundary checkpoint/resume

**Inspected branch HEAD:** `1787851a8bb55fdf7d8b7b52254aac613d0bcfd3`  
**Implementation commit:** `dcc7a36f8ccaeb0f04e40f2fc55d9bb35132b38c`  
**Typecheck correction / final code commit:** `a381d7c3e84cb76759be2edd1cf0e9e668026049`

### Repository decision

- Re-read the current ROADMAP, ARCHITECTURE, DEVELOPMENT, README, mission runner/contracts/tests, deterministic runtime and PR #1. The branch had advanced beyond the previous GNC report: the latest integrated work includes revisioned mission-configuration persistence, the Hohmann input-boundary fix, and point-stream exhaust angular-momentum flux with independent invariants.
- No concurrent mission phase checkpoint/resume implementation was present. The translational GNC source-contract blockers remain unchanged.
- The deterministic runtime retains complete run state in memory and exposes immutable run lookup, event scheduling and advancement. It does not expose a durable export/import operation for its private scenario registry and pending event payloads. Therefore this increment is explicitly in-process only.

### Implemented

- Added `beginMissionPlan`, which validates the plan, creates the runtime run, binds its initial checkpoint to a replay-manifest fingerprint, and returns before executing the first phase.
- Added `resumeMissionPlan`, which executes exactly one phase and returns either a new immutable checkpoint or a terminal completed/failed outcome. Hosts pause by retaining the checkpoint and resume by supplying it to the next call.
- Checkpoints bind mission ID/version, manifest fingerprint, next phase index, committed snapshot prefix and the exact immutable run object returned by the owning runtime.
- Resume verifies mission/manifest compatibility, kernel/model metadata, phase-prefix timestamps and sequence, processed event IDs, absence of pending events, runtime run status/advance count, and that `getRun` returns the exact checkpoint run object. Stale or cross-runtime checkpoints are rejected before event scheduling or advancement.
- Kept `executeMissionPlan` backward-compatible as a one-shot convenience wrapper over begin/resume.
- Added tests for pause/resume replay equivalence, event processing exactly once across phase boundaries, stale checkpoint reuse, cross-runtime and changed-plan rejection, out-of-band advancement rejection, partial event-scheduling failure/cancellation, and terminal model failure with last-committed-snapshot retention.
- No physical transition (engine cutoff physics, stage mass change, separation impulse, restart, payload deployment or recovery), GNC law, flight model, or roadmap exit criterion was changed.

### Verification

- The first implementation commit's Push and Pull Request workflows failed at strict TypeScript checking because TypeScript did not narrow the terminal progress union after the loop. The one-shot wrapper was corrected to use an explicit terminal-state loop; no runtime behavior or public contract changed in that correction.
- Final code commit Push CI: [run 46270542741](https://github.com/Lukasper42/Symulator/actions/runs/46270542741) — succeeded. Strict typecheck, production build and complete Node suite: **249 passed, 0 failed, 0 skipped**.
- Final code commit Pull Request CI: [run 46270547437](https://github.com/Lukasper42/Symulator/actions/runs/46270547437) — succeeded. Strict typecheck, production build and complete Node suite: **249 passed, 0 failed, 0 skipped**.
- Local format/typecheck/build/test commands were not run; this execution used GitHub repository and Actions interfaces without a checked-out working tree. No dedicated formatter script is defined.
- No external scientific source was required: this increment changes discrete mission-session orchestration, not a physical equation, model parameter or reference value.
- The existing FNV-1a replay-manifest fingerprint remains non-cryptographic change-detection metadata; it is not used as authentication or a security boundary.

### Limitations and next step

- Checkpoint schema v1 is in-process only and must be resumed with the same deterministic runtime instance and the same immutable run object. The caller must be the sole owner of the run and serialize resume calls; out-of-band or concurrent runtime mutation is unsupported.
- The checkpoint does not serialize private scenario/model registrations or pending event payloads and cannot survive process restart. Durable resume requires a kernel-owned checkpoint import/export contract with complete pending-event state and compatible model implementation identities.
- This is not pause/resume for the separate asynchronous six-DOF single-burn application mission. That path needs a flight-dynamics resume boundary and accepted-state telemetry-history continuity.
- Translational GNC remains blocked on an approved time-tagged trajectory source and an independent navigation measurement/estimator contract with uncertainty semantics and reference data. Vehicle-coupled TVC remains blocked on verified nozzle geometry and actuator parameters; variable-mass 6-DOF coupling remains a separate physics task.


## 2026-12-01 — preserve exceptions at the public attitude GNC handoff

**Inspected pre-change HEAD:** `770f8e7b9c6450094267ca588b7c5c0ccf31df2c`  
**Implementation commit:** `5a0819e463648523f6a815d3f30533dffd27cbc1`

### Live repository inventory and task selection

- Re-read `ROADMAP.md`, `ARCHITECTURE.md`, `DEVELOPMENT.md`, `README.md`, the current GNC/flight-dynamics/application source and tests, PR #1, branch HEAD, recent commit metadata and current Actions results.
- PR #1 remains open, unmerged, and targeted at `master`. At task selection, the branch was `770f8e7b9c6450094267ca588b7c5c0ccf31df2c`; `master` was `12893ca8eef75056cf63b2ccb81a82dfe534f231`.
- The pre-change HEAD's Push and Pull Request CI both succeeded: [push run 46625427639](https://github.com/Lukasper42/Symulator/actions/runs/46625427639) and [PR run 46625435490](https://github.com/Lukasper42/Symulator/actions/runs/46625435490).
- The public `evaluateAttitudeControl` handoff validates vehicle/frame/time/provenance and navigation quality, but it directly reads JavaScript object properties. A caller-supplied getter or Proxy trap could throw through the documented `Result` boundary instead of producing a domain error.
- The mission application already contains `createMissionExecutionSession` with `advanceUntil`, Dormand–Prince restart checkpoints and accepted-state telemetry continuity. It is an in-process, single-owner single-burn session; it does not provide durable restore, interruption of an in-flight slice, UI controls or physical mission transitions. This current code supersedes the older limitation in the 2026-11-29 entry that said the separate six-DOF application session had not yet been added.
- Selected exactly one bounded GNC task: harden the public attitude handoff's exception boundary. No guidance law, navigation estimator, actuator model, flight equation or mission transition was changed.

### Implemented

- Wrapped the existing `evaluateAttitudeControl` validation/evaluation path so unexpected exceptions from accessors, Proxy traps or downstream evaluation are converted to stable `validation.failed` results.
- Preserved the original thrown value in `DomainError.cause`; no fallback attitude, rate, frame, time or command is invented, and no exception is silently discarded.
- Added regression tests for a throwing top-level guidance Proxy trap and a throwing nested navigation-quality getter. Both assert the stable error code and identity of the retained cause.
- Updated `ARCHITECTURE.md` and `DEVELOPMENT.md` with the public error-boundary behavior.
- Public function signature and all nominal GNC calculations remain unchanged. The protection applies to `evaluateAttitudeControl`; direct calls to lower-level regulator/TVC APIs were not modified in this increment.

### Verification

- Implementation commit Push CI: [run 46659119415](https://github.com/Lukasper42/Symulator/actions/runs/46659119415) — succeeded.
- Implementation commit Pull Request CI: [run 46659129600](https://github.com/Lukasper42/Symulator/actions/runs/46659129600) — succeeded.
- Both workflows completed the acceptance-policy, strict TypeScript typecheck, production build and Node.js test step. The Push log reports **282 passed, 0 failed, 0 skipped**.
- Local format, typecheck, build and test commands were not run in this GitHub-API-only execution environment. `package.json` defines no dedicated formatter script.
- No external scientific source was required: this is a JavaScript boundary/error-contract change. No physical equation, parameter, frame convention or accuracy claim changed.

### Limitations and next step

- This does not add translational guidance, a navigation estimator, covariance propagation, controller sampling/delay, actuator allocation or TVC-to-thrust coupling.
- Translational GNC remains blocked until the project selects an authoritative, versioned time-tagged trajectory contract and a measurement/estimator contract with frame/time/latency, quality, covariance/uncertainty, provenance and independent reference data. The propagated six-DOF truth state must not be relabelled as a navigation estimate.
- Vehicle-coupled TVC remains blocked on verified nozzle rotation geometry and vehicle-specific actuator characterization. Variable-mass six-DOF coupling remains owned by Flight Physics and requires its internal-flow/angular-momentum model and independent conservation references.
- The in-process six-DOF application session is not durable crash recovery; the mission-plan checkpoint is likewise in-process. No persistent kernel runtime import/export contract is present.


## 2026-12-02 — contain exceptions across all public GNC entry points

**Inspected pre-change HEAD:** `3bb84f23659dd7958ec0e600f7c3b476a7e390ca`  
**Implementation commit:** `5d1d9aebfd8ceaff23a8891808a7158c13c6221f`  
**Documentation commit:** pending at time of this record

### Finding and task selection

- Re-read the current roadmap, architecture/development/user documentation, GNC and flight-dynamics source/tests, PR #1, branch head, recent commits and Actions.
- The branch had advanced to `3bb84f23659dd7958ec0e600f7c3b476a7e390ca` (205 commits ahead of `master`, none behind). PR #1 remained open and unmerged.
- The prior boundary hardening covered `evaluateAttitudeControl` only. The directly exported lower-level `evaluateAttitudeRegulationController` and `evaluateTvcGimbalActuator` still read caller-controlled object properties without an exception boundary. A throwing getter or Proxy trap could escape these functions despite their public `Result` return contracts.
- No parallel branch or competing GNC implementation was found. Selected one bounded GNC integrity task: apply the same exception contract to both remaining public evaluators.

### Implemented

- Moved each existing calculation body behind a private request evaluator.
- Wrapped both public exports so unexpected exceptions return immutable `DomainError` values with stable code `validation.failed`, preserving the original thrown value in `error.cause`.
- Existing nominal calculations, domain validation, saturation behavior and public TypeScript signatures are unchanged. No fallback attitude, angular rate, gimbal angle or command is generated.
- Added four regression cases: top-level Proxy access and nested throwing getters for the attitude regulator and TVC evaluator.
- Updated `ARCHITECTURE.md` and `DEVELOPMENT.md` to state the common public GNC error-boundary contract.

### Verification

- Push CI for implementation commit: [run 46891772975](https://github.com/Lukasper42/Symulator/actions/runs/46891772975) — succeeded. The workflow completed acceptance-policy checks, strict TypeScript typecheck, production build, **288 Node tests (288 passed, 0 failed, 0 skipped)** and **1 Chromium browser acceptance test (1 passed)**.
- Pull-request CI for the same implementation commit: [run 46891785487](https://github.com/Lukasper42/Symulator/actions/runs/46891785487) — succeeded with the same checks and test counts.
- Local format/typecheck/build/test commands were not run; this execution used GitHub repository and Actions interfaces without a checked-out working tree. No dedicated formatter script is defined.
- No external scientific source was required: this is JavaScript API-boundary hardening. No physical equation, parameter, frame convention, model version or accuracy claim changed.

### Limitations and next step

- Catching a thrown accessor/Proxy value does not and cannot roll back side effects deliberately performed by caller-provided getters or Proxy traps. The API does not invoke them more than required by its existing validation/calculation path.
- Translational GNC remains blocked on an approved, versioned time-tagged trajectory contract and independent navigation measurement/estimator sources with frame, time, latency, quality, covariance/uncertainty, provenance and reference-data semantics. The propagated six-DOF truth state must not be relabelled as a navigation estimate.
- Vehicle-coupled TVC remains blocked on verified nozzle rotation geometry and vehicle-specific actuator characterization. Variable-mass six-DOF coupling remains a separate Flight Physics task requiring an integrated internal-flow/angular-momentum model and independent conservation references.
