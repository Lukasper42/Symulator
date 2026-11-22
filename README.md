# Symulator

Symulator is a modular foundation for a future civil-aerospace simulation platform. It is being developed as scientific engineering software: verified behavior and explicit limitations take priority over demonstrations or feature count.

The repository does not yet contain a functioning rocket or flight simulator. Phase 1 now provides an executable, deterministic orchestration kernel for deliberately simple state-transforming test models. It does not implement propulsion, aerodynamics, atmospheric physics, orbital mechanics, six-degree-of-freedom dynamics, or numerical integration.

## Current implementation

Included:

- strict TypeScript configuration and curated public module boundaries;
- branded SI-unit domain types, physical constants, explicit epoch/time contracts, and typed errors;
- a deterministic simulation runtime with run lifecycle, caller-supplied identifiers, immutable snapshots, and reproducibility metadata;
- immutable Float64 vector, 3×3 matrix, and normalized Hamilton-quaternion operations;
- explicit epoch validation and elapsed-SI-second arithmetic without implicit time-scale conversion;
- rigid coordinate-transform construction, application, composition, and inversion at a matching declared instant;
- model registration with dependency validation and deterministic topological execution order;
- explicit simulation-event scheduling and ordered event dispatch at exact elapsed-time boundaries;
- built-in Node.js test-runner tests and a GitHub Actions verification workflow.

Not implemented:

- rocket, propulsion, aerodynamic, atmospheric, gravitational, or orbital calculations;
- a numerical ODE solver or flight-dynamics implementation;
- GNC, staging physics, telemetry transports, persistence adapters, UI, or 3D rendering;
- UTC↔TAI↔TT↔TDB conversion, leap-second handling, Earth orientation, EOP/ephemeris interpolation, and terrestrial/inertial frame providers;
- moving-frame velocity transformation (linear origin velocity is not yet represented);
- scientific validation against NASA/JPL/IERS reference datasets.

## Quick start

Prerequisite: Node.js 22 or newer and npm.

    npm ci
    npm run verify

npm run verify runs strict TypeScript checking, compiles the production package, and executes the deterministic-kernel tests. npm test builds the package and runs the tests independently.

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

## Mathematical, time, and frame foundations (Phase 2)

The mathematical API is exported from src/mathematics/index.ts.

- Vector operations include construction, addition, subtraction, scalar scaling, dot/cross products, Euclidean magnitude, and normalization. Magnitude uses Math.hypot. Normalization rejects zero and accepts an explicit caller-selected minimum magnitude.
- Matrix3 is immutable and row-major. The API includes transpose, matrix/vector and matrix/matrix products, determinant, and inversion. Matrix inversion requires an explicit relative determinant tolerance; it does not silently select an application tolerance.
- Quaternion uses Hamilton multiplication and scalar-last (x, y, z, w) storage. Rotations are active and right-handed. Products apply the right operand first, then the left. UnitQuaternion is branded and must be obtained through a validating factory/normalizer. Axis-angle and Z-Y-X yaw-pitch-roll constructors are available.

Vector/matrix product dimensions are not inferred by TypeScript. Dot products return the raw product-dimension scalar, cross products and matrix products return numeric components; callers must assign the correct domain unit at a domain boundary. Do not treat a position cross product as another position vector.

Time helpers are exported from src/foundation/index.ts. Epoch labels use strict extended calendar timestamps: UTC requires a trailing Z; TAI, TT, and TDB omit a zone suffix. The module validates calendar dates and provides elapsed SI-second addition, comparison, and difference. Comparisons are allowed only for the exact same epoch label and time standard. Leap seconds and time-scale conversion are intentionally not implemented; no UTC/TAI/TT/TDB offset is guessed.

Rigid transforms are exported from src/coordinate-systems/index.ts and follow:

    p_to = R(q_to_from) * p_from + translation_to_from

The translation is the source origin expressed in destination-frame metres. The quaternion actively rotates source-frame components into destination-frame components. Composition requires a connected frame pair and the same exact time instant; inversion preserves the evaluation instant. The transform contract assumes right-handed orthonormal frames for quaternion rotations. A left-handed frame requires an explicit parity conversion, not a quaternion-only rotation.

These operations transform positions and free directions. RigidTransform does not carry the linear velocity of the moving origin, so it cannot yet provide a complete moving-frame velocity transformation. Angular velocity, when supplied, is the source frame's angular velocity relative to the destination frame, expressed in destination coordinates.

The Phase 2 tests use independently calculated algebraic reference cases (including a 3×3 inverse and a right-handed 90-degree rotation), round trips, and invalid/degenerate inputs. These are verification tests for the implemented operations, not validation of Earth orientation, ephemerides, or a physical flight model.

## Important limits

The kernel's deterministic ordering and immutable publication do not prove that a model implementation is scientifically valid or pure. The model author remains responsible for obeying the deterministic contract; declared version strings are provenance supplied by that author, not cryptographic verification.

Time is represented as elapsed SI seconds relative to a declared epoch/time standard using JavaScript binary64 numbers. Calendar labels are validated but never converted between time scales by the current foundation. Event boundaries and epoch equality use exact stored values; no implicit tolerance is inserted. This is orchestration infrastructure and a mathematical foundation, not a numerical integrator. No physical accuracy claim follows from its tests.

## Source map

    src/
      foundation/              SI units, constants, identifiers, result/error conventions
      mathematics/             Shared vector, matrix, and quaternion definitions
      coordinate-systems/      Reference-frame and transform contracts
      numerical-integration/   NumericalIntegrator and state-derivative contracts
      vehicle-models/          Vehicle-definition and state contracts
      atmospheric-models/      Atmospheric sampling contracts
      physics-models/          Physical-model and force contribution contracts
      orbital-mechanics/       Orbital-model contracts
      simulation-core/         Runtime, model/event contracts, snapshots, lifecycle
      telemetry/               Immutable telemetry and analysis contracts
      visualization-3d/        Renderer-agnostic scene-data contracts
      configuration/           Versioned configuration contracts
      persistence/              Scenario/document repository contracts
      application/              Composition-root and use-case contracts
      testing/                  Test-support contracts and conventions
    tests/
      simulation-core/          Deterministic runtime contract tests
    .github/workflows/          Typecheck, build, and test verification

Each module exposes a curated public API through its index.ts. Production code should depend on those public APIs rather than sibling-module internals.

## Architectural commitments

- **Simulation first:** the simulation core must never import an application framework, UI toolkit, renderer, or visualization module.
- **SI internally:** physical quantities crossing model or kernel boundaries are represented in SI units. Unit conversion belongs at external input/output boundaries.
- **Frames are explicit:** coordinate-sensitive values carry or receive an explicit reference frame and epoch.
- **Contracts before adapters:** storage, telemetry transports, UIs, and renderers are replaceable outer adapters.
- **Determinism is explicit:** time sources, random inputs, numerical tolerances, model versions, and datasets must be explicit. The current kernel forbids hidden time/random dependencies by contract rather than attempting to inspect model closures.

Read ARCHITECTURE.md, DEVELOPMENT.md, and ROADMAP.md before extending cross-module behavior.
