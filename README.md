# Symulator

Symulator is a modular foundation for a future civil-aerospace simulation platform. It is being developed as scientific engineering software: verified behavior and explicit limitations take priority over demonstrations or feature count.

The development branch contains an executable deterministic simulation kernel, numerical ODE integration, bounded physical vehicle/environment models, a coupled six-degree-of-freedom rigid-body rocket-flight baseline, and Phase 5 mission/telemetry/trajectory-analysis workflows. The first Phase 6 increment adds a host-independent application composition API for headless runtime use and optional telemetry/renderer-neutral visualization delivery. The repository is not yet a complete interactive or flight-qualified mission simulator: concrete UI/3D adapters, durable persistence, guidance/navigation/control, validated vehicle-specific databases, variable-mass inertia, automated physical staging, higher-fidelity environment models, and independent real-vehicle flight validation remain future work.

## Current implementation

Included on the development branch:

- strict TypeScript configuration and curated public module boundaries;
- branded SI-unit domain types, physical constants, typed errors and immutable result contracts;
- deterministic in-memory simulation runtime with caller-supplied IDs, immutable snapshots, model dependency ordering, event scheduling and transactional failure handling;
- immutable Float64 vector, row-major 3×3 matrix and scalar-last Hamilton quaternion operations;
- precision-preserving elapsed-time arithmetic and versioned UTC/TAI/TT conversion with an IERS leap-second table; a bounded 50 μs geocentric TDB approximation is explicitly identified as such;
- WGS 84 geodetic ↔ ECEF and local ENU coordinate conversions;
- versioned IERS EOP C04 20u24 fixed-width/whitespace data ingestion, validity/uncertainty retention and interpolation;
- CIRS → ITRS Earth-orientation matrix using Earth Rotation Angle and polar motion;
- rigid and moving-frame coordinate transforms, including angular transport and source-origin velocity;
- adaptive Dormand–Prince 5(4) Float64 ODE integration with component tolerances, adaptive step rejection, event root detection and versioned restart checkpoints;
- COESA U.S. Standard Atmosphere 1976 seven-layer dry/static reference profile, bounded to 84.852 km geopotential altitude (approximately 86 km geometric);
- versioned Newtonian point-mass gravity with explicit primary body, gravitational parameter, reference frame and minimum-radius guard;
- fixed-nozzle ideal rocket-engine thrust including the exit-pressure/ambient-pressure area correction and throttle-dependent propellant flow;
- quadratic aerodynamic drag and signed coefficient lift, with forces expressed in the supplied frame and lift projected perpendicular to relative airflow;
- immutable serial-stage mass state, propellant consumption accounting, dry-mass jettison, and explicit spent-stage separation;
- one-dimensional radial and coupled six-degree-of-freedom rocket-flight models using Dormand–Prince 5(4), including 3D translation, body-to-inertial quaternion attitude, body angular rates, Euler rigid-body moments, Earth-spin air-relative velocity, thrust-vector rotation, lift/drag and root-located propellant-depletion/ground-impact stop events;
- an ideal momentum-conserving stage-separation impulse calculation that maps a requested body-frame relative separation velocity into inertial velocity increments for both bodies;
- append-only in-memory telemetry recording with schema-versioned archives, sequence/time validation, immutable snapshots, channel queries and sequential replay;
- frame-explicit trajectory analysis for altitude/speed/path metrics and time-aligned comparison of two sampled trajectories;
- deterministic mission phase orchestration with caller-registered event handlers at exact phase boundaries;
- replay manifests binding scenario, phase schedule, solver settings, kernel/model versions and external data-source references;
- snapshot-sequence replay evidence with a documented non-cryptographic FNV-1a 64-bit fingerprint;
- osculating two-body orbital elements for elliptic, parabolic and hyperbolic states, with singular classical angles represented explicitly;
- built-in Node.js reference/contract tests and GitHub Actions typecheck/build/test verification.

Not implemented or not claimed:

- guidance, navigation, autopilots, closed-loop control, active thrust-vector control, engine gimbal dynamics, and automatic multi-stage mission sequencing. The 6-DOF model exposes terminal depletion/impact events; stage mass changes and the tested separation impulse are explicit caller-applied transitions;
- vehicle-specific variable-mass inertia evolution, propellant slosh, flexible-body modes, engine gyroscopic/exhaust angular-momentum effects, stage-separation contact mechanics, plume interaction, or detailed structural loads;
- weather assimilation, wind fields, humidity, atmospheric composition/chemistry, atmospheric propagation above the stated COESA envelope, or a time-varying planetary atmosphere;
- non-spherical/harmonic, multi-body, third-body, rotating-frame or ephemeris-based gravity;
- chamber/nozzle performance maps, variable geometry, combustion transients, thermal behavior, combustion stability, flow separation or validated engine maps;
- vehicle-specific Mach/Reynolds-dependent aerodynamic databases, stability derivatives, control-surface models, heat transfer, ablation, plume interaction or aeroelastic effects. The present lift/drag coefficients are fixed scenario inputs;
- stiff, implicit or symplectic integration; high-order dense output or automatic physical event handlers;
- GCRS → CIRS IAU precession-nutation matrix Q (therefore no complete GCRS → ITRS transformation yet);
- a bundled/live-updating IERS EOP dataset, TDB high-precision ephemeris model, or automatic IERS leap-second refresh;
- named time-dependent ITRF realization/plate-motion conversion from the WGS 84 ensemble;
- geodetic survey validation, flight qualification, persistence adapters, telemetry transports, UI or 3D rendering.

Phases 1–4 are implemented and CI-verified for their documented supported scopes. Phase 5 now includes mission phase/event orchestration, replay provenance/evidence and instantaneous two-body orbital elements in addition to the earlier telemetry/archive and trajectory-analysis increment. Durable storage, higher-fidelity orbital propagation, uncertainty analysis and vehicle-specific mission physics remain future work. Phase 4 includes a 6-DOF reference flight model, analytical point-mass orbit comparison, rigid-body attitude reference cases, and momentum-conserving stage-separation kinematics. See ROADMAP.md for the exact completed scope and limitations.

## Quick start

Prerequisite: Node.js 22 or newer and npm.

    npm ci
    npm run verify

npm run verify runs strict TypeScript checking, compiles the production package, and executes the complete built-in Node.js suite, including physical-model reference cases. npm test builds the package and runs the tests independently.

## Deterministic kernel

The public API is exported from src/simulation-core/index.ts:

- createDeterministicSimulationRuntime(models) validates and registers a complete model set.
- createRun creates a run from an explicit scenario, caller-supplied run ID, and end instant.
- advance applies registered models in dependency order over a positive SI duration. Requested durations are rejected rather than silently clamped when they exceed the run end.
- scheduleEvent queues a typed event at an explicit instant. An advance is split at event boundaries, and subscribed handlers run in model dependency order.
- getRun returns the current immutable run snapshot and metadata.
- cancelRun transitions a non-completed run to cancelled.

Model functions are synchronous by design. They must be pure and deterministic: no I/O, wall-clock reads, random inputs, hidden mutable state, or mutation of their frozen inputs. They return a new state while preserving its current timestamp; the kernel advances the state and vehicle timestamps after all models have completed the interval.

A runtime snapshot contains a monotonically increasing sequence. Run metadata records the kernel version, requested end instant, declared model versions and execution order, successful advance count, and pending/processed event IDs. Run IDs are supplied by the caller; the kernel does not generate randomness or wall-clock metadata.

The kernel accepts plain finite data and freezes cloned scenario/state/event data. Expected failures are returned as Result values. A failed model call does not publish a partial state: the run remains at its previous snapshot.

## Mathematical, time, and frame foundations (Phase 2 — complete for the supported scope)

### Mathematics

The API is exported from src/mathematics/index.ts:

- Vector operations: construction, addition/subtraction, scalar scaling, dot/cross products, Euclidean magnitude and normalization. Magnitude uses Math.hypot; zero and below-threshold normalization are rejected.
- Immutable row-major Matrix3: transpose, matrix/vector and matrix/matrix products, determinant and scaled inversion with a caller-supplied relative determinant tolerance.
- Hamilton quaternion: scalar-last (x, y, z, w), active right-handed rotations, left ⊗ right applies right first, axis-angle and explicit Z-Y-X yaw-pitch-roll constructors. Unit quaternions are branded and created by validating functions.

Dot/cross and matrix products do not infer physical product dimensions. The caller must assign a correct domain unit at the boundary.

### Time

The foundation validates UTC calendar labels ending in Z and TAI/TT/TDB labels without a zone suffix. The IERS Bulletin C 72 (2026-07-06) leap-second table supports conversions within its published coverage and correctly represents the positive leap-second label 2016-12-31T23:59:60Z. UTC conversion outside the versioned table range fails explicitly.

UTC↔TAI↔TT conversion uses the published TAI−UTC offsets and exact TT−TAI = 32.184 s. TDB uses a simplified geocentric model with a declared 50 μs uncertainty, bounded to 1980–2100. Use a separately validated SOFA/ERFA or ephemeris provider for higher precision. Conversion returns a new target-scale epoch and keeps sub-second values in split-day form to avoid losing precision when adding small offsets to large absolute-second numbers.

### Coordinates and Earth orientation

The coordinate-systems API exports:
- WGS 84 geodetic latitude/longitude/ellipsoidal height ↔ ECEF conversions;
- ECEF displacement ↔ local east-north-up (ENU) conversions;
- versioned IERS EOP C04 20u24 data loading from official fixed-width ASCII or whitespace exports, interpolation only within supplied validity bounds, and source sigma retention;
- the CIRS → ITRS matrix based on IERS polar motion and Earth Rotation Angle;
- rigid transforms and complete coordinate-velocity transforms when the source-origin and angular rates are explicitly known.

The EOP dataset is an external versioned input, not a mutable latest file baked into the core. Preserve its source URL, data series/version, publication date, record quality and validity interval with each scenario. Linear interpolation uses the larger formal sigma from its two bracketing records; it does not claim a complete interpolation-error budget.

Do not mistake CIRS → ITRS for GCRS → ITRS. The latter also requires the IAU precession-nutation/celestial-intermediate matrix Q, which is not currently implemented. WGS 84 ensemble coordinates are not silently converted to a named ITRF realization or epoch. Left-handed frames require explicit parity handling and are not accepted as quaternion-only transforms.

### Rigid transform conventions

The position mapping is:

    p_to = R(q_to_from) * p_from + translation_to_from

translation_to_from and originVelocity are expressed in destination-frame coordinates. If the source angular velocity relative to the destination is ω, coordinate velocity follows:

    v_to = R * v_from + v_origin + ω × (R * r_from)

Missing rates are unknown, not zero; the velocity function rejects incomplete kinematic transforms. Composition requires a matching intermediate frame and exactly matching epoch/elapsed instant.

## Numerical integration and event detection (Phase 3 — complete for the baseline scope)

The public API is exported from the numerical-integration module:

- integrateDormandPrince54 integrates a finite Float64 state vector from an explicit TimeInstant to an explicit end instant.
- resumeDormandPrince54 continues from a version-compatible checkpoint.
- createDormandPrince54Checkpoint creates a restart point, including after a caller-applied state reset.

The baseline method is the explicit Dormand–Prince embedded Runge–Kutta 5(4) pair. The propagated state uses the fifth-order formula; the fourth-order result estimates local error. Error control is a weighted RMS norm with one positive absolute tolerance per state component and one dimensionless relative tolerance. The adaptive controller limits step growth/reduction and enforces caller-supplied initial, minimum, maximum, accepted-step and rejected-step bounds. Accepted steps reuse the endpoint derivative (FSAL); restart recomputes it instead of serializing hidden cache state. The method reference is Dormand & Prince (1980), A family of embedded Runge–Kutta formulae; see the original paper (https://core.ac.uk/download/pdf/81989096.pdf) and SciPy's RK45 implementation notes (https://github.com/scipy/scipy/blob/main/scipy/integrate/_ivp/rk.py).

Each differential-equation system carries a caller-supplied stable ID and version. The checkpoint stores those values, the integrator method version, a fingerprint of all numerical settings, epoch/time, state, proposed next step, and deterministic work counters. Resume rejects a changed equation version or incompatible solver settings. Keep the same version only when the governing equation, parameters and data are unchanged.

Event functions are continuous scalar functions of time and state. The detector supports negative-to-positive, positive-to-negative, or either sign crossing. It selects the earliest root and breaks equal-time ties by event ID. Root time is refined by bisection, evaluating shortened Dormand–Prince substeps rather than interpolating the state linearly. Every event stops the current call at the root and returns a checkpoint. The terminal flag is returned to the caller; the integrator does not decide domain-specific event handling. A caller may resume directly or create a new checkpoint with an explicitly reset state.

Detection depends on endpoint sign changes. Tangencies, a root exactly at the initial point, or multiple crossings hidden inside one large step are not automatically resolved. Choose maximum step size according to the fastest relevant dynamics/event timescale. The solver rejects an event-root substep if it cannot meet the configured error tolerance.

Scope: this is a generic non-stiff ODE integrator, not a vehicle model. The coupled reference equations are implemented in flight-dynamics, while physical state transitions such as engine cutoff and stage changes remain caller-controlled. Guidance/navigation/control, stiff/implicit/symplectic methods and dense output are outside the current baseline.

## Vehicle and environment models (Phase 4 — complete for the bounded reference scope)

The Phase 4 modules expose executable component models, each with explicit SI input/output quantities and a deliberately limited validity envelope:

- `sampleUSStandardAtmosphere1976`: COESA 1976 seven-layer temperature/pressure model, geopotential altitude computed from geometric altitude and the declared 6,356.66 km reference radius. It returns density, speed of sound and zero wind for a dry/static reference atmosphere. The supported interval is 0–84.852 km geopotential altitude (approximately 86 km geometric); values outside it fail rather than extrapolate. The published pressure table is rounded, and no weather state is implied. Source: NASA/TM-2005-213659, Appendix A.
- `createPointMassGravityModel`: Newtonian `a = -μ r / |r|³` acceleration for one explicitly named primary body, in the query's declared frame. It requires a positive μ and caller-selected minimum radius; it is not a higher-order Earth gravity field or a propagator.
- `evaluateRocketEngine`: ideal fixed-nozzle `F = ṁ Ve + Ae(Pe − Pa)`, with throttle-scaled thrust and propellant flow. Exit velocity/pressure are fixed input parameters, so this is not an engine map or a transient combustion simulation.
- `evaluateAerodynamicDrag`: `D = ½ ρ V² Cd A`, returned opposite the declared vehicle-relative-to-air velocity. It provides dynamic pressure and optional Mach number, but no lift, moments, flow database or heating.
- `createRocketVehicleMassState`, `consumeActiveStagePropellant`, and `separateSpentRocketStage`: versioned, immutable serial-stage dry/propellant mass accounting. Separation is explicit and permitted only when the active stage's propellant is depleted; the model does not schedule engine cutoff or stage events itself.

These components are unit-tested against selected analytic and published reference values. The vertical model is a one-dimensional radial verification case. The six-degree-of-freedom model couples inertial translation, attitude, body angular rates, point-mass gravity, attitude-transformed thrust, rotating-atmosphere air-relative velocity, drag/lift and body moments. Both are bounded reference models: the six-DOF implementation assumes constant inertia during a burn, fixed scenario engine/aerodynamic inputs, dry/static standard atmosphere and one point-mass primary. The caller remains responsible for applying engine cutoff, staged-mass changes, separation impulses and restart after terminal events. No vehicle-specific validation or flight qualification is implied.

## Initial quaternion attitude regulation (GNC baseline; incomplete)

The public `guidance-control` module exports `evaluateAttitudeRegulationController`. It is a fixed-attitude, body-rate PD regulator for the constant-inertia rigid-body baseline:

- current and desired attitudes use the repository's active, right-handed, scalar-last Hamilton quaternion convention, each mapping body axes into the named inertial frame;
- the relative quaternion is `conjugate(q_current) ⊗ q_desired`; its logarithmic rotation vector is expressed in current body axes and canonicalized to the shortest arc;
- the commanded angular acceleration is `alpha_cmd = Kp * attitude_error - Kd * body_rate`, with non-negative diagonal gains in s⁻² and s⁻¹;
- the ideal body moment is `tau = I * alpha_cmd + omega × (I * omega)`, which compensates the rigid-body gyroscopic term for the declared constant inertia tensor before independent per-axis moment saturation;
- the output reports both unconstrained and saturated moments plus the axes that reached their limits.

The optional `attitudeRegulationController` property on `SixDofRocketFlightConfiguration` evaluates this law from the integrated attitude and body rate and adds its moment to the existing externally supplied body moment. The controller is a pure calculation at the ODE solver's derivative evaluation points; it is not a sampled flight computer.

This is only an initial GNC control primitive. The desired attitude is fixed, inertia is constant, and the ideal moment is applied directly. No guidance law, navigation/estimator, sensor model, actuator/TVC geometry or dynamics, command delay, flexible-body model, disturbance rejection proof, gain-scheduling, or complete closed-loop stability guarantee is provided. Per-axis saturation can invalidate the unsaturated computed-torque cancellation; users must not interpret the reference controller as flight-qualified.

The rigid-body equation and quaternion feedback/gyroscopic-decoupling structure are consistent with the established spacecraft attitude-control literature; see Wie, Weiss & Arapostathis, *Quaternion Feedback Regulator for Spacecraft Eigenaxis Rotations*, Journal of Guidance, Control, and Dynamics 12(3), 1989, DOI: https://doi.org/10.2514/3.20418, and Sanner, *Stable Adaptive Neurocontrollers for Spacecraft and Space Robots*, NASA N95-27385, Section 2: https://ntrs.nasa.gov/api/citations/19950020964/downloads/19950020964.pdf. These sources motivate the bounded baseline but do not validate this implementation or its gain choices.

## Important limits

The deterministic kernel and integrator require supplied model functions to be pure and deterministic; the type system cannot prove that a callback avoids I/O, wall-clock reads, ambient randomness or hidden mutable state. The integrator uses JavaScript binary64 arithmetic; accuracy depends on the differential equation's smoothness, state scaling, requested tolerances and step policy. No physical accuracy claim or flight certification follows from generic analytic convergence tests.

## Source map

    src/
      foundation/              SI units, constants, identifiers, result/error conventions
      flight-dynamics/         Coupled 1D/6-DOF flight dynamics and stage-separation kinematics
      guidance-control/        Quaternion attitude regulation and bounded body-moment commands
      mathematics/             Shared vector, matrix, and quaternion definitions
      coordinate-systems/      Reference-frame and transform contracts
      numerical-integration/   NumericalIntegrator and state-derivative contracts
      vehicle-models/          Vehicle contracts and versioned rocket stage-mass state
      atmospheric-models/      COESA 1976 reference atmosphere and sampling contracts
      physics-models/          Ideal fixed-nozzle propulsion, aerodynamic drag and lift
      orbital-mechanics/       Point-mass gravity and osculating two-body elements
      simulation-core/         Runtime, model/event contracts, snapshots, lifecycle
      mission-analysis/        Mission phase execution, event sequencing, replay provenance/evidence
      telemetry/               Immutable telemetry and analysis contracts
      visualization-3d/        Renderer-agnostic scene-data contracts
      configuration/           Versioned configuration contracts
      persistence/              Scenario/document repository contracts
      application/              Composition-root and use-case contracts
      testing/                  Test-support contracts and conventions
    tests/
      atmospheric-models/       COESA 1976 reference atmosphere tests
      orbital-mechanics/         Point-mass gravity reference tests
      physics-models/             Propulsion, aerodynamic drag and lift tests
      vehicle-models/             Staged vehicle mass-accounting tests
      flight-dynamics/             1D/6-DOF flight, orbit, staging and event tests
      simulation-core/            Deterministic runtime contract tests
    .github/workflows/          Typecheck, build, and test verification

Each module exposes a curated public API through its index.ts. Production code should depend on those public APIs rather than sibling-module internals.

## Architectural commitments

- **Simulation first:** the simulation core must never import an application framework, UI toolkit, renderer, or visualization module.
- **SI internally:** physical quantities crossing model or kernel boundaries are represented in SI units. Unit conversion belongs at external input/output boundaries.
- **Frames are explicit:** coordinate-sensitive values carry or receive an explicit reference frame and epoch.
- **Contracts before adapters:** storage, telemetry transports, UIs, and renderers are replaceable outer adapters.
- **Determinism is explicit:** time sources, random inputs, numerical tolerances, model versions, and datasets must be explicit. The current kernel forbids hidden time/random dependencies by contract rather than attempting to inspect model closures.

Read ARCHITECTURE.md, DEVELOPMENT.md, and ROADMAP.md before extending cross-module behavior.
