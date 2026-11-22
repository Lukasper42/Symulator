# Symulator

This repository is the architectural foundation for a future civil-aerospace simulation platform. It deliberately contains contracts, shared types, configuration, and documentation—not a working rocket simulator.

The current scaffold is intended to let separate engineering teams (or coding agents) build physical models, a deterministic simulation runtime, data tooling, and visualization independently without coupling those concerns together prematurely.

## Current scope

Included:

- strict TypeScript project configuration;
- explicit public module boundaries;
- SI-unit domain types, mathematical types, physical constants, and error conventions;
- extension-point interfaces for the simulation kernel, models, integration, telemetry, persistence, and visualization;
- development and implementation guidance.

Intentionally excluded:

- rocket, propulsion, aerodynamic, atmospheric, orbital, or flight calculations;
- a numerical solver implementation or executable simulation loop;
- user interface and 3D rendering implementations;
- demo scenarios, fake data, or production integrations.

## Quick start

Prerequisite: a supported Node.js LTS release and npm.

```bash
npm install
npm run typecheck
npm run build
```

`typecheck` validates the contracts without generating files. `build` emits JavaScript declarations and build output to `dist/`; it does not run a simulator.

## Source map

```text
src/
  foundation/              SI units, constants, identifiers, result/error conventions
  mathematics/             Shared vector, matrix, and quaternion definitions
  coordinate-systems/      Reference-frame and transform contracts
  numerical-integration/   NumericalIntegrator and state-derivative contracts
  vehicle-models/          Vehicle-definition and state contracts
  atmospheric-models/      Atmospheric sampling contracts
  physics-models/          Physical-model and force contribution contracts
  orbital-mechanics/       Orbital-model contracts
  simulation-core/         Orchestration-facing simulation contracts
  telemetry/               Immutable telemetry and analysis contracts
  visualization-3d/        Renderer-agnostic scene-data contracts
  configuration/           Versioned configuration contracts
  persistence/              Scenario/document repository contracts
  application/              Composition-root and use-case contracts
  testing/                  Test-support contracts and conventions
```

Each module exposes a curated public API through its `index.ts`. New production code should depend on those public APIs rather than another module's internal files.

## Architectural commitments

- **Simulation first:** the simulation core must never import an application framework, UI toolkit, renderer, or visualization module.
- **SI internally:** every physical quantity crossing a model or kernel boundary is represented in SI units. Unit conversion belongs only at external input/output boundaries.
- **Frames are explicit:** a coordinate, vector, state, or transform must carry or receive an explicit reference frame and epoch where relevant; no implicit "world frame" is assumed.
- **Contracts before adapters:** mathematical and domain contracts are stable seams. Storage, telemetry transports, UIs, and renderers are replaceable adapters.
- **Determinism is a future requirement:** implementations should make time sources, random inputs, numerical tolerances, and model versions explicit.

Read [ARCHITECTURE.md](ARCHITECTURE.md) before introducing a cross-module dependency, [DEVELOPMENT.md](DEVELOPMENT.md) before implementing a module, and [ROADMAP.md](ROADMAP.md) for planned sequencing.

## Status

The foundation is ready for incremental implementation. No physical model, numerical integrator, renderer, UI, or simulation engine behavior should be inferred from the presence of these interfaces.
