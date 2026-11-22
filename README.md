# Symulator

Symulator is a modular foundation for a future civil-aerospace simulation platform. It is being developed as scientific engineering software: verified behavior and explicit limitations take priority over demonstrations or feature count.

The repository does not yet contain a functioning rocket or flight simulator. Phase 1 now provides an executable, deterministic orchestration kernel for deliberately simple state-transforming test models. It does not implement propulsion, aerodynamics, atmospheric physics, orbital mechanics, six-degree-of-freedom dynamics, or numerical integration.

## Current implementation

Included:

- strict TypeScript configuration and curated public module boundaries;
- branded SI-unit domain types, physical constants, explicit epoch/time contracts, and typed errors;
- a deterministic simulation runtime with run lifecycle, caller-supplied identifiers, immutable snapshots, and reproducibility metadata;
- model registration with dependency validation and deterministic topological execution order;
- explicit simulation-event scheduling and ordered event dispatch at exact elapsed-time boundaries;
- built-in Node.js test-runner tests and a GitHub Actions verification workflow.

Not implemented:

- rocket, propulsion, aerodynamic, atmospheric, gravitational, or orbital calculations;
- a numerical ODE solver or flight-dynamics implementation;
- GNC, staging physics, telemetry transports, persistence adapters, UI, or 3D rendering;
- scientific validation against NASA/JPL/IERS reference cases.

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

## Important limits

The kernel's deterministic ordering and immutable publication do not prove that a model implementation is scientifically valid or pure. The model author remains responsible for obeying the deterministic contract; declared version strings are provenance supplied by that author, not cryptographic verification.

Time is represented as elapsed SI seconds relative to a declared epoch/time standard using JavaScript binary64 numbers. Event boundaries are compared using exact stored numeric values; the kernel does not add an implicit tolerance. This is orchestration infrastructure, not a numerical integrator. No physical accuracy claim follows from its tests.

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
