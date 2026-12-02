# Architecture

## Purpose and boundaries

This is a modular TypeScript foundation for a civil-aerospace simulator. It is one deployable codebase with explicit library-style boundaries, not a distributed system and not a microservice architecture. Modules may later become packages only if independent versioning or deployment makes that worthwhile.

The scaffold separates domain contracts from outer adapters so that simulation work can proceed independently of a UI, renderer, storage provider, or telemetry transport.

The repository contains the deterministic runtime, selected mathematics/time/frame operations, a generic non-stiff numerical integrator, and a bounded Phase 4 physical-model baseline: COESA 1976 atmosphere, Newtonian point-mass gravity, ideal fixed-nozzle thrust, quadratic drag, coefficient lift, serial-stage mass accounting, 1D radial flight and a coupled six-degree-of-freedom rigid-body flight model. The 6-DOF state includes inertial position/velocity, body-to-inertial attitude, body angular velocity and propellant mass. It couples thrust-vector rotation, point-mass gravity, rotating-atmosphere air-relative velocity, drag/lift and body moments. The model is a reusable reference baseline, not a vehicle-specific certified launch simulator; its fixed inertia, fixed coefficients and simplified environment are documented below.

## Layering

```text
                         application
                   /        |         \
          configuration  telemetry  visualization-3d
                  |           |            |
             persistence      |            |
                   \          |           /
                      simulation-core
          /         |          |           \
  vehicle-models physics-models orbital-mechanics numerical-integration
          \         |          |           /
                    coordinate-systems
                           |
                      mathematics
                           |
                       foundation
```

The diagram expresses allowed dependency direction, not runtime behavior. It does not require every module to depend on every lower module.

## Module responsibilities

| Module | Responsibility | May depend on |
| --- | --- | --- |
| `foundation` | Branded SI quantities, identifiers, constants, immutable result/error vocabulary | Nothing |
| `mathematics` | Renderer-independent vector, matrix, and quaternion types | `foundation` |
| `coordinate-systems` | Named reference frames, epochs, poses, and coordinate-transform contracts | `foundation`, `mathematics` |
| `numerical-integration` | Generic state/derivative and integrator contracts; tolerance and step-policy types; optional immutable accepted-state output | `foundation`, `mathematics` |
| `vehicle-models` | Versioned serial-stage mass states, rigid-component aggregation, cylindrical propellant geometry and tank fill-state transitions | `foundation`, `mathematics`, `coordinate-systems` |
| `guidance-control` | Time-tagged attitude Guidance/Navigation/Control handoff contracts, stateless attitude regulation and two-axis TVC actuator-rate laws | `foundation`, `mathematics` |
| `flight-dynamics` | Coupled vehicle/environment equations and integration orchestration | `foundation`, `mathematics`, `coordinate-systems`, `vehicle-models`, `atmospheric-models`, `physics-models`, `orbital-mechanics`, `numerical-integration`, `guidance-control` |
| `atmospheric-models` | Atmospheric query and sampled-environment contracts | `foundation`, `mathematics`, `coordinate-systems` |
| `physics-models` | Composable physical-model input/output and force/moment contribution contracts | lower domain contracts only; never `simulation-core` |
| `orbital-mechanics` | Orbit-state and gravitational-model contracts | `foundation`, `mathematics`, `coordinate-systems` |
| `simulation-core` | Scenario, model, event, immutable snapshot, run lifecycle, and deterministic orchestration runtime | `foundation`, `vehicle-models`; runtime implementations remain independent of application and adapter modules |
| `telemetry` | Immutable sample/frame contracts, append-only in-memory recording, archive restore/replay and channel queries | `foundation`, `mathematics`, read-only core snapshots |
| `mission-analysis` | Validated mission phases, boundary event scheduling, in-process phase checkpoints, provenance manifests and replay evidence | `foundation`, `simulation-core` |
| `mission-design` | Pre-flight analytical transfer design and explicit delta-v/time trade outputs | `foundation` |
| `trajectory-analysis` | Frame/epoch-checked trajectory summaries and time-aligned run comparison | `foundation`, `mathematics` |
| `visualization-3d` | Renderer-agnostic scene/frame/data-adapter contracts | `foundation`, `mathematics`, `coordinate-systems`, telemetry/view contracts; never a concrete renderer |
| `configuration` | Versioned simulation/configuration document contracts and validation reporting types | `foundation` |
| `persistence` | Repository ports and revisioned configuration/result persistence contracts | `foundation`, `configuration` |
| `application` | Use-case and composition-root contracts; wire external adapters to public domain APIs | all public module APIs as needed |
| `testing` | Scenario fixtures, reference-dataset, and contract-case types | public APIs only; no production module may depend on it |

`atmospheric-models` is intentionally independent of `physics-models`: a physical model may consume an atmospheric sample, but the atmosphere module must not know which force model uses it.

## Phase 4 flight-dynamics composition boundary

The `flight-dynamics` module is an upper-level composition of lower-level, independently testable physical models and the numerical integrator. It is intentionally separate from `vehicle-models`, which owns vehicle definitions and mass state, and from `simulation-core`, which owns deterministic orchestration rather than physical equations.

Two solver entry points are provided:
- `simulateVerticalRocketFlight` integrates `[altitude, radial velocity, propellant mass]` for a deliberately simple radial reference case.
- `simulateSixDofRocketFlight` integrates a 14-component rigid-body state: 3D inertial position and velocity, scalar-last body-to-inertial Hamilton quaternion, body angular velocity, and propellant mass. Translational force and rotational moment equations are evaluated together at each ODE stage.

The six-DOF model rotates the supplied body thrust axis into the inertial frame, adds point-mass gravity and coefficient drag/lift, derives inertial atmosphere velocity from the configured body spin vector crossed with position (plus optional uniform wind), and converts off-axis engine/aerodynamic forces into body-frame moments. Rotational acceleration uses `I ω̇ = M − ω × (I ω)`. A supplied control moment is a configuration input, not an autopilot.

Both solvers return terminal root events for propellant depletion and ground impact. The caller decides how to shut down an engine, update a staged-mass configuration, apply a separation impulse and restart. `computeStageSeparationImpulse` distributes a requested relative stage-separation velocity between the retained vehicle and discarded stage according to their masses, preserving centre-of-mass momentum in the ideal two-body impulse model.

Supported assumptions include a fixed body inertia tensor during each burn, one Newtonian point-mass primary, fixed engine exit parameters, constant lift/drag coefficients, COESA dry/static atmosphere and caller-supplied uniform inertial wind. Ground-root trials clamp the gravity evaluation just above its radius guard; the accepted event remains at the surface. The atmosphere validity ceiling remains a hard failure.

## GNC actuator contract boundary

`guidance-control` now exposes `evaluateTvcGimbalActuator`, a pure continuous-time derivative law for two independent generalized coordinates: pitch about the vehicle body Y axis and yaw about the vehicle body Z axis. For each axis, the requested rate is `clamp((command − actual) / timeConstant, −maximumRate, +maximumRate)`; at a mechanical stop, an outward rate is zero while inward motion remains available. Angles are radians, rates are radians per SI second, and the response time constant is seconds.

This is a bounded first-order actuator abstraction, not a claim about any specific engine or servo. Travel/rate/time-constant values must come from vehicle-specific actuator characterization. Actual positions remain state owned by the integrating vehicle model; this stateless function returns derivatives and performs no integration or hidden state mutation. The current 6-DOF flight model still has a fixed configured thrust axis: it does not yet integrate gimbal angles or rotate the nozzle thrust axis from these coordinates. A verified nozzle/gimbal geometry and actuator-state integration are required before closed-loop TVC coupling.

## Attitude GNC handoff contract

The public guidance-control API separates one bounded attitude channel into three explicit roles:

- Guidance supplies an attitude reference with vehicle identity, body/inertial frame identities, source model/version and an inclusive validity interval.
- Navigation supplies an externally estimated body-to-inertial attitude and body-expressed angular rate at one TimeInstant, with estimator identity/version and explicit quality.
- Control accepts only a valid navigation estimate sampled inside the guidance interval, with matching vehicle and frame identities and an identical epoch/time standard. It returns a timestamped body-frame ideal moment request, saturation flags and source provenance.

The handoff is deterministic and stateless. It does not convert time standards, extrapolate stale estimates, generate a trajectory, implement a navigation estimator, schedule controller samples, or map body moments to TVC angles. Degraded and invalid navigation quality inhibit this controller entry point. The fixed-attitude regulator and TVC derivative evaluator also remain available as lower-level public primitives. All three public GNC entry points (`evaluateAttitudeControl`, `evaluateAttitudeRegulationController`, and `evaluateTvcGimbalActuator`) contain unexpected JavaScript getter and Proxy exceptions at the API boundary: they return `validation.failed` and retain the original thrown value in `error.cause`. Ordinary validation results and physical calculations are unchanged; no fallback attitude, rate, angle, or command is synthesized.

## Phase 5 analysis and telemetry boundary

The telemetry module is an outer read-only consumer of immutable simulation snapshots. Its in-memory recorder validates simulation/scenario identity, contiguous snapshot sequence, non-decreasing run time, exact equality between each sample instant and its snapshot instant, unique channel IDs per frame, finite numeric values and explicit SI unit labels. Archives carry a schema version and can be restored or replayed sequentially into any supplied telemetry sink. The recorder does not choose a file format, database, clock, transport or persistence provider.

The trajectory-analysis module consumes caller-sampled position/velocity vectors. The caller must identify the primary body, inertial frame and spherical reference radius; positions are relative to the primary-body centre and all samples must share one explicit epoch/time standard and be strictly time ordered. Altitude is computed as radius minus the supplied reference radius. Path length is a sampled polyline estimate. Run comparison uses linear interpolation on the union of sample times within the common interval; it is a diagnostic metric and not a dense-output ODE interpolant, uncertainty estimator or flight-data validation method.

## Mission phase-session boundary

`mission-analysis` exposes `beginMissionPlan` and `resumeMissionPlan` for explicit phase-boundary execution. Beginning a plan creates the deterministic runtime run and an immutable checkpoint at phase index zero. Each resume validates the mission/manifest fingerprint, exact committed snapshot prefix, event history, model/kernel metadata and current runtime run before scheduling or advancing exactly one phase. A successful non-final phase returns the next checkpoint; the caller pauses by retaining it and resumes by passing it back. `executeMissionPlan` is the one-shot convenience wrapper over the same state machine.

Checkpoint schema v1 is deliberately **in-process only**: it retains the exact immutable run object returned by the owning runtime, and resume rejects a stale checkpoint or a checkpoint presented to another runtime instance. The caller must serialize access to that run and must not mutate it outside the mission session. This is not a process-restart or durable restore format. The runtime's private scenario/model registry and complete pending-event payloads are not exported. Durable restore requires a separate kernel checkpoint/import contract and compatible model implementations; it is not inferred from the public snapshot alone.

## Mission-design circular Hohmann reference boundary

The `mission-design` module provides `computeCircularHohmannTransfer`, a pre-flight analytical reference for transfer between two distinct coplanar circular orbit radii about one caller-identified primary body. The request supplies SI radii measured from the same primary-body centre, the positive gravitational parameter in m³/s², an explicit source ID/version/URI for that parameter, and a caller-declared inertial frame. The output preserves those identities and assumptions, reports circular and transfer speeds, signed tangential departure/arrival impulses, total delta-v magnitude and the half-period transfer time.

The model is limited to a Newtonian single-primary two-body ellipse and two instantaneous tangential impulses. It does not construct or propagate a Cartesian trajectory, calculate orbit phase or launch windows, perform plane changes, model finite burns or vehicle/propellant capability, include perturbations, or propagate uncertainty. The caller must ensure that the gravitational-parameter source corresponds to the selected primary body and that the supplied frame is inertial. The calculation is independent of in-flight guidance/control and does not establish mission or vehicle feasibility. The request boundary snapshots each top-level and provenance property once. If an accessor or proxy trap throws while the request is inspected, the function returns `validation.failed` and retains the original exception in the domain error's `cause` rather than allowing it to escape the `Result` contract.

The transfer-speed factors use the opposite apsis radius divided by the semi-major axis. Circular speeds are evaluated as sqrt(mu) / sqrt(r), rather than forming mu / r; the half-period expression pi * a^(3/2) / sqrt(mu) is evaluated with an order chosen to avoid forming a / mu. This prevents intermediate square/ratio underflow or overflow when the requested speed and transfer time remain representable. A final zero or non-finite required output is still rejected. Signed impulses use a rationalized square-root difference rather than subtracting rounded absolute speeds, preserving small but representable delta-v values for nearly equal distinct radii. At that limit, a reported transfer speed may round to the same Float64 value as its circular speed even though the separately calculated impulse remains nonzero.

## Dependency rules

1. Import another module only through its public `index.ts` API. Never reach into a sibling module's internal implementation files.
2. Dependencies point toward `foundation`; no lower layer may import an upper layer.
3. `simulation-core`, physics/domain modules, and numerical integration may not import `application`, `telemetry`, `visualization-3d`, `configuration`, or `persistence`.
4. `visualization-3d` consumes immutable data contracts only. No renderer object, GPU resource, DOM object, or UI-framework type may enter a core contract.
5. `persistence`, telemetry transport, configuration readers, UI frameworks, and renderers are adapters selected by the application composition root.
6. Prefer `import type` for contract-only references. Avoid barrel cycles; a module's `index.ts` must only re-export files from that module.
7. Production modules may not depend on `testing`.

## SI units and time

All physical calculations and contracts use the International System of Units:

- length: metres (`m`); mass: kilograms (`kg`); time: seconds (`s`);
- force: newtons (`N`); pressure: pascals (`Pa`); temperature: kelvin (`K`);
- angle: radians (`rad`); velocities and accelerations use derived SI units.

## Phase 6 mission-configuration boundary

The configuration module exposes `validateMissionConfiguration`, which accepts an unknown JSON-compatible document and returns either a stable domain error or an immutable, branded `MissionConfiguration`. Schema version 1 is deliberately narrow: one Earth-centred, single-burn six-DOF reference scenario using the existing COESA 1976 atmosphere and Newtonian point-mass gravity. It is not a general planetary mission schema or a mission sequencer.

The document supplies caller-owned simulation, run, scenario, vehicle, engine, gravity and frame identifiers; an explicit epoch/time standard and elapsed SI interval; every initial state, mass, inertia, engine, aerodynamic, environment and integrator value; and HTTPS provenance URIs for the frame, vehicle, initial state, propulsion and gravity inputs. The frame contract is Earth-centred and right-handed, with +Z aligned to the supplied positive Earth-spin vector and a separately identified X-axis reference. Position, velocity, angular velocity, inertia, force moments, time and solver tolerances are labelled in SI units. The fourteen absolute tolerances follow the six-DOF state order: position (m), velocity (m/s), quaternion (1), body rate (rad/s), propellant mass (kg).

The validator rejects unsupported schema versions, missing fields, unsafe provenance URLs, inconsistent Earth/atmosphere/gravity selections, a reference radius different from the atmosphere model's declared datum, invalid epochs or time intervals, invalid mass/state values, symmetric positive-definite inertia tensors whose second-moment matrices are not positive semidefinite, an initial engine operating point with non-positive net thrust, and malformed solver bounds. It never generates IDs, reads wall time, converts units, or fills missing values. Non-unit input quaternions are normalized and reported in the returned warnings; the original document must be retained separately when exact input audit is required. An explicit `attitudeRegulationController: null` disables the fixed-attitude regulator; an object supplies its target and limits.

The schema records `uncertaintyModel: "not-propagated"` because the current flight model does not propagate uncertainty. The initial altitude is checked against the atmosphere model's geometric-altitude envelope, but the validator cannot guarantee the complete trajectory remains inside that envelope. The model's atmosphere source and version are taken from `US_STANDARD_ATMOSPHERE_1976`; its reference radius is enforced exactly to avoid mixing incompatible altitude datums.

Schema v1 remains a narrow Earth single-burn input contract, not a general mission editor or mission sequencer. Its application mapping and headless execution are described below. It does not provide general-purpose configuration storage, an interactive host UI, or a concrete rendering engine. Mission execution results have a separate versioned local-file persistence boundary.

## Propellant-tank mass-property boundary

The public `vehicle-models` API exposes `computeCylindricalPropellantMassComponent` (model version `cylindrical-liquid-column-v1`). It represents propellant as a uniform-density cylindrical column occupying a supplied fill fraction from the internal tank bottom. The caller supplies internal radius, length and density, bottom-centre position, and axis direction in the vehicle body frame. The evaluator normalizes the non-zero axis direction and returns a rigid mass component whose centre and inertia tensor are expressed in those body axes. Empty fill returns zero propellant mass and no component.

For filled height `h = f L`, mass is `m = ρ π r² h`; the liquid-column principal moments are `I_parallel = ½ m r²` and `I_perpendicular = m(3r² + h²)/12`. The tensor is oriented about the supplied body-frame axis. The component can be passed to `computeAggregateMassProperties` alongside independently modelled dry structure, engines and payload.

This is a static geometric approximation with a planar free surface normal to the tank axis. It does not model slosh, acceleration-dependent free-surface orientation, residual films, ullage, pressurization, baffles, tank deformation, propellant flow or exhaust momentum flux. Fill fraction remains caller-owned state. It is not integrated into six-degree-of-freedom propagation and does not establish variable-mass rotational dynamics.

## Serial-stage mass-state integrity boundary

The public serial-stage mass-state API treats `activeStageIndex` as the first attached stage that may consume propellant. Every earlier stage is already jettisoned and must have zero remaining propellant; its configured dry mass must be included exactly in `discardedDryMass`. Every later stage must retain its configured initial propellant until it becomes active. The active stage alone may have a partially consumed inventory. These invariants are checked against the versioned vehicle configuration at every public state transition and mass query, so a forged or stale state cannot silently hide propellant or dry mass. This remains discrete serial-stage bookkeeping; it is not a time-continuous variable-mass 6-DOF model.

## Headless mission execution boundary

`executeMissionConfiguration` is an outer application use case, exported from `application`. It accepts an unknown JSON-compatible document, calls the versioned mission validator, constructs the explicitly configured point-mass gravity provider, maps the validated SI values to `simulateSixDofRocketFlight`, and returns the flight result plus a telemetry archive.

The ODE solver is asynchronous. It is deliberately not adapted to the deterministic kernel's synchronous `SimulationModel.advance` contract, and the use case does not claim that a kernel `SimulationRun` was created. The application opts into the solver's accepted-state history and creates one telemetry frame for the initial state and each accepted fifth-order step endpoint. Rejected trial steps are omitted; when an event is located inside a trial step, the root-located event state is the final sample and the overshooting trial endpoint is not published. Every sample retains its exact simulation instant, inertial frame, SI channels and model/source provenance. This is an adaptive, non-uniform sample sequence, not dense output: no intermediate state is interpolated, and a renderer may draw only the polyline through these propagated samples. History is not included in restart checkpoints. The six-DOF baseline's constant body inertia and unpropagated uncertainty are explicit limitations.

The Node CLI is a host adapter, not part of the simulation core. It reads a JSON mission document (maximum 1 MiB), validates it through the application use case, and writes a versioned mission-result envelope to a new file. Existing output paths are never overwritten. `npm run inspect-result` reloads the file, verifies its canonical-JSON SHA-256 digest, revalidates the original mission document and restores the telemetry archive. The file adapter is create-only; it does not implement mutable `DocumentRepository` updates, database/cloud storage, backups or automatic migrations. The CLI does not provide pause/resume, UI, or rendering.


## Piecewise-constant propellant tank state boundary

The public `vehicle-models` API exposes `createCylindricalPropellantTankState` and `advanceCylindricalPropellantTankState`. A state captures the immutable tank geometry, the `cylindrical-liquid-column-v1` geometry model, an explicit `TimeInstant`, fill fraction and the corresponding propellant mass. An advance accepts the externally evaluated propellant mass-flow rate in kg/s and an explicit end instant. Both instants must share the same epoch label and time standard; no implicit time conversion is performed.

For one interval with constant mass flow, the transition applies the exact mass balance `m1 = m0 - mdot * Δt`, bounded at zero. If depletion occurs inside the requested interval, it returns the exact constant-flow event instant `t0 + m0 / mdot`, timestamps the resulting empty state there, and reports the unconsumed remainder of the requested interval. The caller must stop the burn at that event and must split intervals at every mass-flow change.

This is a deterministic tank inventory transition, not a coupled open-system rigid-body model. It does not evaluate engine maps, infer throttle, model slosh/free-surface acceleration, compute exhaust angular-momentum flux, move the vehicle reference origin, or update six-DOF inertia. The existing six-DOF solver continues to use its documented constant inertia during a burn.


## Renderer-neutral telemetry pose projection

The public `visualization-3d` API exposes `projectTelemetryArchive`. It first restores the supplied `telemetry-archive-v1` through the telemetry validator, then emits exactly one `VisualizationFrame` for each archived telemetry frame. Every snapshot vehicle becomes one `VisualEntity`; duplicate vehicle IDs within a frame, missing attitudes, non-finite position components, non-unit quaternions beyond a 32-ULP norm tolerance, and vehicle/snapshot time mismatches are rejected rather than defaulted.

The projector copies the vehicle position in metres and retains its declared `ReferenceFrameId`; it performs no axis swap, origin shift, unit conversion beyond applying the SI metre brand, or frame transformation. The orientation contract is an active, right-handed, scalar-last Hamilton rotation from vehicle body axes into the entity's declared reference-frame axes. The current six-DOF mission snapshots supply body-to-inertial attitudes. The adapter only renormalizes quaternion round-off within the stated norm tolerance; it rejects a materially non-unit input. The exact source telemetry frame remains attached to each visualization frame.

`VisualizationFrame.at` is the source snapshot's `TimeInstant`, not wall-clock time. The projection preserves the archive's existing adaptive sample times and does not resample, interpolate, smooth, extrapolate, or create a continuous trajectory. A renderer may draw the supplied samples as a polyline only and must keep each entity's declared reference frame explicit. This is a data adapter, not a renderer, camera, scene graph, coordinate transform, or claim of visual/physical accuracy.


## Cylindrical propellant mass-property rates

The public `vehicle-models` API exposes `evaluateCylindricalPropellantMassPropertyRates(state, massFlowRate)`. It revalidates the captured tank state and returns instantaneous derivatives at the state's exact `TimeInstant`. The input mass-flow rate is a non-negative outward rate in kg/s; the returned propellant mass derivative is negative. The output includes fill-fraction rate (1/s), liquid-column height rate (m/s), body-frame component-centre rate (m/s), and the symmetric body-frame centroidal inertia-tensor derivative (kg·m²/s).

For the versioned uniform cylindrical liquid-column approximation, `m = rho*pi*r²*h`, `hDot = -mdot/(rho*pi*r²)`, and `rCOM = rBottom + h*axis/2`. The principal inertia derivatives are `IparallelDot = -mdot*r²/2` and `IperpendicularDot = -mdot*(r²+h²)/4`; the fixed tank axis orients the tensor into body coordinates. The implementation rejects positive flow from an empty tank and rates that cannot be represented by the Float64 geometry state.

These are derivatives of the propellant component only. They are not the aggregate vehicle `dot(I)` or centre-of-mass rate, and they do not supply moving-origin transport, exhaust angular-momentum flux, or the open-system Euler equations. The six-DOF solver remains constant-inertia until those terms are derived and independently validated.


## Versioned local mission-result persistence

The persistence module exports `restoreMissionResultPayload(raw)`, a platform-neutral restoration boundary. It revalidates the embedded schema-v1 mission document, restores the telemetry archive through `restoreTelemetryArchive`, and checks that simulation/scenario identity, first and final instants, configured mission interval and accepted-step count agree. It does not convert time standards or infer missing samples.

The Node host adapter lives in `scripts/mission-result-store.mjs`; Node filesystem and crypto dependencies remain outside the TypeScript simulation/application core. The envelope format is `symulator-mission-result`, schema version `1`, with a SHA-256 digest over canonical JSON payload bytes. Canonicalization rejects cycles, non-finite numbers, sparse arrays, accessors, symbols and non-plain objects. The digest detects accidental modification only; it is not authentication or a signature.

Creation is no-overwrite: a mode-0600 temporary file is written and synchronized in the destination directory, then atomically published with a hard link. The containing directory is synchronized before success is reported. The loader bounds files to 256 MiB, checks UTF-8/JSON, verifies the digest in constant time, then invokes the TypeScript domain restoration boundary. The adapter requires a filesystem supporting same-directory hard links and directory synchronization; it deliberately has no unsafe fallback. Unsupported schema versions are rejected. No migration is registered until a version-specific migration and regression tests exist.


## Aggregate time-varying mass-property rates

The public `vehicle-models` API exposes `evaluateAggregateMassPropertyRates(components, bodyFrame, at)` (model version `aggregate-mass-property-rates-v1`). Each input combines a positive-mass rigid component with its signed mass rate (kg/s), centre velocity (m/s), and symmetric intrinsic inertia-tensor derivative (kg·m²/s). Positions and velocities are relative to one fixed vehicle body-frame origin; all component values and rates must be simultaneous at the supplied `TimeInstant`, use the supplied `ReferenceFrameId`, and be expressed in the same fixed body axes. The output retains the exact epoch/time-standard label and body-frame ID.

For (M=\sum_i m_i), (R=\sum_i m_i r_i/M), and (d_i=r_i-R), the aggregate centre derivative is
`RDot = [sum(mDot_i r_i + m_i rDot_i) - MDot R] / M`.
The inertia about the instantaneous aggregate centre is
`I = sum(J_i + m_i (|d_i|² 1 - d_i d_iᵀ))`.
Its derivative includes intrinsic component inertia change, component mass change, and the derivative of each parallel-axis offset:
`IDot = sum(JDot_i + mDot_i P(d_i) + m_i PDot(d_i))`, with
`PDot(d) = 2(d·dDot)1 - dDot dᵀ - d dDotᵀ` and
`dDot_i = rDot_i - RDot`.
Stable component-ID ordering and compensated Float64 sums make aggregation independent of input order. Static component inertias retain the existing physical-realizability validation; derivative tensors must be finite and symmetric but are not required to be positive semidefinite.

This evaluator computes instantaneous aggregate mass-property derivatives only. It does not include body-frame rotation into inertial derivatives, a moving vehicle reference-origin momentum transport, exhaust linear/angular momentum flux, slosh, or an open-system Euler equation. It is not coupled to the six-DOF solver, whose constant-inertia-per-burn contract remains unchanged.


## Mission configuration persistence boundary

The platform-neutral ConfigurationRepository port uses explicit find, create-only create, and compare-and-swap replace(id, expectedRevision, document) operations. A replacement is never an upsert: the stored revision must match exactly, the document ID must remain unchanged, and every successful replacement issues a new opaque revision even when the document content is unchanged. Missing documents, existing IDs, revision conflicts and active writer locks have distinct stable error codes.

The Node host adapter in scripts/mission-configuration-store.mjs stores schema-v1 mission documents in an existing local directory. It derives filenames from SHA-256 of the configuration ID, retains the original JSON document, validates it with validateMissionConfiguration, records a UTC wall-clock save timestamp separately from simulation time, and protects the stored envelope with canonical-JSON SHA-256. The digest detects accidental changes; it is not a signature, authenticity proof or protection against a writer who can rewrite the file and digest.

Creation uses a synchronized mode-0600 temporary file and atomic hard-link publication, so it cannot overwrite an existing ID. Replacement uses a synchronized same-directory temporary file, an exclusive per-document lock and atomic rename. Repository writers coordinate across processes; a stale lock is not reclaimed automatically and must be inspected before manual removal. All writers must use this adapter for its revision checks to be effective. Reads reject symlink targets and validate the complete envelope and mission schema. Unsupported repository schema versions fail closed; no implicit migration is performed.

The local adapter requires a host with O_NOFOLLOW, same-directory hard links, atomic same-directory rename and directory synchronization. It deliberately fails when these primitives are unavailable. The adapter is mission-specific local-file storage, not a database, cloud service, backup system or general-purpose multi-host repository. It remains outside the simulation core.


## Point-stream exhaust angular-momentum flux

The public vehicle-models API exposes evaluatePointStreamExhaustAngularMomentumFlux for one explicitly sampled outlet. The request binds nozzle kinematics to AggregateMassPropertyRates using the exact same ReferenceFrameId, epoch, time standard, and TimeInstant. The nozzle exit position and its coordinate rate are expressed relative to the same fixed body-frame origin as the aggregate centre and centre rate. Exhaust velocity is relative to the nozzle exit mass-flow centroid; positive mass flow is outward.

Let p_exit be the nozzle-centroid position in the fixed body datum, R the instantaneous aggregate centre of mass, and dots denote derivatives of body-frame coordinates. The nozzle centroid relative to the moving vehicle centre is r = p_exit - R, with rDot = pDot_exit - RDot. For body angular velocity omega expressed in body axes, the exhaust-centroid velocity relative to that moving centre is v_rel,O = omega x r + rDot + u_exit/nozzle. The one-dimensional outlet flux is Phi_H,out = mdot_out (r x v_rel,O), in kg·m²/s² (N·m), expressed in the same body axes.

This is the single-outlet form of the angular-momentum flux term in the Reynolds transport theorem. Frank M. White, Fluid Mechanics, 4th ed., Section 3.5, Eqs. 3.51–3.56 (pp. 158–159), derives H_O = integral(r x V) dm and the one-dimensional surface flux as the sum of (r x V)_out mdot_out minus the corresponding inlet terms. The implementation uses one point stream at the mass-flow centroid; it does not integrate a finite nozzle-exit profile.

The point-stream function returns the outward flux only; it is not itself a torque or angular acceleration. The separate `evaluateRocketOpenSystemAngularMomentumBalance` composes that flux with the instantaneous-centre-of-mass angular-momentum balance for one outlet, including the moving-centre kinematics, body-basis transport, inertia rate and explicitly supplied internal angular momentum. Neither function is coupled to the current six-DOF solver. Finite-area velocity/swirl distributions, pressure moments, inlets, multiple outlets and vehicle-specific exhaust-flow validity remain outside this bounded model.

## Single-outlet rocket open-system angular-momentum balance

The public `vehicle-models` API exposes `evaluateRocketOpenSystemAngularMomentumBalance` (model version `rocket-open-system-angular-momentum-balance-v1`). It composes one `PointStreamExhaustAngularMomentumFluxRequest` with a time-tagged, versioned internal-angular-momentum sample and a time-tagged `ExternalMomentSample`. All values must use the exact same body frame, epoch, time standard and `TimeInstant`. The aggregate inertia tensor must be symmetric positive definite; the caller supplies the dimensionless scaled-determinant threshold used by matrix inversion.

For the instantaneous vehicle centre of mass (C), define the stored angular momentum in body axes as
`H_C^B = I_C^B omega^B + H_internal^B`,
where `H_internal` is the angular momentum of mass motion relative to rigid-body co-rotation. Its rate is the derivative of its body-axis components. With one outgoing point stream, the balance is
`M_C^B = I_C^B alpha^B + dot(I_C^B) omega^B + dot(H_internal^B) + omega^B x H_C^B + Phi_H,out^B`.
The evaluator solves this equation for the body-axis angular acceleration. `ExternalMomentSample` is the resultant non-flux external moment about the instantaneous centre of mass; the point-stream flux is outward-positive. Do not include an engine-thrust reaction already represented by this same outlet flux. No nozzle-exit pressure traction is computed; if material, its moment must be supplied consistently as a separate external load.

The reference point is deliberately the instantaneous centre of mass. The translating-origin acceleration term is proportional to the first mass moment `integral(r dm)`, which is zero about (C); it is therefore not silently omitted or approximated. The point-stream evaluator carries the moving-centre position-rate term `rDot = pDot_exit - RDot`, and `omega x H_C` is the rotating-basis transport term. The changing-inertia term uses the aggregate `dot(I)` already expressed in the fixed body axes.

The internal angular momentum and its derivative are mandatory, source-versioned inputs. They cannot be inferred from the cylindrical tank mass-property model or from `dot(I)` alone. A caller that assumes rigid co-rotation must supply explicit zero vectors from an identified model rather than relying on defaults. The resultant non-flux external moment is also source-versioned and must use the same control-volume boundary convention; it must not double-count the outlet momentum transfer. Nozzle-exit pressure traction is not computed and must be treated consistently if material. No source is fetched or inferred by this evaluator.

This is a bounded instantaneous equation evaluator for one point-stream outlet. It does not model inlet flow, multiple outlets, a finite exit-plane distribution, swirl, pressure moments, slosh, or a non-centre-of-mass reference point. It does not propagate the six-DOF state and is not coupled to the existing constant-inertia solver. A valid equation evaluation is not vehicle-specific physical validation.

The equation basis is the angular-momentum Reynolds transport theorem and the rotating-basis derivative: Frank M. White, *Fluid Mechanics*, 4th ed., §3.5, Eqs. 3.55–3.60 (source copy: https://hydraulics.unibs.it/hydraulics/wp-content/uploads/2013/09/White_-_Fluid_mechanics%2C_4th_edition.pdf); Penn State ME 320, *Angular Momentum Control Volume Analysis*, Eq. 6-47 (https://www.me.psu.edu/cimbala/me320web_Fall_2012/pdf/Angular_momentum_CV_analysis.pdf); and Aykut C. Satici, *Kinematics and Machine Dynamics*, Fall 2020, Chapter 10, §10.2, pp. 65–67 (https://symplectomorphism.github.io/teaching/ug_courses/kinematics/chapter10.html). The implementation's point-stream and instantaneous-CM scope is narrower than the general continuum control-volume theorem.


## Six-DOF application execution sessions

The application layer exposes `createMissionExecutionSession` for the asynchronous single-burn mission use case. A host advances the session to explicit simulation-time boundaries with `advanceUntil`; each successful slice commits the solver checkpoint and appends only newly accepted states to the telemetry archive. The checkpoint state at a slice boundary is not duplicated when the next slice resumes. The one-shot `executeMissionConfiguration` API uses the same session path and advances directly to the configured mission end.

Session state is private to one in-process session and has a single-owner contract. A concurrent `advanceUntil` call is rejected. A slice is not interruptible while its solver call is in progress; a host pauses by not requesting another slice. This is simulation-time boundary control, not a wall-clock scheduler, cancellation API or durable process-restart checkpoint.

The six-DOF derivative-system version now binds every physical configuration input used by the model, including initial state, mass/inertia, atmosphere kinematics, engine, gravity, aerodynamic coefficients, force application points and optional attitude-regulator settings. A restart checkpoint with changed model parameters or solver settings is rejected before propagation. Numerical equations and physical assumptions are unchanged.


## Local browser mission-result viewer

The optional npm run visualize host is an outer Node.js adapter. It binds to 127.0.0.1 only and serves a fixed allow-list of HTML/CSS/browser modules, the pure canonical-JSON serializer, and compiled dist/**/*.js files. It does not expose a file-system API, upload endpoint, directory listing or write operation. The host applies a restrictive Content Security Policy and rejects non-GET/HEAD methods and paths outside the allow-list.

The browser reads a user-selected result file through the File API. It enforces the existing 256 MiB limit, fatal UTF-8 decoding, version/format checks and canonical-JSON SHA-256 verification through Web Crypto. It then invokes restoreMissionResultPayload and projectTelemetryArchive; no browser-specific mission parser or physical-model implementation is introduced. A result replaces the current view only after all validation and projection steps succeed.

The Canvas 2D adapter is a bounded orthographic projection of the existing VisualizationFrame/VisualEntity data. Its camera changes only presentation scale/orientation. The plotted path is translated by the first recorded position for readability and labelled as Δr = r(t) − r(t₀); its axes remain parallel to the entity's declared reference-frame axes. It displays the body triad by applying the existing active, right-handed, scalar-last Hamilton body-to-frame quaternion to the three body basis vectors. Missing archive samples split path segments, and a change of reference-frame ID for the selected vehicle is rejected rather than silently mixed. The sample slider selects an existing TimeInstant; it never interpolates or consults wall-clock time.

This is a read-only browser result viewer, not a mission editor/execution controller, GPU/WebGL scene engine, coordinate-frame transformation service or physical-model authority. Browser automation, visual snapshots, keyboard-only review and automated accessibility scanning remain outstanding acceptance work; the host does not close Phase 6.


## Real-browser acceptance boundary for the local viewer

The browser viewer is exercised in Chromium through the Chrome DevTools Protocol by `scripts/verify-mission-viewer-browser.mjs`; this adds no production or npm browser-automation dependency. The acceptance path starts the actual loopback host, writes a valid version-1 result with the production persistence adapter, uses the DevTools Protocol to assign the saved result file to the actual browser file input, allowing the viewer's normal change handler and `File.arrayBuffer()` path to run, and verifies Web Crypto restoration, summary and telemetry rendering, exact sample selection, keyboard-operable camera controls, and the browser accessibility tree. A digest-tampered second file must be rejected while the previously loaded view remains intact. This does not automate the native operating-system file chooser. It is a focused Chromium integration/keyboard smoke test, not a WCAG conformance audit, visual-regression baseline, cross-browser matrix, or full mission-editor workflow.
