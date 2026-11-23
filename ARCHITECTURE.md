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
| `numerical-integration` | Generic state/derivative and integrator contracts; tolerance and step-policy types | `foundation`, `mathematics` |
| `vehicle-models` | Vehicle definition, mass-property, and state contracts | `foundation`, `mathematics`, `coordinate-systems` |
| `guidance-control` | Stateless, frame-explicit guidance/control laws and attitude-regulation commands | `foundation`, `mathematics` |
| `flight-dynamics` | Coupled vehicle/environment equations and integration orchestration | `foundation`, `mathematics`, `coordinate-systems`, `vehicle-models`, `atmospheric-models`, `physics-models`, `orbital-mechanics`, `numerical-integration`, `guidance-control` |
| `atmospheric-models` | Atmospheric query and sampled-environment contracts | `foundation`, `mathematics`, `coordinate-systems` |
| `physics-models` | Composable physical-model input/output and force/moment contribution contracts | lower domain contracts only; never `simulation-core` |
| `orbital-mechanics` | Orbit-state and gravitational-model contracts | `foundation`, `mathematics`, `coordinate-systems` |
| `simulation-core` | Scenario, model, event, immutable snapshot, run lifecycle, and deterministic orchestration runtime | `foundation`, `vehicle-models`; runtime implementations remain independent of application and adapter modules |
| `telemetry` | Immutable sample/frame contracts, append-only in-memory recording, archive restore/replay and channel queries | `foundation`, `mathematics`, read-only core snapshots |
| `mission-analysis` | Validated mission phases, boundary event scheduling, provenance manifests and replay evidence | `foundation`, `simulation-core` |
| `trajectory-analysis` | Frame/epoch-checked trajectory summaries and time-aligned run comparison | `foundation`, `mathematics` |
| `visualization-3d` | Renderer-agnostic scene/frame/data-adapter contracts | `foundation`, `mathematics`, `coordinate-systems`, telemetry/view contracts; never a concrete renderer |
| `configuration` | Versioned simulation/configuration document contracts and validation reporting types | `foundation` |
| `persistence` | Repository and document-storage ports | `foundation`, `configuration` |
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

## Phase 5 analysis and telemetry boundary

The telemetry module is an outer read-only consumer of immutable simulation snapshots. Its in-memory recorder validates simulation/scenario identity, contiguous snapshot sequence, non-decreasing run time, exact equality between each sample instant and its snapshot instant, unique channel IDs per frame, finite numeric values and explicit SI unit labels. Archives carry a schema version and can be restored or replayed sequentially into any supplied telemetry sink. The recorder does not choose a file format, database, clock, transport or persistence provider.

The trajectory-analysis module consumes caller-sampled position/velocity vectors. The caller must identify the primary body, inertial frame and spherical reference radius; positions are relative to the primary-body centre and all samples must share one explicit epoch/time standard and be strictly time ordered. Altitude is computed as radius minus the supplied reference radius. Path length is a sampled polyline estimate. Run comparison uses linear interpolation on the union of sample times within the common interval; it is a diagnostic metric and not a dense-output ODE interpolant, uncertainty estimator or flight-data validation method.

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

The foundation's branded types document and constrain these quantities at compile time. The runtime representation remains a number; external boundaries are responsible for validation and conversion before constructing domain values. Do not pass imperial or display-oriented units between domain modules.

Simulation time is an elapsed SI duration paired with an explicitly declared epoch/time scale. A JavaScript `Date` is an application-adapter concern, not a substitute for core simulation time.

## Coordinate-system policy

There is no implicit global coordinate system. Any API involving positions, vectors, orientation, trajectory, gravity, or atmosphere must make the following explicit:

- the reference-frame identifier and its parent/origin;
- the epoch or time basis when a transform is time-dependent;
- the handedness and axis convention in the frame definition;
- the source and target frames for every transform;
- the Earth/planet body and datum or shape model where it matters.

Coordinate conversions are provided through a `CoordinateTransformProvider`-style port. Models receive the state in the frame they require or request a declared transform; they do not silently reinterpret axes.

## Core contracts and extension points

The scaffold defines contracts rather than algorithms. Future implementations plug into these seams:

| Extension point | Intended implementations |
| --- | --- |
| `NumericalIntegrator` | Fixed/adaptive Runge–Kutta, multistep, symplectic, or specialized propagators |
| `PhysicsModel` / `ForceModel` | Gravity, aerodynamics, propulsion, contact, guidance-coupled loads, and other composable models |
| `AtmosphericModel` | Standard atmosphere, tabular data, weather assimilation, and planetary environments |
| `CoordinateTransformProvider` | Inertial/fixed/body frame transforms, Earth-orientation data, or test doubles |
| Vehicle contracts | Staged vehicles, engines, tanks, geometry, mass-property updates, and payloads |
| `SimulationRuntime` / `SimulationModelDescriptor` | Deterministic execution runtimes, schedulers, tracing, replay, and model selection |
| `TelemetrySink` / analysis port | File, database, stream, plotting, and mission-analysis adapters |
| Visualization contracts | Three.js, WebGPU, native, or headless renderer adapters |
| `ConfigurationRepository` / `ConfigurationSource` | Local files, browser storage, databases, APIs, migrations, and validation adapters |

New implementations must state their supported frames, SI inputs/outputs, numerical assumptions, determinism guarantees, and error behavior in their module documentation.

## Deterministic runtime behavior (Phase 1)

The current kernel is an orchestration engine, not a physical simulator or numerical integrator. It accepts a fixed set of synchronous model functions and applies them sequentially to immutable state. Each model declares a stable ID, version, role, and optional dependencies. Registration rejects duplicate IDs, missing dependencies, self-dependencies, and cycles. A topological sort with lexical tie-breaking produces the execution order independent of the order in which models were supplied.

A model receives the current state, start/end instants, elapsed SI duration, scenario, and its optional JSON configuration. It returns a new state while retaining the current state timestamp. The kernel alone advances the state and vehicle timestamps after all models have completed an interval. Models must not perform I/O, read wall-clock time, use ambient randomness, mutate supplied inputs, or retain hidden mutable simulation state.

Events have caller-supplied unique IDs, a type, an explicit epoch/time instant, and optional JSON payload. Events are ordered by elapsed time and then event ID. The runtime splits an advance at each due event instant; subscribed handlers execute in model dependency order. Scheduling an event without a registered handler, outside the run interval, or in a different epoch is rejected.

Each successful advance publishes one immutable snapshot with a monotonically increasing sequence, even when the interval contains multiple event boundaries. Run metadata records the kernel version, end instant, model execution order and declared versions, successful advance count, and pending/processed event IDs. A caller supplies run IDs and model version strings; the kernel does not invent time or random identifiers.

Scenario, state, and event data must be plain finite data graphs. The runtime clones and freezes these values before exposing them to models or callers. A model error or thrown exception aborts the advance without publishing a partial state; the previously committed snapshot remains available. This is an in-memory lifecycle only: persistence, crash recovery, cross-process replay, content hashing, and cryptographic provenance are not implemented.

Time is elapsed SI seconds represented by JavaScript binary64 values relative to an explicit epoch/time standard. Event comparisons use the exact stored numeric values; no implicit tolerance is introduced. The deterministic contract is not proof that a model closure is pure or that its outputs are scientifically valid. Those properties require model-specific review and verification.

## Mathematics, time, and coordinate foundation (Phase 2 — complete for the supported frame scope)

The mathematics module provides immutable Float64-backed operations with checked inputs/results. Vectors are component triples; dot/cross and matrix products expose raw product dimensions that the caller must assign correctly. Matrices are immutable 3×3 row-major values; inversion is scaled by the largest absolute entry and requires an explicit caller-selected relative determinant threshold. Hamilton quaternions are scalar-last (x, y, z, w), active, right-handed, and compose right operand first. Euler construction is specifically Z-Y-X yaw-pitch-roll. These conventions are API contracts, not defaults for arbitrary imported data.

### Time standards

The foundation validates Gregorian epoch labels, including UTC leap-second labels only when present in the published positive-leap-second table. UTC labels end in Z; TAI, TT, and TDB labels omit a zone suffix. The time-scale module converts UTC, TAI and TT with TAI as the internal physical scale and preserves sub-second precision by storing day and within-day seconds separately.

The leap-second source is IERS Bulletin C 72 (2026-07-06), which confirms TAI−UTC = 37 s from 2017-01-01 and no leap second at the end of December 2026. The built-in table's documented UTC coverage ends at 2027-01-01T00:00:00Z; conversion outside it fails until the table is refreshed from an authoritative bulletin. TDB uses the documented simplified geocentric SOFA series with a declared 50 μs uncertainty and 1980–2100 validity. It is not a substitute for a high-precision SOFA/ERFA or ephemeris implementation.

### Earth orientation and terrestrial frames

The coordinate module implements WGS 84 geodetic latitude/longitude/ellipsoidal height ↔ ECEF and ECEF displacement ↔ local ENU. Angles are radians, lengths metres, longitude is east-positive, and local axes are ENU. The ellipsoid parameters are a = 6 378 137 m and 1/f = 298.257223563. The published WGS 84 ensemble is not silently treated as a named ITRF realization at a particular coordinate epoch; plate motion and realization transformations are outside this module.

The Earth-orientation module accepts versioned IERS EOP 20u24 C04 0h UTC records in the official fixed-width ASCII layout or whitespace-separated export form. The dataset is caller-supplied rather than frozen into the repository. Each dataset retains its source URL, series, data version, publication date, sample epoch, validity limits, record quality and formal sigmas. Interpolation is linear within the provided interval only; returned formal sigmas use the maximum of the two bracketing record sigmas. That policy does not add a separate interpolation-model uncertainty, which applications with stricter error budgets must model separately.

The exposed orientation matrix is specifically CIRS → ITRS: W · R3(ERA), where W is the IERS polar-motion matrix including the TIO locator. The EOP celestial-pole offsets dX/dY are retained in samples for a later celestial-intermediate-pole model; they are not a substitute for that model. No GCRS → CIRS precession-nutation matrix Q is currently implemented, so this API must not be labelled a complete GCRS → ITRS transform.

### Rigid and kinematic transforms

A transform maps source components to destination components using p_to = R(q_to_from) p_from + translation_to_from. Translation and optional source-origin velocity are expressed in destination coordinates. Optional angular velocity is the angular velocity of the source relative to the destination, also expressed in destination coordinates. Coordinate velocity is computed as v_to = R v_from + v_origin + ω × (R r). Both rates must be explicitly supplied for a moving-frame velocity conversion; zero must be represented by an actual zero vector. Inversion and connected transform composition propagate the kinematic rates and are tested by inverse/composition round trips.

Quaternion transforms assume right-handed orthonormal frames. Left-handed frames require a parity conversion; they are not accepted by implication. All time-dependent transforms retain an exact evaluation instant, and composition rejects frame or epoch mismatch.

### Verification boundary

The Phase 2 test suite includes standard-constant WGS 84 references, matrix/quaternion algebraic reference cases, positive leap-second transitions and round trips, UTC/TAI/TT/TDB conversion checks, ENU basis checks, EOP dataset validation/parser/interpolation/validity tests, the J2000 Earth Rotation Angle reference, kinematic velocity equations, and transform inverse/composition cases. These verify software behavior and selected conventions; they do not certify geodetic products, ephemerides, flight dynamics, or physical vehicle models.

## Numerical integration baseline (Phase 3 — implemented)

The numerical-integration module now contains a concrete Float64-vector ODE solver in addition to the generic extension contracts. Its baseline is the explicit Dormand–Prince embedded Runge–Kutta 5(4) pair (Dormand & Prince, 1980; https://core.ac.uk/download/pdf/81989096.pdf). Each attempted step computes the fifth-order propagated state and fourth-order embedded estimate. The controller forms a weighted RMS norm of component errors using scale_i = atol_i + rtol × max(abs(y_i), abs(y_i,new)); every state component therefore has its own positive absolute tolerance and all components share a dimensionless relative tolerance.

The solver uses bounded safety-factor adaptation, retries rejected steps without advancing state/time, enforces minimum/maximum step sizes and accepted/rejected work budgets, and validates every derivative and stage for dimensional and finite-value consistency. It reuses the endpoint derivative on the next accepted step (FSAL). The derivative system has a stable caller-supplied ID and version and is required to be referentially transparent for identical inputs.

### Events

Events are continuous scalar functions of explicit TimeInstant and immutable state vectors. The API detects sign crossings with selectable positive, negative or either direction, chooses the earliest root, and uses lexical event-ID tie-breaking. Root location bisects the event bracket while re-integrating shortened Dormand–Prince substeps from the accepted step's start. Those substeps must independently satisfy the configured local error bound. This avoids treating a linear state interpolation as a verified event trajectory.

The integrator stops at the first event and returns the event state/time plus a restart checkpoint. The terminal flag is domain metadata for the caller; no vehicle impact, staging, cutoff, contact, or other physical event handler is run by the numerical module. Sign-change detection does not detect tangential roots and cannot guarantee multiple crossings hidden within one large step. The user-selected maximum step must resolve the timescale of relevant events. A root exactly at the initial time is not emitted again after a restart from that event point.

### Checkpoints and deterministic restart

A checkpoint is an immutable value containing solver method/version, equation-system ID/version, a deterministic fingerprint of all step/tolerance settings, exact epoch/elapsed instant, state vector, proposed next step, and accepted/rejected/evaluation counters. A resume request with changed equation version, incompatible settings, different state dimension, or mismatched time epoch fails explicitly. This also supports an intentional discontinuity: create a new checkpoint with the event instant, an explicitly reset state and the same or intentionally bumped system version.

No hidden derivative cache is persisted. After restart the first derivative is recomputed from the stored state/time, then FSAL is used within the resumed segment. Same-version equation implementations are a caller-owned provenance promise, not a cryptographic code hash.

### Numerical scope and exclusions

The baseline is intended for smooth, non-stiff initial-value problems. Stiffness detection, implicit and symplectic integration, dense output, sensitivity equations, parameter estimation, and domain-specific physical event handlers are not implemented. Binary64 precision and local embedded error estimates do not prove global error bounds for arbitrary equations. Vehicle/flight dynamics still require validated equations, physical units/frames, model-specific limits and independent reference trajectories.

## First physical component implementations (Phase 4 — in progress)

Physical algorithms remain in their owning modules; the deterministic orchestration runtime does not calculate forces or integrate vehicle equations.

| API | Governing model and contract | Explicit limits |
| --- | --- | --- |
| `sampleUSStandardAtmosphere1976` | COESA 1976 seven geopotential layers; geometric-to-geopotential altitude using the declared 6,356.66 km radius; temperature, hydrostatic pressure, ideal-gas density and speed of sound | Dry/static air, zero wind, 0–84.852 km geopotential; no weather or extrapolation |
| `createPointMassGravityModel` | Newtonian `a = -μ r / |r|³`; named primary body, μ, version, query frame and minimum-radius guard are explicit | One point mass; no harmonics, oblateness, third bodies or rotating-frame effects |
| `evaluateRocketEngine` | Ideal fixed-nozzle `F = ṁ Ve + Ae(Pe − Pa)`; ambient pressure and throttle are explicit inputs | Fixed exit velocity/pressure; no chamber/nozzle map, transient, flow separation or thermal model |
| `evaluateAerodynamicDrag` | `D = ½ ρ V² Cd A`; force opposes the declared relative-air velocity | Drag only; no lift, moments, stability derivatives, heating or coefficient database |
| serial-stage mass functions | Immutable configuration-version-bound mass state; active-stage propellant consumption and explicit dry-mass separation | No burn schedule, cutoff event, separation impulse or automatic event dispatch |

The public boundaries use SI-branded quantities. Coordinate-sensitive models carry a declared frame or primary-body identity, and unsupported inputs return typed failures. The COESA reference profile uses the published 84.852 km geopotential top; the geometric equivalent is approximately 86 km.

These modules are independently tested but are not yet wired into a combined rocket derivative. The integration boundary must explicitly define state layout, thrust attitude transformation, body/inertial/air-relative velocity conversions, gravity and atmosphere frames, mass depletion, event roots and state resets before an integrated trajectory can be claimed.

## Error convention

Expected domain and boundary failures use a discriminated `Result<T, DomainError>` value with stable error codes and contextual metadata. The current vocabulary covers invalid configuration/state, unavailable coordinate transforms or data, integration failures, incompatible models, persistence failures, and validation failures.

Throw exceptions only for programmer defects or unrecoverable invariant violations. Adapter code must translate provider-specific errors into the shared error vocabulary before returning them to application code. Do not leak renderer, database, HTTP, or UI errors into simulation contracts.

## Determinism, verification, and safety

Future implementations must make model version, scenario version, epoch, tolerances, environmental datasets, and stochastic seeds explicit. Results intended for comparison must be immutable and traceable to this metadata.

The simulator is a civil software tool, not a source of certified flight decisions. Validation, uncertainty treatment, numerical verification, and domain-expert review are separate future milestones; this scaffold does not claim any of them.


## Phase 5 mission and orbital-analysis boundaries

The mission-analysis module composes the deterministic runtime without moving physical equations into the kernel. A plan declares a versioned scenario, ordered phase intervals, solver settings and external data-source provenance. Each phase boundary may schedule registered event types; handlers execute in the kernel's normal dependency order. A phase or handler failure retains the last committed snapshot.

Replay manifests include scenario/run identity, end time, normalized phase/event schedule, kernel version, model order/versions, solver settings and versioned data-source references. Snapshot evidence uses canonical JSON and FNV-1a 64-bit fingerprints. These are intentionally non-cryptographic diagnostics, not signatures or authentication.

The orbital-mechanics module exposes instantaneous osculating two-body elements. Its Cartesian state must already be expressed relative to the named primary in a suitable inertial frame, and the gravitational parameter must describe that same primary. Undefined classical angles in circular/equatorial singular cases are null. This calculation is not orbit propagation and does not include perturbations.

Mission phase names are workflow boundaries only. They do not automatically execute engine cutoff, propellant-state reset, stage separation, GNC, payload deployment or recovery physics. Those require separately verified domain models and registered handlers.


## Application composition and output delivery

The application module is an outer composition boundary. `createSimulationApplication` receives a `SimulationRuntime` and may receive a telemetry sink and/or renderer-neutral visualization port. The host supplies explicit projection functions: one maps a committed `SimulationRun` to a `TelemetryFrame`; the other maps that run and telemetry frame to a `VisualizationFrame`. This keeps vehicle-specific telemetry extraction and scene semantics outside the simulation core.

The runtime operation completes before output delivery begins. The application outcome therefore contains the committed run plus an independent delivery status for telemetry and visualization. If an output adapter fails, the run remains committed and the failure is returned in that output's status; the application does not claim that it rolled back state it cannot roll back. A runtime failure prevents output projection and publication. A headless host supplies only the runtime and receives `not-configured` output statuses.

Projection functions must be deterministic for a given run, must not mutate it, and must not invent absent physical values. Visualization adapters must preserve the frame and simulation instant carried by the projected data. This increment provides orchestration only: it does not implement a browser/desktop UI, renderer, durable persistence provider, or complete mission editor.


## Vehicle rigid-component mass properties

`computeAggregateMassProperties` in `vehicle-models` aggregates immutable rigid components in a single declared vehicle body frame. Each component supplies positive mass, its centre-of-mass position relative to the vehicle reference origin, and its symmetric physically realizable inertia tensor about its own centre of mass, expressed in the same body axes. The function returns total mass, aggregate centre of mass relative to the reference origin, and the aggregate inertia tensor about that centre using the parallel-axis theorem. Components are accumulated in stable ID order. Validation checks both inertia and associated second-moment positive semidefiniteness, enforcing the principal-moment triangle inequalities with a dimensionless Float64 tolerance. Validation checks both inertia and associated second-moment positive semidefiniteness, enforcing the principal-moment triangle inequalities with a dimensionless Float64 tolerance.

This is a geometry/mass-property primitive, not a variable-mass flight equation. It does not model propellant distribution, slosh, flexible modes, changing centre-of-mass reference coordinates, or angular-momentum flux carried by exhaust. The existing 6-DOF solver still uses its configured constant inertia tensor for each burn. Do not wire the aggregate result into that solver as a time-varying tensor until the equations and state origin account consistently for moving mass properties and open-system momentum flux.


## Initial GNC attitude-regulation boundary

The `guidance-control` module contains a pure, stateless quaternion PD attitude-regulation calculation. It owns no sensor, navigation, actuator, wall-clock, or application dependencies. Its output is a body-frame moment command with explicit per-axis saturation status.

The current reference law assumes a fixed desired attitude, zero desired angular rate, and a constant symmetric positive-definite body inertia tensor. It computes the shortest-arc relative quaternion in current body axes, applies diagonal proportional/derivative angular-acceleration feedback, and adds the rigid-body gyroscopic compensation term. `flight-dynamics` may evaluate this pure law from its current integrated attitude/rate and add the resulting ideal moment to the rotational equation.

The coupling is deliberately limited: it applies the ideal moment directly at ODE derivative evaluation points. It does not represent discrete controller sampling, sensor latency/noise, actuator or thrust-vector-control dynamics, changing inertia, flexible modes, or a complete GNC architecture. Saturation and external moments mean the ideal computed-torque cancellation is not a proof of closed-loop stability. Future GNC work must introduce guidance references, navigation estimates, actuator models and closed-loop verification as separate, explicit components.
