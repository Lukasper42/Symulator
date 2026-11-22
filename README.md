# Symulator

Symulator is a modular foundation for a future civil-aerospace simulation platform. It is being developed as scientific engineering software: verified behavior and explicit limitations take priority over demonstrations or feature count.

The repository does not yet contain a functioning rocket or flight simulator. Phase 1 now provides an executable, deterministic orchestration kernel for deliberately simple state-transforming test models. It does not implement propulsion, aerodynamics, atmospheric physics, orbital mechanics, six-degree-of-freedom dynamics, or numerical integration.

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
- built-in Node.js tests and GitHub Actions typecheck/build/test verification.

Not implemented or not claimed:

- rocket, propulsion, aerodynamic, atmospheric, gravitational, orbital, six-degree-of-freedom or GNC models;
- a numerical ODE integrator, guidance/control system, staging physics or flight dynamics;
- GCRS → CIRS IAU precession-nutation matrix Q (therefore no complete GCRS → ITRS transformation yet);
- a bundled/live-updating IERS EOP dataset, TDB high-precision ephemeris model, or automatic IERS leap-second refresh;
- named time-dependent ITRF realization/plate-motion conversion from the WGS 84 ensemble;
- geodetic survey validation, flight qualification, persistence adapters, telemetry transports, UI or 3D rendering.

Phase 1 and the selected Phase 2 foundation are implemented on the development branch; see ROADMAP.md for exact scope and exit evidence.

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
