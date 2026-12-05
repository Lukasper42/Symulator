# Application, 3D and quality progress

## 2026-11-22 — Host-independent application composition

### Implemented

- Added `createSimulationApplication` as the first executable Phase 6 composition root.
- Added a headless runtime path and optional telemetry/visualization output ports.
- Added explicit host projection functions from committed simulation runs to telemetry and renderer-neutral visualization frames.
- Added independent delivery statuses so output failures cannot be mistaken for rollback of already-committed simulation state.
- Validated adapter contracts, captured selected methods at construction time, and contained unexpected runtime/projection/publisher exceptions at the application boundary.
- Added tests for headless operation, ordered delivery, independent output failure, invalid adapter configuration, runtime failure isolation, thrown exceptions and dependency-object mutation.
- Updated ROADMAP.md, ARCHITECTURE.md, README.md and DEVELOPMENT.md.

### Scope and limitations

- No browser/desktop UI, concrete 3D engine, durable persistence adapter, configuration editor, or end-to-end user workflow was implemented.
- Projection functions are supplied by the host. The application layer does not invent vehicle attitude, physical telemetry, reference frames or scene geometry.
- Output delivery is post-commit and is not transactional across independent adapters. A failed output must be retried/reconciled against the same committed run; the simulation must not be advanced again merely to retry rendering or telemetry.
- The existing simulation runtime remains in-memory. This change does not add crash recovery or durable outbox semantics.

### Verification

- Implementation/final code commit: `ce2ccc31c90867686aa04a973bedfe12b395873f`.
- GitHub push CI: [run 45063988191](https://github.com/Lukasper42/Symulator/actions/runs/45063988191) — succeeded.
- GitHub pull-request CI: [run 45063993998](https://github.com/Lukasper42/Symulator/actions/runs/45063993998) — succeeded.
- CI executed `npm run verify`: strict TypeScript typecheck, production build, and Node.js suite — **112 passed, 0 failed**.
- Local typecheck/build/tests were not run in this session; verification evidence above is from GitHub Actions.


## 2026-11-23 — Re-inventory and executable-host entry gate

### Repository evidence

- Inspected the current branch at `32d2f52c89ee93e81c4b09059ce6cfc1ab8ad7b8`, including `ROADMAP.md`, `ARCHITECTURE.md`, `DEVELOPMENT.md`, `README.md`, the application composition/contracts/tests, simulation-core contracts, flight-dynamics exports, configuration contracts and persistence contracts.
- PR #1 is open, targets `master`, is not merged, and GitHub reports it mergeable. No PR state or base-branch change was made.
- The current head's push CI run [45195854721](https://github.com/Lukasper42/Symulator/actions/runs/45195854721) and pull-request CI run [45195868145](https://github.com/Lukasper42/Symulator/actions/runs/45195868145) both completed successfully.

### Verified implementation boundary

- `createSimulationApplication` is an orchestration wrapper around a caller-supplied `SimulationRuntime`; it exposes run creation and advance, then optionally publishes projected telemetry and renderer-neutral visualization frames.
- The application composition does not instantiate the deterministic runtime, register physical models, map a configured vehicle/scenario into a simulation run, or expose a CLI/browser/desktop entry point.
- The flight-dynamics module exports standalone vertical and six-DOF simulation functions, but the inspected public contracts do not provide an adapter that composes either function into the deterministic kernel's `SimulationModel` contract.
- Configuration currently provides versioned document/validation/source contracts only. Persistence currently provides repository interfaces only; there is no concrete durable adapter in the inspected persistence module. Visualization currently provides renderer-neutral contracts, not a concrete renderer.

### Decision and blocker

No UI or renderer scaffold was added. A runnable host would otherwise have to invent or silently default a mission schema, vehicle/engine/aerodynamic parameters, integration settings, epoch/time scale and reference-frame conventions. That would violate the project's explicit scientific and reproducibility requirements. The current repository has no implemented, versioned application-level mission configuration schema and no tested mapping from such a configuration to the physical flight model and deterministic runtime.

The next eligible vertical step is to define and test a versioned, caller-supplied mission configuration boundary (required SI quantities, explicit epoch/time standard, reference frame, vehicle/model versions and integrator settings), with rejection of missing/unsupported values. Only after that contract exists should a runtime adapter and executable headless host be composed. This is a prerequisite decision, not a claim that the application path is complete.

### Verification

- Inspected current-head GitHub Actions only: push and pull-request CI both succeeded as linked above. The workflow runs the repository's configured verification gate; no new code was introduced in this inventory step.
- Local format, typecheck, build and test commands were not run in this session.
- No new browser, renderer, persistence, performance or physics-reference test was run.
- No external scientific reference values were used or introduced.


## 2026-11-23 — Versioned Earth mission configuration boundary

### Implemented

- Added \`validateMissionConfiguration\` and public schema version 1 under \`src/configuration\`.
- The validator converts caller-supplied IDs, explicit epoch/time standard and elapsed interval, Earth inertial-frame definition, vehicle initial state, mass/inertia, engine, gravity, aerodynamic/environment parameters and complete Dormand–Prince settings into immutable branded SI values.
- Restricted this schema version to the existing Earth COESA 1976 atmosphere and its exact declared reference-radius datum; required an explicit positive +Z atmosphere-spin vector, explicit wind vector and an X-axis frame reference.
- Required HTTPS provenance references for the frame, vehicle, initial state, propulsion and gravity. The atmosphere source/version are inherited from the existing COESA model constant.
- Validated the initial engine operating point at the configured initial altitude; rejected invalid mass sums, unsupported initial atmosphere altitudes, malformed solver bounds, and inertia tensors that are not positive-definite with a positive-semidefinite second-moment matrix.
- Made controller disablement explicit with \`attitudeRegulationController: null\`; non-unit quaternions are normalized with a returned warning. The document must declare \`uncertaintyModel: "not-propagated"\`.
- Added configuration boundary tests and updated ARCHITECTURE.md, DEVELOPMENT.md and ROADMAP.md.

### Scope and limitations

- Schema v1 is Earth-only and single-burn. It does not describe staged mission sequencing, arbitrary planetary environments or a general-purpose mission editor.
- The validator checks the initial atmosphere sample only. It cannot guarantee that the complete trajectory remains within the COESA validity envelope; the solver can still fail if a later state leaves that model's range.
- Source URIs are validated as HTTPS metadata, not fetched or authenticated. Vehicle, engine and gravity parameter correctness remains the caller's responsibility.
- The schema records that uncertainty is not propagated; it does not provide an uncertainty estimate.
- This is a configuration boundary, not yet a runnable host: no mapping into the deterministic runtime, durable persistence adapter, CLI/browser UI, 3D renderer or end-to-end user flow was added.

### Verification

- Implementation commit: \`b13f7ed2d3a1da374a5971bc83271a10161ec739\`.
- GitHub push CI: [run 45256114128](https://github.com/Lukasper42/Symulator/actions/runs/45256114128) — succeeded.
- GitHub pull-request CI: [run 45256123487](https://github.com/Lukasper42/Symulator/actions/runs/45256123487) — succeeded.
- The configured \`npm run verify\` workflow completed strict TypeScript checking, production build and the Node.js suite: **146 passed, 0 failed**.
- Local format/typecheck/build/tests were not run in this session. Browser, renderer, persistence, performance and end-to-end tests were not run.

### Sources

- Reused the existing \`US_STANDARD_ATMOSPHERE_1976\` model metadata and NASA NTRS source: https://ntrs.nasa.gov/api/citations/20050207438/downloads/20050207438.pdf
- No new numerical reference values or physical-model accuracy claims were introduced. Gravity, propulsion and vehicle parameters remain explicit caller inputs with required source references.

### Next open step

Implement a headless application adapter that maps the validated configuration to \`createPointMassGravityModel\` and \`simulateSixDofRocketFlight\`, preserves the explicit run/epoch/frame/model provenance, and produces telemetry from the returned integration states. Keep this as an outer application use case; do not force the asynchronous ODE solver into the deterministic kernel's synchronous \`SimulationModel\` contract without a separately justified design.


## 2026-11-24 — Headless mission execution and telemetry export

### Repository inventory
- Re-read `ROADMAP.md`, `ARCHITECTURE.md`, `DEVELOPMENT.md`, `README.md`, mission configuration, the six-DOF model, point-mass gravity, telemetry recorder/contracts, application composition and related tests on `feat/phase-1-deterministic-kernel`.
- Branch head before this change: `61bb5f59950b358a4496fb8870974d9e8fcd2aa4`. The preceding commits include the time-tagged attitude GNC boundary and a documentation-only progress update.
- PR #1 is open, targets `master`, is unmerged and GitHub reports it mergeable.
- The latest push CI (`45404277009`) and PR CI (`45404288813`) for that head both succeeded.
- The package had no `start` or executable host script. `createSimulationApplication` composes the synchronous kernel runtime and output ports; persistence exposes repository contracts only. No browser/desktop UI or concrete renderer exists.
- The GitHub repository API exposes committed refs, not a local checkout's uncommitted working-tree status; no claim about local uncommitted files is made.

### Implemented

- Added `executeMissionConfiguration`: strict mission validation, explicit point-mass gravity construction, field-for-field mapping into the existing six-DOF model, and asynchronous ODE execution outside the synchronous kernel contract.
- Added two actual telemetry snapshots (initial and final/event state), each with a real `VehicleState`, explicit inertial frame, SI channels, and model/source provenance.
- Preserved the six-DOF model's constant-inertia assumption in the returned vehicle states and retained the integration status/event, checkpoint and statistics.
- Added a dependency-free Node CLI: `npm run simulate -- mission.json result.json`. It limits input to 1 MiB and refuses to overwrite an existing output file.
- Added adapter, deterministic replay, terminal propellant-event, telemetry-archive restore and CLI no-overwrite tests.
- Updated the application API, package script and relevant architecture/developer/roadmap/user documentation.
- Implementation commit: `329d2f19b5946f5ed4d97fff782cd00051ca8aa3`; terminal-event test follow-ups: `0209b25b184572e87d8a167c02225b82df134708` and `9dae8f60a9928bec53f00074264d1af8a98af583`.

### Scope and limitations

- The telemetry archive contains initial and final states only. The Dormand–Prince result currently does not expose accepted intermediate states or dense output; no path samples are fabricated.
- This is a single-burn Earth schema and headless execution path, not a browser/desktop UI, mission editor, 3D renderer, pause/resume host, or durable persistence/migration adapter.
- Source URLs remain caller-supplied provenance metadata and are not fetched/authenticated. Physical parameter validity remains the caller's responsibility.
- No new scientific reference values or accuracy claims were introduced; tests use synthetic values and the existing COESA-1976 model metadata.
- No new dependencies, paid services, infrastructure changes, or external publication were introduced.

### Verification

- Local typecheck/build/tests were not run because this GitHub-only execution environment does not provide a checked-out working tree or package-install runtime.
- Final branch head for the code/test change: `9dae8f60a9928bec53f00074264d1af8a98af583`.
- Push CI: [run 45471648434](https://github.com/Lukasper42/Symulator/actions/runs/45471648434) — succeeded.
- Pull-request CI: [run 45471661506](https://github.com/Lukasper42/Symulator/actions/runs/45471661506) — succeeded.
- Both workflows completed `npm run verify`: strict TypeScript typecheck, production build and full Node suite — **168 passed, 0 failed**.
- Earlier CI attempts exposed the terminal-event test's local-error tolerance failure. Reducing only the maximum step was insufficient; the final test uses the component-wise tolerance profile already exercised by the independent six-DOF propellant-event test. No solver or physics code was weakened or changed.
- No browser, renderer, benchmark, or physical reference-trajectory test was run.

### Next open step

Add accepted-step/dense-output telemetry sampling with a separately verified sampling contract, then build a concrete renderer adapter from those real frames. Durable persistence and pause/resume remain separate follow-on work.

## 2026-11-25 — Accepted-step telemetry path for mission execution

### Repository inventory

- Re-read `ROADMAP.md`, `ARCHITECTURE.md`, `DEVELOPMENT.md`, `README.md`, the Dormand–Prince solver and tests, six-DOF flight model, mission execution use case, telemetry recorder and application tests at branch head `f131e60f57ec655b18bcd4b388bfa103ca0da994`.
- PR #1 remained open, targeted `master`, was unmerged and GitHub reported it mergeable. The preceding head's push and PR CI runs (`45628096055`, `45628109678`) both succeeded.
- The repository contains a dependency-free headless Node mission runner and an asynchronous six-DOF use case. It has no browser/desktop UI, concrete renderer or durable persistence adapter. The CLI result is a JSON export, not a versioned repository/migration workflow.
- GitHub's repository API exposes committed refs, not a local checkout's uncommitted working-tree state; no claim about local uncommitted files is made.

### Implemented

- Added opt-in `recordAcceptedStates` to Dormand–Prince integration and the six-DOF problem boundary. The result exposes immutable `acceptedStates`: the invocation's initial checkpoint state followed by every accepted fifth-order step endpoint.
- Rejected trial steps are not recorded. If an event is located inside a trial step, the history ends at the re-integrated root state; the overshooting trial endpoint is not exposed as a propagated sample. A resumed invocation starts a new history at its supplied checkpoint; histories are not serialized into restart checkpoints.
- `executeMissionConfiguration` now opts in, checks history length/time/epoch/final-state consistency, and projects each accepted state into a versioned telemetry frame with explicit inertial-frame metadata and SI position, velocity, quaternion, body angular velocity, propellant mass, total mass and geometric altitude.
- The output is an adaptive, non-uniform sequence of actual solver states, not dense output. No interpolated trajectory points are created. Retained memory scales with accepted steps and therefore with the caller's explicit `maximumAcceptedSteps`.
- Added analytic constant-derivative tests, rejected-step exclusion, event-root endpoint checks, zero-duration and resume-history checks, plus mission-level assertions that every telemetry frame matches the corresponding solver state.
- Updated the architecture, developer guide, README and Phase 6 roadmap without marking Phase 6 complete.

### Commits

- Initial implementation: `4682a44021d002e50382e53ea4150cc7ae0eaa5e`.
- TypeScript contract correction after the first CI typecheck failure: `c45f96863347b3dfb17473c20f92045fcdeb8710`.

### Verification

- First implementation CI exposed one compile-time mismatch: the telemetry-frame state-kind union still excluded `intermediate`. The contract was corrected in the follow-up commit; no solver algorithm or tolerance was changed to bypass the failure.
- Final push CI: [run 45692643089](https://github.com/Lukasper42/Symulator/actions/runs/45692643089) — succeeded.
- Final pull-request CI: [run 45692653795](https://github.com/Lukasper42/Symulator/actions/runs/45692653795) — succeeded.
- Both final workflows executed `npm run verify`: strict TypeScript typecheck, production build and Node.js suite — **180 passed, 0 failed**.
- Local format/typecheck/build/test commands were not run. The repository defines no formatter script; `npm run verify` covers typecheck, build and tests. No browser, renderer, persistence, performance benchmark or flight-reference comparison was run.

### Sources and scientific scope

- No external physical reference values or new physical-model claims were introduced. The change records the existing solver's accepted numerical states and preserves the mission's configured epoch, inertial frame, model versions and SI channel labels.
- The solver output is the fifth-order accepted state already used by the integrator; the new history does not recompute the equations or change adaptive step decisions. The analytic test uses the independent solution of `dy/dt = 1`, `y(0)=0`, namely `y=t`.

### Next open step

Build a renderer-neutral trajectory projection from the accepted telemetry archive into the existing `visualization-3d` contracts. Preserve the declared inertial frame and SI axes, keep simulation time separate from wall time, and do not introduce a concrete rendering engine until coordinate, precision and lifecycle requirements are tested.


## 2026-11-26 — Renderer-neutral telemetry pose projection

### Repository inventory

- Re-read `ROADMAP.md`, `ARCHITECTURE.md`, `DEVELOPMENT.md`, `README.md`, the application mission-execution path, telemetry contracts/recorder, visualization contracts, vehicle-state contract and related tests at branch head `d6ebbefedfe4dc75521b76c39d6bee65fb827bf8`.
- PR #1 targeted `master`, was open and unmerged, and GitHub reported it mergeable. The pre-change push and pull-request CI runs `45828701716` and `45828712579` both succeeded.
- The repository already recorded every actual accepted six-DOF solver endpoint in a versioned in-memory telemetry archive. `visualization-3d` contained only renderer-neutral contracts; no concrete renderer or telemetry-to-pose projection existed.
- The visualization module's documented dependency boundary permits foundation, mathematics, coordinate and telemetry/view contracts, but not a direct dependency on vehicle-model implementation modules. The new projector therefore derives its vehicle-state type through the existing `TelemetryFrame` snapshot contract.
- The persistence module still exposes repository ports only. The CLI writes a new JSON result file, but there is no durable archive repository, load/migration workflow, UI or concrete renderer.

### Implemented

- Added public `projectTelemetryArchive(archive)` in `src/visualization-3d/telemetry-projection.ts` and exported it from the visualization module.
- The asynchronous projector first restores/validates the `telemetry-archive-v1` using the existing telemetry boundary, then returns one immutable `VisualizationFrame` per source telemetry frame and one `VisualEntity` per vehicle snapshot.
- It preserves each vehicle's declared `ReferenceFrameId`, SI-metre position components, exact snapshot `TimeInstant`, source telemetry and active right-handed scalar-last Hamilton body-to-reference-frame quaternion. The quaternion is renormalized only within a 32-ULP norm tolerance; materially non-unit or missing attitudes are rejected.
- It rejects duplicate vehicle IDs within a frame, non-finite position data, malformed archive sequences and vehicle/snapshot time mismatches. It does not swap axes, transform frames, interpolate, resample, extrapolate, read wall-clock time, or invent an orientation.
- Clarified the body-to-reference-frame attitude convention on `VehicleState` and `VisualEntity`, and documented the adapter in ARCHITECTURE.md, DEVELOPMENT.md, README.md and the Phase 6 roadmap. Phase 6 remains open.
- Added eight visualization projection tests and extended the headless mission integration test to assert that every accepted-step telemetry frame maps to the matching pose/time/frame.
### Commits

- Initial projection implementation and documentation: `c748d2694ec07efe56a1bc1e132fa929cfe81e12`.
- Follow-up: `ce7f0b5d8e4b4a02830e170a91023043e86f18d1` — corrected the malformed-input test fixture so NaN is injected into the raw archive rather than passed through the SI constructor, and kept the visualization dependency boundary type-only through TelemetryFrame.

### Verification

- The first commit's push and PR workflows (`45883343742`, `45883348423`) failed one new test because its fixture called `si.meters(NaN)`, which correctly threw before the archive validation under test. The fixture was corrected; production code and numerical tolerances were not weakened.
- Final code-commit push CI: [run 45883500005](https://github.com/Lukasper42/Symulator/actions/runs/45883500005) — succeeded.
- Final code-commit pull-request CI: [run 45883509257](https://github.com/Lukasper42/Symulator/actions/runs/45883509257) — succeeded.
- Both final workflows executed `npm run verify`: strict TypeScript typecheck, production build and the complete Node.js suite — **194 passed, 0 failed**.
- Local typecheck/build/tests were not run because this execution environment exposes the repository through GitHub APIs rather than a local checkout. No formatter script is defined. Browser, concrete renderer, persistence/reload, performance benchmark and flight-reference tests were not run.

### Sources and scientific scope

- No external scientific reference values or new physical-model claims were introduced. The adapter only projects already-recorded vehicle state and preserves its declared frame, SI position and quaternion convention.
- The output is a discrete sequence of existing adaptive solver endpoints, not dense output or a continuous high-order trajectory. A future renderer may display the supplied points/polyline but must not claim interpolated physical states.

### Next open step

Implement a durable, versioned telemetry/result persistence adapter with safe load/restore, schema validation, integrity failure handling and an explicit migration policy. The existing `DocumentRepository` is only a port and the CLI JSON export is not yet a durable archive repository; prioritize atomic new-file creation and no-overwrite semantics before adding a UI or a concrete renderer.


## Durable local mission-result persistence — 2026-11-27

### Repository inventory and selected work

- Re-fetched branch `feat/phase-1-deterministic-kernel` before editing. The actual starting HEAD was `bffc9c3c49201c3a5fae2d1237b30f0913c6084a`; PR #1 was open, unmerged and reported mergeable.
- Re-read ROADMAP.md, ARCHITECTURE.md, DEVELOPMENT.md, README.md, the application/telemetry/persistence code and mission integration tests. The generic `DocumentRepository` was still only a port; the CLI emitted JSON but had no verified reload path.
- Selected one bounded P0/P1 persistence increment: immutable, versioned local mission-result creation and validated restoration. No renderer or UI scaffold was added.

### Implementation

- Added `restoreMissionResultPayload(raw)` in `src/persistence/mission-result.ts`. It revalidates the embedded mission schema, restores the telemetry archive from unknown input, and checks simulation/scenario identity, epoch, configured start, final instant, mission interval and the relationship `frameCount = acceptedSteps + 1`.
- Hardened `restoreTelemetryArchive` to accept unknown decoded input and reject malformed archive/frame headers before restoration.
- Added the Node-only `scripts/mission-result-store.mjs` adapter. It stores a version-1 `symulator-mission-result` envelope with the original mission document, integration summary and telemetry archive.
- SHA-256 is calculated over recursively key-sorted canonical JSON. The canonicalizer rejects cycles, non-finite numbers, sparse arrays, accessors, symbol properties and non-plain objects. The digest is an accidental-corruption check, not a signature, authenticity proof or adversarial tamper protection.
- File creation is create-only: a same-directory mode-0600 temporary file is written and synchronized, then atomically published with a hard link. Existing destinations are never replaced. The containing directory is synchronized before success is reported. The loader bounds files to 256 MiB, enforces UTF-8/JSON, verifies the digest, and invokes the TypeScript domain-restoration boundary.
- Updated `scripts/run-mission.mjs` to write the versioned envelope and added `scripts/inspect-mission-result.mjs` plus `npm run inspect-result` to exercise the load path.
- Schema versions other than v1 fail closed. No migration is registered because v1 is currently the only emitted format; future versions require explicit version-specific migration and regression fixtures.
- Updated README.md, ARCHITECTURE.md, DEVELOPMENT.md and ROADMAP.md. Phase 6 remains open.

### Commits

- Implementation and documentation: `3f650095a5654a242ad45277cfd27cc1fdaa0415` — `feat(persistence): add versioned mission result file store`.
- Parent was the re-fetched branch HEAD `bffc9c3c49201c3a5fae2d1237b30f0913c6084a`; the branch update was a fast-forward with the expected previous SHA.

### Verification

- Push CI: [run 46057279255](https://github.com/Lukasper42/Symulator/actions/runs/46057279255) — succeeded.
- Pull-request CI: [run 46057284941](https://github.com/Lukasper42/Symulator/actions/runs/46057284941) — succeeded.
- Both workflows executed `npm run verify`: strict TypeScript typecheck, production build and full Node.js test suite — **214 passed, 0 failed**.
- The CI log explicitly confirms the headless save/reload/inspect integration test and mission-result round-trip test passed.
- Local typecheck/build/tests were not executed because this run had GitHub repository access but no local checkout/package-install environment. No separate formatter script exists. Browser, renderer and performance checks were not run.

### Sources and limitations

- No external scientific reference values or physical-model claims were introduced. The persistence boundary uses the repository's existing mission and telemetry validators and Node.js built-in filesystem/crypto APIs.
- The SHA-256 digest is not authenticity or access control. The adapter is local, create-only storage; it does not provide updates, database/cloud storage, backups, multi-writer editing, or a generic `DocumentRepository` implementation.
- Atomic publication requires same-directory hard-link support and directory synchronization. The adapter deliberately fails rather than falling back to an overwrite-prone or partially visible write. A crash after publication may leave a harmless temporary hard link.
- The 256 MiB bound is explicit. Larger archives need a separately designed streaming/chunked format rather than silently raising the limit.
- No cross-version migration is available yet. The generic `DocumentRepository` contract also needs explicit expected-revision semantics before a mutable configuration store can safely implement optimistic concurrency.

### Next open step

Define and test explicit create/replace concurrency semantics for persisted mission configurations, then add a configuration save/load path that preserves the original versioned source document. Keep the current mission-result format immutable; do not introduce a v2 schema until an actual migration requirement and compatibility fixtures exist. The interactive mission editor, pause/resume host, concrete renderer and complete user workflow remain open.


## 2026-11-28 — Revisioned mission-configuration repository

### Repository inventory and selected work

- Re-fetched branch feat/phase-1-deterministic-kernel at starting HEAD 8373cc7bc724cbd2992640108f94536b82c8ad04. PR #1 was open, unmerged, targeted master at 12893ca8eef75056cf63b2ccb81a82dfe534f231, and GitHub reported it mergeable.
- Re-read ROADMAP.md, ARCHITECTURE.md, DEVELOPMENT.md, README.md, package.json, the persistence/configuration contracts, mission validator, mission-result adapter, mission execution tests and the latest commit/CI state.
- The repository already had a schema-v1 mission validator, a headless single-burn runner, renderer-neutral telemetry projection and versioned mission-result save/reload. It had no concrete UI or 3D renderer. The generic DocumentRepository still exposed an ambiguous save(StoredDocument) operation and did not define expected-revision semantics.
- The branch listing contained only master and feat/phase-1-deterministic-kernel; no second branch or pull request was found implementing the same configuration repository. GitHub APIs expose committed refs, not a local working tree; uncommitted changes in an external checkout cannot be inspected.
- Selected one bounded persistence/integrity step: make mission configuration creation, retrieval and replacement explicit and durable, without adding UI/renderer dependencies or changing simulation physics.

### Implemented

- Changed DocumentRepository to use a generic document-ID type and explicit find, create-only create(document), and compare-and-swap replace(id, expectedRevision, document) operations. Replacement is never an upsert; a successful replacement returns a new opaque revision even when the document is unchanged.
- Added stable persistence error codes for existing documents, missing documents, revision conflicts and active/stale writer locks.
- Added a Node-only mission-configuration file repository. Configuration IDs are mapped to SHA-256-derived filenames; the original schema-v1 mission JSON is retained inside an independently versioned schema-v1 envelope.
- The envelope carries an opaque UUID revision, a UTC wall-clock savedAt timestamp kept separate from simulation time, and canonical-JSON SHA-256 integrity metadata. Reads enforce exact envelope fields, strict UTF-8/JSON, the 2 MiB bound, revision/timestamp shape, mission schema validation and ID consistency.
- Creation writes and synchronizes a mode-0600 temporary file before atomic hard-link publication. Replacement uses an exclusive per-document lock, a synchronized same-directory temporary file, atomic rename and directory synchronization. Competing adapter writers cannot silently overwrite one another; stale revisions and existing locks fail closed.
- Lock files include process ID and UTC acquisition timestamp. Stale locks are deliberately not reclaimed automatically; an operator must verify that no writer is active before removing one.
- Reads reject symlink targets using O_NOFOLLOW; repository initialization rejects a symlink directory. The adapter fails closed when the host does not expose the required filesystem primitives.
- Added npm run mission-config with create, show, export and replace commands. Export returns the original mission JSON so it can be passed to the existing headless simulation runner.
- Extracted the strict canonical-JSON serializer into scripts/persistence-json.mjs and reused it from mission-result-store.mjs, keeping both durable formats on the same serialization rules.
- Added 14 repository/CLI tests covering immutable round trips, missing IDs, concurrent create, no-overwrite behavior, schema rejection, size bounds, revision changes, stale revisions, no-upsert behavior, concurrent replacement, lock contention, checksum tampering, unknown envelope versions, symlink rejection and the CLI create/show/export/replace flow.
- Updated ARCHITECTURE.md, DEVELOPMENT.md, README.md, ROADMAP.md and package scripts. Phase 6 remains open.

### Commit and files

- Implementation commit: 831d9c1376775e260f74bc3c7cb9d755d41fec75.
- Parent: 8373cc7bc724cbd2992640108f94536b82c8ad04.
- The commit is on feat/phase-1-deterministic-kernel and within existing PR #1. master was not modified.

### Verification
- Push CI: https://github.com/Lukasper42/Symulator/actions/runs/46181487760 — succeeded.
- Pull-request CI: https://github.com/Lukasper42/Symulator/actions/runs/46181492539 — succeeded.
- Both workflows ran npm run verify: strict TypeScript typecheck, production build and complete Node test suite — 236 passed, 0 failed.
- The actual logs show the 14 new persistence tests at test IDs 141–154; both runs completed the Typecheck, build, and kernel tests job successfully.
- Local format/typecheck/build/test commands were not run in this GitHub-API-only execution environment. The repository has no dedicated formatter script.
- Browser, concrete renderer, pause/resume, performance benchmark and independent physical-reference tests were not run.

### Sources, limitations and next step

- No external scientific source or physical reference value was needed; this is a persistence/concurrency change using the existing mission schema validator and Node.js built-in crypto/filesystem APIs.
- The SHA-256 checksum detects accidental changes but does not authenticate a writer or prevent an attacker with write access from changing both payload and digest.
- Revision safety applies to writers using this repository adapter. External tools that edit the files directly bypass the lock and compare-and-swap contract.
- The adapter requires O_NOFOLLOW, same-directory hard links, atomic same-directory rename and directory synchronization. Unsupported hosts fail closed. A process crash can leave a stale lock; automatic stale-lock reclamation is intentionally absent.
- The repository is mission-specific local-file storage, not a database, cloud service, backup/retention system or interactive mission editor. Unknown repository schema versions fail closed; no migration is implemented because only v1 exists.
- The next application step should design pause/resume around the existing versioned Dormand–Prince restart checkpoints and mission-level provenance. The incremental boundary must preserve accepted-state telemetry and ensure that cancellation/restart does not duplicate or omit a committed state. A concrete UI or renderer should follow only after that lifecycle contract is tested.


## 2026-11-29 — In-process six-DOF mission execution sessions

### Repository inventory and selected work

- Re-fetched branch `feat/phase-1-deterministic-kernel` at HEAD `c94115e4c8f73db1bcd3c744fcd7c588a3a8741c`. PR #1 was open, unmerged, targeted `master` and GitHub reported it mergeable. The branch was 168 commits ahead and zero behind.
- Re-read ROADMAP.md, ARCHITECTURE.md, DEVELOPMENT.md, README.md, package.json, the application mission runner, six-DOF flight model, Dormand–Prince checkpoint implementation, telemetry recorder, tests and PR review state.
- The current Phase 6 work already included a headless single-burn runner, renderer-neutral telemetry projection, versioned mission-result persistence, revisioned mission-configuration storage, and a separate in-process phase-boundary session for the deterministic mission-plan runtime. The six-DOF application mission use case still ran only as one uninterrupted call.
- Pre-change push CI [run 46295086218](https://github.com/Lukasper42/Symulator/actions/runs/46295086218) and PR CI [run 46295090910](https://github.com/Lukasper42/Symulator/actions/runs/46295090910) both succeeded. The PR had no submitted reviews or inline review threads. GitHub APIs expose committed refs, not an external checkout's uncommitted working tree.
- Selected one bounded application-lifecycle increment: add resumable simulation-time slices to the six-DOF mission use case using the existing Dormand–Prince checkpoint contract. No UI scaffold, renderer dependency or physical equation change was selected.

### Implemented

- Added `createMissionExecutionSession(raw)` and the public `MissionExecutionSession.advanceUntil(until)` contract. The host can advance to an explicit simulation instant, inspect the committed telemetry archive, pause by withholding the next slice, and resume with the same in-process session.
- Retained `executeMissionConfiguration(raw)` as the one-shot API, now implemented through the same session path.
- Added optional Dormand–Prince checkpoint input to `simulateSixDofRocketFlight`; resumed runs require the requested start instant to equal the checkpoint instant and use `resumeDormandPrince54`.
- Strengthened six-DOF checkpoint compatibility. The derivative-system version now binds the complete physical configuration used by the model: initial state, masses, inertia, atmosphere/wind kinematics, engine parameters, gravity parameters, aerodynamic coefficients and directions, force application points, control moment, and optional attitude-regulator settings. The integrator independently validates its method, system version and normalized solver-settings fingerprint.
- The application validates that each slice's accepted-state history begins at the previous checkpoint, that the final state/time matches the solver result, and that accepted-state count equals the newly committed step count plus the shared checkpoint state.
- The application appends only newly accepted endpoints to telemetry, preserving contiguous frame sequence and exact simulation time. A checkpoint boundary is emitted once, not duplicated on resume.
- Telemetry publication for a slice is transactional at the application level: a fresh recorder is restored from the last committed archive, new frames are validated/published there, and the session's checkpoint/archive references are advanced only after the complete slice succeeds.
- Concurrent advancement is rejected. Invalid epochs, backwards time and targets beyond the mission end return errors without changing the last committed session state.
- The session is explicitly in-process, single-owner and simulation-time-sliced. An active solver slice cannot be interrupted; durable restart, wall-clock scheduling and UI controls remain out of scope.
- Implementation commit: [`de0243a155dbdc0da83e359ceedd8879d092f25e`](https://github.com/Lukasper42/Symulator/commit/de0243a155dbdc0da83e359ceedd8879d092f25e).
- Test correction commit: [`fa897be167076a3c4f889f77f7a4314c09cc294c`](https://github.com/Lukasper42/Symulator/commit/fa897be167076a3c4f889f77f7a4314c09cc294c). The first CI attempt exposed that the new direct flight-model restart test had not opted into `recordAcceptedStates`; the test was corrected to request that optional history. No production-code failure was reported by that run.

### Tests and verification

- Added application tests for pause/resume at requested instants, contiguous telemetry without duplicate boundary frames, deterministic repeatability across identical slice schedules, invalid bounds/epoch rejection, and concurrent advancement rejection.
- Added a flight-dynamics test proving that a six-DOF checkpoint resumes at its exact accepted state and is rejected if a physical parameter (throttle) changes.
- Final push CI [run 46300571611](https://github.com/Lukasper42/Symulator/actions/runs/46300571611) — **success**. Job `Typecheck, build, and kernel tests`: `npm run verify`, `tsc -p tsconfig.json --noEmit`, production build via `tsc -p tsconfig.build.json`, and Node test suite `255/255` passed.
- Final PR CI [run 46300576303](https://github.com/Lukasper42/Symulator/actions/runs/46300576303) — **success**, with the same typecheck/build/test workflow and `255/255` tests passed.
- Local tests/build/typecheck were not run in this GitHub-API-only environment. The repository has no formatter script. Browser and renderer checks were not run.
- Final code/test HEAD at this record: `fa897be167076a3c4f889f77f7a4314c09cc294c`.

### Files changed

- `src/flight-dynamics/six-dof-rocket-flight.ts`
- `src/application/mission-execution.ts`
- `src/application/index.ts`
- `tests/application/mission-execution.test.mjs`
- `tests/flight-dynamics/six-dof-rocket-flight.test.mjs`
- `ARCHITECTURE.md`
- `DEVELOPMENT.md`
- `README.md`
- `ROADMAP.md`

### Sources and limitations

- No external scientific reference values or physical-model claims were introduced. The change only resumes the existing ODE model from its accepted checkpoint and preserves its declared SI state, frame, epoch, solver method and model inputs.
- Segmented execution intentionally changes the step boundary schedule at each requested slice; numerical results are deterministic for the same slice schedule but are not claimed bit-identical to a single uninterrupted integration.
- Checkpoint system-version binding is a compatibility check, not a cryptographic signature or authenticity mechanism.
- The session is not durable across process restart and cannot interrupt a currently executing slice. A future host should schedule bounded slices and persist a separately versioned checkpoint only after defining how the runtime/model registry and source data are restored.

### Next open step

Build the minimal interactive host around the now explicit application session contract. Keep mission authoring/validation, session lifecycle, telemetry inspection and save/reload as separate use cases; use the existing renderer-neutral poses only after a concrete renderer's frame, precision, camera and resource-lifecycle requirements are tested. Do not mark Phase 6 complete until the supported host exercises create/validate/run/pause/resume/inspect/save/reload end to end.


## 2026-11-30 — read-only browser mission-result viewer

### Implementation commit

- Commit: eb1ac1cf2cf29d6d3c03c1455723a77933ad742c
- Branch: feat/phase-1-deterministic-kernel
- PR: #1 remains open and unmerged.
- Scope: one read-only browser vertical slice over the existing versioned mission-result file and renderer-neutral telemetry contracts. No simulation-core, numerical-physics or public TypeScript domain API was changed.

### Concrete changes

- Added npm run visualize and a dependency-free Node HTTP host. It binds to 127.0.0.1, serves only named web assets, the canonical JSON serializer and compiled JavaScript modules, applies a restrictive CSP/security headers, and accepts only GET/HEAD. It has no upload, arbitrary file-read or write endpoint.
- Added browser-side result decoding and validation: 256 MiB bound, fatal UTF-8/JSON decoding, version/format validation, canonical-JSON SHA-256 verification through Web Crypto, then the existing restoreMissionResultPayload and projectTelemetryArchive boundaries. The current view is replaced only after validation succeeds.
- Added vehicle selection, exact archived-sample selection, SI-labelled telemetry channels, and a Canvas 2D orthographic projection of recorded 3D positions. Body axes use the existing active right-handed scalar-last Hamilton body-to-reference-frame quaternion. The plotted origin is translated to the first recorded position and labelled Δr = r(t) − r(t₀); frame axes and metre units remain explicit. Missing samples split segments and frame changes are rejected.
- The viewer has no interpolation, extrapolation, physical calculation or wall-clock animation. Camera controls affect presentation only. The browser does not edit missions or run/pause/resume the solver.
- Updated README.md, ARCHITECTURE.md, DEVELOPMENT.md and ROADMAP.md. Phase 6 remains open; no exit criterion was marked complete.

### Files changed

- web/index.html
- web/mission-viewer.css
- web/mission-viewer.js
- web/mission-viewer-geometry.js
- web/mission-result-loader.js
- scripts/serve-mission-viewer.mjs
- tests/application/mission-viewer-server.test.mjs- tests/visualization-3d/mission-result-loader.test.mjs
- tests/visualization-3d/mission-viewer-geometry.test.mjs
- package.json
- README.md
- ARCHITECTURE.md
- DEVELOPMENT.md
- ROADMAP.md

### Verification evidence

- Local: no local typecheck/build/test command was run because this execution had no repository checkout and could not resolve github.com for a local clone. No local result is claimed.
- GitHub Actions push run: https://github.com/Lukasper42/Symulator/actions/runs/46501355108 — succeeded for commit eb1ac1cf2cf29d6d3c03c1455723a77933ad742c. The workflow's acceptance-policy/typecheck/build/test step passed; Node suite: 279 passed, 0 failed.
- GitHub Actions pull-request run: https://github.com/Lukasper42/Symulator/actions/runs/46501364324 — succeeded for the same commit; Node suite: 279 passed, 0 failed.
- Added 15 Node tests across loader integrity/strict decoding/domain restoration, projection axis direction/scale/determinism/error cases, and HTTP allow-list/loopback/method behavior.
- Real-browser automation, visual snapshots, browser console inspection, keyboard-only workflow testing and automated/manual accessibility review were not run.

### Sources and limitations

- No external scientific reference values or new physical-model claims were introduced. The viewer consumes the repository's existing mission-result schema v1, canonicalJson serializer, mission payload validator, telemetry archive restorer, pose projector and quaternion rotation implementation.
- SHA-256 is only the existing accidental-corruption check; it is not an authenticity signature or trust mechanism.
- The Canvas 2D orthographic view is a minimal 3D data presentation, not a GPU/WebGL scene engine. It has no performance benchmark or accepted browser compatibility envelope.
- The browser host is read-only. Mission authoring, browser-side execution, pause/resume, durable execution checkpoints, database/cloud storage and backup/retention remain unimplemented.
- Browser-specific and accessibility acceptance gates remain open, so this viewer is not recorded as a fully accepted UI capability.

### Next open step

Add a real-browser end-to-end test and keyboard/accessibility verification for this viewer, including a real saved result file and failure/reload paths. Keep the Phase 6 mission-editor and execution-host work separate until those UI gates are evidenced.


## 2026-12-01 — Chromium end-to-end acceptance for the local mission viewer

### Repository inventory and selected work

- Re-fetched `ROADMAP.md`, `ARCHITECTURE.md`, `DEVELOPMENT.md`, `README.md`, `package.json`, the viewer/server/loader/geometry code, the persisted-result round-trip test, the application and persistence boundaries, and PR #1 at branch head `d24a4532fd9acae50e8465d651e8959f785b749c`.
- The branch ref matched that head. PR #1 was open, unmerged, targeted `master`, and GitHub reported it mergeable. The branch search returned only `feat/phase-1-deterministic-kernel`; PR review and inline review-thread lists were empty. GitHub's API exposes committed refs only, so no external checkout's uncommitted working tree can be inspected.
- The two latest pre-change Actions runs for this head were push run [46716132494](https://github.com/Lukasper42/Symulator/actions/runs/46716132494) and PR run [46716143252](https://github.com/Lukasper42/Symulator/actions/runs/46716143252); both completed successfully. Their job steps confirm `npm run verify` passed the acceptance-policy check, strict TypeScript typecheck, production build and complete Node suite.
- The prior viewer test `tests/verification/persisted-mission-result-browser-roundtrip.test.mjs` proved writer-to-browser-loader restoration in Node, but did not instantiate a browser. The next documented gap therefore remained a real browser file-selection and interaction test.
- Selected one bounded integration/quality step: exercise the existing read-only viewer in real Chromium, including valid/tampered file selection, recorded telemetry, keyboard interaction and accessibility-tree semantics. No mission editor, renderer replacement or simulation-physics change was selected.

### Implemented

- Added a shared synthetic mission-result fixture with a recorded scalar telemetry channel and reused it in the writer-to-loader round-trip test.
- Added `scripts/verify-mission-viewer-browser.mjs`, which launches a temporary headless Chromium profile, starts the actual loopback viewer, and drives the page over the local Chrome DevTools Protocol without adding an npm dependency.
- The browser test creates a result with `writeMissionResultFile`, assigns the saved path to the actual browser file input through the DevTools Protocol, and checks SHA-256 restoration, mission summary, telemetry values and exact archived sample time, uses Home/Tab/Space keyboard input to operate the timeline and camera, and checks the accessibility tree for the labelled slider, camera buttons and status region.
- The test then assigns a payload-tampered browser `File` whose digest was not updated and verifies the error is surfaced while the previous mission and selected sample remain visible. Uncaught page exceptions fail the test.
- Marked the sample-time readout as an atomic polite live region so keyboard-driven sample changes are announced. Added `npm run test:browser` and a dedicated Chromium CI step after `npm run verify`; the standard Node suite remains independent of a browser installation.
- Updated `ARCHITECTURE.md`, `DEVELOPMENT.md` and `ROADMAP.md`. Phase 6 remains open; full accessibility audit, visual regression, cross-browser acceptance, mission authoring/execution UI and a dedicated 3D renderer remain outstanding.

### Files changed

- `.github/workflows/ci.yml`
- `package.json`
- `web/index.html`
- `scripts/verify-mission-viewer-browser.mjs`
- `tests/fixtures/mission-result.mjs`
- `tests/verification/persisted-mission-result-browser-roundtrip.test.mjs`
- `ARCHITECTURE.md`
- `DEVELOPMENT.md`
- `ROADMAP.md`

### Verification evidence at implementation commit

- Local: no repository checkout was available, so the project build, typecheck, Node suite and application-level browser test were not run locally. A standalone Chromium 144.0.7559.96 DevTools Protocol connection smoke probe passed; local browser policy blocked navigation to loopback/data URLs, so it was not treated as application-level evidence.
- CI for final implementation commit `c9e992ec0029f11ffde429da6b443da691e15e10`: [push run 46734437677](https://github.com/Lukasper42/Symulator/actions/runs/46734437677) and [PR run 46734453952](https://github.com/Lukasper42/Symulator/actions/runs/46734453952) both succeeded. Each run passed acceptance-policy checks, strict TypeScript typecheck, production build, all 283 Node tests (283 passed, 0 failed, 0 skipped), and the Chromium browser acceptance test (1 passed, 0 failed, 0 skipped).
- The browser test uses the Chromium binary provided by the GitHub-hosted Ubuntu x64 runner; no third-party browser package, browser download action or paid service was added. Runner inventory source: https://github.com/actions/runner-images/releases.

### Sources and limitations

- No new physical model, numerical reference value or scientific accuracy claim was introduced. The test consumes the existing mission-result schema v1, canonical JSON/SHA-256 writer, mission validator, telemetry archive restorer and telemetry-to-pose projection.
- The browser check is one Chromium integration path. It does not constitute a WCAG audit, manual assistive-technology review, screenshot comparison, cross-browser matrix, or complete mission authoring/execution workflow.
- SHA-256 remains an accidental-corruption check, not an authenticity signature. The synthetic fixture is wiring data, not a physical reference trajectory.

### Next open step

Final verification is recorded against `c9e992ec0029f11ffde429da6b443da691e15e10`. The next application increment should be a separately scoped accessibility audit and visual-regression baseline or mission-authoring workflow; do not mark Phase 6 complete until create/validate/run/pause/resume/inspect/save/reload is exercised end to end.


### Browser harness adjustment — 2026-12-01

The first Chromium runs exposed test-harness timing issues, not application defects: the test acted before the module script finished initialization and initially checked the file input after the viewer had already consumed the file and cleared the control. The harness now waits for `document.readyState === "complete"` and the module's initialized status text, assigns the generated file path to the actual browser file input through the DevTools Protocol, and observes the viewer's status transition rather than reading the input after the handler resets it. It dispatches input/change as a fallback only if the browser does not produce a status transition. This exercises the browser File/arrayBuffer, UTF-8, Web Crypto, schema restore and UI path; it does not automate the native operating-system file chooser. The browser test's assertions completed on the preceding run, but cleanup initially failed because Chromium renderer processes retained profile files; cleanup now closes the browser and terminates the detached process group before retrying profile removal. Final push and PR CI for this adjustment passed on commit `c9e992ec0029f11ffde429da6b443da691e15e10`.


### Final CI and repository state — 2026-12-01

- Final implementation commit: `c9e992ec0029f11ffde429da6b443da691e15e10` (`fix(tests): observe file-input processing before checking reset state`). The Chromium acceptance assertions completed, and cleanup now closes Chromium and terminates its detached process group before removing the temporary profile.
- GitHub Actions push run: https://github.com/Lukasper42/Symulator/actions/runs/46734437677 — success.
- GitHub Actions PR run: https://github.com/Lukasper42/Symulator/actions/runs/46734453952 — success.
- Both workflows report the acceptance-policy, TypeScript/typecheck, production-build and full Node test steps successful; Node tests: 283 passed, 0 failed, 0 skipped. The new Chromium browser test: 1 passed, 0 failed, 0 skipped.
- Intermediate CI attempts were not hidden: the first exposed an omitted byte-conversion helper in the refactored test fixture; subsequent runs exposed test timing around module initialization, file-input reset after the viewer consumes a selected file, and Chromium process-profile cleanup. Each was corrected, and the final two workflows passed on the same implementation commit.
- PR #1 remains open and unmerged, targets `master`, and GitHub reports it mergeable. No merge or master update was performed.
- The browser acceptance test uses CDP to set the temporary result path on the real file input. It verifies the page's normal file-change handling but does not open the native operating-system chooser dialog.


### Chromium startup robustness — 2026-12-01

The PR-triggered workflow passed, but one concurrent push-triggered run timed out while Chromium was creating its remote-debugging endpoint. The harness now asks Chromium for an OS-assigned debugging port (`--remote-debugging-port=0`) and reads the port from the browser-owned `DevToolsActivePort` file instead of reserving a port in Node (which has a close/rebind race). The startup deadline is 30 seconds. The final push and PR workflows on `c9e992ec0029f11ffde429da6b443da691e15e10` both passed.


### Final branch verification — 2026-12-01
- Final branch head: `c9e992ec0029f11ffde429da6b443da691e15e10` (`fix(tests): use Chromium's ephemeral DevTools port`).
- Push CI: https://github.com/Lukasper42/Symulator/actions/runs/46735052252 — success.
- PR #1 CI: https://github.com/Lukasper42/Symulator/actions/runs/46735067859 — success.
- Both workflows passed the acceptance-policy check, strict TypeScript typecheck, production build, all 283 Node tests (283 passed, 0 failed, 0 skipped), and the real Chromium viewer test (1 passed, 0 failed, 0 skipped).
- The final browser test uses Chromium's own `DevToolsActivePort` file for a collision-free port and a 30-second startup deadline. It passed in both push and PR workflows.
- The implementation remains a read-only result viewer. No mission authoring, live simulation control, full accessibility audit, visual-regression baseline or native file-picker automation was added. Phase 6 remains open.
- PR #1 is still open, unmerged, targets `master`, and is reported mergeable. No merge or master modification was performed.


## 2026-12-02 — application inventory and repository-wide verification blocker

### Repository inventory (authoritative committed state)

- Re-fetched `ROADMAP.md`, `ARCHITECTURE.md`, `DEVELOPMENT.md`, `README.md`, `package.json`, the application composition and mission-session code, mission configuration validation and CLI, local configuration/result persistence adapters, browser viewer assets, and the relevant application/viewer tests.
- The branch ref `feat/phase-1-deterministic-kernel` was `597320fdeb4238b2959a9f75a90785b78ab7b1ff` (commit message: `docs(progress): record sub-metre transfer regression coverage`). PR #1 head matched that SHA. PR #1 is open, unmerged, targets `master`, and GitHub reports it mergeable; it contains 211 commits and 143 changed files. No submitted reviews, inline review threads or PR conversation comments were returned. The observed `master` head remained `12893ca8eef75056cf63b2ccb81a82dfe534f231`; no master ref was changed.
- The branch search returned only `feat/phase-1-deterministic-kernel`. The GitHub API exposes committed refs only; it cannot establish whether a separate local checkout has uncommitted changes. A local clone attempt could not resolve `github.com`, so no local working tree was available for inspection or execution.
- Phase 6 remains open. The roadmap exit condition still requires a supported host to create/validate a mission, run/pause/resume it, inspect telemetry, and save/reload results without data loss.

### Current application capabilities and gaps

- `createSimulationApplication` is a host-independent composition root for the deterministic kernel and optional telemetry/visualization output ports. The separate `createMissionExecutionSession` supports explicit `advanceUntil(TimeInstant)` slices for the asynchronous six-DOF mission use case; pausing means not requesting another slice, and the session is in-process/single-owner.
- Mission configuration is schema-validated in the TypeScript configuration module. `npm run mission-config` provides local create/show/export/compare-and-swap replace operations. `npm run simulate -- <mission.json> <new-result.json>` executes a headless single-burn mission. `npm run visualize` serves the read-only local browser result viewer.
- Mission results have a versioned schema-v1 local file envelope, SHA-256 accidental-corruption detection, bounded/validated restoration, create-only publication and no-overwrite behavior. Mission configuration persistence is a separate revisioned local-file adapter.
- The browser viewer loads and verifies a saved result, displays archived telemetry and exact simulation-time samples, and renders recorded 3D positions/body axes through a Canvas 2D orthographic projection. It does not author missions, execute or control a simulation, interpolate samples, transform reference frames, or provide a GPU/WebGL scene engine.
- Therefore the repository has useful executable headless and read-only viewer paths, but not yet the requested interactive mission editor and browser execution/pause/resume workflow. The existing session API is a suitable application boundary for a later host; it is not itself a UI.

### Verification evidence at inventory head

- GitHub Actions push run [46949214305](https://github.com/Lukasper42/Symulator/actions/runs/46949214305) and PR run [46948988370](https://github.com/Lukasper42/Symulator/actions/runs/46948988370), both for `597320fdeb4238b2959a9f75a90785b78ab7b1ff`, completed with **failure**.
- In both runs, the acceptance-policy check, strict TypeScript typecheck, and production TypeScript build completed before the Node test suite. The suite reported **290 tests: 289 passed, 1 failed**. The failing assertion is `tests/mission-design/circular-hohmann-transfer.test.mjs:231`, test `derived Float64 overflow is reported instead of returning a non-finite plan`: for `gravitationalParameter: Number.MAX_VALUE`, initial radius `0.5`, and target radius `1`, the test expected `result.ok === false` but CI observed `true`.
- The browser acceptance step was skipped because `npm run verify` failed in the preceding step. The earlier Chromium acceptance on ancestor commit `c9e992ec0029f11ffde429da6b443da691e15e10` passed in push run [46735052252](https://github.com/Lukasper42/Symulator/actions/runs/46735052252) and PR run [46735067859](https://github.com/Lukasper42/Symulator/actions/runs/46735067859); that is historical evidence, not a browser result for the current head.
- Local: no format, typecheck, build, Node test, or browser command was run. The attempted read-only clone failed with DNS resolution error `Could not resolve host: github.com`. No local result is claimed.

### Selected work, blocker and scope decision

- The next application step was not implemented in this run. The current head is not green under the repository-wide verification gate, and the single failing test is in `mission-design`, outside this application/3D/persistence ownership area. Recent commits on the branch are actively changing that Hohmann implementation/test. Changing that subsystem here would cross the assigned work boundary and risk conflicting with its current owner.
- The exact prerequisite is a corrected mission-design regression case or implementation, followed by successful push and PR `npm run verify` on a new branch head. The observed assertion alone does not establish whether the test input or the production result is wrong; that subsystem owner must resolve the intended Float64 range contract.
- No application, persistence, renderer, or physics code was changed. No Phase 6 exit criterion was marked complete. No new physical-model claim or external scientific reference was introduced.

### Next application step after the CI blocker is cleared

Implement one bounded interactive mission-authoring slice on top of the existing schema-v1 validator and revisioned configuration repository. Keep the editor, execution-session host, telemetry presentation, and result persistence as separate adapters; do not add server write endpoints without an explicit loopback/CSRF threat model and tests. The full Phase 6 exit condition remains create/validate/run/pause/resume/inspect/save/reload end to end.

- Inventory base commit: `597320fdeb4238b2959a9f75a90785b78ab7b1ff`.
- Repository changes in this record: progress documentation only; no production implementation is claimed.
- External sources: none used for this inventory; no new scientific values or equations were introduced.


## 2026-12-03 — G2 adversarial physics audit and renewed verification gate

### Repository inventory

- Re-read `ROADMAP.md`, `ARCHITECTURE.md`, `DEVELOPMENT.md`, `README.md`, `package.json`, this progress record, the Hohmann-transfer regression test and the newly committed G2 adversarial audit.
- Current branch/PR head: `123c84564d3844f94e573c9207c551bf3213be8e`; parent: `b78a9eb89180e853a725d14f7553a83931fee6e5`. PR #1 remains open, unmerged, targets `master` at `12893ca8eef75056cf63b2ccb81a82dfe534f231`; GitHub reports mergeable but unstable. PR reports 213 commits and 144 changed files.
- The current head adds only `docs/agent-reviews/grok/adversarial-audit.md` (94 lines); it does not change application, renderer, persistence or simulation implementation. GitHub's committed refs cannot establish whether a separate checkout has uncommitted changes.

### Application ownership decision

- Phase 6 has a headless mission runner, revisioned configuration store, versioned result file store, read-only local viewer and in-process mission-session slicing. The viewer is not an interactive mission editor or live simulation controller. The full create/validate/run/pause/resume/inspect/save/reload acceptance path remains open.
- No UI/editor increment was started. Two higher-priority gates remain: current repository-wide CI failure and a newly recorded P1 physics-model limitation in 6-DOF rotational dynamics.

### New P1 physics finding — not implemented

- The G2 audit identifies that the production 6-DOF solver retains a constant body-frame inertia tensor and classical Euler rigid-body equation during a burn, while the repository's open-system angular-momentum balance and exhaust angular-momentum flux primitives are not coupled into that solver.
- For spinning burns with nonzero propellant flow and relevant nozzle/centre-of-mass offsets, the audit identifies omitted inertia-rate and exhaust angular-momentum-flux contributions. The current model must remain explicitly bounded to its constant-inertia approximation; no broader rotational-dynamics validity is claimed.
- The audit recommends an isolated coupling prototype and independent jet-damping reference case, but also explicitly says not to integrate before the G1 acceptance criteria are met. Those criteria/reference artefacts were not present in the inspected G2 document. No production physics change was made and no unverified equation was introduced.

### Current CI evidence

- Push workflow for this exact head: [run 47135643756](https://github.com/Lukasper42/Symulator/actions/runs/47135643756) — failure.
- PR workflow for this exact head: [run 47135661676](https://github.com/Lukasper42/Symulator/actions/runs/47135661676) — failure.
- In both runs, checkout, Node setup and locked dependency installation succeeded; the combined acceptance-policy/typecheck/build/test step failed; Chromium acceptance was skipped. The preceding inventory recorded the Hohmann-transfer overflow regression at `tests/mission-design/circular-hohmann-transfer.test.mjs:231` (289/290 tests). Current check-run metadata confirms failure of the same aggregate step but does not expose fresh test output through the available read interface; the exact failing assertion on this new head is therefore not independently re-asserted here.
- Local format, typecheck, build, Node tests and browser tests were not run. No local clone was available.

### Scope, constraints and next step

- No application or physics production code changed. No roadmap completion state changed. No merge, force-push, history rewrite or master update was performed.
- First prerequisite: the mission-design owner must resolve the failing Float64 overflow regression and restore green push + PR verification on a new head.
- Obtain and review the referenced G1 acceptance criteria plus an independent analytical jet-damping reference case. Only then select a separately bounded 6-DOF open-system coupling step; retain the current constant-inertia model as a separately identified approximation until a validated replacement exists.
- The application editor remains deferred until the P0/P1 correctness gates are cleared.

### Sources

- Repository audit: `docs/agent-reviews/grok/adversarial-audit.md` at `123c84564d3844f94e573c9207c551bf3213be8e`.
- CI: runs [47135643756](https://github.com/Lukasper42/Symulator/actions/runs/47135643756) and [47135661676](https://github.com/Lukasper42/Symulator/actions/runs/47135661676).
- No external scientific reference values were added or relied upon in this inventory.

## 2026-12-04 — Re-inventory after mission-design regression correction

### Repository inventory

- Re-fetched `ROADMAP.md`, `ARCHITECTURE.md`, `DEVELOPMENT.md`, `README.md`, this progress record, the application composition exports, mission execution session, configuration/persistence exports, package scripts, and the G2 adversarial physics audit from `feat/phase-1-deterministic-kernel`.
- PR #1 is open and unmerged, targets `master` at `12893ca8eef75056cf63b2ccb81a82dfe534f231`, and reports mergeable. The PR's authoritative head is `7346b425fe5072a9e17e00769ed039011159f476`; no local checkout state is available through the GitHub repository interface.
- The previous inventory's Hohmann Float64 overflow regression is resolved in commit `7346b425fe5072a9e17e00769ed039011159f476` (`test(mission-design): correct derived overflow boundary case`). The latest push and PR workflows for this exact head both completed successfully:
  - Push CI [run 47403157198](https://github.com/Lukasper42/Symulator/actions/runs/47403157198) — success.
  - PR CI [run 47403168329](https://github.com/Lukasper42/Symulator/actions/runs/47403168329) — success.

### Application/3D implementation boundary

- The repository already has a usable headless mission path: schema-v1 mission validation, `createMissionExecutionSession` with explicit simulation-time slices, telemetry archive generation, versioned result persistence, and a read-only loopback browser viewer.
- The viewer is not an interactive mission editor or live simulation controller. It displays archived position/attitude data and exact recorded simulation instants; it does not interpolate, transform frames, or run the solver in the browser.
- Local mission configuration persistence is a revisioned local-file adapter; mission-result persistence has versioned envelopes and integrity validation. The browser host remains loopback-only and read-only.
- Phase 6 remains incomplete: the complete create/validate/run/pause/resume/inspect/save/reload acceptance path is not yet available through one interactive host. No UI scaffold was added in this run.

### P1 physics gate retained

- The G2 audit still identifies the production 6-DOF solver's constant body-frame inertia assumption and its lack of coupling to the separately implemented open-system angular-momentum and exhaust-flux evaluators.
- The G2 report explicitly prohibits coupling before the G1 acceptance criteria are met. The G2 document references a G1 report but does not embed its acceptance criteria or the independent jet-damping reference artefact. Those prerequisite materials were not located in the inspected tracked document set during this run.
- Therefore no rotational-dynamics production change was made. The exact missing prerequisite is the authoritative G1 acceptance specification and its independent analytical jet-damping reference case, including conventions, parameter definitions, expected result and tolerances. Until supplied and reviewed, retain the current constant-inertia solver as a bounded approximation.

### Verification

- GitHub CI for exact head `7346b425fe5072a9e17e00769ed039011159f476`: push and PR workflows both succeeded.
- Local format, typecheck, build, Node tests and Chromium/browser tests were not run; this session used repository API access and had no local checkout.
- No performance benchmark or new scientific reference value was produced.
- No code, architecture, API, roadmap completion state, or other agent-owned production file was changed. This record only updates application/3D/quality inventory evidence.

### Next step

Obtain the G1 acceptance specification and independent jet-damping reference artefact. Review its assumptions against the existing point-stream outlet and instantaneous-centre-of-mass contracts. Then implement only an isolated reference evaluator and tests if the acceptance conditions are complete; do not wire it into the production 6-DOF solver until independent reference and regression checks pass.
