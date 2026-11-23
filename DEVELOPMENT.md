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

- npm run typecheck checks the strict TypeScript source contracts.
- npm test compiles the package and runs the built-in Node test suite.
- npm run verify runs typecheck followed by the production build and test suite.

The GitHub Actions workflow runs npm ci and npm run verify for pushes to the development branches and pull requests targeting master.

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

The propagated state is fifth-order; the embedded fourth-order formula controls the local error. The solver uses a weighted RMS norm, bounded adaptive step factors, and FSAL endpoint-derivative reuse. It is an explicit non-stiff method. Do not apply it blindly to stiff systems, discontinuous equations or singular dynamics; use a separately verified method designed for those cases.

### Event rules

Events must be deterministic continuous scalar functions of (TimeInstant, state). Direction +1 means a negative-to-positive crossing; -1 means positive-to-negative; 0 accepts either. Tangencies with no sign change are not found. Multiple crossings within one accepted step may be missed, so select a maximum step that resolves the event timescale. Initial event roots are not re-emitted on restart. The integrator always stops at the earliest detected event; it reports the terminal flag but leaves event handling and state changes to the caller.

Root location bisects the crossing interval and repeatedly integrates a shorter substep from the original accepted-step state. The root substep must satisfy the same local tolerance. Do not replace it with a straight-line state interpolation and claim the event state is equally accurate.

### Checkpoint and resume rules

Checkpoints bind the state to the integrator method/version, the derivative system's stable ID/version, and a fingerprint of all numerical settings. Resume only with the same equation identity/version and numerical settings. Change the equation version whenever its equations, parameters, constants, or input data change. For a discontinuity (for example a domain-level reset after an impact event), construct a new checkpoint with the event's exact time and the explicitly reset state. The first derivative is recomputed on resume; no hidden cache is required for replay.

npm run verify must pass before changes are accepted. Numerical tests should include analytic reference solutions, at least one convergence comparison under tightened tolerances, an error-rejection case, event root/direction cases, checkpoint serialization/restart, and rejection of incompatible model versions.

## Phase 4 component model conventions

The current Phase 4 component APIs are exported by their owning module barrels. Coupled physical ODE composition belongs in `flight-dynamics`, not in the lower-level vehicle data contracts:

- `sampleUSStandardAtmosphere1976` accepts geometric altitude in metres and returns a COESA 1976 sample. It is dry/static with zero wind and bounded to the geometric equivalent of 84.852 km geopotential altitude. Do not extrapolate or describe it as weather.
- `createPointMassGravityModel` is configured with a stable ID/version, primary-body ID, gravitational parameter μ, and minimum radius. Its input position is relative to that body's centre and expressed in the requested frame.
- `evaluateRocketEngine` uses a fixed-nozzle ideal thrust equation with explicit ambient pressure and throttle. Its exhaust velocity and exit pressure are fixed parameters; changing the configuration requires a version change.
- `evaluateAerodynamicDrag` expects the vehicle's velocity relative to the air, already expressed in the requested frame. The function does not perform frame transforms or add Earth rotation/wind.
- Rocket stage mass functions are pure immutable transitions. They account for dry/propellant/payload mass, cap consumption to remaining propellant, and allow separation only after the active stage is spent. They do not create or schedule engine/staging events.
- `simulateVerticalRocketFlight` remains a low-dimensional radial reference case.
- `simulateSixDofRocketFlight` in `flight-dynamics` integrates a 14-component 6-DOF state. Its public configuration names the inertial frame, primary body, body inertia tensor, initial attitude/angular rate, body thrust axis and application point, aerodynamic centre of pressure, atmosphere spin/wind, engine data and gravity provider. The derivative couples 3D position/velocity, quaternion kinematics, Euler rigid-body rotation, mass depletion, engine thrust, drag and projected coefficient lift.
- The 6-DOF model assumes constant inertia during the burn, fixed engine exit conditions, fixed scenario lift/drag coefficients, a single point-mass primary and a dry/static standard atmosphere. Engine cutoff and ground impact are root-located terminal events; callers apply state transitions and restart.
- `computeStageSeparationImpulse` takes retained/discarded masses, body-frame relative separation velocity and event attitude. It returns inertial velocity increments that conserve the two-body centre-of-mass momentum in the ideal impulse model.

Verification for Phase 4 includes closed-form torque-free rigid-body attitude, closed-form circular point-mass orbit, thrust-axis frame rotation, off-axis force moments, terminal fuel/ground events, invalid inertia rejection, coefficient lift, and stage-separation momentum conservation.

Every new physical model must document its validity envelope and add an independent reference test. Do not infer a complete mission vehicle, GNC system or flight-qualification claim from this bounded six-DOF reference baseline.

## Physics and numerical implementation expectations

Before implementing any physical calculation, record:

- governing equations and authoritative sources;
- valid operating range and assumptions;
- input/output SI units and coordinate frames;
- numerical method, tolerances, and event handling;
- error and out-of-domain behavior;
- reference cases and acceptance criteria;
- reproducibility metadata required in telemetry.

Use pure functions where practical. State mutation, scheduling, wall-clock time, random inputs, and I/O should be injected or isolated behind ports. Model implementations must not read UI state or write renderer objects.

## Coordinate-system checklist

Every new coordinate-aware API should answer all of these questions in code or documentation:

- Which body/planet and datum does it describe?
- What is the reference frame, origin, handedness, and axis ordering?
- Is the frame inertial, body-fixed, local, or vehicle/body relative?
- At which epoch and time scale is it valid?
- What source and target frames does a transformation accept?
- How are orientation and angular rates represented?

Reject or return a typed error for missing, unsupported, or incompatible frame data. Never silently assume ECEF, ENU, NED, or a renderer's coordinate convention.

## Review checklist

Before merging future work, verify:

- [ ] no upper-layer module was imported into a lower-layer module;
- [ ] every physical quantity uses a documented SI type;
- [ ] every coordinate-sensitive value has an explicit frame/epoch where relevant;
- [ ] expected failures use the shared error convention;
- [ ] no UI, rendering, provider, or persistence type leaked into the simulation core;
- [ ] constants/configuration/data versions are traceable;
- [ ] focused tests and validation evidence accompany behavior changes;
- [ ] public API and architecture documentation remain accurate.

## Guidance for future coding agents

Treat an empty method body or absent adapter as intentional unless its roadmap phase is being implemented. Read the owning module's contracts and dependency rules before changing an import. If a planned feature needs a new boundary, add the smallest well-documented contract first and defer behavior until the relevant milestone is authorized.

Never replace a typed boundary with `any`, an untyped JSON blob, or an implicit coordinate convention for short-term convenience. Such shortcuts are especially costly in a scientific simulation codebase.


## Phase 5 mission sequencing, replay, and osculating elements

Use executeMissionPlan with a DeterministicSimulationRuntime, a complete run request, ordered positive SI-second phases, solver settings and versioned data sources. Phase durations must cover the complete requested interval within a strict Float64 accumulation tolerance. Events in eventsAtEnd are scheduled at the exact phase boundary and dispatched by registered kernel handlers in dependency order. Events do not imply state changes unless their registered handlers implement them. On failure, inspect the failed phase/event and last committed snapshot.

Replay manifests bind scenario, run identity, phase/event schedule, solver settings, kernel/model versions and external data sources. Include all configuration and datasets that can change model output, including source checksums where available. FNV-1a 64-bit is a non-cryptographic change-detection fingerprint only, not an authenticity or safety guarantee. Replay evidence fingerprints the initial and committed phase-boundary snapshots; matching evidence does not prove physical correctness or model purity.

computeOsculatingOrbitalElements requires position/velocity relative to the declared primary in a suitable inertial frame and a matching gravitational parameter. It computes instantaneous two-body elements. Radial states are rejected; circular/equatorial singular angles are null. Parabolic states have no finite semi-major axis or apoapsis; hyperbolic states have negative semi-major axis and no apoapsis. The function does not propagate orbits or apply perturbations.

Run npm run verify after changes. Reference tests should derive eccentric/inclined states independently from perifocal elements and check singular, parabolic and hyperbolic cases. No software test constitutes flight qualification or launch safety evidence.


## Phase 6 application composition

Use `createSimulationApplication` from the public application barrel to compose a host around a `SimulationRuntime`. A headless host needs only the runtime. If a telemetry sink is configured, also provide a deterministic `telemetryFrameFactory`. If a visualization port is configured, provide both projection factories; the visualization factory receives the exact telemetry frame created for that run.

A successful application operation returns the committed `run` and independent output statuses. Inspect each status: `not-configured` means no port was selected, `published` means the adapter accepted the frame, and `failed` carries the adapter/projection error. Output delivery occurs after the runtime commits. Do not retry a simulation advance merely because a renderer or telemetry sink failed; retry or reconcile the failed output using the same committed run/snapshot.

Projection functions must be deterministic, side-effect-free and based only on explicit run data. Do not synthesize attitude, frame, position, units or telemetry values when the source state does not provide them. The current increment is not a concrete web/desktop UI and does not supply durable persistence.


## Rigid-component mass-property aggregation

Use `computeAggregateMassProperties` from the public `vehicle-models` API when a vehicle definition consists of rigid components in one body frame. Component positions are relative to the vehicle reference origin; each intrinsic inertia tensor is about that component's own centre of mass and expressed in the same axes. The aggregate tensor is returned about the aggregate centre of mass using the parallel-axis theorem. IDs are unique and determine the fixed accumulation order.

Each component must have positive finite mass, finite position, and a symmetric physically realizable intrinsic tensor. Validation checks positive semidefiniteness of both the inertia tensor and its associated second-moment matrix, thereby enforcing the principal-moment triangle inequalities. The normalized checks use a dimensionless 1e-12 Float64 boundary tolerance; this is a numerical acceptance tolerance, not a measured uncertainty. The result may be positive semidefinite (for example, ideal point-mass test components) and is not guaranteed invertible for rigid-body propagation.

This utility is not yet coupled to `simulateSixDofRocketFlight`. Correct variable-mass rotational dynamics require a consistent moving centre-of-mass/reference-origin treatment and exhaust angular-momentum flux, not merely replacing the constant tensor with a mass-dependent tensor in Euler's equation.


## Initial attitude regulation controller

Use `evaluateAttitudeRegulationController` from the public `guidance-control` module for the fixed-attitude quaternion PD baseline. Supply the current and desired body-to-inertial Hamilton quaternions, body angular velocity, the constant body-frame inertia tensor, diagonal gains in s⁻² and s⁻¹, and positive per-axis moment limits in N·m.

The controller returns the shortest-arc attitude error rotation vector in current body axes, the unconstrained computed-torque moment, the saturated moment, and per-axis saturation flags. The moment is `I * (Kp * error - Kd * omega) + omega × (I * omega)`. The optional `attitudeRegulationController` configuration on the six-DOF reference model evaluates this pure law at ODE derivative stages and adds its ideal moment to the external moment.

Tests cover quaternion sign ambiguity, a known axis-angle target, gyroscopic cancellation for a diagonal rigid-body inertia, rate damping, per-axis saturation, invalid gains/inertia, and coupling into six-DOF propagation. Run `npm run verify`. This baseline has a fixed target and constant inertia; it has no navigation estimator, sampled control period, actuator/TVC dynamics, disturbance observer, or flight qualification.
