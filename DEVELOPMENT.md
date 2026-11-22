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

## Adding a domain capability

For a new model or subsystem:

1. Identify the owning module from the architecture table.
2. Define SI input/output types and required reference frames or epochs.
3. Add a narrow public contract and document its numerical and failure semantics.
4. Verify the proposed imports obey the dependency rules.
5. Add an implementation behind that contract only when its behavior, data source, and verification approach are understood.
6. Add unit, property, regression, or reference-data tests appropriate to the model.
7. Update the roadmap or architecture documentation if the capability changes a boundary.

If a capability needs both a domain model and an external provider, put the domain port in the appropriate core/domain module and place the provider adapter in `application`, `persistence`, `telemetry`, or a future adapter module. Do not make the core depend directly on an SDK, browser API, renderer, database, or network client.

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
