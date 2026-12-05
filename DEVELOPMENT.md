# Development Guide

## First principles

Build the foundation outward:

1. preserve the dependency direction in [ARCHITECTURE.md](ARCHITECTURE.md);
2. make physical units and frames explicit at every contract boundary;
3. add an interface before adding an adapter or algorithm;
4. keep implementations deterministic, testable, and independent of presentation;
5. prefer small, cohesive modules over a central catch-all utility layer.

Do not add behavior merely to make a demo appear complete. A contract without an implementation is the correct state for an unimplemented simulation capability.

## Local setup and validation

```bash
npm install
npm run typecheck
npm run build
```

Use `npm run typecheck` as the minimum check for every change. `npm run build` verifies the project-reference/build configuration and emits artifacts to `dist/`. Build output and dependencies are ignored by Git.

When test implementations are introduced, add focused tests under `tests/` or the appropriate module-local test location and document the command in `package.json`. Do not introduce a test framework until there is a concrete test suite that justifies it.

## TypeScript conventions

- Keep compiler strictness enabled. Do not weaken `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, or related settings to make a new module compile.
- Use `readonly` for values that represent snapshots, configuration, constants, or model inputs.
- Use branded SI types from `foundation` at public domain boundaries. Convert external values once at the adapter edge.
- Prefer discriminated unions and `Result` for expected failures. Do not encode an error as `undefined`, `null`, a magic number, or an untyped string.
- Prefer interfaces for replaceable behavior and plain immutable objects for data.
- Keep public APIs intentionally small. Export only supported contracts through a module's `index.ts`.
- Use type-only imports when importing contracts. Avoid runtime dependencies that exist only to satisfy a type.

## Implementing deterministic kernel models

Register models when constructing the runtime; the registry is immutable for the lifetime of that runtime. Give every model a stable branded ModelId and an explicit version string. Use dependsOn to declare required predecessor models. The kernel executes a deterministic topological order, breaking ties lexically by model ID. Missing dependencies and cycles are configuration errors.

A model's advance function is synchronous and returns Result<SimulationState, DomainError>. It receives a frozen state, the explicit interval start/end, the elapsed SI duration, the scenario, and its optional JSON configuration. Return a new state that retains the input timestamp and preserves the scenario's vehicle identity and ordering. The kernel updates timestamps only after all models have completed the interval. Event handlers follow the same state-preservation rule.

Model functions must be referentially transparent for the same input: no I/O, ambient clock, random values, mutable module state, or mutation of supplied objects. The type system and runtime snapshots cannot prove closure purity. Review model code and record its version. A model failure aborts the whole advance; never catch an expected model error and silently continue.

Use plain objects, arrays, strings, booleans, null, and finite numbers for scenario configuration, state extensions, and event payloads. The runtime clones and freezes these structures and rejects class instances, cycles, accessors, sparse arrays, symbols, and non-finite numeric values.

Events require a caller-supplied unique ID, a subscribed event type, and an explicit TimeInstant in the run epoch and interval. Ordering is elapsed time then event ID; handlers execute in model dependency order. An advance is segmented at each scheduled event boundary. Event handlers must be deterministic and preserve the current state timestamp.

The kernel is not an ODE solver. Do not place physical integration, unit conversion, coordinate transforms, gravity, atmosphere, propulsion, or aerodynamic calculations in the orchestration runtime. Implement those in their owning domain modules with equations, frame/unit conventions, validity ranges, and independent reference tests.

## Verification commands

- `npm run typecheck` checks the strict TypeScript source contracts.
- `npm test` compiles the package and runs the built-in Node test suite.
- `npm run verify` runs typecheck followed by the production build and test suite.

The GitHub Actions workflow runs `npm ci` and `npm run verify` for pushes to the development branches and pull requests targeting master.

## Cylindrical propellant mass-property derivatives

Use `evaluateCylindricalPropellantMassPropertyRates` from `vehicle-models` with a state returned by the versioned cylindrical tank-state API and the instantaneous non-negative outward propellant mass-flow rate in kg/s. The returned `massRate` is negative for outflow; fill, liquid-column centre and centroidal inertia derivatives are evaluated in the tank's declared body frame and at the state's exact simulation instant. Split the operating interval whenever the supplied mass-flow rate changes, and use the tank-state advance/depletion result to stop at the depletion boundary.

The derivative contract is limited to the uniform-density cylindrical liquid-column model with fixed tank geometry and axis. It provides only the propellant component's derivatives, not aggregate vehicle mass-property derivatives or a complete variable-mass rigid-body equation. Do not feed it directly into the current six-DOF solver as a substitute for moving-reference-origin and exhaust-flux derivation.

## TVC actuator model boundary

The public `guidance-control` API exposes `evaluateTvcGimbalActuator` as a pure continuous-time derivative evaluator. Supply actual and commanded pitch/yaw angles (rad), maximum symmetric deflection (rad), maximum rate (rad/s), and first-order response time constant (s). The returned rates are derivatives for the caller's ODE state; this function does not advance or mutate actuator positions. Commands outside mechanical travel are rejected. Vehicle-specific parameter values and nozzle-axis rotation geometry must be identified and validated before coupling this model to six-DOF thrust.

## Attitude GNC handoff contract

Use the attitude-specific public contract when connecting independently produced Guidance and Navigation data to the fixed-attitude controller:

- Guidance provides an AttitudeGuidanceReference with a body-to-inertial target quaternion, vehicle/body/inertial frame IDs, source model/version and inclusive validFrom/validUntil TimeInstants.
- Navigation provides an AttitudeNavigationEstimate with estimated body-to-inertial attitude, body-expressed angular rate, exact sample TimeInstant, estimator model/version and a quality discriminant.
- evaluateAttitudeControl validates non-empty provenance, same vehicle, exact frame identity, matching epoch/time standard, ordered validity bounds and sample inclusion. It accepts only quality valid; degraded and invalid estimates return a validation error.
- If a JavaScript getter or proxy throws while any public GNC evaluator inspects or evaluates a request, the function returns `validation.failed` and preserves the original thrown value in `error.cause`. This applies to `evaluateAttitudeControl`, `evaluateAttitudeRegulationController`, and `evaluateTvcGimbalActuator`; no fallback command is generated.
- The result is an AttitudeControlCommand at the navigation sample instant. Its moment is an ideal body-frame N·m request, not a TVC angle or actuator command.

The boundary is intentionally attitude-only. It does not create guidance trajectories, estimate navigation state, propagate covariance, resample asynchronous inputs, or couple the standalone TVC derivative model to the six-DOF vehicle. Callers must supply data in the declared frames and time scale; no implicit transform or time conversion occurs.

## Mathematical and frame operations

Use the exported mathematics API. Value types are readonly; constructors and operations return Result for invalid, non-finite, overflowed, zero-norm or singular cases. Matrix storage is row-major; inversion requires an explicit relative determinant tolerance. Quaternion convention is Hamilton scalar-last, active right-handed rotation, with left ⊗ right applying right first. Euler construction is exactly Z-Y-X yaw-pitch-roll. Vector/matrix product dimensions must be derived before relabelling numeric results as SI quantities.

## Phase 2 verification and data policy

Run npm run verify to execute strict TypeScript checking, production compilation and the full built-in test suite.

Time conversion is exported from foundation. The leap-second table is tied to IERS Bulletin C 72 (2026-07-06) and must be refreshed from a new authoritative bulletin before its coverage boundary. UTC outside that validity interval fails closed. TAI/TT use the exact 32.184 s TT−TAI definition. The simplified geocentric TDB function is explicitly limited to 1980–2100 and 50 μs declared uncertainty; it is not the high-accuracy SOFA/ERFA implementation.

The coordinate API supports WGS 84 geodetic/ECEF/ENU conversions and CIRS→ITRS rotation from a caller-supplied versioned IERS EOP C04 dataset. Preserve the original data file, its version metadata and validity interval with each simulation scenario. The parser supports the official fixed-width C04 ASCII record format; test fixtures also cover whitespace-separated records. Interpolation is linear and does not add an independent interpolation-model error estimate.

The CIRS→ITRS matrix includes CIO-based Earth Rotation Angle and polar motion. It is not a complete GCRS→ITRS matrix: the celestial precession-nutation matrix Q is not implemented. Similarly, WGS 84 ensemble coordinates do not imply a particular time-dependent ITRF realization or plate-motion correction. Do not silently promote these boundaries into higher-precision products.

Rigid coordinate velocity conversion requires both source-origin translational velocity and source angular velocity relative to the destination, each expressed in destination coordinates. The equation is v_to = R v_from + v_origin + ω × (R r_from). Represent known stationary rates as explicit zero vectors; missing rates are unknown and rejected. Composition/inversion include the kinematic terms and require exact frame/time compatibility.

The test suite verifies vector/matrix/quaternion operations, time-scale conversions and leap-second boundaries, WGS 84 references and geodetic/ENU round trips, IERS fixed-width parsing and interpolation, J2000 ERA, and kinematic frame transformations. These are software/reference-case tests, not flight certification or a proof of physical-model accuracy.

## Phase 3 numerical integration, events, and restart

The concrete baseline is integrateDormandPrince54 from numerical-integration/index.ts. It advances a finite numeric state vector in SI elapsed seconds with the Dormand–Prince 5(4) embedded pair. Supply a unique, versioned derivative system; its evaluator must be deterministic and side-effect free for the same time/state. The returned derivative is dy/dt in each component's unit per second.

Set one positive absoluteTolerances[i] value per component. Do not apply one absolute tolerance to mixed-unit states unless it is appropriate for every component. relativeTolerance is dimensionless. Choose initialStep, minimumStep, and maximumStep from the problem's fastest timescale and required error budget. Accepted/rejected step limits are explicit safety bounds. The solver returns an error when it cannot satisfy the local error estimate without violating the minimum step or work budget.

The propagated state is fifth-order; the embedded fourth-order formula estimates local error. The step controller uses a bounded safety factor and the fifth-root error exponent. The endpoint derivative is reused on accepted steps (FSAL); a restart recomputes it from the checkpoint state. Event functions must be deterministic and continuous for sign-change root detection. Choose maximumStep so that multiple crossings cannot be hidden between endpoints; tangential roots are not detected. Event roots are located by re-integrating shortened substeps and bisection, not linear interpolation.

## Phase 4 physical-model and six-DOF limits

COESA 1976, point-mass gravity, ideal fixed-nozzle thrust, drag/lift, and the six-DOF reference flight model each have explicit supported ranges and assumptions in ROADMAP.md and ARCHITECTURE.md. The 6-DOF model currently assumes constant inertia during each burn, fixed engine geometry, constant scenario aerodynamic coefficients and the configured atmosphere/wind model. It is not a vehicle-specific validated launch simulator.

## Mission configuration schema v1

Build or load a JSON-compatible document and pass it to `validateMissionConfiguration` from `configuration/index.ts`. Treat the result as a boundary: handle the returned `Result`, surface every validation error, retain the original document for audit, and display any quaternion-normalization warnings. Do not coerce user units before validation; schema v1 accepts SI values only.

The schema is intentionally Earth-only and single-burn. The Earth reference radius must match the COESA model datum, the inertial frame must declare its origin/handedness/spin axis/X-axis reference, and the supplied atmosphere spin vector must lie on positive frame Z. The caller supplies all IDs, time epoch/standard, initial state, mass/inertia, engine/aerodynamic parameters, gravity parameters, solver tolerances and work limits. The fourteen absolute tolerances map to the state components in this order: x/y/z position (m), x/y/z velocity (m/s), qx/qy/qz/qw (dimensionless), body x/y/z angular rate (rad/s), propellant mass (kg).

The document must explicitly set `attitudeRegulationController` to `null` or provide a complete target/gain/moment-limit object. It must also set `uncertaintyModel` to `not-propagated`; do not interpret a validated document as an uncertainty estimate. Provenance fields require absolute HTTPS URLs without embedded credentials. The atmosphere provenance URL/version are supplied by the existing COESA model constant rather than accepted as arbitrary user overrides.

Run `npm run verify` after changes. The configuration tests cover valid conversion, immutability, schema/version rejection, time boundaries, Earth/frame/atmosphere consistency, inertia, state bounds, provenance URL validation, integrator bounds, controller validation, physically realizable inertia constraints, initial engine operating-point rejection, mass-overflow rejection and explicit uncertainty limitations.

## Cylindrical propellant mass-property model

Use `computeCylindricalPropellantMassComponent` from `vehicle-models` to turn an explicit tank definition and dimensionless fill fraction into an immutable `RigidMassComponent`. The tank axis is a finite, non-zero dimensionless direction in the vehicle body frame; it is normalized by the evaluator. The bottom-centre position, internal radius/length and propellant density are SI values. Fill fraction must be in [0, 1]. A zero fill returns `component: null`; omit that result from mass aggregation.

Model version `cylindrical-liquid-column-v1` assumes uniform density and a cylindrical liquid column of height `fillFraction * internalLength`, with a planar free surface normal to the tank axis. The returned inertia is about the liquid column centre of mass and expressed in vehicle body axes. This is a geometry approximation, not a fluid-dynamics model. Do not use it to claim slosh, acceleration-dependent free-surface behaviour, residual propellant, ullage, tank deformation, flow, exhaust momentum flux or variable-mass six-degree-of-freedom correctness. The caller owns fill-state evolution; the current six-degree-of-freedom solver still uses constant inertia during a burn.

## Serial-stage vehicle mass-state invariants

The public `vehicle-models` serial-stage state represents a bottom-to-top stack. `activeStageIndex` identifies the first attached stage allowed to consume propellant. All earlier stages must have zero remaining propellant and their configured dry masses must sum exactly to `discardedDryMass`; all later stages must retain their configured initial propellant. Only the active stage may be partially depleted. Public queries and transitions revalidate these relationships against the supplied vehicle ID/version and configuration. Do not construct or edit a mass state independently of the transition functions. The state model is discrete staging/inventory bookkeeping and is not coupled to six-degree-of-freedom variable-mass dynamics.

## Headless mission execution

Use the Node host when a validated schema-v1 mission document is available:

```bash
npm run simulate -- ./mission.json ./mission-result.json
```

The command builds the TypeScript package and then runs `scripts/run-mission.mjs`. The input must be a JSON file no larger than 1 MiB. The output path must be new; existing files are rejected rather than overwritten. The result includes the canonical validated configuration, six-DOF integration result, provenance and a versioned telemetry archive.

The application opts into accepted-state recording and stores the configured initial state plus every accepted Dormand–Prince fifth-order step endpoint. Rejected trials are omitted. If an event is located inside a trial step, the final telemetry frame is the root-located event state rather than the overshooting trial endpoint. This produces a non-uniform propagated sample sequence, not dense output: do not interpolate additional states or interpret the polyline as a continuous high-order trajectory. The solver option `recordAcceptedStates` is off by default for other callers, and the history is not part of restart checkpoints; on resume, a new history begins at the supplied checkpoint. Memory use scales with the number of accepted steps, which is bounded by the caller's explicit `maximumAcceptedSteps`. The runner uses the existing Earth COESA-1976, point-mass gravity and six-DOF model assumptions; it does not fetch/authenticate the supplied model source URLs or supply missing physical parameters.


## Piecewise-constant propellant tank state

Use `createCylindricalPropellantTankState(definition, at, fillFraction)` to create an immutable, versioned tank inventory at an explicit `TimeInstant`. The state captures a copy of the tank definition and checks that its stored mass agrees with the static cylindrical liquid-column model.

Use `advanceCylindricalPropellantTankState(state, endAt, massFlowRate)` for one interval during which the externally evaluated mass-flow rate is constant. Supply the actual non-negative `KilogramsPerSecond` value from the engine operating point and an end instant in the same epoch and time standard. Split the interval whenever throttle or engine operating conditions change.

The transition uses `m(t) = m0 - mdot * Δt` until zero. If the tank empties before `endAt`, the returned state's `at` and `depletionAt` are the analytic depletion instant, and `unconsumedDuration` is the part of the requested interval that must not be treated as powered burn. Do not advance the vehicle through that remainder with the same positive mass flow. An already-empty tank reports an immediate depletion boundary. Unrepresentable time or mass decrements are rejected rather than silently discarded.

The model is piecewise-constant-flow inventory bookkeeping over the static `cylindrical-liquid-column-v1` geometry. It does not model engine transients, slosh, acceleration-dependent liquid distribution, exhaust momentum/torque, moving-centre-of-mass dynamics or six-DOF coupling. The solver's constant-inertia limitation remains unchanged.

## Mission phase endpoint normalization

`executeMissionPlan` requires the ordered positive SI phase durations to cover the requested elapsed run interval within its Float64 summation tolerance. To preserve the exact requested final instant, the runner normalizes only the last phase duration to the end instant minus the sum of all preceding phases. That normalized duration must itself remain finite and strictly positive.

The runner then accumulates the normalized durations in execution order using Float64 arithmetic. Every cumulative boundary must be finite and strictly greater than the preceding boundary, and the final accumulated value must equal the requested end instant exactly. A positive phase that is smaller than the representable spacing at the current elapsed time is rejected with `simulation.invalid-time` before the runtime run is created. This prevents a phase event from being scheduled at a repeated timestamp while the runtime advances its sequence without advancing mission time.


## Mission plan structural validation

`executeMissionPlan` validates the mission object, run/scenario identities, matching epoch and time standard, every phase, every boundary-event entry, and every data-source entry before calling `runtime.createRun`. Malformed nested entries return a stable `Result` error instead of throwing during validation or creating a partial run. Invalid time/epoch contracts use `simulation.invalid-time`; malformed object structure uses `validation.failed`. The runtime remains responsible for validating the complete scenario state, and replay-manifest construction remains responsible for canonical JSON compatibility of nested payloads and solver settings.


## Mission phase-boundary pause and resume

Use `beginMissionPlan(runtime, plan)` to validate a mission and create an initial `MissionExecutionCheckpoint`. Call `resumeMissionPlan(runtime, plan, checkpoint)` to execute exactly the next phase. A non-final success returns `{ status: "paused", checkpoint }`; retain that checkpoint to pause, and pass the new checkpoint to the next call to resume. The final phase returns a completed outcome. A phase/event failure returns a failed outcome with the last committed snapshot prefix. `executeMissionPlan` remains the one-shot convenience API and internally uses this same begin/resume path.

Checkpoint v1 binds the mission ID/version, replay-manifest fingerprint, kernel/model versions, next phase index, committed snapshot prefix and processed event IDs. Resume checks the exact in-memory run currently held by the supplied deterministic runtime before scheduling any event or advancing time. A stale checkpoint, a checkpoint from another runtime instance, or a changed mission/manifest is rejected without modifying the run. The checkpoint intentionally retains the exact immutable runtime run object; do not JSON-serialize it or attempt to resume after process restart. The caller must be the sole owner of the run between phase calls and must serialize resume calls. Concurrent or out-of-band runtime operations are not supported by this session contract.

This is phase-level in-process control for the deterministic mission-plan runner. It does not pause the separate asynchronous six-DOF single-burn application use case, persist solver state, export the runtime's private scenario/model registry or pending event payloads, or provide crash recovery. Durable resume requires a kernel-owned import/restore contract for the complete run state and compatible model implementations.

## Renderer-neutral visualization projection

Call `projectTelemetryArchive(archive)` from `visualization-3d` to validate and project a `telemetry-archive-v1` into an immutable array of `VisualizationFrame` values. The operation returns a `Result`; handle errors instead of dropping invalid vehicles. Each archived snapshot contributes exactly one visualization frame, and each vehicle contributes one entity with its original `ReferenceFrameId`, SI-metre position and active right-handed scalar-last Hamilton body-to-reference-frame quaternion.

The vehicle state instant must exactly match the snapshot instant. An explicit attitude is required and must be unit length within 32 Float64 ULPs of one; only that round-off is normalized. Position components must be finite and vehicle IDs unique within a frame. The adapter validates/restores the archive before projection, preserves the original telemetry frame, and does not convert frames, swap axes, resample, interpolate or consult wall time. Empty archives produce empty frame arrays. This output is renderer-neutral; no WebGL, GPU, DOM, UI framework or scene-engine dependency is introduced.


## Local mission-result persistence and restoration

Run and inspect a mission result with:

    npm run simulate -- ./mission.json ./mission-result.json
    npm run inspect-result -- ./mission-result.json

The version-1 file envelope stores the original mission document, an integration summary (status, exact final `TimeInstant`, event ID and Dormand–Prince statistics), and the versioned telemetry archive. On load, `restoreMissionResultPayload` revalidates the mission configuration and archive, then requires matching simulation/scenario IDs, the configured start instant, the integration final instant, the mission interval and `acceptedSteps + 1` archived frames. Unknown versions are rejected; there is no implicit migration or time conversion.

The Node adapter computes SHA-256 over recursively key-sorted canonical JSON. This detects accidental corruption but is not a signature, authenticity check or adversarial tamper protection. Files are limited to 256 MiB. Creation uses a same-directory temporary file, mode 0600, file synchronization and hard-link publication, which atomically refuses to overwrite an existing destination. The directory is synchronized before success. The adapter intentionally fails if the filesystem does not support the required hard-link/directory-sync semantics; it does not fall back to a potentially overwriting or partially visible write. A crash before publication may leave no result; a crash after publication may leave a harmless temporary link. Existing result files are immutable through this create-only interface.

Schema version 1 has no migration path because it is the only emitted version. When a future schema is introduced, add an explicit version-specific migration with preserved-source behavior and fixtures for valid, invalid and interrupted documents before accepting that version. This local file adapter is not a database, backup system, multi-writer update repository or cloud persistence service.


## Aggregate mass-property rates

Use `evaluateAggregateMassPropertyRates` from `vehicle-models` when all component mass properties and their rates have been evaluated at the same explicit `TimeInstant`. Supply the non-empty vehicle body-frame ID separately. Every component must provide a signed `massRate` (kg/s), a body-frame `centerOfMassRateBody` (m/s), and the derivative of its intrinsic centre-of-mass inertia tensor (kg·m²/s). For a rigid dry component, provide explicit zero rates; do not omit fields or rely on inferred defaults. A propellant component can use the mass, centre and intrinsic inertia rates returned by `evaluateCylindricalPropellantMassPropertyRates`.

The result contains aggregate mass and mass rate, centre and centre velocity, inertia about the instantaneous aggregate centre and its derivative in the fixed body axes, plus the supplied frame and exact instant. The implementation differentiates the centre-of-mass definition and parallel-axis theorem, including the motion of the aggregate centre. All components must use one fixed body-frame origin/axis convention; this function does not transform between frames or time standards.

These rates are one input to the separate `evaluateRocketOpenSystemAngularMomentumBalance` equation evaluator. That evaluator adds one point-stream outlet, body-basis transport, source-tagged internal angular momentum and a resultant external moment. The mass-property API still does not provide the internal propellant angular momentum or its rate, and neither API is coupled to the current six-DOF solver. Do not wire changing inertia into propagation until a validated internal-flow source and independent coupled reference cases exist.


## Local mission configuration repository

The Node host adapter implements the public ConfigurationRepository semantics without adding filesystem dependencies to the simulation core. The repository directory must already exist and must be a real directory (not a symlink).

Create a validated mission document:

    mkdir -p missions
    npm run mission-config -- create ./missions ./mission.json

Inspect the stored document and its revision:

    npm run mission-config -- show ./missions mission-application-01

Export the original mission JSON for the existing headless runner:

    npm run mission-config -- export ./missions mission-application-01 > ./mission-export.json
    npm run simulate -- ./mission-export.json ./mission-result.json

After editing a mission document without changing its ID, replace it using the revision returned by show:

    npm run mission-config -- replace ./missions ./mission-edited.json EXPECTED_REVISION

A stale revision returns persistence.revision-conflict; an active or stale lock returns persistence.locked. Reload and reconcile instead of retrying with an old revision. The adapter never auto-removes a lock left by a crashed process. Inspect that no writer is active before manually removing a stale .lock file. A successful replacement changes the revision even if the document bytes are unchanged.

Mission-configuration files use a separate schema-v1 envelope around the unchanged mission schema-v1 document. The original document is retained, and the repository validates the envelope, checksum, revision, save timestamp and mission configuration on every read. Unknown envelope versions and integrity failures are rejected. There is no cross-version migration yet. Files are limited to 2 MiB and use mode 0600. The adapter requires POSIX-style no-follow reads, hard-link create publication, atomic same-directory rename and directory synchronization; unsupported hosts fail closed. SHA-256 is an accidental-corruption check, not an authenticity control. The repository is local and single-directory; it does not provide backups, cloud/database storage or coordination with writers that bypass this adapter.


## Point-stream exhaust angular-momentum flux

Call evaluatePointStreamExhaustAngularMomentumFlux from vehicle-models for one exhaust outlet when the aggregate mass properties and nozzle kinematics are available at the same exact TimeInstant and ReferenceFrameId. Supply:
- AggregateMassPropertyRates from evaluateAggregateMassPropertyRates.
- The nozzle exit centroid position and its derivative relative to the same fixed body-frame datum used by the aggregate mass-property components.
- Body angular velocity relative to inertial space, expressed in those body axes.
- Exhaust-centroid velocity relative to the nozzle, expressed in body axes.
- A non-negative outward mass-flow rate in kg/s.

The evaluator forms r = p_exit - R and rDot = pDot_exit - RDot, then v_rel,O = omega x r + rDot + u_exit/nozzle and Phi_H,out = mdot_out (r x v_rel,O). For a body-fixed nozzle, pDot_exit is explicitly zero; the moving-centre contribution is still -RDot. For a gimballed or otherwise moving nozzle, provide its actual centroid rate rather than assuming it is fixed. Missing rates are not defaulted.

The result is the outward angular-momentum flux vector in N·m, not a physical external torque or a complete rotational-dynamics derivative. The model assumes a single point stream at the mass-flow centroid. The separate `evaluateRocketOpenSystemAngularMomentumBalance` composes this term for one outlet about the instantaneous centre of mass. It still requires a validated internal-angular-momentum provider and does not support a non-uniform exit-plane profile, swirl, pressure moments, inlet or multiple-outlet flux, or a non-CM origin. Do not couple it to six-DOF propagation until the internal-flow source and integrated reference cases are validated.

## Single-outlet rocket open-system angular-momentum balance

Use `evaluateRocketOpenSystemAngularMomentumBalance` only when the following instantaneous inputs are available:
- the aggregate mass properties and body-axis inertia rate from `evaluateAggregateMassPropertyRates`;
- the same point-stream outlet kinematics and mass flow used by `evaluatePointStreamExhaustAngularMomentumFlux`;
- a versioned `InternalAngularMomentumSample` giving angular momentum relative to rigid-body co-rotation and the derivative of its body-axis components;
- a versioned `ExternalMomentSample` giving the resultant non-flux external moment about the instantaneous aggregate centre of mass;
- an explicit relative determinant tolerance in `(0, 1)` for the scaled inertia-matrix singularity check.

The equation is
`M_C = I alpha + dot(I) omega + dot(H_internal) + omega x (I omega + H_internal) + Phi_H,out`.
All vector and tensor components are expressed in the same body axes. The internal angular-momentum rate is a body-component derivative, not an inertial derivative. The external-moment sample must exclude an engine-thrust reaction already represented by the same outlet flux. No nozzle-exit pressure traction is computed; if material, its moment must be supplied consistently as a separate external load. The output is an instantaneous body angular acceleration in rad/s² plus the individual moment terms and source identities.

The centre of mass is the only supported moment origin. Its translational acceleration term cancels because the first mass moment about the instantaneous centre is zero. The moving-centre outlet term is already represented by `rDot = pDot_exit - RDot` in the point-stream evaluator; the rotating-basis transport term is `omega x H`. Do not add a second centre-acceleration correction to this centre-of-mass equation.

The internal angular momentum is not supplied by the existing cylindrical tank state/rate model. Do not substitute zero unless a separately identified model justifies rigid co-rotation. The external moment must not include a thrust reaction that duplicates the same exhaust momentum transfer; nozzle-exit pressure traction is not computed and must be treated consistently if material. The current API supports one outgoing point stream only; inlets, multiple outlets, distributed exit-plane flow, pressure moments and a non-CM origin require a separate derivation and contract. This evaluator does not integrate or modify the six-DOF solver. Keep the existing solver's constant-inertia contract until an internal-flow model and independent coupled reference cases are available.


## In-process six-DOF mission pause and resume

Create a validated session and advance it in explicit simulation-time slices:

```ts
import {
  createMissionExecutionSession,
} from "rocket-simulator-foundation/application";

const session = await createMissionExecutionSession(missionDocument);
if (!session.ok) {
  throw new Error(session.error.message);
}

const firstSlice = await session.value.advanceUntil(pauseAt);
if (!firstSlice.ok) {
  throw new Error(firstSlice.error.message);
}
if (firstSlice.value.status === "paused") {
  // Inspect the committed telemetry archive. Keep the session alive while paused.
  const nextSlice = await session.value.advanceUntil(resumeUntil);
}
```

Each `advanceUntil` call runs from the last accepted Dormand–Prince checkpoint to the requested instant, or stops earlier at a terminal ground-impact/propellant-depletion event. A paused result contains the committed flight state and telemetry archive. Resume appends only accepted endpoints after the checkpoint, so the boundary frame is not duplicated. The one-shot `executeMissionConfiguration` API uses this same session path.

The session is in-process and single-owner. Concurrent advancement is rejected. A running slice cannot be interrupted; the host pauses between calls by not requesting another slice. Keep the same session instance to resume. The checkpoint is not a durable restart artifact and does not survive process termination. The six-DOF checkpoint is bound to the complete physical configuration and normalized solver settings; changed model parameters or tolerances fail closed.


## Local browser mission-result viewer

Run the read-only browser host after building the TypeScript modules:

    npm run visualize

The command builds dist/ and starts scripts/serve-mission-viewer.mjs on 127.0.0.1:4173. Open the printed address and select a JSON file produced by npm run simulate. PORT may select another local port. The server intentionally binds to loopback, serves only named web assets plus .js files below dist/, rejects write methods, and exposes no file upload or file-system endpoint. The browser reads the selected file locally; it is not sent to the server.

Before displaying data, the browser checks the result format/schema version, enforces the 256 MiB file limit, decodes UTF-8 with fatal error handling, verifies the canonical-JSON SHA-256 payload digest using Web Crypto, restores the mission/telemetry domain payload, and runs projectTelemetryArchive. The checksum is an accidental-corruption check, not an authenticity control. The view is updated only after the complete validation pipeline succeeds.

The 3D view is an orthographic Canvas 2D projection. It uses actual archived positions and attitudes, displays the declared reference-frame ID and metre units, and derives body axes through rotateVectorByQuaternion. For legibility, it subtracts the first recorded position from every plotted point; this is a translation of the displayed origin only, not a frame rotation or coordinate transform. The axes remain parallel to the declared frame axes. Gaps split trajectory segments; a selected vehicle whose reference-frame ID changes is not plotted as one continuous path. The sample slider selects archived frames exactly. No interpolation, extrapolation, wall-clock animation or physical calculation occurs in the browser.

The built-in tests cover the browser loader's digest/schema/domain boundary, orthographic axis orientation, camera scaling, invalid geometry and the static server's allow-list, loopback binding and HTTP method policy. They do not execute a real browser, verify screenshots, scan accessibility, or establish browser console/error behavior. Do not treat this read-only viewer as an accepted full UI workflow until those browser-specific gates are run and recorded.


## Real-browser viewer acceptance

After `npm run build`, run `npm run test:browser`. The command requires a Chromium-compatible executable; set `CHROME_BIN` when it is not discoverable as `chromium`, `chromium-browser`, or `google-chrome`. It launches a temporary headless browser and the real loopback viewer, then assigns the generated result path to the actual browser file input through the DevTools Protocol and drives keyboard input. The viewer's normal change handler consumes the resulting `File` object; the native operating-system file chooser is not automated. The test uses a generated synthetic mission-result file and removes its temporary files/profile after the run. It verifies successful restoration and telemetry display, keyboard sample/camera operation, accessible button/slider/status roles, and that a digest failure leaves the last valid view visible. It does not run a full accessibility scanner, visual snapshots, or a browser compatibility matrix. The GitHub Actions Ubuntu x64 runner supplies Chromium; the browser acceptance command is a separate CI step after `npm run verify`, so the ordinary Node unit suite remains browser-independent. See the [GitHub Actions runner image release](https://github.com/actions/runner-images/releases) for the runner's installed browser inventory.
