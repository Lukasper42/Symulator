# Roadmap

This roadmap is a sequencing guide, not a claim that the listed capabilities already exist. The repository currently contains only the architectural foundation (Phase 0).

## Phase 0 — Foundation (complete)

- strict TypeScript configuration and package scripts;
- module boundaries and public contract structure;
- SI units, mathematical type definitions, constants, identifiers, and error vocabulary;
- extension-point interfaces and project documentation.

Exit condition: the scaffold type-checks and provides clear ownership for future work. No simulation behavior is required or implied.

## Phase 1 — Deterministic simulation kernel (implemented; CI verified)

Implemented in the current development branch:

- deterministic run creation with caller-supplied simulation/run identifiers and explicit scenario epoch/end time;
- immutable scenario inputs, state snapshots, and monotonically increasing snapshot sequence;
- model registration with stable IDs/versions, dependency validation, deterministic topological ordering, and lexical tie-breaking;
- synchronous model advancement with Result-based errors and transactional publication (failed advances do not replace the last committed snapshot);
- event registration, validation, deterministic ordering, exact-time interval segmentation, and dependency-ordered event dispatch;
- run lookup/cancellation and deterministic run metadata (kernel version, end instant, model order/versions, advance count, and event IDs);
- built-in Node test coverage and a GitHub Actions typecheck/build/test gate.

Explicitly not included: physical models, numerical integration, persistence, content hashing, or proof that independently supplied model functions obey the deterministic/purity contract.

Exit condition: satisfied for the current implementation by the successful GitHub Actions run (strict typecheck, production build, and 7 passing kernel tests). The runtime remains an in-memory, single-process kernel and does not claim crash recovery or scientific model correctness.
## Phase 2 — Mathematics, time, and coordinate foundations (implementation in progress)

Implemented on the current development branch:

- immutable Float64 vector operations: construction, addition/subtraction, scaling, dot/cross products, stable magnitude, and normalization;
- immutable row-major 3×3 matrix operations: transpose, matrix/vector and matrix/matrix products, determinant, and scaled inversion with caller-supplied relative determinant tolerance;
- scalar-last Hamilton quaternion normalization, multiplication, conjugation, right-handed active vector rotation, axis-angle and Z-Y-X yaw-pitch-roll construction, and rotation-matrix conversion;
- strict calendar epoch validation and elapsed SI-second arithmetic/comparison for UTC, TAI, TT, and TDB labels, without implying conversion between standards;
- explicitly scoped rigid transform construction, position/direction application, composition, and inversion at a matching time instant;
- reference-case, degeneracy, conditioning-threshold, frame-mismatch, and epoch-mismatch tests.

Still required before Phase 2 can be declared complete:

- source- and version-controlled time-scale support, including a properly maintained leap-second table and validated UTC/TAI/TT/TDB conversion policy;
- Earth/body orientation and frame realization data with declared validity ranges and uncertainty;
- independent reference-data comparisons for the selected terrestrial/inertial/local frames (for example, once IERS conventions and appropriate EOP datasets are selected);
- full kinematic frame transforms including source-origin translational velocity before velocity conversion is exposed;
- CI confirmation for all Phase 2 tests and review of numerical error cases.

The current algebraic tests are verification of the implemented mathematical operations, not validation of geodesy, Earth orientation, ephemerides, or a physical flight model.

Exit condition: all required frame/time reference cases must pass with documented sources, conventions, tolerances, uncertainty, and validity intervals.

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
