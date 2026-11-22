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
