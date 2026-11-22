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
## Phase 2 — Mathematics, time, and coordinate foundations (complete; supported scope CI verified)

Implemented on the current development branch:

- immutable Float64 vector operations and immutable row-major 3×3 matrix operations, including checked arithmetic, stable norms, determinant, and scaled inversion with a caller-supplied threshold;
- scalar-last Hamilton unit quaternions with fixed active/right-handed composition convention, axis-angle, Z-Y-X Euler construction, vector rotation, and matrix conversion;
- elapsed SI-second time instants with precision-preserving split-day arithmetic;
- versioned UTC/TAI/TT conversion using the historical IERS leap-second table, including positive leap-second labels and exact TT−TAI = 32.184 s, with strict rejection outside the published table coverage;
- an explicitly bounded geocentric TDB approximation (1980–2100, declared 50 μs model uncertainty); high-precision TDB remains a separately injected SOFA/ERFA/ephemeris capability;
- WGS 84 geodetic ↔ ECEF conversion and local ENU displacement rotations with explicit radians/metres and documented ensemble/realization limits;
- an IERS EOP C04 20u24 dX/dY parser for official fixed-width ASCII and whitespace exports, versioned dataset metadata, validity checks, uncertainty retention, and interpolation;
- CIRS → ITRS orientation matrix using the CIO-based IERS chain (Earth Rotation Angle, polar motion, and TIO locator);
- complete coordinate-velocity conversion for the supported rigid-transform contract, including source-origin linear velocity and angular transport ω × r; unknown rates are rejected rather than silently treated as zero;
- reference tests for time/leap-second boundaries, geodesy/ENU, IERS parsing/interpolation, Earth Rotation Angle, kinematic transforms, and the original math/kernel contracts.

### Supported frame and data scope

Phase 2 closes the shared mathematical/time/frame foundation for the selected implemented paths: WGS 84 geodetic/ECEF/ENU and CIRS/ITRS. The IERS C04 dataset is supplied as a versioned input; a changing operational EOP file is deliberately not bundled as immutable source code. Each loaded dataset retains its source URL, series, data version, publication date, record quality, uncertainties, and validity interval.

The CIRS → ITRS matrix does not include the GCRS → CIRS celestial precession-nutation matrix Q. It must not be described as a complete GCRS → ITRS transformation. A future GCRS provider must add and independently verify the selected IAU 2006/2000A or explicitly chosen lower-accuracy model. WGS 84 ensemble coordinates likewise do not silently become a specific time-dependent ITRF realization or include plate-motion propagation.

### Verification and exit condition

Phase 2 exit conditions are met for the documented supported scope when the current branch passes strict TypeScript checking, production compilation, and all Phase 2 plus Phase 1 Node tests. The implementation records its time/EOP model versions, source references, validity and approximation uncertainty; unsupported coverage, incompatible frames/epochs, invalid rates and degenerate numerical inputs fail explicitly.

This completion does not establish geodetic survey certification, flight-dynamics accuracy, ephemeris accuracy, physical-model validity, or operational safety. Those require their own reference datasets and acceptance criteria in later domain phases.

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
