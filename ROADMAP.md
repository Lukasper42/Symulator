# Roadmap

This roadmap is a sequencing guide, not a claim that the listed capabilities already exist. The repository currently contains only the architectural foundation (Phase 0).

## Phase 0 — Foundation (complete)

- strict TypeScript configuration and package scripts;
- module boundaries and public contract structure;
- SI units, mathematical type definitions, constants, identifiers, and error vocabulary;
- extension-point interfaces and project documentation.

Exit condition: the scaffold type-checks and provides clear ownership for future work. No simulation behavior is required or implied.

## Phase 1 — Deterministic simulation kernel (implementation in progress)

Implemented in the current development branch:

- deterministic run creation with caller-supplied simulation/run identifiers and explicit scenario epoch/end time;
- immutable scenario inputs, state snapshots, and monotonically increasing snapshot sequence;
- model registration with stable IDs/versions, dependency validation, deterministic topological ordering, and lexical tie-breaking;
- synchronous model advancement with Result-based errors and transactional publication (failed advances do not replace the last committed snapshot);
- event registration, validation, deterministic ordering, exact-time interval segmentation, and dependency-ordered event dispatch;
- run lookup/cancellation and deterministic run metadata (kernel version, end instant, model order/versions, advance count, and event IDs);
- built-in Node test coverage and a GitHub Actions typecheck/build/test gate.

Explicitly not included: physical models, numerical integration, persistence, content hashing, or proof that independently supplied model functions obey the deterministic/purity contract.

Exit condition: the GitHub Actions workflow must pass typecheck, production build, and tests on this branch; then the kernel contracts and test coverage must receive review. Do not mark Phase 1 complete solely because the runtime interface exists or because a workflow has merely been created.
## Phase 2 — Mathematics, time, and coordinate foundations

- implement and test immutable vector/matrix/quaternion operations;
- define time scales, epochs, and required Earth/body reference data;
- implement explicitly scoped frame transforms and reference cases;
- establish precision and numerical-stability conventions.

Exit condition: transformations have documented assumptions and independent reference-data verification.

## Phase 3 — Numerical integration and events

- implement one well-specified baseline integrator and step policy;
- add error/tolerance handling, event detection, and restart semantics;
- build convergence, regression, and deterministic-replay tests.

Exit condition: the integrator's supported state contracts, accuracy limits, and reference tests are documented.

## Phase 4 — Vehicle and environment domain models

- implement versioned vehicle configuration, staging, and mass-property behavior;
- implement atmospheric queries using documented data sources and bounds;
- introduce individual gravity, propulsion, aerodynamics, and other physical models one at a time;
- validate each model separately before coupling it to a full scenario.

Exit condition: each model declares its SI inputs/outputs, frames, limits, governing sources, and verification evidence.

## Phase 5 — Trajectory, orbit, telemetry, and analysis

- integrate verified model combinations into bounded mission scenarios;
- add telemetry sinks, replay metadata, analysis queries, and export adapters;
- implement orbital mechanics only after frame/time and gravity contracts are verified;
- add uncertainty, sensitivity, and comparison tooling as explicitly scoped capabilities.

Exit condition: results are traceable to scenario/configuration/model/data versions and can be reproduced from stored inputs.

## Phase 6 — Application and visualization adapters

- build a composition root around the stable core APIs;
- select UI and 3D rendering technology based on concrete requirements;
- map immutable telemetry/snapshot data into renderer-specific scene updates;
- add configuration authoring and persistence adapters.

Exit condition: the application can be replaced or run headlessly without changing the simulation core.

## Phase 7 — Verification, performance, and operational readiness

- develop reference trajectories, regression baselines, cross-tool comparison, and domain-expert review;
- profile allocations, throughput, precision, and parallel execution only after representative workloads exist;
- document supported operating envelopes, uncertainty, failure modes, and data provenance;
- establish release, security, license, and reproducible-build practices.

Exit condition: evidence supports the intended use case. This is distinct from, and does not automatically establish, safety or flight certification.

## Decision gates

Do not start a later phase solely because a directory or interface exists. Before each phase, confirm:

1. its prerequisites have been implemented and independently validated;
2. required reference data and authoritative sources are available;
3. numerical and coordinate conventions are agreed and documented;
4. interfaces do not need a boundary revision;
5. the proposed work remains within the platform's intended civil-aerospace scope.

The highest-risk work is the validation of physical and numerical behavior, not the assembly of UI or visualization. Maintain that ordering as the project evolves.
