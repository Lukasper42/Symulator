# Architecture

## Purpose and boundaries

This is a modular TypeScript foundation for a civil-aerospace simulator. It is one deployable codebase with explicit library-style boundaries, not a distributed system and not a microservice architecture. Modules may later become packages only if independent versioning or deployment makes that worthwhile.

The scaffold separates domain contracts from outer adapters so that simulation work can proceed independently of a UI, renderer, storage provider, or telemetry transport.

The system is intentionally **not** an implementation of rocket flight, propulsion, aerodynamics, atmosphere, orbital mechanics, numerical integration, or 3D rendering.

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
| `atmospheric-models` | Atmospheric query and sampled-environment contracts | `foundation`, `mathematics`, `coordinate-systems` |
| `physics-models` | Composable physical-model input/output and force/moment contribution contracts | lower domain contracts only; never `simulation-core` |
| `orbital-mechanics` | Orbit-state and gravitational-model contracts | `foundation`, `mathematics`, `coordinate-systems` |
| `simulation-core` | Scenario, model, event, immutable snapshot, run lifecycle, and deterministic orchestration runtime | `foundation`, `vehicle-models`; runtime implementations remain independent of application and adapter modules |
| `telemetry` | Immutable sample, frame, series, and sink contracts | `foundation`, `mathematics`, read-only core snapshots |
| `visualization-3d` | Renderer-agnostic scene/frame/data-adapter contracts | `foundation`, `mathematics`, `coordinate-systems`, telemetry/view contracts; never a concrete renderer |
| `configuration` | Versioned simulation/configuration document contracts and validation reporting types | `foundation` |
| `persistence` | Repository and document-storage ports | `foundation`, `configuration` |
| `application` | Use-case and composition-root contracts; wire external adapters to public domain APIs | all public module APIs as needed |
| `testing` | Scenario fixtures, reference-dataset, and contract-case types | public APIs only; no production module may depend on it |

`atmospheric-models` is intentionally independent of `physics-models`: a physical model may consume an atmospheric sample, but the atmosphere module must not know which force model uses it.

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

## Mathematics and coordinate foundation (Phase 2)

The mathematics module provides immutable Float64-backed value operations and has no UI, renderer, or provider dependency.

- Vectors are Cartesian component triples. Add/subtract preserve a declared component unit; scalar scale uses a dimensionless factor. Dot and cross products expose raw numeric product dimensions and must be assigned an appropriate domain unit by the caller.
- Matrices are 3 × 3, immutable, and row-major. General matrix inversion is scaled by the largest absolute entry and requires an explicit relative determinant threshold from the caller. There is no hidden universal singularity tolerance.
- Quaternions use Hamilton products, scalar-last ordering (x, y, z, w), and active right-handed rotations. The product left ⊗ right applies right first, then left. UnitQuaternion is a branded type produced by validating constructors/normalization. Euler construction is explicitly Z-Y-X yaw-pitch-roll; no implicit sequence is assumed.
- Float64 calculations use JavaScript number values. The implementation checks non-finite inputs/results and uses Math.hypot for vector/quaternion norms. It does not claim arbitrary-precision or guaranteed conditioning for every possible matrix.

The epoch layer validates a strict calendar representation but does not perform scale conversion. UTC labels require Z; TAI, TT, and TDB labels omit it. Leap-second labels are currently rejected. Arithmetic operates only on elapsed SI seconds from the supplied epoch. Comparisons require exact epoch-label and time-standard identity. This avoids silently treating UTC as TAI or assuming an unversioned leap-second table.

Rigid transforms obey p_to = R(q_to_from) p_from + translation_to_from. Translation is the source origin represented in destination-frame metres; quaternion rotation maps source vector components actively into destination components. Composition and inversion preserve explicit frame IDs and require the same exact evaluation instant. Quaternion-only transforms require right-handed orthonormal frames; a left-handed basis needs an explicit parity conversion. The optional angular velocity is the source frame's angular velocity relative to the destination, expressed in destination coordinates.

RigidTransform does not include linear velocity of the source origin. Position and free-direction transformations are supported, but the full moving-frame velocity equation (including origin translational velocity and angular-rate terms) is deliberately not exposed until its required kinematic state is modeled.

The current tests compare operations against algebraically independent reference cases and round trips. They do not validate an Earth orientation provider, IERS conventions, UTC/TAI/TT/TDB conversions, or a celestial ephemeris. Those require versioned external data and their own error budgets/reference cases.

## Constants and configuration

Physical constants reside in a single immutable foundation module. Constants are data, not an implicit physics model. A future change to a constant set must be reviewed with a documented source and version decision; a scenario must record any model-specific override.

Configuration documents carry a schema-version identifier. Migrations belong at the configuration or persistence boundary; core contracts receive already validated domain configuration.

## Error convention

Expected domain and boundary failures use a discriminated `Result<T, DomainError>` value with stable error codes and contextual metadata. The current vocabulary covers invalid configuration/state, unavailable coordinate transforms or data, integration failures, incompatible models, persistence failures, and validation failures.

Throw exceptions only for programmer defects or unrecoverable invariant violations. Adapter code must translate provider-specific errors into the shared error vocabulary before returning them to application code. Do not leak renderer, database, HTTP, or UI errors into simulation contracts.

## Determinism, verification, and safety

Future implementations must make model version, scenario version, epoch, tolerances, environmental datasets, and stochastic seeds explicit. Results intended for comparison must be immutable and traceable to this metadata.

The simulator is a civil software tool, not a source of certified flight decisions. Validation, uncertainty treatment, numerical verification, and domain-expert review are separate future milestones; this scaffold does not claim any of them.
